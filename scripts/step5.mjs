// Mana step 5 proof: dispute, referee panel vote through the deployed
// Supabase vote action, referee silence timeout, sweep surplus.
// Fresh sender and recipient funded like the page. Keys only in
// ../.keys/step5-test.json (mode 600). Never prints a secret.
import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const stateFile = path.join(root, "testnet-state.json");
const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
const rpc = new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const horizon = new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
const PASSPHRASE = StellarSdk.Networks.TESTNET;
const SAC = "CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR";
const ARBITER = "CBXQ7VVCDRGF4RZUAR46Y3JYPJBNEA4IDJ36534OT2ZIK2DODW3ZSE6G";
const FACTORY = "CCEW4IIM3IGYJULNEYLB3BA3D4H3JZV7SHG54GKKBOHPEPLDYJL6KJWD";
const ISSUER = "GDSAAANA337M2MZ6OGBJHZAACWQHK7ZVPTJH5RZGIZ2NKLNBCGVLLRSO";
const FUND_URL = "https://regcmnrlrohjnwquatgd.supabase.co/functions/v1/mana-fund";
const addr = (a) => StellarSdk.nativeToScVal(a, { type: "address" });
const i128 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "i128" });
const u64 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "u64" });
const u32 = (n) => StellarSdk.nativeToScVal(n, { type: "u32" });
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sendTx(kp, op) {
  const account = await rpc.getAccount(kp.publicKey());
  const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(op).setTimeout(120).build();
  const sim = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const assembled = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  const auth = assembled.operations[0].auth || [];
  const validUntil = (await rpc.getLatestLedger()).sequence + 100;
  for (let i = 0; i < auth.length; i++) {
    const cred = typeof auth[i].credentials === "function" ? auth[i].credentials() : auth[i].credentials;
    const name = cred?.switch ? cred.switch().name : cred?.type;
    if (name !== "sorobanCredentialsSourceAccount") {
      auth[i] = await StellarSdk.authorizeEntry(auth[i], kp, validUntil, PASSPHRASE);
    }
  }
  assembled.sign(kp);
  const sent = await rpc.sendTransaction(assembled);
  if (sent.status === "ERROR") throw new Error("send failed");
  let got = await rpc.getTransaction(sent.hash);
  while (got.status === "NOT_FOUND") { await sleep(2000); got = await rpc.getTransaction(sent.hash); }
  if (got.status !== "SUCCESS") throw new Error("tx failed " + got.status);
  return { hash: sent.hash, value: got.returnValue ? StellarSdk.scValToNative(got.returnValue) : null };
}
const invoke = (kp, contract, method, args = []) =>
  sendTx(kp, new StellarSdk.Contract(contract).call(method, ...args));
async function read(source, contract, method, args = []) {
  const account = await rpc.getAccount(source);
  const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new StellarSdk.Contract(contract).call(method, ...args)).setTimeout(60).build();
  const sim = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return StellarSdk.scValToNative(sim.result.retval);
}
async function balance(address) {
  const acct = await horizon.loadAccount(address);
  const b = acct.balances.find((x) => x.asset_code === "MANAUSD" && x.asset_issuer === ISSUER);
  return b ? b.balance : "0";
}
async function freshWallet() {
  const kp = StellarSdk.Keypair.random();
  const fb = await fetch("https://friendbot.stellar.org/?addr=" + encodeURIComponent(kp.publicKey()));
  if (!fb.ok) throw new Error("friendbot failed");
  const acct = await horizon.loadAccount(kp.publicKey());
  const tx = new StellarSdk.TransactionBuilder(acct, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(StellarSdk.Operation.changeTrust({ asset: new StellarSdk.Asset("MANAUSD", ISSUER) }))
    .addOperation(StellarSdk.Operation.changeTrust({ asset: new StellarSdk.Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5") }))
    .setTimeout(60).build();
  tx.sign(kp);
  await horizon.submitTransaction(tx);
  const res = await fetch(FUND_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address: kp.publicKey() }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "fund failed");
  return { kp, fundingHash: data.hash };
}
async function vote(escrow, referee, recipientBps) {
  const res = await fetch(FUND_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "vote", escrow, referee, recipientBps }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "vote failed");
  return data;
}

state.step5 = state.step5 || {};
const w = state.step5;
if (w.settleHash && w.timeoutHash && w.sweepHash) {
  console.log("step5 proof already recorded, nothing to do");
  process.exit(0);
}

let sender, recipient;
if (w.sender && fs.existsSync(path.join(root, ".keys", "step5-test.json"))) {
  const saved = JSON.parse(fs.readFileSync(path.join(root, ".keys", "step5-test.json"), "utf8"));
  sender = { kp: StellarSdk.Keypair.fromSecret(saved.sender.secretKey) };
  recipient = { kp: StellarSdk.Keypair.fromSecret(saved.recipient.secretKey) };
  console.log("resuming step5 proof with saved wallets");
} else {
  sender = await freshWallet();
  recipient = await freshWallet();
}
if (!w.sender) fs.writeFileSync(path.join(root, ".keys", "step5-test.json"), JSON.stringify({
  sender: { publicKey: sender.kp.publicKey(), secretKey: sender.kp.secret() },
  recipient: { publicKey: recipient.kp.publicKey(), secretKey: recipient.kp.secret() },
}, null, 2), { mode: 0o600 });
fs.copyFileSync(path.join(root, ".keys", "step5-test.json"), path.join(root, ".keys", "step5-test.backup.json"));
fs.chmodSync(path.join(root, ".keys", "step5-test.backup.json"), 0o600);
w.sender = sender.kp.publicKey();
w.recipient = recipient.kp.publicKey();
w.senderFundingHash = sender.fundingHash;
w.recipientFundingHash = recipient.fundingHash;
console.log("sender", w.sender, "recipient", w.recipient);

async function makeDeal(amountUnits, disputeSecs) {
  const out = await invoke(sender.kp, FACTORY, "create_escrow", [
    addr(sender.kp.publicKey()), addr(recipient.kp.publicKey()), addr(ARBITER), addr(SAC),
    i128(amountUnits), u64(86400), u64(Math.floor(Date.now() / 1000) + 7 * 86400),
    u32(0), u64(disputeSecs), u32(2), StellarSdk.xdr.ScVal.scvBytes(crypto.randomBytes(32)),
  ]);
  const escrow = String(out.value);
  const accept = await invoke(recipient.kp, escrow, "accept");
  const deposit = await invoke(sender.kp, escrow, "deposit");
  return { escrow, createHash: out.hash, acceptHash: accept.hash, depositHash: deposit.hash };
}

// Deal 1: sweep extra 25, then dispute, panel votes 60/40.
if (!w.settleHash) {
const d1 = await makeDeal(1000000000, 86400);
Object.assign(w, { escrow: d1.escrow, createHash: d1.createHash, acceptHash: d1.acceptHash, depositHash: d1.depositHash });
console.log("deal1", d1.escrow, "sender bal", await balance(w.sender));
const extra = await invoke(sender.kp, SAC, "transfer", [addr(w.sender), addr(d1.escrow), i128(250000000)]);
w.extraHash = extra.hash;
console.log("extra 25 sent, escrow balance", String(await read(w.sender, d1.escrow, "get_balance")), "surplus", String(await read(w.sender, d1.escrow, "get_surplus")));
const swept = await invoke(sender.kp, d1.escrow, "sweep");
w.sweepHash = swept.hash;
w.sweepAmount = String(swept.value);
console.log("swept", w.sweepAmount, "sender bal", await balance(w.sender), "escrow balance", String(await read(w.sender, d1.escrow, "get_balance")));

const dispute = await invoke(sender.kp, d1.escrow, "dispute", [addr(w.sender)]);
w.disputeHash = dispute.hash;
w.disputeDeadline = Number(await read(w.sender, d1.escrow, "get_dispute_deadline"));
console.log("dispute open, deadline", w.disputeDeadline);
const v1 = await vote(d1.escrow, 1, 6000);
w.vote1Hash = v1.hash; w.vote1Decided = v1.decided;
console.log("referee1 vote 60 decided", v1.decided);
const v2 = await vote(d1.escrow, 2, 6000);
w.vote2Hash = v2.hash; w.vote2Decided = v2.decided; w.settleHash = v2.hash;
console.log("referee2 vote 60 decided", v2.decided);
w.stateAfterPanel = Number(await read(w.sender, d1.escrow, "get_state"));
w.escrowBalanceAfterPanel = String(await read(w.sender, d1.escrow, "get_balance"));
w.senderAfterPanel = await balance(w.sender);
w.recipientAfterPanel = await balance(w.recipient);
console.log("panel settled state", w.stateAfterPanel, "sender", w.senderAfterPanel, "recipient", w.recipientAfterPanel, "escrow", w.escrowBalanceAfterPanel);
save();
}

// Deal 2: 60 second dispute window, referees silent, timeout split 50/50.
let d2;
if (w.timeoutEscrow) { d2 = { escrow: w.timeoutEscrow }; console.log("resuming timeout deal", d2.escrow); }
else { d2 = await makeDeal(1000000000, 60); }
w.timeoutEscrow = d2.escrow; w.timeoutCreateHash = d2.createHash;
w.timeoutAcceptHash = d2.acceptHash; w.timeoutDepositHash = d2.depositHash;
if (!w.timeoutDisputeHash) {
  const dispute2 = await invoke(recipient.kp, d2.escrow, "dispute", [addr(w.recipient)]);
  w.timeoutDisputeHash = dispute2.hash;
}
w.timeoutDeadline = Number(await read(w.sender, d2.escrow, "get_dispute_deadline"));
console.log("deal2 dispute open, deadline", w.timeoutDeadline, "waiting past it");
save();
let expired = null;
for (let attempt = 0; attempt < 30 && !expired; attempt++) {
  while (Math.floor(Date.now() / 1000) <= w.timeoutDeadline + 2) await sleep(3000);
  try { expired = await invoke(sender.kp, d2.escrow, "expire_dispute"); }
  catch (e) { if (!String(e.message).includes("#15")) throw e; console.log("ledger time behind deadline, waiting"); await sleep(5000); }
}
if (!expired) throw new Error("expire_dispute never landed");
w.timeoutHash = expired.hash;
w.timeoutRecipientPaid = String(expired.value);
w.stateAfterTimeout = Number(await read(w.sender, d2.escrow, "get_state"));
w.escrowBalanceAfterTimeout = String(await read(w.sender, d2.escrow, "get_balance"));
w.senderFinal = await balance(w.sender);
w.recipientFinal = await balance(w.recipient);
console.log("timeout settled state", w.stateAfterTimeout, "recipient paid units", w.timeoutRecipientPaid,
  "sender", w.senderFinal, "recipient", w.recipientFinal, "escrow", w.escrowBalanceAfterTimeout);
save();
console.log("step5 proof done");

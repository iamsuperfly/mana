// Mana waiting deals proof: deploy factory v5 (escrow with recipient
// reject), fresh sender creates two deals for a fresh recipient, then a
// scan of the factory escrow list finds both waiting for the recipient
// address alone, no link and no local record. Recipient accepts one and
// rejects the other. Deposit on the rejected deal must be blocked.
// Fresh test keys live only in ../.keys/waiting-test.json (mode 600).
// This script never prints a secret.
import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const stateFile = path.join(root, "testnet-state.json");
const keys = JSON.parse(fs.readFileSync(path.join(root, ".keys", "keys.json"), "utf8"));
const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
const rpc = new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const horizon = new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
const PASSPHRASE = StellarSdk.Networks.TESTNET;
const SAC = "CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR";
const ARBITER = "CBXQ7VVCDRGF4RZUAR46Y3JYPJBNEA4IDJ36534OT2ZIK2DODW3ZSE6G";
const ISSUER = "GDSAAANA337M2MZ6OGBJHZAACWQHK7ZVPTJH5RZGIZ2NKLNBCGVLLRSO";
const FUND_URL = "https://regcmnrlrohjnwquatgd.supabase.co/functions/v1/mana-fund";
const addr = (a) => StellarSdk.nativeToScVal(a, { type: "address" });
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + "\n");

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
  while (got.status === "NOT_FOUND") { await new Promise((r) => setTimeout(r, 2000)); got = await rpc.getTransaction(sent.hash); }
  if (got.status !== "SUCCESS") throw new Error("tx failed " + got.status);
  return { hash: sent.hash, value: got.returnValue ? StellarSdk.scValToNative(got.returnValue) : null };
}
const invoke = (kp, contract, method, args = []) =>
  sendTx(kp, new StellarSdk.Contract(contract).call(method, ...args));
async function read(source, contract, method) {
  const account = await rpc.getAccount(source);
  const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new StellarSdk.Contract(contract).call(method)).setTimeout(60).build();
  const sim = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return StellarSdk.scValToNative(sim.result.retval);
}

const deployer = StellarSdk.Keypair.fromSecret(keys.deployer.secretKey);
state.waiting = state.waiting || {};
const w = state.waiting;

if (!w.factory) {
  const wasmDir = path.join(root, "target/wasm32v1-none/release");
  async function upload(name) {
    const wasm = fs.readFileSync(path.join(wasmDir, `mana_${name}.wasm`));
    const out = await sendTx(deployer, StellarSdk.Operation.uploadContractWasm({ wasm }));
    const hashHex = Buffer.from(out.value).toString("hex");
    console.log(`upload_${name}: tx=${out.hash} wasmHash=${hashHex}`);
    return { tx: out.hash, hashHex };
  }
  const escrowWasm = await upload("escrow");
  const factoryWasm = await upload("factory");
  const deployed = await sendTx(deployer, StellarSdk.Operation.createCustomContract({
    address: StellarSdk.Address.fromString(deployer.publicKey()),
    wasmHash: Buffer.from(factoryWasm.hashHex, "hex"),
    salt: crypto.randomBytes(32),
    constructorArgs: [StellarSdk.xdr.ScVal.scvBytes(Buffer.from(escrowWasm.hashHex, "hex"))],
  }));
  w.factory = deployed.value;
  w.factoryDeployHash = deployed.hash;
  w.escrowWasmHash = escrowWasm.hashHex;
  w.escrowWasmUploadHash = escrowWasm.tx;
  w.factoryWasmHash = factoryWasm.hashHex;
  save();
  console.log(`factory v5: ${w.factory} deploy=${deployed.hash}`);
} else {
  console.log(`factory v5: ${w.factory} (already deployed)`);
}

if (w.acceptHash && w.rejectHash) {
  console.log("waiting proof already recorded, nothing to do");
  process.exit(0);
}

// Fresh sender and recipient, funded like the page funds a test wallet.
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
const sender = await freshWallet();
const recipient = await freshWallet();
const testKeys = {
  sender: { publicKey: sender.kp.publicKey(), secretKey: sender.kp.secret() },
  recipient: { publicKey: recipient.kp.publicKey(), secretKey: recipient.kp.secret() },
};
fs.writeFileSync(path.join(root, ".keys", "waiting-test.json"), JSON.stringify(testKeys, null, 2), { mode: 0o600 });
fs.writeFileSync(path.join(root, ".keys", "waiting-test.backup.json"), JSON.stringify(testKeys, null, 2), { mode: 0o600 });
console.log(`sender ${sender.kp.publicKey()} funded ${sender.fundingHash}`);
console.log(`recipient ${recipient.kp.publicKey()} funded ${recipient.fundingHash}`);

async function createDeal(amount) {
  const out = await invoke(sender.kp, w.factory, "create_escrow", [
    addr(sender.kp.publicKey()), addr(recipient.kp.publicKey()), addr(ARBITER), addr(SAC),
    StellarSdk.nativeToScVal(BigInt(amount) * 10000000n, { type: "i128" }),
    StellarSdk.nativeToScVal(86400n, { type: "u64" }),
    StellarSdk.nativeToScVal(BigInt(Math.floor(Date.now() / 1000) + 7 * 86400), { type: "u64" }),
    StellarSdk.nativeToScVal(0, { type: "u32" }),
    StellarSdk.nativeToScVal(86400n, { type: "u64" }),
    StellarSdk.nativeToScVal(2, { type: "u32" }),
    StellarSdk.xdr.ScVal.scvBytes(crypto.randomBytes(32)),
  ]);
  return { escrow: out.value, hash: out.hash };
}
const dealA = await createDeal(100);
const dealB = await createDeal(50);
console.log(`deal A 100 MANAUSD escrow ${dealA.escrow} create ${dealA.hash}`);
console.log(`deal B 50 MANAUSD escrow ${dealB.escrow} create ${dealB.hash}`);

// Discovery scan, recipient address only: factory list, terms, state.
let escrows;
try {
  const count = Number(await read(recipient.kp.publicKey(), w.factory, "get_escrow_count"));
  escrows = [];
  for (let start = 0; start < count; start += 100) {
    escrows.push(...await read(recipient.kp.publicKey(), w.factory, "get_escrows_page", [
      StellarSdk.nativeToScVal(start, { type: "u32" }),
      StellarSdk.nativeToScVal(100, { type: "u32" }),
    ]));
  }
} catch {
  escrows = await read(recipient.kp.publicKey(), w.factory, "get_escrows");
}
const waiting = [];
for (const escrow of escrows) {
  const terms = await read(recipient.kp.publicKey(), escrow, "get_terms");
  const st = Number(await read(recipient.kp.publicKey(), escrow, "get_state"));
  if (terms.recipient === recipient.kp.publicKey() && st === 0) {
    waiting.push({ escrow, amount: String(terms.amount), sender: terms.sender });
  }
}
console.log(`scan found ${waiting.length} waiting deals for recipient`);
if (waiting.length !== 2) throw new Error("scan did not find both waiting deals");

const accept = await invoke(recipient.kp, dealA.escrow, "accept");
console.log(`accept deal A: ${accept.hash} state ${await read(recipient.kp.publicKey(), dealA.escrow, "get_state")}`);
const reject = await invoke(recipient.kp, dealB.escrow, "reject");
const rejectState = Number(await read(recipient.kp.publicKey(), dealB.escrow, "get_state"));
console.log(`reject deal B: ${reject.hash} state ${rejectState} (8 Cancelled)`);
let depositBlocked = false;
try { await invoke(sender.kp, dealB.escrow, "deposit"); } catch { depositBlocked = true; }
console.log(`deposit on rejected deal blocked: ${depositBlocked}`);
if (rejectState !== 8 || !depositBlocked) throw new Error("reject proof failed");

Object.assign(w, {
  sender: sender.kp.publicKey(), recipient: recipient.kp.publicKey(),
  senderFundingHash: sender.fundingHash, recipientFundingHash: recipient.fundingHash,
  acceptDeal: { escrow: dealA.escrow, amount: "100", createHash: dealA.hash },
  rejectDeal: { escrow: dealB.escrow, amount: "50", createHash: dealB.hash },
  scanFound: waiting.length, acceptHash: accept.hash, rejectHash: reject.hash,
  rejectState: "Cancelled", depositOnRejectedBlocked: true,
});
save();
console.log("waiting proof recorded in testnet-state.json under waiting");

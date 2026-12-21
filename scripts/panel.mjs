// Mana referee panel live proof: fresh escrow via factory v3,
// recipient accepts, sender deposits 100 MANAUSD, dispute opens,
// referee 1 and referee 2 both vote split 60 percent recipient and
// 40 percent sender (6000 basis points). The second matching vote
// executes the decision in the same transaction: escrow pays 60 to
// recipient and 40 back to sender. Keys only in ../.keys/ (mode 600).
import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const keysFile = path.join(root, ".keys", "keys.json");
const stateFile = path.join(root, "testnet-state.json");
const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const PASSPHRASE = StellarSdk.Networks.TESTNET;
const rpc = new StellarSdk.rpc.Server(RPC_URL);
const horizon = new StellarSdk.Horizon.Server(HORIZON_URL);

const keys = JSON.parse(fs.readFileSync(keysFile, "utf8"));
const kp = {};
for (const role of Object.keys(keys)) {
  kp[role] = StellarSdk.Keypair.fromSecret(keys[role].secretKey);
  if (kp[role].publicKey() !== keys[role].publicKey) throw new Error(`key mismatch ${role}`);
}
const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
if (!state.panel) state.panel = { steps: {} };
const S = state.panel;
function save() { fs.writeFileSync(stateFile, JSON.stringify(state, null, 2)); }

const addr = (role) => StellarSdk.nativeToScVal(keys[role].publicKey, { type: "address" });
const addrVal = (a) => StellarSdk.nativeToScVal(a, { type: "address" });
const i128 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "i128" });
const u64 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "u64" });
const u32 = (n) => StellarSdk.nativeToScVal(n, { type: "u32" });

async function sendAssembled(role, tx, label) {
  const sim = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(`${label} sim: ${sim.error}`);
  const assembled = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  const op = assembled.operations[0];
  if (op.auth && op.auth.length > 0) {
    const latest = await rpc.getLatestLedger();
    const validUntil = latest.sequence + 100;
    for (let i = 0; i < op.auth.length; i++) {
      const entry = op.auth[i];
      const cred = typeof entry.credentials === "function" ? entry.credentials() : entry.credentials;
      if (cred === "source_account" || cred?.type === "sorobanCredentialsSourceAccount") continue;
      const rawAddr = cred?.address?.address ?? cred?.address;
      const a = typeof rawAddr === "string" ? rawAddr : StellarSdk.Address.fromScAddress(rawAddr).toString();
      const signerRole = Object.keys(keys).find((r) => keys[r].publicKey === a);
      if (!signerRole) throw new Error(`${label}: no local signer for ${a}`);
      op.auth[i] = await StellarSdk.authorizeEntry(entry, kp[signerRole], validUntil, PASSPHRASE);
    }
  }
  assembled.sign(kp[role]);
  const sent = await rpc.sendTransaction(assembled);
  if (sent.status === "ERROR") throw new Error(`${label} send: ${JSON.stringify(sent)}`);
  let got = await rpc.getTransaction(sent.hash);
  while (got.status === "NOT_FOUND") {
    await new Promise((r) => setTimeout(r, 2000));
    got = await rpc.getTransaction(sent.hash);
  }
  if (got.status !== "SUCCESS") throw new Error(`${label} failed: ${got.status}`);
  let retval = null;
  if (got.returnValue) {
    try {
      retval = StellarSdk.scValToNative(got.returnValue);
      retval = JSON.parse(JSON.stringify(retval, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
    } catch { retval = null; }
  }
  console.log(`${label}: ${sent.hash} retval=${JSON.stringify(retval)}`);
  return { hash: sent.hash, retval };
}

async function invoke(role, contractId, method, args, label) {
  if (S.steps[label]) { console.log(`skip ${label}`); return S.steps[label]; }
  const account = await rpc.getAccount(keys[role].publicKey);
  const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new StellarSdk.Contract(contractId).call(method, ...args))
    .setTimeout(120).build();
  const out = await sendAssembled(role, tx, label);
  S.steps[label] = out; save();
  return out;
}

async function view(contractId, method) {
  const account = await rpc.getAccount(keys.deployer.publicKey);
  const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new StellarSdk.Contract(contractId).call(method))
    .setTimeout(60).build();
  const sim = await rpc.simulateTransaction(tx);
  const val = sim.result ? StellarSdk.scValToNative(sim.result.retval) : null;
  return typeof val === "bigint" ? val.toString() : val;
}

async function manaBalance(role) {
  const acct = await horizon.loadAccount(keys[role].publicKey);
  const bal = acct.balances.find((b) => b.asset_code === "MANAUSD" && b.asset_issuer === keys.issuer.publicKey);
  return bal ? bal.balance : "0";
}

async function main() {
  const factory = state.sweep.factory;
  if (!factory) throw new Error("factory v3 missing from state");
  S.factory = factory;
  S.arbiter = state.deploy_arbiter;
  if (!S.sender_before) { S.sender_before = await manaBalance("sender"); save(); }
  if (!S.recipient_before) { S.recipient_before = await manaBalance("recipient"); save(); }
  console.log(`sender before ${S.sender_before} recipient before ${S.recipient_before}`);

  if (!S.escrow) {
    const deadline = Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
    const created = await invoke("sender", factory, "create_escrow", [
      addr("sender"), addr("recipient"), addrVal(state.deploy_arbiter), addrVal(state.sac),
      i128(100_0000000), u64(3600), u64(deadline), u32(0), u64(3600), u32(2),
      StellarSdk.xdr.ScVal.scvBytes(crypto.randomBytes(32)),
    ], "create_escrow");
    S.escrow = created.retval; save();
  }
  console.log(`escrow: ${S.escrow}`);
  const escrowId = S.escrow;

  await invoke("recipient", escrowId, "accept", [], "accept");
  await invoke("sender", escrowId, "deposit", [], "deposit_100");
  if (!S.sender_after_deposit) { S.sender_after_deposit = await manaBalance("sender"); save(); }
  console.log(`escrow balance after deposit: ${await view(escrowId, "get_balance")} state ${await view(escrowId, "get_state")}`);

  await invoke("recipient", escrowId, "dispute", [addr("recipient")], "dispute");
  console.log(`state after dispute: ${await view(escrowId, "get_state")}`);

  const v1 = await invoke("referee1", state.deploy_arbiter, "vote",
    [addrVal(escrowId), addr("referee1"), u32(6000)], "vote1_referee1_split_60_40");
  console.log(`vote1 decided: ${JSON.stringify(v1.retval)}`);
  const v2 = await invoke("referee2", state.deploy_arbiter, "vote",
    [addrVal(escrowId), addr("referee2"), u32(6000)], "vote2_referee2_split_60_40");
  console.log(`vote2 decided: ${JSON.stringify(v2.retval)}`);
  // Payout executes inside vote2 transaction.
  S.steps.payout_execution = { hash: v2.hash, retval: v2.retval, note: "second matching vote executes decision and pays 60 recipient, 40 sender in same transaction" };
  save();

  S.sender_after = await manaBalance("sender");
  S.recipient_after = await manaBalance("recipient");
  S.final_state = await view(escrowId, "get_state");
  S.final_balance = await view(escrowId, "get_balance");
  S.final_surplus = await view(escrowId, "get_surplus");
  console.log(`sender ${S.sender_before} -> after deposit ${S.sender_after_deposit} -> after payout ${S.sender_after}`);
  console.log(`recipient ${S.recipient_before} -> ${S.recipient_after}`);
  console.log(`final state ${S.final_state} balance ${S.final_balance} surplus ${S.final_surplus}`);
  save();
  console.log("DONE");
}

main().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });

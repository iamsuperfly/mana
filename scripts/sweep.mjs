// Mana surplus sweep live proof: deploy updated escrow through a new
// factory, deposit the agreed 100 MANAUSD plus an extra 25 sent by
// mistake, sweep the extra back to the sender (triggered by the
// deployer, a third party, to prove anyone can trigger and only the
// sender is paid), then release the agreed 100 to the recipient.
// Nothing stays stuck. Keys live only in ../.keys/ (mode 600).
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
if (!state.sweep) state.sweep = { steps: {} };
const S = state.sweep;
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
  const wasmDir = path.join(root, "target/wasm32v1-none/release");
  // Upload updated escrow wasm.
  if (!S.steps.upload_escrow_v3) {
    const wasm = fs.readFileSync(path.join(wasmDir, "mana_escrow.wasm"));
    const account = await rpc.getAccount(keys.deployer.publicKey);
    const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
      .addOperation(StellarSdk.Operation.uploadContractWasm({ wasm }))
      .setTimeout(120).build();
    const out = await sendAssembled("deployer", tx, "upload_escrow_v3");
    const bytes = Array.isArray(out.retval) ? out.retval : Object.values(out.retval);
    out.hashHex = Buffer.from(bytes).toString("hex");
    S.steps.upload_escrow_v3 = out; save();
  }
  const escrowWasmHash = S.steps.upload_escrow_v3.hashHex;
  console.log(`escrow wasm hash: ${escrowWasmHash}`);

  // Deploy factory v3 pointing at the updated escrow wasm.
  if (!S.factory) {
    const factoryWasmHash = state.steps.upload_factory.hashHex;
    const account = await rpc.getAccount(keys.deployer.publicKey);
    const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
      .addOperation(StellarSdk.Operation.createCustomContract({
        address: StellarSdk.Address.fromString(keys.deployer.publicKey),
        wasmHash: Buffer.from(factoryWasmHash, "hex"),
        salt: crypto.randomBytes(32),
        constructorArgs: [StellarSdk.xdr.ScVal.scvBytes(Buffer.from(escrowWasmHash, "hex"))],
      }))
      .setTimeout(120).build();
    const out = await sendAssembled("deployer", tx, "deploy_factory_v3");
    S.factory = out.retval;
    S.steps.deploy_factory_v3 = out.hash;
    save();
  }
  console.log(`factory v3: ${S.factory}`);

  // Create escrow: 100 MANAUSD agreed.
  if (!S.escrow) {
    const deadline = Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
    const created = await invoke("sender", S.factory, "create_escrow", [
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

  if (!S.sender_before_extra) { S.sender_before_extra = await manaBalance("sender"); save(); }
  // Extra 25 sent to the escrow by mistake, straight SAC transfer.
  await invoke("sender", state.sac, "transfer", [addr("sender"), addrVal(escrowId), i128(25_0000000)], "extra_25_mistake");
  console.log(`escrow balance after extra: ${await view(escrowId, "get_balance")}`);
  console.log(`escrow surplus: ${await view(escrowId, "get_surplus")}`);

  if (!S.sender_before_sweep) { S.sender_before_sweep = await manaBalance("sender"); save(); }
  // Deployer triggers sweep: anyone may trigger, only sender is paid.
  await invoke("deployer", escrowId, "sweep", [], "sweep_extra_by_deployer");
  S.sender_after_sweep = await manaBalance("sender");
  console.log(`sender MANAUSD before sweep ${S.sender_before_sweep} after ${S.sender_after_sweep}`);
  console.log(`escrow balance after sweep: ${await view(escrowId, "get_balance")}`);

  if (!S.recipient_before_release) { S.recipient_before_release = await manaBalance("recipient"); save(); }
  await invoke("sender", escrowId, "release", [addr("sender")], "release_100");
  S.recipient_after_release = await manaBalance("recipient");
  S.final_state = await view(escrowId, "get_state");
  S.final_balance = await view(escrowId, "get_balance");
  S.final_surplus = await view(escrowId, "get_surplus");
  console.log(`recipient MANAUSD before ${S.recipient_before_release} after ${S.recipient_after_release}`);
  console.log(`final state ${S.final_state} balance ${S.final_balance} surplus ${S.final_surplus}`);
  save();
  console.log("DONE");
}

main().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });

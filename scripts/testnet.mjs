// Mana testnet run: keys, Friendbot, MANAUSD issuance (flags first),
// SAC + contract deployment, one full escrow with clawback, cure, release.
// Secret keys live only in ../.keys/ (mode 600, gitignored). This script
// never prints a secret.
import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const keysDir = path.join(root, ".keys");
const keysFile = path.join(keysDir, "keys.json");
const backupFile = path.join(keysDir, "keys.backup.json");
const stateFile = path.join(root, "testnet-state.json");

const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";
const PASSPHRASE = StellarSdk.Networks.TESTNET;
const rpc = new StellarSdk.rpc.Server(RPC_URL);
const horizon = new StellarSdk.Horizon.Server(HORIZON_URL);

const ROLES = ["issuer", "sender", "recipient", "referee1", "referee2", "referee3", "deployer"];

function loadOrCreateKeys() {
  fs.mkdirSync(keysDir, { recursive: true, mode: 0o700 });
  let keys;
  if (fs.existsSync(keysFile)) {
    keys = JSON.parse(fs.readFileSync(keysFile, "utf8"));
    console.log("keys: loaded existing keypairs from .keys/keys.json");
  } else {
    keys = {};
    for (const role of ROLES) {
      const kp = StellarSdk.Keypair.random();
      keys[role] = { publicKey: kp.publicKey(), secretKey: kp.secret() };
    }
    const body = JSON.stringify(keys, null, 2);
    fs.writeFileSync(keysFile, body, { mode: 0o600 });
    fs.writeFileSync(backupFile, body, { mode: 0o600 });
    console.log(`keys: generated ${ROLES.length} keypairs, stored mode 600 with backup copy`);
  }
  // Verify every secret loads and matches its public address before funding.
  for (const role of ROLES) {
    const kp = StellarSdk.Keypair.fromSecret(keys[role].secretKey);
    if (kp.publicKey() !== keys[role].publicKey) {
      throw new Error(`keypair mismatch for role ${role}`);
    }
  }
  for (const f of [keysFile, backupFile]) {
    if (fs.existsSync(f)) fs.chmodSync(f, 0o600);
  }
  console.log(`keys: verified ${ROLES.length}/${ROLES.length} secret keys match public addresses`);
  return keys;
}

function loadState() {
  if (fs.existsSync(stateFile)) return JSON.parse(fs.readFileSync(stateFile, "utf8"));
  return { steps: {} };
}
function saveState(state) {
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

const keys = loadOrCreateKeys();
const kp = {};
for (const role of ROLES) kp[role] = StellarSdk.Keypair.fromSecret(keys[role].secretKey);
const state = loadState();
if (state.addresses) {
  const mismatch = ROLES.filter((r) => state.addresses[r] && state.addresses[r] !== keys[r].publicKey);
  if (mismatch.length) {
    console.error(
      "testnet-state.json belongs to a different set of keys (our recorded proof run). " +
        "For a fresh run, move testnet-state.json aside first, then run again. " +
        "Nothing was changed."
    );
    process.exit(1);
  }
}
state.addresses = Object.fromEntries(ROLES.map((r) => [r, keys[r].publicKey]));
saveState(state);

async function friendbot(role) {
  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(keys[role].publicKey)}`);
  if (!res.ok) {
    const text = await res.text();
    if (!text.includes("already funded") && !text.includes("createAccountAlreadyExist")) {
      throw new Error(`friendbot ${role}: ${res.status} ${text.slice(0, 200)}`);
    }
  }
  console.log(`friendbot: ${role} funded`);
}

async function submitClassic(role, buildOps, label) {
  if (state.steps[label]) {
    console.log(`skip ${label}: ${state.steps[label]}`);
    return state.steps[label];
  }
  const account = await horizon.loadAccount(keys[role].publicKey);
  const builder = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: PASSPHRASE,
  });
  buildOps(builder);
  const tx = builder.setTimeout(120).build();
  tx.sign(kp[role]);
  const result = await horizon.submitTransaction(tx);
  state.steps[label] = result.hash;
  saveState(state);
  console.log(`${label}: ${result.hash}`);
  return result.hash;
}

async function invoke(role, contractId, method, args, label, extraSignerRoles = []) {
  if (state.steps[label]) {
    console.log(`skip ${label}: ${state.steps[label].hash ?? state.steps[label]}`);
    return state.steps[label];
  }
  const account = await rpc.getAccount(keys[role].publicKey);
  const contract = new StellarSdk.Contract(contractId);
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(120)
    .build();
  const sim = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) {
    throw new Error(`${label} simulation failed: ${sim.error}`);
  }
  const assembled = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  // Sign any auth entries with the matching local keypairs.
  const signers = [role, ...extraSignerRoles];
  const op = assembled.operations[0];
  if (op.auth && op.auth.length > 0) {
    const latest = await rpc.getLatestLedger();
    const validUntil = latest.sequence + 100;
    for (let i = 0; i < op.auth.length; i++) {
      const entry = op.auth[i];
      const cred = typeof entry.credentials === "function" ? entry.credentials() : entry.credentials;
      if (cred === "source_account" || cred?.type === "sorobanCredentialsSourceAccount") continue;
      const rawAddr = cred?.address?.address ?? cred?.address;
      const addr = typeof rawAddr === "string" ? rawAddr : StellarSdk.Address.fromScAddress(rawAddr).toString();
      const signerRole = signers.find((r) => keys[r].publicKey === addr);
      if (!signerRole) throw new Error(`${label}: no local signer for auth address ${addr}`);
      op.auth[i] = await StellarSdk.authorizeEntry(entry, kp[signerRole], validUntil, PASSPHRASE);
    }
  }
  assembled.sign(kp[role]);
  const sent = await rpc.sendTransaction(assembled);
  if (sent.status === "ERROR") throw new Error(`${label} send error: ${JSON.stringify(sent)}`);
  let got = await rpc.getTransaction(sent.hash);
  while (got.status === "NOT_FOUND") {
    await new Promise((r) => setTimeout(r, 2000));
    got = await rpc.getTransaction(sent.hash);
  }
  if (got.status !== "SUCCESS") throw new Error(`${label} failed onchain: ${got.status}`);
  let retval = null;
  if (got.returnValue) {
    try {
      retval = StellarSdk.scValToNative(got.returnValue);
      if (typeof retval === "bigint") retval = retval.toString();
      if (retval && typeof retval === "object") {
        retval = JSON.parse(JSON.stringify(retval, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
      }
    } catch {
      retval = null;
    }
  }
  state.steps[label] = { hash: sent.hash, retval };
  saveState(state);
  console.log(`${label}: ${sent.hash} retval=${JSON.stringify(retval)}`);
  return state.steps[label];
}

const addr = (role) => StellarSdk.nativeToScVal(keys[role].publicKey, { type: "address" });
const addrVal = (a) => StellarSdk.nativeToScVal(a, { type: "address" });
const i128 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "i128" });
const u64 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "u64" });
const u32 = (n) => StellarSdk.nativeToScVal(n, { type: "u32" });

async function main() {
  for (const role of ROLES) await friendbot(role);

  const asset = new StellarSdk.Asset("MANAUSD", keys.issuer.publicKey);

  // 1. Issuer flags FIRST: revocable + clawback, before any trustline.
  await submitClassic("issuer", (b) =>
    b.addOperation(
      StellarSdk.Operation.setOptions({
        setFlags: StellarSdk.AuthRevocableFlag | StellarSdk.AuthClawbackEnabledFlag,
      })
    ), "issuer_set_flags");

  // 2. Trustlines after flags.
  for (const role of ["sender", "recipient"]) {
    await submitClassic(role, (b) =>
      b.addOperation(StellarSdk.Operation.changeTrust({ asset })), `trustline_${role}`);
  }

  // 3. Issue test money to sender. MANAUSD is test money only.
  await submitClassic("issuer", (b) =>
    b.addOperation(
      StellarSdk.Operation.payment({
        destination: keys.sender.publicKey,
        asset,
        amount: "10000",
      })
    ), "issue_manausd_to_sender");

  // 4. Deploy SAC for MANAUSD.
  if (!state.sac) {
    const account = await rpc.getAccount(keys.deployer.publicKey);
    const tx = new StellarSdk.TransactionBuilder(account, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: PASSPHRASE,
    })
      .addOperation(StellarSdk.Operation.createStellarAssetContract({ asset }))
      .setTimeout(120)
      .build();
    const sim = await rpc.simulateTransaction(tx);
    if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(`sac sim: ${sim.error}`);
    const assembled = StellarSdk.rpc.assembleTransaction(tx, sim).build();
    assembled.sign(kp.deployer);
    const sent = await rpc.sendTransaction(assembled);
    let got = await rpc.getTransaction(sent.hash);
    while (got.status === "NOT_FOUND") {
      await new Promise((r) => setTimeout(r, 2000));
      got = await rpc.getTransaction(sent.hash);
    }
    if (got.status !== "SUCCESS") throw new Error("sac deploy failed");
    state.sac = asset.contractId(PASSPHRASE);
    state.steps.deploy_sac = sent.hash;
    saveState(state);
    console.log(`deploy_sac: ${sent.hash} sac=${state.sac}`);
  } else {
    console.log(`skip deploy_sac: ${state.sac}`);
  }

  // 5. Upload wasms and deploy arbiter + factory (escrow via factory).
  const wasmDir = path.join(root, "target/wasm32v1-none/release");
  async function uploadWasm(name) {
    const label = `upload_${name}`;
    if (state.steps[label]) return state.steps[label].hashHex;
    const wasm = fs.readFileSync(path.join(wasmDir, `mana_${name}.wasm`));
    const account = await rpc.getAccount(keys.deployer.publicKey);
    const tx = new StellarSdk.TransactionBuilder(account, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: PASSPHRASE,
    })
      .addOperation(StellarSdk.Operation.uploadContractWasm({ wasm }))
      .setTimeout(120)
      .build();
    const sim = await rpc.simulateTransaction(tx);
    if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(`${label} sim: ${sim.error}`);
    const assembled = StellarSdk.rpc.assembleTransaction(tx, sim).build();
    assembled.sign(kp.deployer);
    const sent = await rpc.sendTransaction(assembled);
    let got = await rpc.getTransaction(sent.hash);
    while (got.status === "NOT_FOUND") {
      await new Promise((r) => setTimeout(r, 2000));
      got = await rpc.getTransaction(sent.hash);
    }
    if (got.status !== "SUCCESS") throw new Error(`${label} failed`);
    const hashHex = Buffer.from(StellarSdk.scValToNative(got.returnValue)).toString("hex");
    state.steps[label] = { hash: sent.hash, hashHex };
    saveState(state);
    console.log(`${label}: tx=${sent.hash} wasmHash=${hashHex}`);
    return hashHex;
  }

  async function deployContract(name, wasmHashHex, constructorArgs) {
    const label = `deploy_${name}`;
    if (state[label]) {
      console.log(`skip ${label}: ${state[label]}`);
      return state[label];
    }
    const account = await rpc.getAccount(keys.deployer.publicKey);
    const tx = new StellarSdk.TransactionBuilder(account, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: PASSPHRASE,
    })
      .addOperation(
        StellarSdk.Operation.createCustomContract({
          address: StellarSdk.Address.fromString(keys.deployer.publicKey),
          wasmHash: Buffer.from(wasmHashHex, "hex"),
          salt: crypto.randomBytes(32),
          constructorArgs,
        })
      )
      .setTimeout(120)
      .build();
    const sim = await rpc.simulateTransaction(tx);
    if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(`${label} sim: ${sim.error}`);
    const assembled = StellarSdk.rpc.assembleTransaction(tx, sim).build();
    assembled.sign(kp.deployer);
    const sent = await rpc.sendTransaction(assembled);
    let got = await rpc.getTransaction(sent.hash);
    while (got.status === "NOT_FOUND") {
      await new Promise((r) => setTimeout(r, 2000));
      got = await rpc.getTransaction(sent.hash);
    }
    if (got.status !== "SUCCESS") throw new Error(`${label} failed`);
    const contractId = StellarSdk.scValToNative(got.returnValue);
    state[label] = contractId;
    state.steps[label] = sent.hash;
    saveState(state);
    console.log(`${label}: tx=${sent.hash} id=${contractId}`);
    return contractId;
  }

  const escrowWasmHash = await uploadWasm("escrow");
  const arbiterWasmHash = await uploadWasm("arbiter");
  const factoryWasmHash = await uploadWasm("factory");

  const arbiterId = await deployContract("arbiter", arbiterWasmHash, [
    addr("referee1"),
    addr("referee2"),
    addr("referee3"),
  ]);
  const factoryId = await deployContract("factory", factoryWasmHash, [
    StellarSdk.xdr.ScVal.scvBytes(Buffer.from(escrowWasmHash, "hex")),
  ]);

  // 6. Create escrow through factory: 100 MANAUSD, cure window 3600s,
  // deadline 7 days, refund rule 0 (sender).
  if (!state.escrow) {
    const deadline = Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
    state.deadline = deadline;
    const salt = crypto.randomBytes(32);
    const created = await invoke("sender", factoryId, "create_escrow", [
      addr("sender"),
      addr("recipient"),
      addrVal(arbiterId),
      addrVal(state.sac),
      i128(100_0000000),
      u64(3600),
      u64(deadline),
      u32(0),
      u64(3600),
      u32(2),
      StellarSdk.xdr.ScVal.scvBytes(salt),
    ], "create_escrow");
    state.escrow = created.retval;
    saveState(state);
    console.log(`escrow id: ${state.escrow}`);
  }
  const escrowId = state.escrow;

  // 7. Recipient accepts, sender deposits.
  await invoke("recipient", escrowId, "accept", [], "accept");
  await invoke("sender", escrowId, "deposit", [], "deposit");

  // 8. Issuer claws back 30 MANAUSD from the escrow contract through SAC.
  await invoke("issuer", state.sac, "clawback", [addrVal(escrowId), i128(30_0000000)], "clawback_30");

  // 9. Release attempt refuses with exact shortfall, enters cure.
  await invoke("sender", escrowId, "release", [addr("sender")], "release_refused_shortfall");

  // 10. Sender cures by topping up 30, then release succeeds.
  await invoke("sender", escrowId, "top_up", [i128(30_0000000)], "cure_top_up_30");
  await invoke("sender", escrowId, "release", [addr("sender")], "release_after_cure");

  // 11. Views for the record (simulation only, no tx).
  for (const method of ["get_state", "get_balance", "get_shortfall"]) {
    const account = await rpc.getAccount(keys.deployer.publicKey);
    const contract = new StellarSdk.Contract(escrowId);
    const tx = new StellarSdk.TransactionBuilder(account, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: PASSPHRASE,
    })
      .addOperation(contract.call(method))
      .setTimeout(60)
      .build();
    const sim = await rpc.simulateTransaction(tx);
    const val = sim.result ? StellarSdk.scValToNative(sim.result.retval) : null;
    console.log(`view ${method}: ${typeof val === "bigint" ? val.toString() : JSON.stringify(val)}`);
    state[`final_${method}`] = typeof val === "bigint" ? val.toString() : val;
  }
  const recipientAccount = await horizon.loadAccount(keys.recipient.publicKey);
  const bal = recipientAccount.balances.find(
    (b) => b.asset_code === "MANAUSD" && b.asset_issuer === keys.issuer.publicKey
  );
  state.recipient_manausd_balance = bal ? bal.balance : "0";
  console.log(`recipient MANAUSD balance: ${state.recipient_manausd_balance}`);
  saveState(state);
  console.log("DONE");
}

main().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});

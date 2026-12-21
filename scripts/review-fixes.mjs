// Mana review fixes live proof. Deploy factory v6, arbiter v2,
// receptionist v2, then prove dispute detects clawback cure and frozen
// recipient split pays sender with pending recipient claim later.
// Keys only in ../.keys. Never prints a secret. Resumable through
// testnet-state.json reviewFixes.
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
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const FORWARDER = "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ";
const ISSUER = keys.issuer.publicKey;
const addr = (a) => StellarSdk.nativeToScVal(a, { type: "address" });
const i128 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "i128" });
const u64 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "u64" });
const u32 = (n) => StellarSdk.nativeToScVal(n, { type: "u32" });
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kp = Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, StellarSdk.Keypair.fromSecret(v.secretKey)]));

async function sendTx(signer, op) {
  const account = await rpc.getAccount(signer.publicKey());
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
      auth[i] = await StellarSdk.authorizeEntry(auth[i], signer, validUntil, PASSPHRASE);
    }
  }
  assembled.sign(signer);
  const sent = await rpc.sendTransaction(assembled);
  if (sent.status === "ERROR") throw new Error("send failed");
  let got = await rpc.getTransaction(sent.hash);
  while (got.status === "NOT_FOUND") { await sleep(2000); got = await rpc.getTransaction(sent.hash); }
  if (got.status !== "SUCCESS") throw new Error("tx failed " + got.status);
  return { hash: sent.hash, value: got.returnValue ? StellarSdk.scValToNative(got.returnValue) : null };
}
const invoke = (signer, contract, method, args = []) =>
  sendTx(signer, new StellarSdk.Contract(contract).call(method, ...args));
async function read(contract, method, args = []) {
  const account = await rpc.getAccount(kp.deployer.publicKey());
  const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new StellarSdk.Contract(contract).call(method, ...args)).setTimeout(60).build();
  const sim = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return StellarSdk.scValToNative(sim.result.retval);
}
function contractAddress(deployerPub, salt) {
  const preimage = StellarSdk.xdr.HashIdPreimage.envelopeTypeContractId(
    new StellarSdk.xdr.HashIdPreimageContractId({
      networkId: crypto.createHash("sha256").update(PASSPHRASE).digest(),
      contractIdPreimage: StellarSdk.xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new StellarSdk.xdr.ContractIdPreimageFromAddress({
          address: StellarSdk.Address.fromString(deployerPub).toScAddress(),
          salt,
        }),
      ),
    }),
  );
  const id = crypto.createHash("sha256").update(preimage.toXDR()).digest();
  return StellarSdk.StrKey.encodeContract(id);
}
async function balance(address, code = "MANAUSD", issuer = ISSUER) {
  const acct = await horizon.loadAccount(address);
  return acct.balances.find((b) => b.asset_code === code && b.asset_issuer === issuer)?.balance || "0";
}

state.reviewFixes = state.reviewFixes || {};
const w = state.reviewFixes;
w.uploads = w.uploads || {};
async function upload(name) {
  if (w.uploads[name]) return w.uploads[name];
  const wasm = fs.readFileSync(path.join(root, "target/wasm32v1-none/release", `mana_${name}.wasm`));
  const out = await sendTx(kp.deployer, StellarSdk.Operation.uploadContractWasm({ wasm }));
  w.uploads[name] = { hash: out.hash, wasmHash: Buffer.from(out.value).toString("hex") };
  save();
  console.log(`upload ${name} ${out.hash} wasm ${w.uploads[name].wasmHash}`);
  return w.uploads[name];
}
async function deploy(name, wasmHash, constructorArgs, salt = crypto.randomBytes(32)) {
  if (w[name]) return w[name];
  const out = await sendTx(kp.deployer, StellarSdk.Operation.createCustomContract({
    address: StellarSdk.Address.fromString(kp.deployer.publicKey()),
    wasmHash: Buffer.from(wasmHash, "hex"),
    salt,
    constructorArgs,
  }));
  w[name] = out.value;
  w[name + "DeployHash"] = out.hash;
  save();
  console.log(`deploy ${name} ${out.value} ${out.hash}`);
  return out.value;
}

const escrowWasm = await upload("escrow");
const arbiterWasm = await upload("arbiter");
const factoryWasm = await upload("factory");
const receptionistWasm = await upload("receptionist");
const arbiter = await deploy("arbiter", arbiterWasm.wasmHash, [addr(keys.referee1.publicKey), addr(keys.referee2.publicKey), addr(keys.referee3.publicKey)]);
const factory = await deploy("factory", factoryWasm.wasmHash, [StellarSdk.xdr.ScVal.scvBytes(Buffer.from(escrowWasm.wasmHash, "hex"))]);
if (!w.receptionistSalt) { w.receptionistSalt = crypto.randomBytes(32).toString("hex"); save(); }
const receptionistSalt = Buffer.from(w.receptionistSalt, "hex");
const receptionistId = contractAddress(kp.deployer.publicKey(), receptionistSalt);
const receptionist = await deploy("receptionist", receptionistWasm.wasmHash, [
  addr(FORWARDER), addr(USDC_SAC),
  StellarSdk.nativeToScVal(receptionistId, { type: "string" }),
  addr(kp.deployer.publicKey()),
], receptionistSalt);
if (receptionist !== receptionistId) throw new Error("receptionist id mismatch");

async function createDeal() {
  const out = await invoke(kp.sender, factory, "create_escrow", [
    addr(keys.sender.publicKey), addr(keys.recipient.publicKey), addr(arbiter), addr(SAC),
    i128(100_0000000), u64(3600), u64(Math.floor(Date.now() / 1000) + 7 * 86400),
    u32(1), u64(3600), u32(2), StellarSdk.xdr.ScVal.scvBytes(crypto.randomBytes(32)),
  ]);
  return { escrow: out.value, hash: out.hash };
}

if (!w.proof) {
  const senderBefore = await balance(keys.sender.publicKey);
  const recipientBefore = await balance(keys.recipient.publicKey);
  const deal = await createDeal();
  const accept = await invoke(kp.recipient, deal.escrow, "accept");
  const deposit = await invoke(kp.sender, deal.escrow, "deposit");
  const clawback = await invoke(kp.issuer, SAC, "clawback", [addr(deal.escrow), i128(30_0000000)]);
  const disputeCure = await invoke(kp.recipient, deal.escrow, "dispute", [addr(keys.recipient.publicKey)]);
  if (Number(disputeCure.value) !== 1) throw new Error("dispute did not open cure");
  const cureState = Number(await read(deal.escrow, "get_state"));
  const cure = await invoke(kp.sender, deal.escrow, "top_up", [i128(30_0000000)]);
  const dispute = await invoke(kp.sender, deal.escrow, "dispute", [addr(keys.sender.publicKey)]);
  if (Number(dispute.value) !== 0) throw new Error("dispute did not open");
  await invoke(kp.issuer, SAC, "set_authorized", [addr(keys.recipient.publicKey), StellarSdk.nativeToScVal(false, { type: "bool" })]);
  let vote1, vote2, pendingRecipient, sweepWhilePending, claimWhileFrozen;
  try {
    vote1 = await invoke(kp.referee1, arbiter, "vote", [addr(deal.escrow), addr(keys.referee1.publicKey), u32(6000)]);
    vote2 = await invoke(kp.referee2, arbiter, "vote", [addr(deal.escrow), addr(keys.referee2.publicKey), u32(6000)]);
    pendingRecipient = String(await read(deal.escrow, "get_pending_recipient"));
    const sweep = await invoke(kp.deployer, deal.escrow, "sweep");
    sweepWhilePending = String(sweep.value);
    const claimFrozen = await invoke(kp.deployer, deal.escrow, "claim_pending");
    claimWhileFrozen = String(claimFrozen.value);
  } finally {
    await invoke(kp.issuer, SAC, "set_authorized", [addr(keys.recipient.publicKey), StellarSdk.nativeToScVal(true, { type: "bool" })]);
  }
  const claim = await invoke(kp.deployer, deal.escrow, "claim_pending");
  const factoryCount = Number(await read(factory, "get_escrow_count"));
  const factoryPage = await read(factory, "get_escrows_page", [u32(0), u32(100)]);
  w.proof = {
    escrow: deal.escrow, createHash: deal.hash, acceptHash: accept.hash,
    depositHash: deposit.hash, clawbackHash: clawback.hash,
    disputeCureHash: disputeCure.hash, disputeCureCode: Number(disputeCure.value),
    cureState, cureHash: cure.hash, disputeHash: dispute.hash,
    vote1Hash: vote1.hash, vote2Hash: vote2.hash,
    pendingRecipient, sweepWhilePending, claimWhileFrozen,
    claimPendingHash: claim.hash, claimPendingPaid: String(claim.value),
    finalState: Number(await read(deal.escrow, "get_state")),
    finalBalance: String(await read(deal.escrow, "get_balance")),
    pendingAfterClaim: String(await read(deal.escrow, "get_pending_recipient")),
    senderBefore, recipientBefore,
    senderAfter: await balance(keys.sender.publicKey),
    recipientAfter: await balance(keys.recipient.publicKey),
    factoryCount, factoryPage,
  };
  save();
  console.log("review fixes proof", JSON.stringify(w.proof, null, 2));
} else {
  console.log("review fixes proof already recorded", w.proof.escrow);
}

// Receptionist direct-send sweep proof with 1 test USDC if sender holds it.
if (!w.receptionistSweep) {
  const usdcIssuer = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
  const senderUsdc = Number(await balance(keys.sender.publicKey, "USDC", usdcIssuer));
  if (senderUsdc >= 1) {
    const send = await invoke(kp.sender, USDC_SAC, "transfer", [addr(keys.sender.publicKey), addr(receptionist), i128(10_000000)]);
    const sweep = await invoke(kp.deployer, receptionist, "sweep", [addr(USDC_SAC)]);
    w.receptionistSweep = { sendHash: send.hash, sweepHash: sweep.hash, swept: String(sweep.value), owner: String(await read(receptionist, "get_owner")) };
  } else {
    w.receptionistSweep = { skipped: "sender holds under 1 test USDC", senderUsdc: String(senderUsdc) };
  }
  save();
  console.log("receptionist sweep", JSON.stringify(w.receptionistSweep));
}

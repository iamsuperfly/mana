// Mana CCTP funding run: Base Sepolia burn -> Stellar testnet escrow.
// Resumable through testnet-state.json under `cctp`. Secrets only in
// ../.keys/ mode 600, never printed.
import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http, parseAbi } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { baseSepolia } from "viem/chains";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const keysDir = path.join(root, ".keys");
const stateFile = path.join(root, "testnet-state.json");
const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const PASSPHRASE = StellarSdk.Networks.TESTNET;
const rpc = new StellarSdk.rpc.Server(RPC_URL);
const horizon = new StellarSdk.Horizon.Server(HORIZON_URL);

// Verified from Circle docs 21 Dec 2026:
// https://developers.circle.com/cctp/references/stellar-contracts
// https://developers.circle.com/cctp/references/stellar
const CCTP = {
  forwarder: "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
  tokenMessengerMinter: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
  messageTransmitter: "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  stellarDomain: 27,
  baseDomain: 6,
  baseTokenMessengerV2: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
  baseUsdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
  iris: "https://iris-api-sandbox.circle.com",
};
const AMOUNT6 = 10_000000n; // 10 USDC burned on Base
const AMOUNT7 = 10_0000000n; // 10 USDC on Stellar

const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
state.cctp = state.cctp || { steps: {} };
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
const keys = JSON.parse(fs.readFileSync(path.join(keysDir, "keys.json"), "utf8"));
const kp = {};
for (const r of Object.keys(keys)) kp[r] = StellarSdk.Keypair.fromSecret(keys[r].secretKey);

// EVM keypair, stored like the Stellar keys.
function loadOrCreateEvm() {
  const f = path.join(keysDir, "evm.json");
  const b = path.join(keysDir, "evm.backup.json");
  let rec;
  if (fs.existsSync(f)) {
    rec = JSON.parse(fs.readFileSync(f, "utf8"));
  } else {
    const pk = generatePrivateKey();
    rec = { address: privateKeyToAccount(pk).address, privateKey: pk };
    const body = JSON.stringify(rec, null, 2);
    fs.writeFileSync(f, body, { mode: 0o600 });
    fs.writeFileSync(b, body, { mode: 0o600 });
    console.log("evm key: generated, stored mode 600 with backup");
  }
  for (const x of [f, b]) if (fs.existsSync(x)) fs.chmodSync(x, 0o600);
  const acct = privateKeyToAccount(rec.privateKey);
  if (acct.address !== rec.address) throw new Error("evm key mismatch");
  console.log(`evm key: verified, address ${rec.address}`);
  return acct;
}
const evm = loadOrCreateEvm();
if (state.cctp.evmAddress && state.cctp.evmAddress.toLowerCase() !== evm.address.toLowerCase()) {
  console.error(
    "testnet-state.json belongs to a different EVM key (our recorded proof run). " +
      "For a fresh run, move testnet-state.json aside and run scripts/testnet.mjs first, then run this again. " +
      "Nothing was changed."
  );
  process.exit(1);
}
state.cctp.evmAddress = evm.address;
save();

const pub = createPublicClient({ chain: baseSepolia, transport: http("https://sepolia.base.org") });
const wallet = createWalletClient({ account: evm, chain: baseSepolia, transport: http("https://sepolia.base.org") });
const erc20 = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function allowance(address,address) view returns (uint256)",
]);
const messenger = parseAbi([
  "function depositForBurnWithHook(uint256 amount,uint32 destinationDomain,bytes32 mintRecipient,address burnToken,bytes32 destinationCaller,uint256 maxFee,uint32 minFinalityThreshold,bytes hookData)",
]);

async function invoke(role, contractId, method, args, label) {
  if (state.cctp.steps[label]) {
    console.log(`skip ${label}`);
    return state.cctp.steps[label];
  }
  const account = await rpc.getAccount(keys[role].publicKey);
  const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new StellarSdk.Contract(contractId).call(method, ...args))
    .setTimeout(120).build();
  const sim = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(`${label} sim: ${sim.error}`);
  const assembled = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  const op = assembled.operations[0];
  if (op.auth?.length) {
    const validUntil = (await rpc.getLatestLedger()).sequence + 100;
    for (let i = 0; i < op.auth.length; i++) {
      const entry = op.auth[i];
      const cred = typeof entry.credentials === "function" ? entry.credentials() : entry.credentials;
      const credName = cred?.switch ? cred.switch().name : cred?.type;
      if (credName === "sorobanCredentialsSourceAccount" || cred === "source_account") continue;
      const rawAddr = cred?.address?.address ?? cred?.address;
      const addr = typeof rawAddr === "string" ? rawAddr : StellarSdk.Address.fromScAddress(typeof rawAddr === "function" ? rawAddr() : rawAddr).toString();
      const signer = Object.keys(keys).find((r) => keys[r].publicKey === addr);
      if (!signer) throw new Error(`${label}: no signer ${addr}`);
      op.auth[i] = await StellarSdk.authorizeEntry(op.auth[i], kp[signer], validUntil, PASSPHRASE);
    }
  }
  assembled.sign(kp[role]);
  const sent = await rpc.sendTransaction(assembled);
  if (sent.status === "ERROR") throw new Error(`${label} send: ${JSON.stringify(sent)}`);
  let got = await rpc.getTransaction(sent.hash);
  while (got.status === "NOT_FOUND") { await new Promise((r) => setTimeout(r, 2000)); got = await rpc.getTransaction(sent.hash); }
  if (got.status !== "SUCCESS") throw new Error(`${label} failed ${got.status}`);
  let retval = null;
  if (got.returnValue) {
    try { retval = JSON.parse(JSON.stringify(StellarSdk.scValToNative(got.returnValue), (_, v) => typeof v === "bigint" ? v.toString() : v)); } catch {}
  }
  state.cctp.steps[label] = { hash: sent.hash, retval };
  save();
  console.log(`${label}: ${sent.hash} retval=${JSON.stringify(retval)}`);
  return state.cctp.steps[label];
}

async function uploadWasm(name) {
  const label = `upload_${name}`;
  if (state.cctp.steps[label]) return state.cctp.steps[label].hashHex;
  const wasm = fs.readFileSync(path.join(root, `target/wasm32v1-none/release/mana_${name}.wasm`));
  const account = await rpc.getAccount(keys.deployer.publicKey);
  const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(StellarSdk.Operation.uploadContractWasm({ wasm })).setTimeout(120).build();
  const sim = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(`${label} sim ${sim.error}`);
  const assembled = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  assembled.sign(kp.deployer);
  const sent = await rpc.sendTransaction(assembled);
  let got = await rpc.getTransaction(sent.hash);
  while (got.status === "NOT_FOUND") { await new Promise((r) => setTimeout(r, 2000)); got = await rpc.getTransaction(sent.hash); }
  if (got.status !== "SUCCESS") throw new Error(`${label} failed`);
  const hashHex = Buffer.from(StellarSdk.scValToNative(got.returnValue)).toString("hex");
  state.cctp.steps[label] = { hash: sent.hash, hashHex };
  save();
  console.log(`${label}: ${sent.hash} wasm=${hashHex}`);
  return hashHex;
}

function contractAddress(deployerPub, salt) {
  const preimage = StellarSdk.xdr.HashIdPreimage.envelopeTypeContractId(
    new StellarSdk.xdr.HashIdPreimageContractId({
      networkId: crypto.createHash("sha256").update(PASSPHRASE).digest(),
      contractIdPreimage: StellarSdk.xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new StellarSdk.xdr.ContractIdPreimageFromAddress({
          address: StellarSdk.Address.fromString(deployerPub).toScAddress(),
          salt,
        })
      ),
    })
  );
  const id = crypto.createHash("sha256").update(preimage.toXDR()).digest();
  return StellarSdk.StrKey.encodeContract(id);
}

async function deploy(name, wasmHashHex, args, saltHex) {
  if (state.cctp[name]) { console.log(`skip deploy ${name}: ${state.cctp[name]}`); return state.cctp[name]; }
  const salt = saltHex ? Buffer.from(saltHex, "hex") : crypto.randomBytes(32);
  const expected = contractAddress(keys.deployer.publicKey, salt);
  const account = await rpc.getAccount(keys.deployer.publicKey);
  const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(StellarSdk.Operation.createCustomContract({
      address: StellarSdk.Address.fromString(keys.deployer.publicKey),
      wasmHash: Buffer.from(wasmHashHex, "hex"), salt, constructorArgs: args,
    })).setTimeout(120).build();
  const sim = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(`deploy ${name} sim ${sim.error}`);
  const assembled = StellarSdk.rpc.assembleTransaction(tx, sim).build();
  assembled.sign(kp.deployer);
  const sent = await rpc.sendTransaction(assembled);
  let got = await rpc.getTransaction(sent.hash);
  while (got.status === "NOT_FOUND") { await new Promise((r) => setTimeout(r, 2000)); got = await rpc.getTransaction(sent.hash); }
  if (got.status !== "SUCCESS") throw new Error(`deploy ${name} failed`);
  const id = StellarSdk.scValToNative(got.returnValue);
  if (id !== expected) throw new Error(`deploy ${name}: id ${id} != expected ${expected}`);
  state.cctp[name] = id;
  state.cctp.steps[`deploy_${name}`] = sent.hash;
  save();
  console.log(`deploy_${name}: ${sent.hash} id=${id}`);
  return id;
}

const addrVal = (a) => StellarSdk.nativeToScVal(a, { type: "address" });
const i128 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "i128" });
const u64 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "u64" });
const u32 = (n) => StellarSdk.nativeToScVal(n, { type: "u32" });

async function main() {
  // Sanity: USDC SAC matches issuer asset.
  const usdcAsset = new StellarSdk.Asset("USDC", CCTP.usdcIssuer);
  if (usdcAsset.contractId(PASSPHRASE) !== CCTP.usdcSac) throw new Error("USDC SAC mismatch");

  const escrowWasm = await uploadWasm("escrow");
  const receptionistWasm = await uploadWasm("receptionist");
  await uploadWasm("factory").catch(() => null);
  const factoryWasm = state.cctp.steps.upload_factory?.hashHex
    || state.steps.upload_factory.hashHex;

  // Receptionist: salt fixed first so its strkey is known for constructor.
  if (!state.cctp.receptionistSalt) { state.cctp.receptionistSalt = crypto.randomBytes(32).toString("hex"); save(); }
  const receptionistId = contractAddress(keys.deployer.publicKey, Buffer.from(state.cctp.receptionistSalt, "hex"));
  await deploy("receptionist", receptionistWasm, [
    addrVal(CCTP.forwarder), addrVal(CCTP.usdcSac),
    StellarSdk.nativeToScVal(receptionistId, { type: "string" }),
    addrVal(keys.deployer.publicKey),
  ], state.cctp.receptionistSalt);

  const factoryId = await deploy("factory", factoryWasm, [
    StellarSdk.xdr.ScVal.scvBytes(Buffer.from(escrowWasm, "hex")),
  ]);

  // Recipient USDC trustline so release can pay.
  if (!state.cctp.steps.trustline_recipient_usdc) {
    const account = await horizon.loadAccount(keys.recipient.publicKey);
    const has = account.balances.some((b) => b.asset_code === "USDC" && b.asset_issuer === CCTP.usdcIssuer);
    if (!has) {
      const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
        .addOperation(StellarSdk.Operation.changeTrust({ asset: usdcAsset })).setTimeout(120).build();
      tx.sign(kp.recipient);
      const res = await horizon.submitTransaction(tx);
      state.cctp.steps.trustline_recipient_usdc = res.hash; save();
      console.log(`trustline_recipient_usdc: ${res.hash}`);
    } else {
      state.cctp.steps.trustline_recipient_usdc = "already existed"; save();
    }
  }

  // Escrow: 10 USDC, sender and recipient are existing Stellar keys,
  // arbiter is the existing panel.
  if (!state.cctp.escrow) {
    const deadline = Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
    const created = await invoke("sender", factoryId, "create_escrow", [
      addrVal(keys.sender.publicKey), addrVal(keys.recipient.publicKey),
      addrVal("CBXQ7VVCDRGF4RZUAR46Y3JYPJBNEA4IDJ36534OT2ZIK2DODW3ZSE6G"), addrVal(CCTP.usdcSac), i128(AMOUNT7),
      u64(3600), u64(deadline), u32(0), u64(3600), u32(2),
      StellarSdk.xdr.ScVal.scvBytes(crypto.randomBytes(32)),
    ], "create_escrow");
    state.cctp.escrow = created.retval; save();
    console.log(`cctp escrow: ${state.cctp.escrow}`);
  }
  await invoke("recipient", state.cctp.escrow, "accept", [], "accept");

  // Base Sepolia balances.
  const ethBal = await pub.getBalance({ address: evm.address });
  const usdcBal = await pub.readContract({ address: CCTP.baseUsdc, abi: erc20, functionName: "balanceOf", args: [evm.address] });
  console.log(`base sepolia: eth=${ethBal} wei usdc=${usdcBal} (6dec) address=${evm.address}`);
  state.cctp.baseEthWei = ethBal.toString();
  state.cctp.baseUsdc6 = usdcBal.toString();
  save();
  if (ethBal === 0n || usdcBal < AMOUNT6) {
    console.log("BLOCKED_FAUCET: need Base Sepolia ETH for gas and at least 10 test USDC at the address above.");
    console.log("Official routes: Circle faucet https://faucet.circle.com (USDC, Base Sepolia, reCAPTCHA) and a Base Sepolia ETH faucet (CDP or Alchemy, account or captcha).");
    return;
  }

  // Approve + burn with hook.
  if (!state.cctp.steps.base_approve) {
    const hash = await wallet.writeContract({ address: CCTP.baseUsdc, abi: erc20, functionName: "approve", args: [CCTP.baseTokenMessengerV2, AMOUNT6] });
    await pub.waitForTransactionReceipt({ hash });
    state.cctp.steps.base_approve = hash; save();
    console.log(`base_approve: ${hash}`);
  }
  if (!state.cctp.steps.base_burn) {
    const forwarderBytes = StellarSdk.StrKey.decodeContract(CCTP.forwarder);
    const mintRecipient = `0x${Buffer.from(forwarderBytes).toString("hex")}`;
    const hook = Buffer.concat([
      Buffer.alloc(24), Buffer.from([0, 0, 0, 0]),
      (() => { const b = Buffer.alloc(4); b.writeUInt32BE(state.cctp.receptionist.length); return b; })(),
      Buffer.from(state.cctp.receptionist, "utf8"),
      Buffer.from("MANA", "utf8"),
      Buffer.from(state.cctp.escrow, "utf8"),
    ]);
    const hash = await wallet.writeContract({
      address: CCTP.baseTokenMessengerV2, abi: messenger, functionName: "depositForBurnWithHook",
      args: [AMOUNT6, CCTP.stellarDomain, mintRecipient, CCTP.baseUsdc, mintRecipient, 0n, 2000, `0x${hook.toString("hex")}`],
    });
    const receipt = await pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("burn reverted");
    state.cctp.steps.base_burn = hash; save();
    console.log(`base_burn: ${hash}`);
  }

  // Attestation from iris sandbox.
  if (!state.cctp.message) {
    const url = `${CCTP.iris}/v2/messages/${CCTP.baseDomain}?transactionHash=${state.cctp.steps.base_burn}`;
    for (let i = 0; i < 180; i++) {
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const m = data.messages?.[0];
        if (m?.status === "complete" && m.message && m.attestation && m.attestation !== "PENDING") {
          state.cctp.message = m.message;
          state.cctp.attestation = m.attestation;
          save();
          console.log("attestation: complete");
          break;
        }
        console.log(`attestation: ${m?.status || "waiting"}`);
      } else {
        console.log(`attestation: http ${res.status}`);
      }
      await new Promise((r) => setTimeout(r, 10000));
    }
    if (!state.cctp.message) throw new Error("attestation not complete after polling");
  }

  // Receive through receptionist, then release.
  const msgBytes = Buffer.from(state.cctp.message.replace(/^0x/, ""), "hex");
  const attBytes = Buffer.from(state.cctp.attestation.replace(/^0x/, ""), "hex");
  await invoke("deployer", state.cctp.receptionist, "receive", [
    StellarSdk.xdr.ScVal.scvBytes(msgBytes),
    StellarSdk.xdr.ScVal.scvBytes(attBytes),
  ], "cctp_receive");
  await invoke("sender", state.cctp.escrow, "release", [addrVal(keys.sender.publicKey)], "release");

  for (const method of ["get_state", "get_balance", "get_shortfall"]) {
    const account = await rpc.getAccount(keys.deployer.publicKey);
    const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
      .addOperation(new StellarSdk.Contract(state.cctp.escrow).call(method)).setTimeout(60).build();
    const sim = await rpc.simulateTransaction(tx);
    const val = sim.result ? StellarSdk.scValToNative(sim.result.retval) : null;
    console.log(`view ${method}: ${typeof val === "bigint" ? val.toString() : JSON.stringify(val)}`);
    state.cctp[`final_${method}`] = typeof val === "bigint" ? val.toString() : val;
  }
  const recip = await horizon.loadAccount(keys.recipient.publicKey);
  const bal = recip.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === CCTP.usdcIssuer);
  state.cctp.recipient_usdc_balance = bal ? bal.balance : "0";
  console.log(`recipient USDC balance: ${state.cctp.recipient_usdc_balance}`);
  save();
  console.log("DONE");
}

main().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });

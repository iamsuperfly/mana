// Mana SDK: plain JavaScript API for Mana escrow on Stellar.
// Amounts are smallest units (7 decimals for Stellar assets) as BigInt,
// number, or string. Use parseUnits("100") for 100 tokens.
import * as StellarSdk from "@stellar/stellar-sdk";
import crypto from "node:crypto";

export const TESTNET = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: StellarSdk.Networks.TESTNET,
  factory: "CA2WHSXUL3PJQGWXTUX62DXKUDHJNG4W3ZUI7SEDKU6VH3RKVQH5XWGI",
  arbiter: "CCJCJ5ESZ4SU6LRETMDC2YTGECNHE77UT3I4RCXVR5HBAX25EJGYVS4X",
  receptionist: "CBOGIAFA5RNQVSBGAE62GGLJEBVCFNM7EQHQNDQTD7OJ23YJPZLAWBAB",
  manaUsdSac: "CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR",
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  // Public testnet account used only to simulate read calls, so judges can
  // check state with no key loaded. It cannot sign anything here.
  readSource: "GA6YN3Y3AJSVAUNTMLZ3EEDYNFZOV7ZSUA54QRO7IDKPU6BCSTROO7BG",
};

export const RefundRule = { sender: 0, arbiter: 1, recipient: 2 };
export const TimeoutRule = { sender: 0, recipient: 1, split: 2 };
export const EscrowState = ["Proposed","Accepted","Funded","Cure","Disputed","Released","Refunded","Settled","Cancelled"];

const CONTRACT_ERRORS = {
2: "amount must be above zero", 3: "sender, recipient and referee panel must be different addresses",
  4: "cure window must be 60 seconds to 30 days", 5: "deadline must be in the future",
7: "escrow is in the wrong state for this step",
  8: "this address is not allowed to do this step", 9: "cure window has closed",
  10: "cure window is still open", 11: "split must be 0 to 10000", 12: "nothing to pay",
  13: "that is the escrow asset, use sweep instead", 14: "dispute window must be 60 seconds to 30 days",
  15: "dispute window is still open, referees still have time to vote",
  16: "dispute window has closed, use expire to settle by the agreed rule",
};
const ARBITER_ERRORS = {
  1: "referee panel needs three different referees", 2: "this address is not a referee",
  3: "split must be 0 to 10000", 4: "no dispute is open for this escrow",
  5: "dispute already decided", 6: "dispute already exists",
  7: "escrow did not open this dispute", 8: "dispute window has closed",
};
const RECEPTIONIST_ERRORS = {
  1: "CCTP message is too short", 2: "CCTP message is not for Stellar",
  3: "CCTP hook data is invalid", 4: "CCTP hook does not name the Mana receptionist",
  5: "Mana CCTP payload is invalid", 6: "no USDC arrived from CCTP",
  7: "CCTP amount does not match the mint", 8: "only the receptionist owner can sweep",
};
const ERROR_TABLES = { escrow: CONTRACT_ERRORS, arbiter: ARBITER_ERRORS, receptionist: RECEPTIONIST_ERRORS, factory: {} };

export class ManaError extends Error {
  constructor(message, details = {}) { super(message); this.name = "ManaError"; Object.assign(this, details); }
}

export function plainError(error, context = "escrow") {
  const text = String(error?.message || error || "");
  const match = text.match(/Error\(Contract,\s*#(\d+)\)/);
  if (match) {
    const code = Number(match[1]);
    const table = ERROR_TABLES[context] || CONTRACT_ERRORS;
    const reason = table[code] || `${context} contract refused, code ${code}`;
    return new ManaError(reason, { code, context, cause: error });
  }
  if (/simulation/i.test(text)) return new ManaError(`transaction would fail: ${text}`, { cause: error });
  return error instanceof Error ? error : new ManaError(text);
}

export function parseUnits(value, decimals = 7) {
  const [whole, frac = ""] = String(value).trim().split(".");
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(frac) || frac.length > decimals) {
    throw new ManaError(`amount "${value}" is not valid with ${decimals} decimals`);
  }
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
}

export function formatUnits(value, decimals = 7) {
  const v = BigInt(value); const base = 10n ** BigInt(decimals);
  const whole = v / base; const frac = String(v % base).padStart(decimals, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
}

// CCTP messages use 6 decimals, Stellar USDC uses 7.
export const scale6to7 = (amount6) => BigInt(amount6) * 10n;
export const scale7to6 = (amount7) => BigInt(amount7) / 10n;

// Circle hook data: 24 zero magic bytes, version 0, recipient length,
// receptionist strkey, then Mana payload "MANA" plus escrow strkey.
export function cctpHookPayload({ receptionist, escrow }) {
  if (!receptionist || !escrow) throw new ManaError("receptionist and escrow addresses are required");
  const len = Buffer.alloc(4); len.writeUInt32BE(Buffer.byteLength(receptionist));
  return Buffer.concat([
    Buffer.alloc(24), Buffer.from([0, 0, 0, 0]), len,
    Buffer.from(receptionist, "utf8"), Buffer.from("MANA", "utf8"), Buffer.from(escrow, "utf8"),
  ]);
}
export const cctpHookHex = (args) => `0x${cctpHookPayload(args).toString("hex")}`;

const addr = (a) => StellarSdk.nativeToScVal(a, { type: "address" });
const i128 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "i128" });
const u64 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: "u64" });
const u32 = (n) => StellarSdk.nativeToScVal(Number(n), { type: "u32" });
const bytes = (b) => StellarSdk.xdr.ScVal.scvBytes(Buffer.isBuffer(b) ? b : Buffer.from(b));
const clean = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));

export function releaseReason(outcome) {
  const o = clean(outcome);
  if (Number(o.code) === 0) return `released ${formatUnits(o.paid)} to recipient`;
  if (Number(o.code) === 1) return `release refused: issuer clawback shortfall is ${formatUnits(o.shortfall)} (${o.shortfall} smallest units), paid 0, cure window open`;
  if (Number(o.code) === 2) return "release refused: recipient is frozen by the issuer, paid 0";
  if (Number(o.code) === 3) return "release refused: escrow is frozen by the issuer, paid 0";
  return `release outcome code ${o.code}, paid ${o.paid}, shortfall ${o.shortfall}`;
}

export class Mana {
  constructor(options = {}) {
    this.rpcUrl = options.rpcUrl || TESTNET.rpcUrl;
    this.networkPassphrase = options.networkPassphrase || TESTNET.networkPassphrase;
    this.factory = options.factory || TESTNET.factory;
    this.arbiter = options.arbiter || TESTNET.arbiter;
    this.receptionist = options.receptionist || TESTNET.receptionist;
    this.rpc = new StellarSdk.rpc.Server(this.rpcUrl);
    this.pollTimeoutMs = options.pollTimeoutMs ?? 120000;
    this.pollIntervalMs = options.pollIntervalMs ?? 2000;
    this.signers = new Map();
    for (const [address, secret] of Object.entries(options.signers || {})) this.addSigner(secret, address);
    if (options.secret) this.addSigner(options.secret);
    this.source = options.source || [...this.signers.keys()][0] || TESTNET.readSource;
  }

  addSigner(secretOrKeypair, expectedAddress) {
    const kp = typeof secretOrKeypair === "string" ? StellarSdk.Keypair.fromSecret(secretOrKeypair) : secretOrKeypair;
    if (expectedAddress && kp.publicKey() !== expectedAddress) throw new ManaError("secret key does not match its address");
    this.signers.set(kp.publicKey(), kp);
    if (!this.source || this.source === TESTNET.readSource) this.source = kp.publicKey();
    return kp.publicKey();
  }

  signerFor(address) {
    const kp = this.signers.get(address);
    if (!kp) throw new ManaError(`no secret key loaded for signer ${address}`);
    return kp;
  }

  errorContext(contractId) {
    if (contractId === this.arbiter) return "arbiter";
    if (contractId === this.receptionist) return "receptionist";
    if (contractId === this.factory) return "factory";
    return "escrow";
  }

  async invoke(contractId, method, args = [], signerAddress = this.source) {
    try {
      if (!signerAddress) throw new ManaError("a signer address is required, load a secret key first");
      const source = this.signerFor(signerAddress);
      const account = await this.rpc.getAccount(signerAddress);
      const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: this.networkPassphrase })
        .addOperation(new StellarSdk.Contract(contractId).call(method, ...args))
        .setTimeout(120).build();
      const sim = await this.rpc.simulateTransaction(tx);
      if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new ManaError(sim.error);
      const assembled = StellarSdk.rpc.assembleTransaction(tx, sim).build();
      const op = assembled.operations[0];
      if (op.auth?.length) {
        const validUntil = (await this.rpc.getLatestLedger()).sequence + 100;
        for (let i = 0; i < op.auth.length; i++) {
          const entry = op.auth[i];
          const cred = typeof entry.credentials === "function" ? entry.credentials() : entry.credentials;
          const credName = cred?.switch ? cred.switch().name : cred?.type;
          if (credName === "sorobanCredentialsSourceAccount" || cred === "source_account") continue;
          const raw = cred?.address?.address ?? cred?.address;
          const address = typeof raw === "string" ? raw : StellarSdk.Address.fromScAddress(typeof raw === "function" ? raw() : raw).toString();
          op.auth[i] = await StellarSdk.authorizeEntry(entry, this.signerFor(address), validUntil, this.networkPassphrase);
        }
      }
      assembled.sign(source);
      const sent = await this.rpc.sendTransaction(assembled);
      if (sent.status === "ERROR") throw new ManaError(`send failed: ${JSON.stringify(sent)}`);
      let got = await this.rpc.getTransaction(sent.hash);
      const pollDeadline = Date.now() + this.pollTimeoutMs;
      while (got.status === "NOT_FOUND") {
        if (Date.now() >= pollDeadline) throw new ManaError(`transaction ${sent.hash} was not confirmed within ${Math.round(this.pollTimeoutMs / 1000)} seconds`);
        await new Promise((r) => setTimeout(r, this.pollIntervalMs));
        got = await this.rpc.getTransaction(sent.hash);
      }
      if (got.status !== "SUCCESS") throw new ManaError(`transaction failed: ${got.status}`);
      const value = got.returnValue ? clean(StellarSdk.scValToNative(got.returnValue)) : null;
      return { hash: sent.hash, value };
    } catch (e) { throw plainError(e, this.errorContext(contractId)); }
  }

  async read(contractId, method, args = [], sourceAddress = this.source) {
    try {
      if (!sourceAddress) throw new ManaError("a source address is required to read state, load a secret key or pass source");
      const account = await this.rpc.getAccount(sourceAddress);
      const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: this.networkPassphrase })
        .addOperation(new StellarSdk.Contract(contractId).call(method, ...args))
        .setTimeout(60).build();
      const sim = await this.rpc.simulateTransaction(tx);
      if (StellarSdk.rpc.Api.isSimulationError(sim)) throw new ManaError(sim.error);
      return clean(StellarSdk.scValToNative(sim.result.retval));
    } catch (e) { throw plainError(e, this.errorContext(contractId)); }
  }

  async createEscrow({ sender, recipient, arbiter = this.arbiter, token, amount, cureWindowSecs = 3600, deadline, refundRule = "sender", disputeWindowSecs = 3600, timeoutRule = "split", salt }) {
    const rule = (v, table, name) => { const n = typeof v === "string" ? table[v] : v; if (n === undefined) throw new ManaError(`${name} must be one of ${Object.keys(table).join(", ")}`); return n; };
    const out = await this.invoke(this.factory, "create_escrow", [
      addr(sender), addr(recipient), addr(arbiter), addr(token), i128(amount),
      u64(cureWindowSecs), u64(deadline || Math.floor(Date.now() / 1000) + 7 * 24 * 3600),
      u32(rule(refundRule, RefundRule, "refundRule")), u64(disputeWindowSecs),
      u32(rule(timeoutRule, TimeoutRule, "timeoutRule")), bytes(salt || crypto.randomBytes(32)),
    ], sender);
    return { ...out, escrow: out.value };
  }

  accept(escrow, recipient) { return this.invoke(escrow, "accept", [], recipient); }
  deposit(escrow, sender) { return this.invoke(escrow, "deposit", [], sender); }
  cancel(escrow, sender) { return this.invoke(escrow, "cancel", [], sender); }
  reject(escrow, recipient) { return this.invoke(escrow, "reject", [], recipient); }
  // Deals waiting for an address, found by scanning the factory escrow
  // list onchain. No link and no local record needed.
  async waitingFor(address, factory = this.factory) {
    const escrows = await this.escrows(factory);
    const out = [];
    for (let i = 0; i < escrows.length; i += 8) {
      const batch = await Promise.all(escrows.slice(i, i + 8).map(async (escrow) => {
        const [terms, state] = await Promise.all([this.terms(escrow), this.state(escrow)]);
        return terms.recipient === address && state.name === "Proposed" ? { escrow, terms, state } : null;
      }));
      out.push(...batch.filter(Boolean));
    }
    return out;
  }
  syncFunding(escrow, signer = this.source) { return this.invoke(escrow, "sync_funding", [], signer); }
  async release(escrow, caller) { const out = await this.invoke(escrow, "release", [addr(caller)], caller); return { ...out, reason: releaseReason(out.value) }; }
  async dispute(escrow, caller) {
    const out = await this.invoke(escrow, "dispute", [addr(caller)], caller);
    const code = Number(out.value || 0);
    const reason = code === 1 ? "clawback shortfall found, cure window open instead of dispute"
      : code === 2 ? "cure window had expired, agreed refund rule closed the deal"
      : "dispute open";
    return { ...out, code, reason };
  }
  vote({ arbiter = this.arbiter, escrow, referee, recipientBps }) { return this.invoke(arbiter, "vote", [addr(escrow), addr(referee), u32(recipientBps)], referee); }
  expireDispute(escrow, signer = this.source) { return this.invoke(escrow, "expire_dispute", [], signer); }
  expireCure(escrow, signer = this.source) { return this.invoke(escrow, "expire_cure", [], signer); }
  cure(escrow, sender, amount) { return this.invoke(escrow, "top_up", [i128(amount)], sender); }
  topUp(escrow, sender, amount) { return this.cure(escrow, sender, amount); }
  sweep(escrow, signer = this.source) { return this.invoke(escrow, "sweep", [], signer); }
  sweepOther(escrow, asset, signer = this.source) { return this.invoke(escrow, "sweep_other", [addr(asset)], signer); }
  claimPending(escrow, signer = this.source) { return this.invoke(escrow, "claim_pending", [], signer); }
  pendingRecipient(escrow) { return this.read(escrow, "get_pending_recipient"); }
  pendingSender(escrow) { return this.read(escrow, "get_pending_sender"); }

  async state(escrow) { const code = Number(await this.read(escrow, "get_state")); return { code, name: EscrowState[code] || `unknown ${code}` }; }
  balance(escrow) { return this.read(escrow, "get_balance"); }
  shortfall(escrow) { return this.read(escrow, "get_shortfall"); }
  surplus(escrow) { return this.read(escrow, "get_surplus"); }
  terms(escrow) { return this.read(escrow, "get_terms"); }
  cureDeadline(escrow) { return this.read(escrow, "get_cure_deadline"); }
  disputeDeadline(escrow) { return this.read(escrow, "get_dispute_deadline"); }
  async escrows(factory = this.factory) {
    try {
      const count = Number(await this.read(factory, "get_escrow_count"));
      const out = [];
      for (let start = 0; start < count; start += 100) {
        out.push(...await this.read(factory, "get_escrows_page", [u32(start), u32(100)]));
      }
      return out;
    } catch (e) {
      // Compatibility only for older factories without paged reads.
      // New factory has no unbounded get_escrows method.
      if (factory === this.factory) throw e;
      return this.read(factory, "get_escrows");
    }
  }
  referees(arbiter = this.arbiter) { return this.read(arbiter, "get_referees"); }

  cctpHook({ escrow, receptionist = this.receptionist }) { return cctpHookPayload({ receptionist, escrow }); }
  receiveCctp({ message, attestation, signer = this.source, receptionist = this.receptionist }) {
    const toBytes = (v) => Buffer.isBuffer(v) ? v : Buffer.from(String(v).replace(/^0x/, ""), "hex");
    return this.invoke(receptionist, "receive", [bytes(toBytes(message)), bytes(toBytes(attestation))], signer);
  }
}
export default Mana;

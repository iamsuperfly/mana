#!/usr/bin/env node
// Mana CLI. Keys come from MANA_SECRET, MANA_KEYS_FILE, or --keys path.
// Key files are JSON: either { "role": { "publicKey": "G...", "secretKey": "S..." } }
// or { "G...": "S..." }. Secrets are never printed.
import fs from "node:fs";
import { Mana, TESTNET, parseUnits, formatUnits } from "../src/index.mjs";

const HELP = `Mana escrow CLI (Stellar testnet)

Usage: mana <command> [options]

Commands:
  create    Create an escrow deal. Needs --sender --recipient --token --amount
  accept    Recipient accepts the deal. Needs --escrow --signer
  reject    Recipient rejects the deal before deposit. Needs --escrow --signer
  waiting   Deals waiting for an address. Needs --signer or --address
  deposit   Sender deposits locked amount. Needs --escrow --signer
  release   Release to recipient, or exact refusal reason. Needs --escrow --signer
  dispute   Open a dispute. Needs --escrow --signer
  vote      Referee vote. Needs --escrow --signer --bps (6000 means recipient gets 60 percent)
  expire    Settle silent panel by agreed rule. Needs --escrow
  cure      Top up a clawback shortfall. Needs --escrow --signer --amount
  sweep     Return surplus to sender. Needs --escrow. Add --asset for a wrong asset.
  claim-pending Pay frozen split shares that can move now. Needs --escrow
  state     Read escrow state, balance, shortfall, surplus. Needs --escrow

Options:
  --keys <path>       JSON key file (or set MANA_KEYS_FILE)
  --signer <role|G..> Who signs this step, role name from key file or address
  --amount <tokens>   Token amount like 100 or 10.5 (7 decimals)
  --cure-secs <n>     Cure window seconds for create, default 3600
  --dispute-secs <n>  Dispute window seconds for create, default 3600
  --refund <rule>     sender, arbiter, or recipient. Default sender
  --timeout <rule>    sender, recipient, or split. Default split
  --factory <C..>     Factory contract, default Mana testnet factory
  --arbiter <C..>     Referee panel contract, default Mana testnet panel
  --help              Show this help

Environment:
  MANA_SECRET     One secret key for signing
  MANA_KEYS_FILE  Path to JSON key file
  MANA_SOURCE     Address used to read state when no key is loaded
`;

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) { const k = a.slice(2); out[k] = argv[i + 1]?.startsWith("--") || argv[i + 1] === undefined ? true : argv[++i]; }
    else out._.push(a);
  }
  return out;
}

function loadMana(args) {
  const signers = {}; const roles = {};
  const keysPath = args.keys || process.env.MANA_KEYS_FILE;
  if (keysPath) {
    const data = JSON.parse(fs.readFileSync(keysPath, "utf8"));
    for (const [name, value] of Object.entries(data)) {
      if (typeof value === "string") { signers[name] = value; roles[name] = name; }
      else if (value?.secretKey) { signers[value.publicKey] = value.secretKey; roles[name] = value.publicKey; }
    }
  }
  const mana = new Mana({ signers, secret: process.env.MANA_SECRET, source: process.env.MANA_SOURCE, factory: args.factory, arbiter: args.arbiter });
  const resolve = (who) => roles[who] || who;
  return { mana, resolve };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];
  if (!command || command === "help" || args.help) { console.log(HELP); return; }
  const { mana, resolve } = loadMana(args);
  const signer = resolve(args.signer || args.sender);
  const escrow = args.escrow;
  const need = (...names) => { for (const n of names) if (!args[n]) throw new Error(`missing --${n}. Run mana --help`); };
  let out;
  switch (command) {
    case "create":
      need("sender", "recipient", "token", "amount");
      out = await mana.createEscrow({ sender: resolve(args.sender), recipient: resolve(args.recipient), token: args.token, amount: parseUnits(args.amount), cureWindowSecs: Number(args["cure-secs"] || 3600), disputeWindowSecs: Number(args["dispute-secs"] || 3600), refundRule: args.refund || "sender", timeoutRule: args.timeout || "split" });
      console.log(`escrow ${out.escrow}\nhash ${out.hash}`); return;
    case "accept": need("escrow"); out = await mana.accept(escrow, signer); break;
    case "reject": need("escrow"); out = await mana.reject(escrow, signer); break;
    case "waiting": {
      const who = resolve(args.address || args.signer);
      if (!who) throw new Error("missing --address. Run mana --help");
      const waiting = await mana.waitingFor(who);
      if (!waiting.length) console.log("no deals waiting");
      for (const w of waiting) console.log(`waiting ${w.escrow} amount ${formatUnits(w.terms.amount)} sender ${w.terms.sender}`);
      return;
    }
    case "deposit": need("escrow"); out = await mana.deposit(escrow, signer); break;
    case "release": need("escrow"); out = await mana.release(escrow, signer); console.log(out.reason); break;
    case "dispute": need("escrow"); out = await mana.dispute(escrow, signer); console.log(out.reason); break;
    case "claim-pending": need("escrow"); out = await mana.claimPending(escrow, signer || mana.source); console.log(`paid pending ${formatUnits(out.value)}`); break;
    case "vote": need("escrow", "bps"); out = await mana.vote({ escrow, referee: signer, recipientBps: Number(args.bps) }); console.log(out.value ? "decision executed" : "vote recorded, waiting for matching vote"); break;
    case "expire": need("escrow"); out = await mana.expireDispute(escrow, signer || mana.source); break;
    case "cure": need("escrow", "amount"); out = await mana.cure(escrow, signer, parseUnits(args.amount)); console.log(`remaining shortfall ${formatUnits(out.value)}`); break;
    case "sweep": need("escrow"); out = args.asset ? await mana.sweepOther(escrow, args.asset, signer || mana.source) : await mana.sweep(escrow, signer || mana.source); console.log(`swept ${formatUnits(out.value)} back to sender`); break;
    case "state": {
      need("escrow");
      const [state, balance, shortfall, surplus, pendingRecipient, pendingSender] = await Promise.all([mana.state(escrow), mana.balance(escrow), mana.shortfall(escrow), mana.surplus(escrow), mana.pendingRecipient(escrow).catch(() => "0"), mana.pendingSender(escrow).catch(() => "0")]);
      console.log(`state ${state.name} (${state.code})\nbalance ${formatUnits(balance)}\nshortfall ${formatUnits(shortfall)}\nsurplus ${formatUnits(surplus)}\npending recipient ${formatUnits(pendingRecipient)}\npending sender ${formatUnits(pendingSender)}`);
      return;
    }
    default: throw new Error(`unknown command "${command}". Run mana --help`);
  }
  console.log(`hash ${out.hash}`);
  if (out.value !== null && out.value !== undefined) console.log(`result ${JSON.stringify(out.value)}`);
}

main().catch((e) => { console.error(`mana: ${e.message}`); process.exit(1); });

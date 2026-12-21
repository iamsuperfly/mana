// Live SDK proof: create, accept, deposit, release using SDK only.
// Reads existing testnet keys from ../../.keys/keys.json, records hashes
// into ../../testnet-state.json under "sdk". Secrets never printed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Mana, TESTNET, parseUnits } from "../src/index.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..", "..");
const keys = JSON.parse(fs.readFileSync(path.join(root, ".keys", "keys.json"), "utf8"));
const stateFile = path.join(root, "testnet-state.json");
const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));

const mana = new Mana();
const sender = mana.addSigner(keys.sender.secretKey, keys.sender.publicKey);
const recipient = mana.addSigner(keys.recipient.secretKey, keys.recipient.publicKey);
mana.addSigner(keys.deployer.secretKey, keys.deployer.publicKey);

const created = await mana.createEscrow({
  sender, recipient, token: state.sac || TESTNET.manaUsdSac, amount: parseUnits("1"),
  cureWindowSecs: 3600, disputeWindowSecs: 3600, refundRule: "sender", timeoutRule: "split",
});
const accepted = await mana.accept(created.escrow, recipient);
const deposited = await mana.deposit(created.escrow, sender);
const released = await mana.release(created.escrow, sender);
const finalState = await mana.state(created.escrow);

state.sdk = {
  escrow: created.escrow,
  steps: {
    create: { hash: created.hash, retval: created.escrow },
    accept: { hash: accepted.hash },
    deposit_1: { hash: deposited.hash },
    release_1: { hash: released.hash, retval: released.value, reason: released.reason },
  },
  final_state: finalState,
  final_balance: await mana.balance(created.escrow),
  final_shortfall: await mana.shortfall(created.escrow),
  final_surplus: await mana.surplus(created.escrow),
};
fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
console.log(JSON.stringify(state.sdk, null, 2));

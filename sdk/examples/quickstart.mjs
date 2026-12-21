// Quickstart: create, accept, deposit, release on Stellar testnet.
// Set MANA_SENDER_SECRET and MANA_RECIPIENT_SECRET first. Sender needs
// MANAUSD test tokens and a trustline. Secrets are never printed.
import { Mana, TESTNET, parseUnits } from "../src/index.mjs";

const senderSecret = process.env.MANA_SENDER_SECRET;
const recipientSecret = process.env.MANA_RECIPIENT_SECRET;
if (!senderSecret || !recipientSecret) {
  console.log("Set MANA_SENDER_SECRET and MANA_RECIPIENT_SECRET, then run again.");
  process.exit(1);
}
const mana = new Mana();
const sender = mana.addSigner(senderSecret);
const recipient = mana.addSigner(recipientSecret);

const created = await mana.createEscrow({
  sender, recipient, token: TESTNET.manaUsdSac, amount: parseUnits("1"),
  cureWindowSecs: 3600, disputeWindowSecs: 3600, refundRule: "sender", timeoutRule: "split",
});
console.log("escrow", created.escrow, "hash", created.hash);
console.log("accept", (await mana.accept(created.escrow, recipient)).hash);
console.log("deposit", (await mana.deposit(created.escrow, sender)).hash);
const released = await mana.release(created.escrow, sender);
console.log(released.reason, "hash", released.hash);
console.log("state", await mana.state(created.escrow));

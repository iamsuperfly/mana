# Mana SDK and CLI

JavaScript SDK and `mana` command line tool for Mana escrow on Stellar testnet. Create a deal, accept terms, deposit, release, dispute, referee vote, cure a clawback shortfall, sweep surplus, and fund cross chain through Circle CCTP.

Testnet only. Not audited. Do not use with real funds.

## Install

From this repo:

```sh
cd sdk
npm install
npm test
```

As a package in your own project, from the repo folder:

```sh
npm install /path/to/mana/sdk
```

## Quickstart

Sender and recipient secret keys come from environment variables, never from code:

```sh
export MANA_SENDER_SECRET="S..."
export MANA_RECIPIENT_SECRET="S..."
node examples/quickstart.mjs
```

That creates a 1 MANAUSD escrow through the testnet factory, recipient accepts, sender deposits, sender releases, and prints every transaction hash. Sender needs MANAUSD test tokens and a trustline first, see the main README testnet script.

In your own code:

```js
import { Mana, TESTNET, parseUnits } from "mana-escrow-sdk";

const mana = new Mana();
const sender = mana.addSigner(process.env.MANA_SENDER_SECRET);
const recipient = mana.addSigner(process.env.MANA_RECIPIENT_SECRET);

const { escrow, hash } = await mana.createEscrow({
  sender,
  recipient,
  token: TESTNET.manaUsdSac,
  amount: parseUnits("100"),
  cureWindowSecs: 3600,
  disputeWindowSecs: 3600,
  refundRule: "sender",
  timeoutRule: "split",
});
await mana.accept(escrow, recipient);
await mana.deposit(escrow, sender);
const released = await mana.release(escrow, sender);
console.log(released.reason, released.hash);
```

Amounts are smallest units, 7 decimals. `parseUnits("100")` is 100 tokens, `formatUnits(value)` turns smallest units back into a plain number string.

## Methods

- `createEscrow({ sender, recipient, token, amount, cureWindowSecs, deadline, refundRule, disputeWindowSecs, timeoutRule, arbiter, salt })` returns escrow address and hash. Refund rule: `sender`, `arbiter`, or `recipient`. Timeout rule for a silent panel: `sender`, `recipient`, or `split`.
- `accept(escrow, recipient)` recipient accepts exact terms.
- `deposit(escrow, sender)` sender deposits locked amount.
- `release(escrow, caller)` returns hash, outcome, and plain reason. Clawback refusal states exact shortfall in tokens and smallest units, paid 0.
- `dispute(escrow, caller)` sender or recipient opens dispute.
- `vote({ escrow, referee, recipientBps })` referee vote, 6000 means recipient gets 60 percent. Two matching votes execute.
- `expireDispute(escrow, signer)` settle silent panel by agreed rule after dispute deadline.
- `expireCure(escrow, signer)` close expired cure window by agreed refund rule.
- `cure(escrow, sender, amount)` top up clawback shortfall inside cure window. `topUp` is the same method.
- `sweep(escrow, signer)` return surplus above locked amount to sender. Anyone can trigger, payout only to sender.
- `sweepOther(escrow, asset, signer)` return a wrong asset sent by mistake to sender.
- `cancel(escrow, sender)` cancel before deposit.
- `syncFunding(escrow, signer)` mark funding from real balance, used after CCTP arrival.
- `state(escrow)`, `balance(escrow)`, `shortfall(escrow)`, `surplus(escrow)`, `terms(escrow)`, `cureDeadline(escrow)`, `disputeDeadline(escrow)` read live escrow facts.
- `escrows()` list escrows from factory, `referees()` list panel referees.
- `cctpHook({ escrow })` builds Circle hook payload naming Mana receptionist and escrow, for a Base burn. `cctpHookHex` is the hex form.
- `receiveCctp({ message, attestation, signer })` submits receptionist receive with Circle message and attestation, mint lands in escrow.
- `scale6to7(amount)` and `scale7to6(amount)` convert CCTP 6 decimal amounts and Stellar 7 decimal amounts.
- Errors come back as plain reasons, for example cure window still open, referees still have time to vote, wrong state for this step.

Testnet contract addresses are in `TESTNET`: factory, arbiter panel, receptionist, MANAUSD SAC, USDC SAC. Pass your own in `new Mana({ factory, arbiter, receptionist, rpcUrl })` to use other deployments.

## CLI

```sh
cd sdk
npm install
node bin/mana.mjs --help
```

Keys from environment or a JSON key file. Secrets are never printed:

```sh
export MANA_KEYS_FILE=/path/to/keys.json
node bin/mana.mjs state --escrow C... --signer deployer
node bin/mana.mjs create --sender sender --recipient recipient --token C... --amount 100
node bin/mana.mjs accept --escrow C... --signer recipient
node bin/mana.mjs deposit --escrow C... --signer sender
node bin/mana.mjs release --escrow C... --signer sender
node bin/mana.mjs dispute --escrow C... --signer recipient
node bin/mana.mjs vote --escrow C... --signer referee1 --bps 6000
node bin/mana.mjs expire --escrow C... --signer deployer
node bin/mana.mjs cure --escrow C... --signer sender --amount 30
node bin/mana.mjs sweep --escrow C... --signer deployer
```

Key file shape: `{ "sender": { "publicKey": "G...", "secretKey": "S..." } }` or `{ "G...": "S..." }`. One key can also come from `MANA_SECRET`. Signer can be a role name from the key file or a G address.

## Live proof

```sh
cd sdk
npm install
node examples/live-proof.mjs
```

Uses existing testnet keys in `../.keys/keys.json`, runs create, accept, deposit, release through the SDK only, and records hashes in `../testnet-state.json` under `sdk`.

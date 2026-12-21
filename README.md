# Mana

**Judges start here.** Mana is an escrow for regulated Stellar assets that cannot release money the issuer already clawed back. It refuses with the exact shortfall, gives the sender a cure window both sides agreed, and lets a referee panel decide disputes on the money that is actually there. It also funds cross chain: a sender burns USDC on Base through Circle CCTP and the mint lands straight inside the escrow on Stellar. Two 2026 mixtape tracks in one product: regulated assets and cross chain rails.

Proof on Stellar testnet, full hashes in [TESTNET.md](TESTNET.md):

- Escrow created through the factory, recipient accepted terms, sender deposited 100 MANAUSD.
- Issuer clawed back 30 MANAUSD from the escrow contract.
- Release refused: code 1, shortfall 300000000 (30 tokens), paid 0.
- Sender topped up 30 inside the cure window.
- Release paid the full 100 MANAUSD to the recipient.

## Plain truth about clawback

Stellar protocol already does clawback itself. The issuer can burn a clawback enabled asset out of a holder balance without the holder approving it. Mana does not stop that and does not claim to. Mana handles the consequence inside escrow: shortfall refusal instead of silent underpayment, a cure window to fix the deal, and a panel decision on the remaining money if the deal cannot be cured.

Docs: https://developers.stellar.org/docs/build/guides/transactions/clawbacks

## Any Stellar asset works

The asset is a creation parameter: pass the Stellar Asset Contract address of the asset you want to escrow. Nothing in the contract logic is tied to MANAUSD. Judges can test with other assets, and the test suite includes a second asset with no clawback flag covering deposit, dispute split and release.

The clawback and cure path applies to clawback enabled assets. MANAUSD is our test money only, issued by us on testnet so the clawback step can be shown honestly. It is not a stablecoin launch and makes no claim to be one. Only its issuer, us, can claw it back, which is exactly why it is the demo asset.

## How a deal works

1. Sender proposes terms through the factory: recipient address, arbiter panel address, asset SAC address, amount, cure window (60 seconds to 30 days), deadline, refund rule, dispute window (60 seconds to 30 days), and timeout rule for a silent panel: refund sender, release recipient, or split 50/50. The factory deploys one fresh escrow contract for this deal.
2. Recipient accepts the exact terms onchain. Deposit is impossible before acceptance.
3. Sender deposits the full amount.
4. Release checks three things in order: the contract real token balance still covers the locked amount, the recipient is authorized to hold the asset, the escrow itself is not frozen. Any failure pays nothing and returns the exact reason.
5. If the issuer clawed part of the balance back, release returns the exact shortfall and the escrow enters the cure state. The cure clock starts at first detection.
6. Sender tops up inside the cure window and the deal continues, or the window expires and the remaining money follows the refund rule agreed at creation: back to sender, to recipient, or to the arbiter panel.
7. Disputes go to the arbiter contract: three referees, two matching votes decide a recipient share in basis points (10000 release all, 0 refund all, between is a split). The panel holds no money and payouts go only to the stored sender and recipient addresses, so referees cannot pay themselves. A dispute cannot open while a cure window is still open, so the panel cannot override a shortfall the sender still has time to cure. Referees cannot hold money hostage by silence: when a dispute opens, the dispute clock from the terms starts. If the panel has not decided by the deadline, anyone can trigger `expire_dispute` and the timeout rule both sides agreed executes, refund to sender, release to recipient, or split 50/50. Partial votes do not block it, late votes cannot decide after the window closes, and payout goes only to the stored sender and recipient, never the caller and never the arbiter.
8. If the sender goes silent, the recipient can claim release after the deadline. The same balance and freeze checks apply.
9. Nothing stays stuck. Extra tokens sent to the escrow by mistake, an over deposit, or an over arrival are surplus: anyone can call `sweep` and the excess above the locked amount goes back to the stored sender address, never the caller, never the arbiter. The full locked amount stays reserved while the deal is live, so sweep can never touch money owed to the recipient, cure top ups, or panel split amounts. After a final state, every remaining token is surplus and sweeps back to the sender. A different asset sent by mistake goes back through `sweep_other`, anytime, to the sender only.

One contract per deal is the isolation guarantee. A clawback against one escrow address cannot touch another escrow, and each escrow reads only its own balance before release. A pooled contract could not tell which deal a clawback hit.

## Cross chain funding with CCTP

Sender on Base Sepolia burns USDC through Circle CCTP. Hook data names the Mana receptionist contract as forwardRecipient, with a Mana trailing payload naming one escrow contract. The receptionist calls Circle CctpForwarder itself, the mint lands in the receptionist, and in the same invocation it forwards the USDC into that escrow and calls sync_funding. Full arrival funds the deal. Short arrival, from fees or rounding, enters the same cure state as a clawback shortfall, and a second burn can cure it. Over arrival funds with payout capped at the locked amount. Wrong escrow identifier reverts the whole invocation, mint included, so the attested message stays usable. Replay fails inside Circle MessageTransmitter nonce checks.

Prior art, plainly: the receptionist pattern, a core contract that finishes CCTP delivery itself and reads the instruction during the mint, exists already, for example Skyhook hold and claim. Mana is different in what the money lands in: escrow terms both sides accepted before the burn, a referee panel, and a cure window.

Circle docs: https://developers.circle.com/cctp/references/stellar and https://developers.circle.com/cctp/references/stellar-contracts

Status: proven end to end on testnet on 21 Dec 2026. 10 USDC burned on Base Sepolia, Circle attestation completed, receptionist received the mint into the escrow on Stellar testnet with shortfall 0, release paid the recipient 10 USDC. Hashes in TESTNET.md.

## Contracts

- `contracts/escrow`: one instance per deal. States: Proposed, Accepted, Funded, Cure, Disputed, Released, Refunded, Settled, Cancelled.
- `contracts/arbiter`: three referee panel, two matching votes execute on the escrow.
- `contracts/factory`: deploys a fresh escrow per deal and records escrow addresses.
- `contracts/receptionist`: finishes CCTP delivery into a named escrow, short arrival enters cure.

Token calls use the Stellar Asset Contract interface: `balance`, `transfer`, `authorized`, `clawback`. Docs: https://developers.stellar.org/docs/build/guides/tokens/stellar-asset-contract

## Run it

Needs Rust 1.91 or higher, the `wasm32v1-none` target, and Stellar CLI 30 or higher. Setup guide: https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup

```sh
cargo test --workspace
stellar contract build
```

33 tests pass: 24 escrow, 3 arbiter, 6 receptionist. Coverage includes propose, accept, deposit, release; clawback shortfall refusal, cure and release; cure expiry refund; panel split 60/40; arbiter cannot pay itself; non referee cannot vote; isolation between two escrows; frozen recipient refusal; dispute blocked during cure; recipient claim after deadline; invalid terms rejected; a second non clawback asset end to end; surplus sweep: over deposit excess swept while active, mistaken second asset swept, post release remainder swept, sweep cannot drain the locked amount, and a stranger triggering sweep cannot redirect it to themselves; and referee silence timeout: silent panel settles by refund, release, and 50/50 split defaults, timeout before the deadline refused, one vote then silence still settles by the timeout rule, a decision before the deadline still wins, and invalid dispute window rejected. Receptionist tests cover CCTP arrival funding then release, short arrival cure then second arrival cure, over arrival cap, wrong forward recipient refused before mint, wrong escrow identifier reverting with mint not consumed, and replay failure, using a mock forwarder.

Testnet run scripts need Node 20 or higher:

```sh
cd scripts
npm install
node testnet.mjs
```

`scripts/testnet.mjs` runs the clawback flow. It generates keypairs into `.keys/` (mode 600, gitignored, never printed), funds them with Friendbot, sets issuer flags before any trustline, issues MANAUSD, deploys the SAC and contracts, and runs the full flow. Friendbot: https://developers.stellar.org/docs/build/guides/transactions/funding-an-account

The `testnet-state.json` in this repo is the record of our proof run, with the hashes in TESTNET.md. For a fresh run of your own, move it aside first (`mv ../testnet-state.json ../testnet-state.proof.json`), then run the script. If you forget, the script stops and tells you, and changes nothing.

`scripts/cctp.mjs` runs cross chain funding after the testnet script. It is resumable. It needs Base Sepolia test ETH and at least 10 test USDC in the EVM address it prints on first run, claimed from public faucets, then run it again to burn, wait for Circle attestation, mint into the escrow and release.

## SDK and CLI

JavaScript SDK and `mana` command line tool live in `sdk/`, package name `mana-escrow-sdk`. Other developers import it to create escrows, accept terms, deposit, release, dispute, vote, expire a silent panel, cure a clawback shortfall, sweep surplus, read state, and fund cross chain through CCTP. Full method list and quickstart in [sdk/README.md](sdk/README.md).

```sh
cd sdk
npm install
npm test
node bin/mana.mjs --help
```

SDK quickstart, keys from environment only:

```sh
export MANA_SENDER_SECRET="S..."
export MANA_RECIPIENT_SECRET="S..."
node examples/quickstart.mjs
```

CLI reads keys from `MANA_SECRET`, `MANA_KEYS_FILE`, or `--keys path`, and never prints secrets:

```sh
export MANA_KEYS_FILE=/path/to/keys.json
node bin/mana.mjs state --escrow C... --signer deployer
node bin/mana.mjs create --sender sender --recipient recipient --token C... --amount 100
node bin/mana.mjs accept --escrow C... --signer recipient
node bin/mana.mjs deposit --escrow C... --signer sender
node bin/mana.mjs release --escrow C... --signer sender
node bin/mana.mjs vote --escrow C... --signer referee1 --bps 6000
node bin/mana.mjs cure --escrow C... --signer sender --amount 30
node bin/mana.mjs sweep --escrow C... --signer deployer
```

Live SDK proof, create, accept, deposit, release through SDK only, hashes recorded in `testnet-state.json` under `sdk`:

```sh
cd sdk
npm install
node examples/live-proof.mjs
```

## Honest limits

- Testnet only. Not audited. Do not use with real funds.
- Mana cannot stop an issuer clawback or freeze. It prevents silent underpayment and gives the deal a cure path. Issuer power remains issuer power.
- The asset must be a Stellar classic asset used through its Stellar Asset Contract, because release checks `authorized` on the SAC. Any such asset works; the clawback path only triggers for clawback enabled assets.
- Referees are trusted by both sides who chose them. The contract limits what they can do, it cannot make them honest. It does stop them holding money hostage by silence: an undecided dispute settles by the timeout rule in the terms once the dispute deadline passes, proven live on testnet with no votes at all, hashes in TESTNET.md.
- Nothing stays stuck by design: surplus above the locked amount, post settlement remainders, and mistaken other assets all sweep back to the sender. The one exception is issuer power: if the issuer freezes the escrow or the sender, transfers fail until the freeze lifts. That is the issuer control Mana cannot override, stated above.
- No frontend yet. Contracts and testnet proof first, browser test wallet next.
- CCTP funding is proven end to end on testnet with real Base Sepolia burn, Circle attestation, Stellar mint and release hashes in TESTNET.md. Unit tests also cover short arrival, over arrival, wrong escrow and replay with a mock forwarder.
- Cure window and dispute window bounds are both 60 seconds to 30 days. The cure demo used 1 hour, the silence timeout proof used 60 seconds.

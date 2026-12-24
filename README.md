# Mana, Clawback Aware Escrow on Stellar

### An escrow for regulated Stellar assets that cannot release money the issuer already clawed back, with a cure window, a referee panel, and cross chain funding through Circle CCTP.

**Mana is an escrow for regulated Stellar assets that cannot release money the issuer already clawed back.** It refuses with the exact shortfall, gives the sender a cure window both sides agreed, and lets a referee panel decide disputes on the money that is actually there. It also funds cross chain: a sender burns USDC on Base through Circle CCTP and the mint lands straight inside the escrow on Stellar. Two 2026 mixtape tracks in one product: regulated assets and cross chain rails.

[![Rust](https://img.shields.io/badge/Rust-1.91%2B-000000?style=flat-square&logo=rust)](https://www.rust-lang.org/) [![Stellar Testnet](https://img.shields.io/badge/Stellar-Testnet-000000?style=flat-square&logo=stellar)](https://developers.stellar.org/) [![Soroban](https://img.shields.io/badge/Soroban-Contracts-7B61FF?style=flat-square)](https://developers.stellar.org/docs/build/smart-contracts) [![CCTP](https://img.shields.io/badge/Circle-CCTP-2775CA?style=flat-square)](https://developers.circle.com/cctp/references/stellar) [![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

**One contract per deal · Exact shortfall refusal · Cure window · Referee panel · Silence timeout · Nothing stuck sweep · CCTP funding · SDK and CLI**

Built for **Stellar Hacks: Full Orbit**

### [Live app](https://mana-escrow.vercel.app) · [Demo video](https://youtu.be/gbFzRHogsHY) · [GitHub](https://github.com/iamsuperfly/mana) · [Testnet proof](TESTNET.md) · [SDK](sdk/README.md) · [Contracts](contracts)

---

## One minute judge check

Open the live app and click one button. The proof column is the recorded demo run on Stellar testnet. Your run makes fresh hashes on the receipt.

| Try this | What happens | Proof |
|---|---|---|
| Open [live app](https://mana-escrow.vercel.app) | Pre-funded test wallet claims in seconds with 1,000 MANAUSD. No wallet connect, no account. | [Live app](https://mana-escrow.vercel.app) |
| Click **Run clawback proof** | Escrow is created, recipient accepts, sender locks 100 MANAUSD. | [Creation](https://stellar.expert/explorer/testnet/tx/40851945649227ee7aae34a93f9290df685b5234aae2e72f1ac13d1ca2055720) · [Accept](https://stellar.expert/explorer/testnet/tx/fc4204e0c7bed63c340d714f2eac5548ad36d839f478eea0401b67577d9a74eb) · [Deposit](https://stellar.expert/explorer/testnet/tx/37bf47f2c301d3c31435fa3003036e75b7d493dc9b2fd848b545ee644d4ceb8d) |
| Watch the issuer step | Issuer claws back 30 MANAUSD. Escrow now holds 70. | [Clawback](https://stellar.expert/explorer/testnet/tx/c782d4f2835c03d1332707ed3fc4cf9eb898c13e51a824d8b0d898cb565a8340) |
| Watch the release attempt | Release refuses. Shortfall 30, paid 0. | [Release refused](https://stellar.expert/explorer/testnet/tx/be5b798bfe121fde79baad2677697e63bd3f92a99470b860d3c28d416a0ef420) |
| Watch cure and release | Sender tops up 30. Recipient is paid the full 100. Escrow ends 0. | [Cure](https://stellar.expert/explorer/testnet/tx/3ccdac2a8d2700a4be91a61c2fec8fa3df95c117b81384734ccb350900826056) · [Release paid](https://stellar.expert/explorer/testnet/tx/763809a315399c717b046fafe06869d11339967d4e11e25b77c248b8996f6cf8) |
| Click **Open full app with my own wallet** | Your own browser wallet is funded with 1,000 MANAUSD and 4 test USDC while the pool lasts. Test every deal flow there. | [Judge path](#judge-path) |

**Factory contract address**, Stellar testnet: [StellarExpert](https://stellar.expert/explorer/testnet/contract/CBCOBOIH32P36NCFLUQFC2DMBDQ7L7S4K4PWRRB32VT7JPWAIKJNACYP)
`CBCOBOIH32P36NCFLUQFC2DMBDQ7L7S4K4PWRRB32VT7JPWAIKJNACYP`

**Arbiter contract address**, Stellar testnet: [StellarExpert](https://stellar.expert/explorer/testnet/contract/CBHSYXVNLTMHYFRKG4Z3E2D7PDL4E5VOTMYZGFTTA2RF6SIJPWFEUFCV)
`CBHSYXVNLTMHYFRKG4Z3E2D7PDL4E5VOTMYZGFTTA2RF6SIJPWFEUFCV`

**Receptionist contract address**, Stellar testnet: [StellarExpert](https://stellar.expert/explorer/testnet/contract/CCGDWBXCOPLR5TEVSQWIDBINCNHX4QUS2ISOUHBPB2LWQLXUY5IKPLAG)
`CCGDWBXCOPLR5TEVSQWIDBINCNHX4QUS2ISOUHBPB2LWQLXUY5IKPLAG`

**Example deal escrow contract address**, one escrow contract per deal created through the factory: [StellarExpert](https://stellar.expert/explorer/testnet/contract/CDEOONPBACXIMV4LBPW2JOY2UCN7KWSXDXK2MAOF4NSIVV5MIWZHQK3P)
`CDEOONPBACXIMV4LBPW2JOY2UCN7KWSXDXK2MAOF4NSIVV5MIWZHQK3P`

---

## Table of contents

- [One minute judge check](#one-minute-judge-check)
- [Overview](#overview)
- [Judge path](#judge-path)
- [How a deal works](#how-a-deal-works)
- [Contracts](#contracts)
- [Cross chain funding with CCTP](#cross-chain-funding-with-cctp)
- [Quick start](#quick-start)
- [SDK and CLI](#sdk-and-cli)
- [Judge proof](#judge-proof)
- [Honest limits](#honest-limits)
- [License](#license)

---

## Overview

**Judges start here.** Stellar protocol already does clawback itself. The issuer can burn a clawback enabled asset out of a holder balance without the holder approving it. Mana does not stop that and does not claim to. Mana handles the consequence inside escrow: shortfall refusal instead of silent underpayment, a cure window to fix the deal, and a panel decision on the remaining money if the deal cannot be cured.

Docs: https://developers.stellar.org/docs/build/guides/transactions/clawbacks

Proof on Stellar testnet, full hashes in [TESTNET.md](TESTNET.md):

- Escrow created through the factory, recipient accepted the deal, sender deposited 100 MANAUSD.
- Issuer clawed back 30 MANAUSD from the escrow contract.
- Release refused: code 1, shortfall 300000000 (30 tokens), paid 0.
- Sender topped up 30 inside the cure window.
- Release paid the full 100 MANAUSD to the recipient.

Any Stellar asset works. The asset is a creation parameter: pass the Stellar Asset Contract address of the asset you want to escrow. Nothing in the contract logic is tied to MANAUSD. Judges can test with other assets, and the test suite includes a second asset with no clawback flag covering deposit, dispute split and release.

The clawback and cure path applies to clawback enabled assets. MANAUSD is our test money only, issued by us on testnet so the clawback step can be shown honestly. It is not a stablecoin launch and makes no claim to be one. Only its issuer, us, can claw it back, which is exactly why it is the demo asset.

---

## Judge path

Watch the demo first: https://youtu.be/gbFzRHogsHY

Then open the live app: https://mana-escrow.vercel.app

1. The first screen claims a pre-funded test wallet with 1,000 MANAUSD for the clawback proof, ready in seconds. No wallet connect and no account. Each browser gets its own sender and recipient pair from the pool.
2. Click Run clawback proof. It locks 100 MANAUSD, the issuer claws back 30, release refuses with shortfall 30 and paid 0, the sender cures 30, and the recipient is paid the full 100. Every step is a real Stellar testnet transaction and the receipt hashes open on the explorer.
3. Click Open full app with my own wallet to test the full escrow flow. Your own wallet is created once, stays in this browser, and is funded with 1,000 MANAUSD and 4 test USDC while the pool lasts.
4. In the full app, open New escrow. Create recipient wallet, or paste a recipient address. Pick MANAUSD for the clawback demo or USDC for a normal escrow, set the amount, cure window, dispute window, and timeout rule, then create the escrow.
5. Open the deal. A recipient in the same browser switches to Recipient and accepts. A recipient on another phone opens Mana, sees the deal under Waiting for you, and accepts or rejects it there. No deal link.
6. Switch to Sender and deposit. The deal locks and the escrow balance shows on the deal screen.
7. Release for the normal path, or run the clawback demo on MANAUSD: simulate issuer clawback, try release and see the exact shortfall refusal with 0 paid, cure the shortfall, then release the full amount.
8. For a dispute, open dispute on a locked deal, switch to Referee, vote a recipient share with two referees, and read the settlement receipt. A 60 second dispute window shows the silence timeout path.
9. Check the receipt. Contract addresses and hashes on the deal screen open on Stellar testnet explorer, and the proof panel on the home screen links the recorded flows.

---

## How a deal works

| Step | What happens |
|---|---|
| 1. Propose | Sender proposes terms through the factory: recipient address, arbiter panel address, asset SAC address, amount, cure window (60 seconds to 30 days), deadline, refund rule, dispute window (60 seconds to 30 days), and timeout rule for a silent panel: refund sender, release recipient, or split 50/50. The factory deploys one fresh escrow contract for this deal. |
| 2. Accept or reject | The deal shows in the recipient app under Waiting for you, found by scanning the factory escrow list onchain for their address. No link needed. Recipient accepts or rejects the deal inside the app. Deposit is impossible before acceptance, and a rejected deal can never be deposited into. |
| 3. Deposit | Sender deposits the full amount, or cross chain USDC funds the escrow through CCTP. |
| 4. Release checks | Release checks three things in order: the contract real token balance still covers the locked amount, the recipient is authorized to hold the asset, the escrow itself is not frozen. Any failure pays nothing and returns the exact reason. |
| 5. Clawback shortfall | If the issuer clawed part of the balance back, release returns the exact shortfall and the escrow enters the cure state. The cure clock starts at first detection. |
| 6. Cure or expiry | Sender tops up inside the cure window and the deal continues, or the window expires and the remaining money follows the refund rule agreed at creation: back to sender, to recipient, or to the arbiter panel. |
| 7. Dispute | Disputes go to the arbiter contract: three referees, two matching votes decide a recipient share in basis points (10000 release all, 0 refund all, between is a split). The panel holds no money and payouts go only to the stored sender and recipient addresses, so referees cannot pay themselves. A dispute cannot open while a cure window is still open, so the panel cannot override a shortfall the sender still has time to cure. If dispute is called before release detects a clawback, dispute itself checks the real balance and opens cure instead of dispute. |
| 8. Silence timeout | Referees cannot hold money hostage by silence: when a dispute opens, the dispute clock from the terms starts. If the panel has not decided by the deadline, anyone can trigger `expire_dispute` and the timeout rule both sides agreed executes, refund to sender, release to recipient, or split 50/50. Partial votes do not block it, late votes cannot decide after the window closes, and payout goes only to the stored sender and recipient, never the caller and never the arbiter. |
| 9. Sender silent | If the sender goes silent, the recipient can claim release after the deadline. The same balance and freeze checks apply. |
| 10. Nothing stuck | Extra tokens sent to the escrow by mistake, an over deposit, or an over arrival are surplus: anyone can call `sweep` and the excess above the locked amount goes back to the stored sender address, never the caller, never the arbiter. The full locked amount stays reserved while the deal is live, so sweep can never touch money owed to the recipient, cure top ups, or panel split amounts. After a final state, remaining tokens are surplus and sweep back to the sender, except a frozen split share recorded as pending. Pending shares stay reserved and `claim_pending` pays them when issuer authorization allows. A different asset sent by mistake goes back through `sweep_other`, anytime, to the sender only. |

One contract per deal is the isolation guarantee. A clawback against one escrow address cannot touch another escrow, and each escrow reads only its own balance before release. A pooled contract could not tell which deal a clawback hit.

---

## Contracts

**Escrow**, [contracts/escrow/src/lib.rs](contracts/escrow/src/lib.rs)
One instance per deal. States: Proposed, Accepted, Funded, Cure, Disputed, Released, Refunded, Settled, Cancelled.
Contract address, example deal escrow, one escrow contract per deal created through the factory:
`CDEOONPBACXIMV4LBPW2JOY2UCN7KWSXDXK2MAOF4NSIVV5MIWZHQK3P`

**Arbiter**, [contracts/arbiter/src/lib.rs](contracts/arbiter/src/lib.rs)
Three referee panel, two matching votes execute on the escrow. Holds no money. Each dispute has its own persistent entry.
Contract address, Stellar testnet:
`CBHSYXVNLTMHYFRKG4Z3E2D7PDL4E5VOTMYZGFTTA2RF6SIJPWFEUFCV`

**Factory**, [contracts/factory/src/lib.rs](contracts/factory/src/lib.rs)
Deploys a fresh escrow per deal and records each escrow in its own persistent entry, with paged reads for waiting deal scans. Old factories remain in the page scan for existing deals.
Contract address, Stellar testnet:
`CBCOBOIH32P36NCFLUQFC2DMBDQ7L7S4K4PWRRB32VT7JPWAIKJNACYP`

**Receptionist**, [contracts/receptionist/src/lib.rs](contracts/receptionist/src/lib.rs)
Finishes CCTP delivery into a named escrow, short arrival enters cure. Owner can sweep tokens sent directly outside receive back to owner.
Contract address, Stellar testnet:
`CCGDWBXCOPLR5TEVSQWIDBINCNHX4QUS2ISOUHBPB2LWQLXUY5IKPLAG`

MANAUSD test asset SAC:
`CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR`

Attested build: the contracts above were deployed from exact GitHub attested Wasm with `source_repo=github:iamsuperfly/mana` metadata. StellarExpert does not show a `Source code` row yet because its trusted build workflow still uses Stellar CLI 28.1.0, while Mana uses soroban-sdk 30.1.0 and needs Stellar CLI 30 or newer. Wasm hashes are in [TESTNET.md](TESTNET.md).

Token calls use the Stellar Asset Contract interface: `balance`, `transfer`, `authorized`, `clawback`. Docs: https://developers.stellar.org/docs/build/guides/tokens/stellar-asset-contract

---

## Cross chain funding with CCTP

Sender on Base Sepolia burns USDC through Circle CCTP. Hook data names the Mana receptionist contract as forwardRecipient, with a Mana trailing payload naming one escrow contract. The receptionist calls Circle CctpForwarder itself, the mint lands in the receptionist, and in the same invocation it forwards the USDC into that escrow and calls sync_funding. Full arrival funds the deal. Short arrival, from fees or rounding, enters the same cure state as a clawback shortfall, and a second burn can cure it. Over arrival funds with payout capped at the locked amount. Wrong escrow identifier reverts the whole invocation, mint included, so the attested message stays usable. Replay fails inside Circle MessageTransmitter nonce checks.

Prior art, plainly: the receptionist pattern, a core contract that finishes CCTP delivery itself and reads the instruction during the mint, exists already, for example Skyhook hold and claim. Mana is different in what the money lands in: escrow terms both sides accepted before the burn, a referee panel, and a cure window.

Circle docs: https://developers.circle.com/cctp/references/stellar and https://developers.circle.com/cctp/references/stellar-contracts

Status: proven end to end on testnet on 21 Dec 2026. 10 USDC burned on Base Sepolia, Circle attestation completed, receptionist received the mint into the escrow on Stellar testnet with shortfall 0, release paid the recipient 10 USDC. Hashes in [TESTNET.md](TESTNET.md).

---

## Quick start

Live app: https://mana-escrow.vercel.app

Browser page is static only. Vercel serves the `web/` folder, root directory is this repo, output directory is `web`, clean URLs are on, and there are no Vercel serverless functions, no cron, and no polling server. The browser talks directly to Stellar testnet RPC and Friendbot. Test wallets and deal addresses live in browser local storage, first paint is real content, and chain state refreshes behind it. Issuer funding of 1,000 MANAUSD, the 4 test USDC pool claim, the clawback demo, and referee votes run through a Supabase Edge Function, so judging traffic does not touch Vercel CPU.

Contracts need Rust 1.91 or higher, the `wasm32v1-none` target, and Stellar CLI 30 or higher. Setup guide: https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup

```sh
cargo test --workspace
stellar contract build
```

47 tests pass: 31 escrow, 3 arbiter, 2 factory, 11 receptionist. Coverage includes propose, accept, deposit, release; clawback shortfall refusal, cure and release; cure expiry refund; panel split 60/40; arbiter cannot pay itself; non referee cannot vote; isolation between two escrows; frozen recipient refusal; dispute blocked during cure; recipient claim after deadline; invalid terms rejected; a second non clawback asset end to end; surplus sweep: over deposit excess swept while active, mistaken second asset swept, post release remainder swept, sweep cannot drain the locked amount, and a stranger triggering sweep cannot redirect it to themselves; and referee silence timeout: silent panel settles by refund, release, and 50/50 split defaults, timeout before the deadline refused, one vote then silence still settles by the timeout rule, a decision before the deadline still wins, and invalid dispute window rejected. Receptionist tests cover CCTP arrival funding then release, short arrival cure then second arrival cure, over arrival cap, wrong forward recipient refused before mint, wrong escrow identifier reverting with mint not consumed, and replay failure, using a mock forwarder.

Testnet run scripts need Node 20 or higher:

```sh
cd scripts
npm install
node testnet.mjs
```

`scripts/testnet.mjs` runs the clawback flow. It generates keypairs into `.keys/` (mode 600, gitignored, never printed), funds them with Friendbot, sets issuer flags before any trustline, issues MANAUSD, deploys the SAC and contracts, and runs the full flow. Friendbot: https://developers.stellar.org/docs/build/guides/transactions/funding-an-account

The `testnet-state.json` in this repo is the record of our proof run, with the hashes in [TESTNET.md](TESTNET.md). For a fresh run of your own, move it aside first (`mv ../testnet-state.json ../testnet-state.proof.json`), then run the script. If you forget, the script stops and tells you, and changes nothing.

`scripts/cctp.mjs` runs cross chain funding after the testnet script. It is resumable. It needs Base Sepolia test ETH and at least 10 test USDC in the EVM address it prints on first run, claimed from public faucets, then run it again to burn, wait for Circle attestation, mint into the escrow and release.

---

## SDK and CLI

JavaScript SDK and `mana` command line tool live in `sdk/`, package name `mana-escrow-sdk`. Other developers import it to create escrows, find deals waiting for an address, accept or reject a deal, deposit, release, dispute, vote, expire a silent panel, cure a clawback shortfall, sweep surplus, read state, and fund cross chain through CCTP, inside their own app, without cloning this repo. Full method list and quickstart in [sdk/README.md](sdk/README.md).

```sh
cd sdk
npm install
npm test
node bin/mana.mjs --help
```

SDK quickstart, keys from environment only:

```sh
export MANA_SENDER_SECRET=<your testnet secret>
export MANA_RECIPIENT_SECRET=<your testnet secret>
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

---

## Judge proof

Current contracts ran live money flows on Stellar testnet on 22 Dec 2026: factory v9, arbiter v3, receptionist v4. Fresh sender and recipient started 1,000 MANAUSD and 4 test USDC each, ended sender 500 MANAUSD and 4 USDC, recipient 1,470 MANAUSD and 5 USDC after the current CCTP release. Full hashes and balances in [TESTNET.md](TESTNET.md).

### Current normal release

Deposit 100, release paid full 100, escrow 0.

Key hash, Release:
[`d6659de907ee96900d8e22c2df301aaef9bfa18fbf67d0ee9dd3610862636c6b`](https://stellar.expert/explorer/testnet/tx/d6659de907ee96900d8e22c2df301aaef9bfa18fbf67d0ee9dd3610862636c6b)

### Current clawback cure

Deposit 100, issuer clawed back 30, release refused shortfall 30 paid 0, cure 30, release paid full 100.

Key hash, Clawback:
[`80638d29acd6e3eaefbcc4dbfffc60e7f1c81eae0b86f85cd9ab3f9695aafe17`](https://stellar.expert/explorer/testnet/tx/80638d29acd6e3eaefbcc4dbfffc60e7f1c81eae0b86f85cd9ab3f9695aafe17)

Key hash, Release refused:
[`1068ccfa3d4389ee2260a26dc4e7141adf6c0aa0dea26876c627c26ca4226166`](https://stellar.expert/explorer/testnet/tx/1068ccfa3d4389ee2260a26dc4e7141adf6c0aa0dea26876c627c26ca4226166)

Key hash, Release:
[`0b38dcaec2f7260b23ded5bb669a3191f29f4ead5ba2bf70129f579c520fe8e5`](https://stellar.expert/explorer/testnet/tx/0b38dcaec2f7260b23ded5bb669a3191f29f4ead5ba2bf70129f579c520fe8e5)

### Current dispute split

Deposit 100, dispute, two matching referee votes 60/40, recipient 60 sender 40.

Key hash, Deciding vote:
[`cbdbb2254908ecf7e599a612f3ad9183643b223517dc00939b73eeb57145186b`](https://stellar.expert/explorer/testnet/tx/cbdbb2254908ecf7e599a612f3ad9183643b223517dc00939b73eeb57145186b)

### Current referee silence

Deposit 100, dispute, zero votes, 60 second window passed, timeout split 50 and 50.

Key hash, Timeout:
[`45d2b410b0dd5c17cc069df699c31a9645127b54fb797292a0c9f58fadb569c9`](https://stellar.expert/explorer/testnet/tx/45d2b410b0dd5c17cc069df699c31a9645127b54fb797292a0c9f58fadb569c9)

### Current sweep

Extra 25 MANAUSD and wrong asset 1 USDC sent to escrow, third party swept both back to sender only, locked 100 released.

Key hash, Sweep:
[`251c19ac920c35d2c41455c733cb1858bbcce627c6faeb74787a1f57489eb3eb`](https://stellar.expert/explorer/testnet/tx/251c19ac920c35d2c41455c733cb1858bbcce627c6faeb74787a1f57489eb3eb)

Key hash, Sweep wrong asset:
[`1c6c0d06a324b1a9301ec3f7b4a6abe4168d0b0149f7cd382ce5c5e75d7fffa5`](https://stellar.expert/explorer/testnet/tx/1c6c0d06a324b1a9301ec3f7b4a6abe4168d0b0149f7cd382ce5c5e75d7fffa5)

### Current waiting deals

Factory scan by recipient address found 2 waiting deals, recipient accepted one and rejected the other, deposit on rejected deal blocked.

Key hash, Accept:
[`8f459a559f28220f5a50130362b61cfb8ce8fde8885a550cf7eccea464642d1f`](https://stellar.expert/explorer/testnet/tx/8f459a559f28220f5a50130362b61cfb8ce8fde8885a550cf7eccea464642d1f)

Key hash, Reject:
[`c475809ba3a313244d2239584aac8531aaa1dc4552775996cd57cfa5a9b88e04`](https://stellar.expert/explorer/testnet/tx/c475809ba3a313244d2239584aac8531aaa1dc4552775996cd57cfa5a9b88e04)

### Current frozen pending claim

Recipient frozen during 60/40 split, sender paid 40, recipient 60 pending, sweep and frozen claim paid 0, unfreeze then claim pending paid 60.

Key hash, Claim pending:
[`864daf612ebe59f2ccf20120b57dd526c9d90db3df6bb0e985c5c134e6df639a`](https://stellar.expert/explorer/testnet/tx/864daf612ebe59f2ccf20120b57dd526c9d90db3df6bb0e985c5c134e6df639a)

### Current CCTP funding

Base Sepolia sender verified at 20 test USDC, burned 1 USDC with hook naming receptionist v4 and a factory v9 escrow. Circle attestation completed, receptionist v4 minted and forwarded 1 USDC into escrow shortfall 0, release paid recipient 1 USDC. Base sender ended 19 test USDC, recipient Stellar USDC 4 to 5, escrow 0.

Key hash, Base burn:
[`0xb5d3ee830e1547d6500c061dc282849ca2b42510e5a0f8f068c228949f514462`](https://sepolia.basescan.org/tx/0xb5d3ee830e1547d6500c061dc282849ca2b42510e5a0f8f068c228949f514462)

Key hash, Receive:
[`f7a02be1362584c7e2912a41471983d664585bfb8e98f5eb93e545b01cf81e3e`](https://stellar.expert/explorer/testnet/tx/f7a02be1362584c7e2912a41471983d664585bfb8e98f5eb93e545b01cf81e3e)

Key hash, Release:
[`31d2e5a738f057f21b18533bdb00983b205080190899f67e148df1cab2f4d363`](https://stellar.expert/explorer/testnet/tx/31d2e5a738f057f21b18533bdb00983b205080190899f67e148df1cab2f4d363)

Earlier flows below ran live on Stellar testnet on 21 Dec 2026. Full record in [TESTNET.md](TESTNET.md).

### Clawback cure

Deposit 100, issuer clawed back 30, release refused shortfall 30 paid 0, cure top up 30, release paid full 100.

Key hash, Release:
[`8fbb5ed2fe81ad81aa16014954f21477b8ec1158dfd698f02780a27a535fd51d`](https://stellar.expert/explorer/testnet/tx/8fbb5ed2fe81ad81aa16014954f21477b8ec1158dfd698f02780a27a535fd51d)

### CCTP funding

10 USDC burned on Base Sepolia, mint landed inside escrow shortfall 0, release paid recipient 10 USDC.

Key hash, Receive:
[`dfa09e4ba24ea18c70d78052bfe0b9511fbe5a30ee9791662e8d9d67dad934be`](https://stellar.expert/explorer/testnet/tx/dfa09e4ba24ea18c70d78052bfe0b9511fbe5a30ee9791662e8d9d67dad934be)

### Referee split

Deposit 100, dispute, two matching votes 60/40, payout recipient 60 sender 40.

Key hash, Deciding vote:
[`a0346afbeec341cc5c4d4a09f16c4d01fc66c7f74bad4c0a64e2bda0d5aa92d8`](https://stellar.expert/explorer/testnet/tx/a0346afbeec341cc5c4d4a09f16c4d01fc66c7f74bad4c0a64e2bda0d5aa92d8)

### Referee silence

Deposit 100, dispute, zero votes, 60 second window passed, timeout split paid 50 and 50.

Key hash, Timeout:
[`cc5f732824646e782ca15eda916a0bfdb70c1eb26faaa81a80ea9a15dcda7fa5`](https://stellar.expert/explorer/testnet/tx/cc5f732824646e782ca15eda916a0bfdb70c1eb26faaa81a80ea9a15dcda7fa5)

### Nothing stuck sweep

Extra 25 sent by mistake, third party swept 25 back to sender only, escrow back to exactly 100, release paid 100.

Key hash, Sweep:
[`1be6e57aeb6870a1bc138046d78a6301b0da86ae1f689877f8dacc506913a4dd`](https://stellar.expert/explorer/testnet/tx/1be6e57aeb6870a1bc138046d78a6301b0da86ae1f689877f8dacc506913a4dd)

### SDK only

Create, accept, deposit 1 MANAUSD, release paid full through JavaScript SDK.

Key hash, Release:
[`0b7a7f351e180eb79d4767f15f17aa0618412e8ca5fd9ed82de5cbccc04f63d4`](https://stellar.expert/explorer/testnet/tx/0b7a7f351e180eb79d4767f15f17aa0618412e8ca5fd9ed82de5cbccc04f63d4)

### Waiting deals

Fresh sender created 100 and 50 MANAUSD deals, factory scan found both waiting for recipient address, recipient accepted one and rejected the other, deposit on rejected deal blocked.

Key hash, Accept:
[`d1799c5ed81390f5c714d612e02d5011ac012871d0289bb5d0be31fe02410e9a`](https://stellar.expert/explorer/testnet/tx/d1799c5ed81390f5c714d612e02d5011ac012871d0289bb5d0be31fe02410e9a)

Key hash, Reject:
[`b2c12de9b814376087bb5a47112c7b1ded692c01847b21dd4fba3dcf4a04a08e`](https://stellar.expert/explorer/testnet/tx/b2c12de9b814376087bb5a47112c7b1ded692c01847b21dd4fba3dcf4a04a08e)

### Dispute, panel, timeout, sweep in app

Extra 25 swept back to sender, dispute opened, referees 1 and 2 voted recipient 60 percent through the server vote action, settled 60 and 40, referees 0. Second deal 60 second window, referees silent, timeout split 50 and 50

Key hash, Sweep:
[`0e6c3dc42f44f3d8c4454e9188f9c937d42bff5dc8b601b65d3ed4dd177531ba`](https://stellar.expert/explorer/testnet/tx/0e6c3dc42f44f3d8c4454e9188f9c937d42bff5dc8b601b65d3ed4dd177531ba)

Key hash, Settle:
[`b46ccb88da9f06cb8de018697d6e0ae8f4b07811000b63fa7e84bc6e9424ff22`](https://stellar.expert/explorer/testnet/tx/b46ccb88da9f06cb8de018697d6e0ae8f4b07811000b63fa7e84bc6e9424ff22)

Key hash, Timeout:
[`eed54a0607f393ed9a79c42083968eb7b0e0558772af510477a464b9f3bf35eb`](https://stellar.expert/explorer/testnet/tx/eed54a0607f393ed9a79c42083968eb7b0e0558772af510477a464b9f3bf35eb)

### USDC pool

Pool reached 36 test USDC, existing sender and recipient wallets funded 4 each, fresh wallet claimed 4 and a second claim for the same address was refused, 25 USDC remained in the pool at proof time. Wallet creation now claims 4 test USDC for sender and recipient while the pool lasts, one claim per address.

Key hash, Sender claim:
[`f16a0fb8d127f764fc75af10ec20de0a7f40cf5a323b9af97e8cbed6c7be0a22`](https://stellar.expert/explorer/testnet/tx/f16a0fb8d127f764fc75af10ec20de0a7f40cf5a323b9af97e8cbed6c7be0a22)

Key hash, Recipient claim:
[`94746b90b8d46a552805c4e4c1933d90f03bdea93947eefbc7e4a4a81a2df47f`](https://stellar.expert/explorer/testnet/tx/94746b90b8d46a552805c4e4c1933d90f03bdea93947eefbc7e4a4a81a2df47f)

Tests: 47 contract tests pass, 0 failed. SDK unit tests: 4 pass, 0 failed.

---


### Review fixes, cure on dispute and frozen split

Deposit 100, issuer clawed back 30, dispute call detected shortfall and opened cure, sender cured 30, dispute opened, recipient frozen, two referee votes split 60/40, sender paid 40, recipient 60 stayed pending and sweep returned 0, recipient unfrozen, claim pending paid 60, escrow 0.

Dispute cure hash:
[`fde27f8d238bb382ff1631a878fb11ef36efe42aaecc6cabbdb377f6d6a9ec98`](https://stellar.expert/explorer/testnet/tx/fde27f8d238bb382ff1631a878fb11ef36efe42aaecc6cabbdb377f6d6a9ec98)

Claim pending hash:
[`755d61b3a53d1f841c477d90ae16f25492554732df68469984dec7f5a4c0e170`](https://stellar.expert/explorer/testnet/tx/755d61b3a53d1f841c477d90ae16f25492554732df68469984dec7f5a4c0e170)

### Second review fixes, pending after settlement clawback

Both sides frozen during a 60/40 split, so recipient pending was 60 and sender pending was 40. Issuer then clawed back 30 from the settled escrow, leaving 70 against 100 pending. After unfreeze, claim pending paid 70 in the same ratio: recipient 42, sender 28. Pending left is recipient 18 and sender 12, reserved if money returns. Frozen claim before clawback paid 0 and left both records untouched.

Post settlement clawback hash:
[`185e58acc6e87b54acd170da26f1588dbd91a4a3a00499d77a8f0c6136ee526b`](https://stellar.expert/explorer/testnet/tx/185e58acc6e87b54acd170da26f1588dbd91a4a3a00499d77a8f0c6136ee526b)

Claim pending partial hash:
[`b4ec522cc9eec94d69186d12b74cc386b1fdd5bf6e45264a9ce1fcaa5368e811`](https://stellar.expert/explorer/testnet/tx/b4ec522cc9eec94d69186d12b74cc386b1fdd5bf6e45264a9ce1fcaa5368e811)

---

## Honest limits

- Testnet only. Not audited. Do not use with real funds.
- Mana cannot stop an issuer clawback or freeze. It prevents silent underpayment and gives the deal a cure path. Issuer power remains issuer power.
- The asset must be a Stellar classic asset used through its Stellar Asset Contract, because release checks `authorized` on the SAC. Any such asset works; the clawback path only triggers for clawback enabled assets.
- Referees are trusted by both sides who chose them. The contract limits what they can do, it cannot make them honest. It does stop them holding money hostage by silence: an undecided dispute settles by the timeout rule in the terms once the dispute deadline passes, proven live on testnet with no votes at all, hashes in [TESTNET.md](TESTNET.md).
- Nothing stays stuck by design: surplus above the locked amount, post settlement remainders, and mistaken other assets all sweep back to the sender. The one exception is issuer power: if the issuer freezes the escrow or the sender, transfers fail until the freeze lifts. That is the issuer control Mana cannot override, stated above.
- Browser test wallet keys live in browser local storage on the judge device. That is a testnet judge path, not custody for real money. The USDC pool is small test money and can run out, then the Circle faucet route on the home screen applies. Pool claim markers use one account data entry per claimant, so the pool account has Stellar subentry and reserve limits. That is fine for this testnet demo pool, not a production claim registry.
- CCTP funding is proven end to end on testnet with real Base Sepolia burn, Circle attestation, Stellar mint and release hashes in [TESTNET.md](TESTNET.md). Unit tests also cover short arrival, over arrival, wrong escrow and replay with a mock forwarder.
- Cure window and dispute window bounds are both 60 seconds to 30 days. The cure demo used 1 hour, the silence timeout proof used 60 seconds.

---

## License

MIT. See [LICENSE](LICENSE).

# Mana testnet proof

Network: Stellar testnet. Run date: 21 Dec 2026. Script: `scripts/testnet.mjs`. Public state file: `testnet-state.json`.

MANAUSD is test money only, issued by us on testnet so the clawback step can be shown. No stablecoin launch claim. Stellar protocol does clawback itself; Mana handles the consequence inside escrow.

## Addresses

| Role | Address |
| --- | --- |
| Issuer | `GDSAAANA337M2MZ6OGBJHZAACWQHK7ZVPTJH5RZGIZ2NKLNBCGVLLRSO` |
| Sender | `GAEZOF3DCUQVMQOL3V37XIBP6L6UR6P46NVE3LT2IB725AAIIML7A3IJ` |
| Recipient | `GDGC45XWFAS4XUPUIFU5VPABE52XC3DWXVWFLYBHMC6L6OEZDPZSWMSN` |
| Referee 1 | `GC334CANC7QQ2KMHR3ROSHRTRR6JPZNTK6QTCGWDLHPN46LXSR5FKLZW` |
| Referee 2 | `GA2ORXRD7ETDRSXZEPWOCUB6GQP36HWVTSEGED637XYC4XEWFHZ23A55` |
| Referee 3 | `GBSYNHJQZBRJW3WESHUA3TKNMFACMW4TKC3XB6QP7HFHTFJL3QRIN7NC` |
| Deployer | `GA6YN3Y3AJSVAUNTMLZ3EEDYNFZOV7ZSUA54QRO7IDKPU6BCSTROO7BG` |

## Contracts

| Contract | ID |
| --- | --- |
| MANAUSD SAC | `CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR` |
| Arbiter panel | `CBXQ7VVCDRGF4RZUAR46Y3JYPJBNEA4IDJ36534OT2ZIK2DODW3ZSE6G` |
| Factory | `CC7RAOCC3X7ROUIYSWIFVNHX4L2XM3CAVKEWMD5BDM3ITAHM3HWQHR6W` |
| Escrow deal | `CABKNV7UHNXHRRXUNT4SBW3TE7DYOJNWZAZYZXC5OS2PVH3YOJPU7CCN` |

Wasm hashes: escrow `487f27c9c7ed0f0189b2d043c803cbb1303acc4d5c5f8a7e98ac40c4fdbf517b`, arbiter `05c7c8e46c3da82c0815f4d001884cb3ea03ec223141071dd5027631d8c758b1`, factory `6ac38ca8f82d934214685aa15d67a9908e6884b9894e8a04e8d1bb3ee4e423a9`.

## Transactions, in order

Asset setup, flags first before any trustline, per https://developers.stellar.org/docs/build/guides/transactions/clawbacks

| Step | Hash |
| --- | --- |
| Issuer sets revocable plus clawback flags | `349fe37c2b2c62e39646a9eea3ed94ec013cbf045140dfbf9d84aae1c5544465` |
| Sender trustline MANAUSD | `2d3a8c52a869635b309d4f35a7671212531a90d80de445875053a6a4868120f4` |
| Recipient trustline MANAUSD | `210a74c9ea1c2424fdaf3fa94e3997eeecdfffeb62b04e57520eb6342e44bf5a` |
| Issue 10000 MANAUSD to sender | `b0e629565c479957a9009f866dad7bda91ddcac8259f277eac2cefbdd808beb0` |
| Deploy MANAUSD SAC | `18e4f4f61739d8bcb77bace3ef4b0557a8fc146301dd1c6453c64573624da2f0` |

Contracts:

| Step | Hash |
| --- | --- |
| Upload escrow wasm | `a38f83905571dda4a3b210da36eb618e295cc14acbf5c4356c304a6860368a7b` |
| Upload arbiter wasm | `0636d6241a97bbd59e13f299c63cb35f2a62904ce9b435a5799b6662352ac848` |
| Upload factory wasm | `f25edd60deff82f70a856a8c56272408c7bf61c068d3a5ed61d7cfdb65411090` |
| Deploy arbiter panel | `7bcb2b969603cfdae25ae88b02587aa0ced5b91e232c85cd522d098cab4ba9d9` |
| Deploy factory | `ac0cb7be554ef451c56dd5c269873d288f15ca05c278549a05110da809771fb8` |

Escrow deal, 100 MANAUSD, cure window 3600 seconds, refund rule sender:

| Step | Hash | Result |
| --- | --- | --- |
| Create escrow via factory | `77c3e481f584af139fc807b12fde6a98d08502bf97ae85b4b69a0df726ee65d6` | escrow `CABKNV7UHNXHRRXUNT4SBW3TE7DYOJNWZAZYZXC5OS2PVH3YOJPU7CCN` |
| Recipient accepts terms | `745424e96502c4aadb1f52c3698f1952606df8decd19be00918de376f9b080fa` | state Accepted |
| Sender deposits 100 | `e568007173f430bbb9931944bf1ef6a341f46d9e1ad063e5545b493bac81bfd0` | state Funded |
| Issuer claws back 30 from escrow | `17bfcf8eddeada8f9cb0824333e422b60f1464178960de7ade944e9a28490829` | escrow balance 70 |
| Release attempt | `334b70fa022a8e891de1bb672d18a43762dd4b5605af4ed76068580ac83558d0` | refused, code 1, shortfall 300000000, paid 0, state Cure |
| Sender cures, top up 30 | `7fc519234f4a970db65f03000885e2f50c86ab58da0b18a07ae4d7389b3b05ae` | remaining shortfall 0, state Funded |
| Release after cure | `8fbb5ed2fe81ad81aa16014954f21477b8ec1158dfd698f02780a27a535fd51d` | code 0, paid 1000000000 (100 MANAUSD) |

Final views after release: get_state 5 (Released), get_balance 0, get_shortfall 0. Recipient MANAUSD balance 200.0000000, which includes 100 from an earlier run of the same flow against a previous escrow wasm build (factory `CB47BY27XOG7JK6JXQJOASKP6FN4HFEB4ABBSUIK335HC7NY3UGQL5LE`, escrow `CBCS5XHZUL4VGW4UFBOWTAAZHTHTIXHIUGA4MMUYSBWVAY73ZLPEX55F`, hashes in `testnet-state.json` under `v1`). The flow above is the current source build.

## Key custody

7 keypairs generated locally (issuer, sender, recipient, 3 referees, deployer). Every secret key is stored in `.keys/keys.json` with a second copy in `.keys/keys.backup.json`, both mode 600, directory mode 700, `.keys/` gitignored. Each secret was loaded and verified against its public address before funding, 7 of 7 matched. No secret appears in this file, the README, or any report.

## Docs this rests on

- Clawbacks, flags order, SAC clawback: https://developers.stellar.org/docs/build/guides/transactions/clawbacks
- SAC token interface from a contract: https://developers.stellar.org/docs/build/guides/tokens/stellar-asset-contract
- Contract setup, Rust and CLI versions: https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup
- Friendbot funding: https://developers.stellar.org/docs/build/guides/transactions/funding-an-account

## CCTP cross chain funding

Run date: 21 Dec 2026. Script: `scripts/cctp.mjs`, resumable through `testnet-state.json` under `cctp`.

Circle testnet contracts verified from https://developers.circle.com/cctp/references/stellar-contracts on 21 Dec 2026: CctpForwarder `CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ`, TokenMessengerMinter `CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP`, MessageTransmitter `CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY`, Stellar domain 27. USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`, checked against issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`. Hook format and trailing integrator payload per https://developers.circle.com/cctp/references/stellar

| Item | Value |
| --- | --- |
| Receptionist | `CDC34EJAOKXMR3CBMK6PLC5J5EXYMOU4MNWQ4VPAENKAABCHN3FICPZF` |
| Factory v2 | `CBVM4UUZ3QQDYZT2KNEL47UGJ2NQP77MTG4CKUXBXCDKONIWTPWVFE3W` |
| USDC escrow, 10 USDC, accepted | `CCAXAKOAZAHZX2VV6N6SWBHCQNIUWF3NGJCH5Y67ENCN7MIWUM5HJNXO` |
| Base Sepolia sender address | `0xe855a83c942BbC8349F5BdBbF670dD2BF9a3d3d1` |

| Step | Hash |
| --- | --- |
| Upload escrow wasm v2 | `a243115e59b0216ccb7a65d655414af55ee2f761bc6886a72efd6afc34dca914` |
| Upload receptionist wasm | `e9b7bc112107dd33a003f87eba7cadb4e018aa389450f30f85ae59ab6cebd722` |
| Deploy receptionist | `1f48dba7db73e88115c43b930b27b6dbe83c792c0d826710bfb04f792128e47e` |
| Deploy factory v2 | `e345897c5749e46852b1f0c19d47bf8cbf6ad89734c36fabd0973e807e521fcf` |
| Recipient USDC trustline | `5c59428375674a0e0df03d3a79890dc64728de655ed1f78aed695e243f8f9a63` |
| Create USDC escrow | `b18ddfd4719b4476fe564ea52f235372242ce580918fe7bcdc8b6067c9374a33` |
| Recipient accepts terms | `3376365e7cb8070ed70331c975cab77840cca76616624a07aae37efd91a25ac6` |

Faucet claims landed, then the live run finished end to end on 21 Dec 2026. Balances verified onchain before burn: 0.012 Base Sepolia ETH and 20 test USDC at the sender address, recipient Stellar USDC balance 0.0000000.

| Step | Hash | Result |
| --- | --- | --- |
| Base Sepolia ETH faucet, 0.012 ETH | `0xfce3b87b1cf93c797b4d398d1330e1ca304e5b8c2394fccd8493e2b2967452fc` | gas funded |
| Circle faucet, 20 test USDC | claimed to sender address, balance verified onchain | 20 USDC before burn |
| Base approve 10 USDC | `0x58c61e1a72ce073c75553ff28c764ff14d507b43565464ffa519e0df35022004` | allowance set |
| Base burn 10 USDC with hook naming receptionist and escrow | `0x6bce16fa785762bf5a786ce39670af90547d15beb03dd04952f27e5b7cd3cbbf` | burned, 10 USDC left on Base |
| Iris sandbox attestation | complete after pending_confirmations polling | message and attestation recorded in testnet-state.json |
| Receptionist receive on Stellar testnet, mint into escrow | `dfa09e4ba24ea18c70d78052bfe0b9511fbe5a30ee9791662e8d9d67dad934be` | arrived 100000000 (10 USDC), funding_code 0, shortfall 0, escrow funded |
| Release to recipient | `58decf334e0af765e561aaa8c367dad647d43c33297ed3d5ab7ed9163496d51c` | code 0, paid 100000000 (10 USDC), shortfall 0 |

Final views after release: get_state 5 (Released), get_balance 0, get_shortfall 0. Recipient Stellar USDC balance 10.0000000, up from 0.0000000 before the run. Cross chain funding is proven end to end on testnet: Base burn, Circle attestation, Stellar mint into escrow, release.

EVM key custody: 1 EVM keypair generated locally, private key in `.keys/evm.json` with second copy `.keys/evm.backup.json`, both mode 600, verified against its address before use. Total custody now 8 keypairs: 7 Stellar, 1 EVM. No secret printed.

## Surplus sweep, nothing stays stuck

Run date: 21 Dec 2026. Script: `scripts/sweep.mjs`, record in `testnet-state.json` under `sweep`. Updated escrow wasm hash `9bfc3d47fb68572c1d3bb88f74acb0a2b5a81f08aacdaf702ec8993d14f00baa`, factory v3 `CCHBP6NROOVZJTWDK3W6TKRQI5UDMF6XN3QY22BQ6UZANIVCJV662QHS`, escrow `CCMXKUJJ6GDNNEIKKPJZ6UOD2GID5BJZRH4UXINLBANN7HX7Q5256QTI`.

Deal agreed 100 MANAUSD. Sender deposited 100, then an extra 25 was sent to the escrow by mistake. Escrow balance 125, surplus 25. The deployer, a third party, triggered `sweep`: 25 went back to the stored sender address only, sender MANAUSD 9615 to 9640, escrow back to exactly 100. Release then paid the agreed 100 to the recipient, recipient MANAUSD 200 to 300. Final views: state 5 (Released), balance 0, surplus 0.

| Step | Hash | Result |
| --- | --- | --- |
| Upload escrow wasm v3 | `c4d108393a327a561ad9b16f7cef5a7ff66c3cdd730052b04c7a47843629dcee` | wasm hash above |
| Deploy factory v3 | `e2b868f1c5fa6bf1d556d70a4702ec0db4048c33363423b445441321ffa1e5f5` | factory v3 above |
| Create escrow, 100 MANAUSD | `69b2ccff57054f215b401acdf02357c0182d3092d279bc9e724efd4a50861df9` | escrow above |
| Recipient accepts | `210c1767029aa3942a4f9e23b719e97b4720fc95bb9837c625adc701485d3330` | state Accepted |
| Sender deposits 100 | `656cf07f311cb7f950c1a2620aa9cb421c4bada9c141f5074eea2bfeadd70947` | state Funded |
| Extra 25 sent by mistake | `da6533aa5b29bfd32c2e6dad431f590de9fcc31c7471fe5a1c9abd6ec44409bf` | balance 125, surplus 25 |
| Sweep triggered by deployer | `1be6e57aeb6870a1bc138046d78a6301b0da86ae1f689877f8dacc506913a4dd` | returned 250000000 to sender only, escrow back to 100 |
| Release agreed 100 | `acb9d8d0fdf226a91eb601a2394581d86104c05ae2ccaf6effa2e972217c67fb` | code 0, paid 1000000000, final balance 0 |

## Referee panel split, live

Run date: 21 Dec 2026. Script: `scripts/panel.mjs`, record in `testnet-state.json` under `panel`. Factory v3 `CCHBP6NROOVZJTWDK3W6TKRQI5UDMF6XN3QY22BQ6UZANIVCJV662QHS`, arbiter panel `CBXQ7VVCDRGF4RZUAR46Y3JYPJBNEA4IDJ36534OT2ZIK2DODW3ZSE6G`, escrow `CBS2SPSDXSYGOIX25YZJYWAE5STA4SUTB6FXECILMGB7GGKPQDNAMCIB`.

Deal agreed 100 MANAUSD. Recipient accepted terms, sender deposited 100. Recipient opened a dispute. Referee 1 voted split 60 percent recipient and 40 percent sender (6000 basis points), not decided yet. Referee 2 voted the same split, second matching vote decided and executed payout in the same transaction: 60 MANAUSD to recipient, 40 MANAUSD back to sender. Split means the locked 100 is divided between the two sides by the panel decision, not everyone getting their money back in full.

Balances: sender 9640 before, 9540 after deposit, 9580 after payout (net minus 60). Recipient 300 before, 360 after payout (net plus 60). Final views: state 7 (Settled), balance 0, surplus 0.

| Step | Hash | Result |
| --- | --- | --- |
| Create escrow, 100 MANAUSD | `45df6c7e5ed75135723c38640c6a277615a078ddd13255efc57a08b9bcdb732b` | escrow above |
| Recipient accepts | `16d76ea2f3ca6736d57474c6a4e4cfd6a59fe80853f0a547a2709c02b682922a` | state Accepted |
| Sender deposits 100 | `bd289d6819d30272f830c4ebd67faa4f6186c5093c5952b1fb8f29b4af5b081c` | state Funded, balance 100 |
| Recipient opens dispute | `02f856a017bf56ed7ce4c4d23703bde5b320c890d18567a9805326042139d69f` | state Disputed |
| Referee 1 votes split 60/40 | `1d489d343b2c2760b03820cb24496521337d095620b733f3b65eb09775f27b3a` | decided false, one vote |
| Referee 2 votes split 60/40, payout executes | `a0346afbeec341cc5c4d4a09f16c4d01fc66c7f74bad4c0a64e2bda0d5aa92d8` | decided true, paid 60 recipient and 40 sender, final balance 0 |

## Referee silence timeout, live

Run date: 21 Dec 2026. Script: `scripts/timeout.mjs`, record in `testnet-state.json` under `timeout`. Escrow wasm hash `836564314d747bf911c3ea0dbc7486dc0b8c568acf14574c1344124a5035d197`, factory v4 `CBEXC3L7YZXHXMXCGKJTYZQB5FMKQTX6RJ47NSU7U4ZICJRMDOX5Z3R4`, arbiter panel `CBXQ7VVCDRGF4RZUAR46Y3JYPJBNEA4IDJ36534OT2ZIK2DODW3ZSE6G`, escrow `CBMIS33P3FTNAFHIUU5GSDVES2VSSF7U2N6II3K5AR6HZ4ESE5V7VAYS`.

Deal agreed 100 MANAUSD with a short 60 second dispute window and timeout rule split 50/50, both accepted by the recipient in the terms before deposit. Recipient accepted, sender deposited 100, recipient opened a dispute, and no referee voted at all. After the dispute deadline passed, the deployer, a third party, triggered `expire_dispute` and the agreed default executed: 50 MANAUSD to recipient, 50 MANAUSD back to sender. Referees cannot hold money hostage by silence.

Balances: sender 9580 before, 9480 after deposit, 9530 after timeout settlement (net minus 50). Recipient 360 before, 410 after (net plus 50). Final views: state 7 (Settled), balance 0, surplus 0.

| Step | Hash | Result |
| --- | --- | --- |
| Upload escrow wasm v4 | `8f27808b581b25d2ebfda6ba6f24e79a72e44579b52d014167fadca5e7822c7c` | wasm hash above |
| Upload factory wasm v4 | `c094996c8e87b564a71a8c3c7392157053cf68467ccc8c121ffbf3cf136b5ba9` | factory wasm hash `af5137082cbc06fb19ea246fc060203ef9f1ee652a92468e0990a505a3dc5c23` |
| Deploy factory v4 | `c608b86947797f0164836be8cab752d9b2e4ff22dfee35cd9e51e03a4d2587a5` | factory v4 above |
| Create escrow, 100 MANAUSD, 60 second dispute window, timeout split | `a90bbc5761273ebc40cd2579fc4e45f850a55312ee248ff4a8ab7e801dc2acad` | escrow above |
| Recipient accepts terms | `71b481d65666cee51e43fd578c79caa1976cece7d3252d75b6f13840b2987119` | state Accepted |
| Sender deposits 100 | `4c85a6f02ce4b0312aded714eafad019c47bef5be83b33456ea982e6533d0d25` | state Funded, balance 100 |
| Recipient opens dispute, no referee votes | `77eff6daabb322f534f681a447f7625f265409d727ee32e5fbe88d8372f5cdfc` | state Disputed, dispute clock started |
| Timeout settlement triggered by deployer after deadline | `cc5f732824646e782ca15eda916a0bfdb70c1eb26faaa81a80ea9a15dcda7fa5` | paid recipient 500000000 (50), sender 50 back, final balance 0 |

## SDK live proof

Run date: 21 Dec 2026. Script: `sdk/examples/live-proof.mjs`, record in `testnet-state.json` under `sdk`. Escrow `CBK7XTM2WXMLMCAFR4DMF3F5FGR7VDUQ3XSAKY7SJS5TI7VRKAVMT3ZG`, created, accepted, deposited and released through the JavaScript SDK only, 1 MANAUSD. CLI check `node bin/mana.mjs state --escrow CBK7XTM2WXMLMCAFR4DMF3F5FGR7VDUQ3XSAKY7SJS5TI7VRKAVMT3ZG` returned state Released (5), balance 0, shortfall 0, surplus 0, with no key loaded.

| Step | Hash | Result |
| --- | --- | --- |
| Create escrow, 1 MANAUSD | `f1ae813cddbbb8fd9923109e0e0f33c579f2337be02ddbaa4dbdf3d27e0a163d` | escrow above |
| Recipient accepts | `6a001a4be9e09fa6fecb48916735e272e7b7903e319481b9f6594aa89d39d599` | state Accepted |
| Sender deposits 1 | `f6c0487da80e1031519ee501df85b1a9ff8eb3f58f9e4de63c71702aecbbec16` | state Funded |
| Release | `0b7a7f351e180eb79d4767f15f17aa0618412e8ca5fd9ed82de5cbccc04f63d4` | code 0, paid 10000000 (1), final balance 0 |

## Waiting deals, accept and reject live

Run date: 21 Dec 2026. Script: `scripts/waiting.mjs`, record in `testnet-state.json` under `waiting`. Escrow wasm hash `445b08d46c34c3a48d7c27b52ceeac92a77a8f8e62be3d3764b010be749cbefb` (adds recipient `reject`), factory v5 `CCEW4IIM3IGYJULNEYLB3BA3D4H3JZV7SHG54GKKBOHPEPLDYJL6KJWD`, deploy hash `1ff0bbb90b50e72ab1a9f0d8f5f92e99f36de2e6ce16a5e5bd7854b4b4eeccd7`.

Fresh sender `GBZJWKYLSVJUMDGV25A7TPHHY6VJ5N4HFZJGYG46HQQ3QTPHDSEBSRA2` created two deals for fresh recipient `GCWT2MSMWZ44MF2RCAR3GBXTYPDE7MV5C2BDNI5A57242ABJB3LIIMVJ`: 100 MANAUSD escrow `CC7YZJCOED3PA427EEXSINYUZPJCAFGAODS35RA2AYY7O6RZT4VGJOZ5` create `6b48a37f379bb197a3981a8c884d01d2d7c45cad0cf1e328f96fe2159a11e485`, and 50 MANAUSD escrow `CCPBUINWZKHMRKRDNHTEGGL7KQ2I7QD5XFHYPT5SHQBTBZYBYUWUW2GT` create `6b5b5169b944e6c15bcedae60dba831093304bf4a33f62ff140bcb1554302adb`. A scan of the factory escrow list, reading terms and state per escrow and filtering by recipient address alone, found both waiting. No link and no local record used.

Recipient accepted the 100 deal: `d1799c5ed81390f5c714d612e02d5011ac012871d0289bb5d0be31fe02410e9a`, state Accepted. Recipient rejected the 50 deal: `b2c12de9b814376087bb5a47112c7b1ded692c01847b21dd4fba3dcf4a04a08e`, state Cancelled. Sender deposit on the rejected deal was blocked onchain.

## Step 5 dispute, referee panel, timeout, sweep, live

Run date: 21 Dec 2026. Script: `scripts/step5.mjs`, record in `testnet-state.json` under `step5`. Factory v5 `CCEW4IIM3IGYJULNEYLB3BA3D4H3JZV7SHG54GKKBOHPEPLDYJL6KJWD`, arbiter panel `CBXQ7VVCDRGF4RZUAR46Y3JYPJBNEA4IDJ36534OT2ZIK2DODW3ZSE6G`. Referee votes signed server side by the Supabase `mana-fund` vote action, referee secrets in Supabase secrets only, guards: escrow format, referee 1 to 3, whole percent split, state Disputed, arbiter matches Mana panel, window still open, dispute exists and not decided.

Deal 1 escrow `CCNIOYOM2YSGBHXLJ6GO6HFDPJKZNSIBKYUGZM7E36LYWT4RP2ABGXL3`, 100 MANAUSD. Sender deposited 100, sent extra 25 by mistake, escrow 125, surplus 25, sweep returned 250000000 smallest units to sender only, escrow back to exactly 100. Sender opened dispute. Referee 1 voted recipient 60 percent, not decided. Referee 2 voted the same, decided and paid recipient 60, sender back 40, referees 0. State 7 Settled, escrow 0, sender 940, recipient 1060.

Deal 2 escrow `CBFZ653KURYQYMHOCST2XDA2WC2K7Z6QVLADOVKLZZ4IFZRNOAZFHIBY`, 100 MANAUSD, dispute window 60 seconds, timeout rule split 50/50. Recipient opened dispute, referees stayed silent, window passed, `expire_dispute` paid recipient 50 and sender back 50, referees 0. State 7 Settled, escrow 0, sender final 890, recipient final 1110.

| Step | Hash |
| --- | --- |
| Deal 1 create | `104d579450ce425012dfb2cc1046466cb0b69e24b911bf532368fcfecf276ef1` |
| Deal 1 deposit | `5aad63aeec54d56467cf0818bdae8e53b6ef6a36fae4ded45cabc7ce2233f39d` |
| Extra 25 by mistake | `d8bdc91962b110888651bb3ed1d65c458c87042199f3d91f2481267531b8dd8b` |
| Sweep surplus to sender | `0e6c3dc42f44f3d8c4454e9188f9c937d42bff5dc8b601b65d3ed4dd177531ba` |
| Dispute opened | `a90bdc52383893dd07df14459fa7b0b35074b31c589f43d673b5a5f186d3ba52` |
| Referee 1 vote recipient 60 percent | `c6991715a579b5729702db7223e81cd37d1d94f213739394d6356b34375b9558` |
| Referee 2 vote, settled 60 and 40 | `b46ccb88da9f06cb8de018697d6e0ae8f4b07811000b63fa7e84bc6e9424ff22` |
| Deal 2 dispute, 60 second window | `87eaee1616136c030e3c31ded65192035f429f3b54cd170a28d03dd745289a84` |
| Timeout split 50 and 50 | `eed54a0607f393ed9a79c42083968eb7b0e0558772af510477a464b9f3bf35eb` |

## Review fixes live

Run date: 21 Dec 2026. Script: `scripts/review-fixes.mjs`, record in `testnet-state.json` under `reviewFixes`.

Factory v6 contract address: `CA7VWBSMOYXSNJ4SOJIQWHYKNXX3OEJ7AJ6WXHJ3V5UGL66R5T7UKEPF`, deploy `28f7bb0f671daff392dca4b4fbd19c413a656c2600162c5b2b952be1c588b094`. Arbiter v2 contract address: `CCJCJ5ESZ4SU6LRETMDC2YTGECNHE77UT3I4RCXVR5HBAX25EJGYVS4X`, deploy `9ccd3e257a8a338bb2d908b57b0b5b3e4555230705ded5c274edb7caa59a9af4`. Receptionist v2 contract address: `CDVRNEMQX7XLK6PTXZLN7FD7PGRHFBRYJD6RDW3NAIQMQEKQ3LJQOYNG`, deploy `51631565ddc8eac481fd9d9f37a92df9265dcd0f5e285937567ae1fd3c7e4b79`. Wasm hashes: escrow `cd98301c427ea9f9feb3f054780ba6ce57974e83af28b7abef249a727f66f9db`, arbiter `bd90016b6240b71ae62e6b0a8a5d2c93b46c4255aae17d72b8f15568980b3b05`, factory `c5127685b1bf85dcd411e44caccf06085b27107f157f4ab02678e6ae2b9d3b3d`, receptionist `266f2af654c17d8b4b383176a1fb60c0ca342b5ba35ee6705a56861c7edd26f2`.

Proof escrow `CB3CDVPV3IDYEZPONYCHHDFBW7AM56J5NFDM2PEXI6TEODCMWBKZKUTA`: create `ad647a45bd95d7f03f47bae23a43714df926047bb9ceffb60ca508c70f8f7087`, accept `eed61147eb3f6377a1221a3d1bb073f1ec396a33c2950aaf38f78c88124aab8e`, deposit 100 `5692e5093d4055501be4a529cde79519fad4de50abc222558ff6f38285b609a6`, issuer clawback 30 `9db5ef39ad465cf7eb25e816f2a976483841ea9cc591e0947e485fd443284ce9`, dispute detected shortfall code 1 and opened cure `fde27f8d238bb382ff1631a878fb11ef36efe42aaecc6cabbdb377f6d6a9ec98`, cure 30 `56be7cec85fb15dacfdc98e71ea88d8e83fae942f2252d6b9cac74eb4d588327`, dispute `c872c22a4e1c5b8d5b267bfbd8121209f9053874fbdb192c402ec79d29e5800d`, referee votes 60/40 `06dc0f706fbf52d78a1802f9c60dd5953a87648f1444a1052e3cfe6770d1f694` and `1f20ac63fd943c6eba0a7f6059a732949df66d690bc8e4b4323c3d107b7c8228` with recipient frozen. Sender paid 40, recipient pending 600000000 smallest units, sweep while pending returned 0, claim while frozen paid 0, recipient unfrozen, claim pending paid 600000000 `755d61b3a53d1f841c477d90ae16f25492554732df68469984dec7f5a4c0e170`. Final state Settled, escrow balance 0, pending 0. Sender 9529.0000000 to 9439.0000000 MANAUSD, recipient 411.0000000 to 471.0000000 MANAUSD. Factory count 1, first page contains proof escrow.

Receptionist direct send sweep: 1 USDC sent direct `63027881e436c034eac2abeeb2ad5a28c9d389c67d3981b47b5c22f5a912aa14`, owner sweep returned 10000000 smallest units `ed0ad39bdb9818e4b1cc9941bf9004a4e4a2b77516e8ac752127853b92d89293`, returned to pool `d4fd81bdbf51118559a80959dbe05a43894b26342cc2da5802231499d8912e1b`.


## Second review fixes live

Run date: 22 Dec 2026. Script: `scripts/review2-fixes.mjs`, record in `testnet-state.json` under `review2Fixes`.

Factory v7 contract address: `CA2WHSXUL3PJQGWXTUX62DXKUDHJNG4W3ZUI7SEDKU6VH3RKVQH5XWGI`, deploy `f7aed59369a5cdab2791bed92b566f940927cdf0cdccf21b88856f9900e61c4f`. Arbiter v2 unchanged contract address: `CCJCJ5ESZ4SU6LRETMDC2YTGECNHE77UT3I4RCXVR5HBAX25EJGYVS4X`. Receptionist v3 contract address: `CBOGIAFA5RNQVSBGAE62GGLJEBVCFNM7EQHQNDQTD7OJ23YJPZLAWBAB`, deploy `883102bbab8679102a6e62e9c87ad5a3e56ee1b1eb4b1cc8d5ec0f4a97ca52c2`. Wasm hashes: escrow `4d5ba73802225013daca42d4f6fee7fdd975f1efdc57f8ab16445e2de209bd0f`, factory `ba4978ea852df5baa9d8c745b67f515d68f4bb6befaec8f5b1a329ec85cadbc2`, receptionist `fcf591b78e0971d924215531930311bb44ef51971e7dbe9cb2dac6fe326bb593`. Factory v7 has paged escrow reads only, no unbounded `get_escrows`. Page scan keeps factory v7, v6, v5 and v4 for existing deals, with unbounded fallback only for older factories.

Proof escrow `CDCXMDDSAY2IYSDM7W7M5IUAZHJQRCTV4ZD5H2EHTYVM7E5YV242YDS6`: create `6578ae9eb0fe793f6ab1f7dc4ee34b7671ef8c292f60d576a310ac1f63e20877`, accept `fd1358b00f348d1d82ab9b04126980adaf3ad38c142e62688147bd661caeb58a`, deposit 100 `f1694e425fed7a1a6a70eb2a4a9ff5c67274d70fae320ab178e0c2182d76b66e`, dispute `269e0ec99a03a5d5deaaec3de344e5edfb80ba614032dc1310f2fcfc6e5fbc89`, referee votes 60/40 `846ef48625507c98b3ad5c30c14543b30a72eba433eb28ee6c47bb938686db2b` and `c8aab45affe6e4c7e39bcf11e560973a8e21a572d923594896de1f12d7def343` with sender and recipient frozen. Pending recipient 600000000 smallest units, pending sender 400000000, claim while frozen paid 0. Issuer post settlement clawback 30 `185e58acc6e87b54acd170da26f1588dbd91a4a3a00499d77a8f0c6136ee526b`, escrow left 70 against 100 pending. After unfreeze claim pending paid 700000000 `b4ec522cc9eec94d69186d12b74cc386b1fdd5bf6e45264a9ce1fcaa5368e811`: recipient 42, sender 28. Pending after claim recipient 180000000, sender 120000000. Final state Settled, escrow balance 0. Sender 9439.0000000 before deal to 9339.0000000 after deposit to 9367.0000000 after claim. Recipient 471.0000000 to 513.0000000 MANAUSD. Factory count 1, first page contains proof escrow.

Pool claim durable guard: prior 21 claimants backfilled with manageData markers on pool account `81016284e1de6178ed91f319ecdf07cc9a6dff25f9b4bdb3baf3a7f783cb53a5`. Supabase `mana-fund` version 9 ACTIVE writes SHA-256 address marker in same transaction as 4 USDC payment and checks marker before balance. Fresh wallet `GBYSZUAGA2MG4UJCIRFOADDEKHMKGGIQUJEITEM72XB6SSXBOXNF5ZZV` claimed 4 `3235000ee811c1dfcc7e06f93315d7123fea12f94d327f4f71437cba35e90610`, second claim refused 409 already claimed, pool 249 test USDC, markers 22.

## Third review nit fixes live

Run date: 22 Dec 2026. Script: `scripts/review3-fixes.mjs`, record in `testnet-state.json` under `review3Fixes`.

Factory v8 contract address: `CBBDSLS5GIBDR6BFUMJ2UOZ73WDVNU6NYLLKVY3GNA425KUUWEMARE72`, deploy `7c83c33437007c902673b321391130b743723469afeee77e142b494c9e7bdd29`. Arbiter v2 unchanged contract address: `CCJCJ5ESZ4SU6LRETMDC2YTGECNHE77UT3I4RCXVR5HBAX25EJGYVS4X`. Receptionist v3 unchanged contract address: `CBOGIAFA5RNQVSBGAE62GGLJEBVCFNM7EQHQNDQTD7OJ23YJPZLAWBAB`. Escrow wasm hash `b90f42f9ca72b5b09af0ab7d3df11d60183da6004704eb1f81a08ce8717c94ca`, factory wasm hash `ba4978ea852df5baa9d8c745b67f515d68f4bb6befaec8f5b1a329ec85cadbc2`. Page scan keeps factory v8, v7, v6, v5 and v4 for existing deals.

Proof escrow `CADJMT4AWTWBLZHRGU765WEYYJTX5PCPDK5XFP4R7KTLWA5XRTCSSCU7`: deposit 100, dispute, referee votes 50/50 with sender and recipient frozen, pending recipient 500000000 smallest units and pending sender 500000000. Issuer clawed back 999999999 smallest units `581b817714731e82a4c11aa308b1c95f57028d5bf16d4e8a022b4cea581cb595`, leaving 1 stroop against 100 pending. After unfreeze claim pending paid that 1 stroop to recipient by largest remainder, recipient on a tie, `e119b77159f0191badcd6db2f13ea9e2c777b220dedf1c8f5a5346e39ce60784`. Pending after claim recipient 499999999, sender 500000000, escrow balance 0, state Settled.

## Attested build contracts live, StellarExpert validation pending

Run date: 22 Dec 2026. Script: `scripts/verified-build.mjs`, record in `testnet-state.json` under `verifiedBuild`. GitHub Actions run [50936823687](https://github.com/iamsuperfly/mana/actions/runs/50936823687), commit `29717ee576f9dc1f4abfc068a88ddbe0b1f9bf3c`. Builds, attestations and releases succeeded, and the exact attested release Wasm files were deployed, no rebuild. Registration history: run 1 posted to the StellarExpert public (mainnet) validation endpoint and returned 400 for these testnet contracts. Run 3 posted to the testnet endpoint with string `jobId` (`build`) and string `runId` and registration passed. Run 4 tried numeric `jobId` and `runId` and returned 400, so numeric IDs are wrong for this endpoint. Run 5, [50947011265](https://github.com/iamsuperfly/mana/actions/runs/50947011265) at commit `61292c03bef1eb3e43eca192ba1a9d62ee2e9da3`, restored string IDs on the testnet endpoint, all 4 jobs passed, and StellarExpert responded `{"ok":1}`. That response means the validation request was accepted into their queue. At last check on 22 Dec 2026 none of the four contract pages showed a `Source code` row and the StellarExpert API returned no `validation` field for any of them, so the request is either still queued or was dropped on StellarExpert side. Source validation display is pending there. Do not claim the explorer source link until the `Source code: iamsuperfly/mana` row appears. Run 3 and run 5 Wasm hashes match the deployed contracts exactly, and deployed Wasm metadata contains `source_repo: github:iamsuperfly/mana`, so no redeploy is needed for validation to attach. Tests at this state: 47 contract tests pass, 0 failed (31 escrow, 3 arbiter, 2 factory, 11 receptionist). SDK tests: 4 pass, 0 failed.

Factory v9 contract address: `CBCOBOIH32P36NCFLUQFC2DMBDQ7L7S4K4PWRRB32VT7JPWAIKJNACYP`, deploy `363b927167150418e4dc8cfde6a133df8a579a38590e0d8c23c83e08acabaf2a`, Wasm `06364a75d457e1f637c8e9eb248846dd7037f67302185aa15ea799b766e74322`, upload `09d0deb70b24da29f8be0604fde2c5c0b49c60c825e09d6366041fed0a4a881c`, release https://github.com/iamsuperfly/mana/releases/tag/verified-29717ee576f9-mana-factory-cli30.1.0, explorer https://stellar.expert/explorer/testnet/contract/CBCOBOIH32P36NCFLUQFC2DMBDQ7L7S4K4PWRRB32VT7JPWAIKJNACYP.

Arbiter v3 contract address: `CBHSYXVNLTMHYFRKG4Z3E2D7PDL4E5VOTMYZGFTTA2RF6SIJPWFEUFCV`, deploy `9ffbf4b9f74d57e4af0174316e83c1c96718a5293e04d7cf752a7230d96616bc`, Wasm `4bd29cbe22ac9f0feda6dbe6e53f7fa5f0eb4a1944353970bac171fff1e02fed`, upload `57653b5354c0754a72be3d488fd78ec6a3b0c53641e213ae654af4f18d7f5720`, release https://github.com/iamsuperfly/mana/releases/tag/verified-29717ee576f9-mana-arbiter-cli30.1.0, explorer https://stellar.expert/explorer/testnet/contract/CBHSYXVNLTMHYFRKG4Z3E2D7PDL4E5VOTMYZGFTTA2RF6SIJPWFEUFCV.

Receptionist v4 contract address: `CCGDWBXCOPLR5TEVSQWIDBINCNHX4QUS2ISOUHBPB2LWQLXUY5IKPLAG`, deploy `98bccddcd581f13c1db1a1bbde53de239fede90a0c5a1de4abb08bf8b8847f66`, Wasm `9410a8a535c35f0374934ae35762887d5662ab9f5974d78320f576f828705c2a`, upload `265b5a5052d399198920430777dc75da09b2540fcb574b355c5d05e11bba5492`, release https://github.com/iamsuperfly/mana/releases/tag/verified-29717ee576f9-mana-receptionist-cli30.1.0, explorer https://stellar.expert/explorer/testnet/contract/CCGDWBXCOPLR5TEVSQWIDBINCNHX4QUS2ISOUHBPB2LWQLXUY5IKPLAG.

Escrow Wasm `05f870ece25f62408736ca6a13423d435eb6104295d3137947b4b05b8feb7005`, upload `3685819910cdb7dbc849db013345314dc9afac8210e33845463065a45cc49af9`, release https://github.com/iamsuperfly/mana/releases/tag/verified-29717ee576f9-mana-escrow-cli30.1.0. Example escrow contract address: `CDEOONPBACXIMV4LBPW2JOY2UCN7KWSXDXK2MAOF4NSIVV5MIWZHQK3P`, explorer https://stellar.expert/explorer/testnet/contract/CDEOONPBACXIMV4LBPW2JOY2UCN7KWSXDXK2MAOF4NSIVV5MIWZHQK3P. Create `3d9e7ea123126ae4287b480dae7ddff703861f6c09c2aad3f879b6eaa9bec279`, accept `431c5d588cdaca21c1bae1bf02ae39999b6265dc149a4542622d19f741f17667`, deposit 100 `4c72f9b46fad7cb1a7a77c242dd9db861099813c6f2ad387d74ec83d4f39c8af`, release `2ef900332a97f925fce3f20ab043c8f858fc1121746afc9fcb16feb505223a50`, code 0, paid 100, shortfall 0, final state Released, escrow balance 0. Sender 9267 to 9167 MANAUSD, recipient 513.0000001 to 613.0000001 MANAUSD. Factory count 1, first page contains example escrow. Page scan keeps factory v9, v8, v7, v6, v5 and v4. Supabase vote allowlist keeps arbiter v3, v2 and original panel.



## Current contracts live money proof

Run date: 22 Dec 2026. Script: `scripts/current-proof.mjs`, record in `testnet-state.json` under `currentProof`. Current contracts only: factory v9 contract address `CBCOBOIH32P36NCFLUQFC2DMBDQ7L7S4K4PWRRB32VT7JPWAIKJNACYP`, arbiter v3 contract address `CBHSYXVNLTMHYFRKG4Z3E2D7PDL4E5VOTMYZGFTTA2RF6SIJPWFEUFCV`, receptionist v4 contract address `CCGDWBXCOPLR5TEVSQWIDBINCNHX4QUS2ISOUHBPB2LWQLXUY5IKPLAG`.

Fresh sender address `GAFD4HS3FZQNEPKFKGADJDHSQM536KBJADWXCW5LPOY3LDA3MQQNCKPE` and fresh recipient address `GDKUD5BI22AXG2Z34JESWVYMGTCAZHEFDUZ2CDJ2QSOT7VG4547N7VD5` were funded like judge wallets: 1,000 MANAUSD and 4 test USDC each. Fresh keys are kept outside the repo in mode 600 key custody with backup. Balances before all flows: sender 1000.0000000 MANAUSD and 4.0000000 USDC, recipient 1000.0000000 MANAUSD and 4.0000000 USDC. Balances after all Stellar flows: sender 500.0000000 MANAUSD and 4.0000000 USDC, recipient 1470.0000000 MANAUSD and 5.0000000 USDC. The 30 MANAUSD difference in total is the issuer clawback burn in the cure flow, and the extra 1 recipient USDC arrived through current receptionist v4 CCTP funding. Waiting accept deal was left Accepted with no deposit, so no money moved there.

### Normal release, current factory

Escrow contract address `CB2Q7QIN4F7W2AAOH2D7M2BZPVL527UGPTLJLRLPHDP76XBUT7DP3F3X`. Create [`e6644b29474fe5f4be618c3aa43488c9c7efb075d93aec2235e42670be0a9d17`](https://stellar.expert/explorer/testnet/tx/e6644b29474fe5f4be618c3aa43488c9c7efb075d93aec2235e42670be0a9d17), accept [`5aa9242affe9074ae894f8d5c2136c2ef447c81c5c7eac8b21b2e09122fe655e`](https://stellar.expert/explorer/testnet/tx/5aa9242affe9074ae894f8d5c2136c2ef447c81c5c7eac8b21b2e09122fe655e), deposit 100 [`537b6987bc8f1c567ce5af7620176f7eee73cdf0c97430d6c56b9d49817800f9`](https://stellar.expert/explorer/testnet/tx/537b6987bc8f1c567ce5af7620176f7eee73cdf0c97430d6c56b9d49817800f9), release [`d6659de907ee96900d8e22c2df301aaef9bfa18fbf67d0ee9dd3610862636c6b`](https://stellar.expert/explorer/testnet/tx/d6659de907ee96900d8e22c2df301aaef9bfa18fbf67d0ee9dd3610862636c6b). Release code 0, paid 1000000000 smallest units, shortfall 0, state Released, escrow balance 0. Balances before: sender 1000.0000000 MANAUSD and 4.0000000 USDC, recipient 1000.0000000 MANAUSD and 4.0000000 USDC. Balances after: sender 900.0000000 MANAUSD and 4.0000000 USDC, recipient 1100.0000000 MANAUSD and 4.0000000 USDC.

### Clawback cure, current factory

Escrow contract address `CCNZ2SQKZ5CP3ZG66R7MYVY27FWNW4P6E7ETGYTPTWQ43ZYEOIG3VDQK`. Deposit 100, issuer clawed back 30 [`80638d29acd6e3eaefbcc4dbfffc60e7f1c81eae0b86f85cd9ab3f9695aafe17`](https://stellar.expert/explorer/testnet/tx/80638d29acd6e3eaefbcc4dbfffc60e7f1c81eae0b86f85cd9ab3f9695aafe17), release refused code 1 shortfall 300000000 paid 0 [`1068ccfa3d4389ee2260a26dc4e7141adf6c0aa0dea26876c627c26ca4226166`](https://stellar.expert/explorer/testnet/tx/1068ccfa3d4389ee2260a26dc4e7141adf6c0aa0dea26876c627c26ca4226166), sender cured 30 [`27ca9f2d43f0d4138f2eee047553159fcacd5395fd7372631ed4e46c4717a54c`](https://stellar.expert/explorer/testnet/tx/27ca9f2d43f0d4138f2eee047553159fcacd5395fd7372631ed4e46c4717a54c), release paid full 100 [`0b38dcaec2f7260b23ded5bb669a3191f29f4ead5ba2bf70129f579c520fe8e5`](https://stellar.expert/explorer/testnet/tx/0b38dcaec2f7260b23ded5bb669a3191f29f4ead5ba2bf70129f579c520fe8e5). State Released, escrow balance 0. Balances before: sender 900.0000000 MANAUSD and 4.0000000 USDC, recipient 1100.0000000 MANAUSD and 4.0000000 USDC. Balances after: sender 770.0000000 MANAUSD and 4.0000000 USDC, recipient 1200.0000000 MANAUSD and 4.0000000 USDC.

### Dispute split, current arbiter

Escrow contract address `CA4LKXIDW32MWYC2SJBTW7F3UK2FZ6RE33NDUV76ZDKG6IJ6DSS77B2E`. Deposit 100, dispute [`14b475cdc857caa3312abce612d2a6481f949c954f7cdf0ff9834f9384b48414`](https://stellar.expert/explorer/testnet/tx/14b475cdc857caa3312abce612d2a6481f949c954f7cdf0ff9834f9384b48414), referee 1 vote recipient 60 percent [`8057946875b3168f01afca76a5169dc3470e2a926a73824ad5de67447ef21309`](https://stellar.expert/explorer/testnet/tx/8057946875b3168f01afca76a5169dc3470e2a926a73824ad5de67447ef21309), referee 2 matching vote settled recipient 60 sender 40 [`cbdbb2254908ecf7e599a612f3ad9183643b223517dc00939b73eeb57145186b`](https://stellar.expert/explorer/testnet/tx/cbdbb2254908ecf7e599a612f3ad9183643b223517dc00939b73eeb57145186b). State Settled, escrow balance 0. Balances before: sender 770.0000000 MANAUSD and 4.0000000 USDC, recipient 1200.0000000 MANAUSD and 4.0000000 USDC. Balances after: sender 710.0000000 MANAUSD and 4.0000000 USDC, recipient 1260.0000000 MANAUSD and 4.0000000 USDC.

### Referee silence timeout, current arbiter

Escrow contract address `CAE5USKXQZUIRQ3VBRFXW6QEZ3WESWRKT4LCJ5HU55LHW75XIVRWWVCF`. Deposit 100, 60 second dispute window, dispute [`1dca7dc9cb769c61937f2cc8099da3772b21f27d8c1f8b82193cec5da5a7d5b9`](https://stellar.expert/explorer/testnet/tx/1dca7dc9cb769c61937f2cc8099da3772b21f27d8c1f8b82193cec5da5a7d5b9), zero votes, timeout split paid recipient 50 sender 50 [`45d2b410b0dd5c17cc069df699c31a9645127b54fb797292a0c9f58fadb569c9`](https://stellar.expert/explorer/testnet/tx/45d2b410b0dd5c17cc069df699c31a9645127b54fb797292a0c9f58fadb569c9). State Settled, escrow balance 0. Balances before: sender 710.0000000 MANAUSD and 4.0000000 USDC, recipient 1260.0000000 MANAUSD and 4.0000000 USDC. Balances after: sender 660.0000000 MANAUSD and 4.0000000 USDC, recipient 1310.0000000 MANAUSD and 4.0000000 USDC.

### Sweep extra and wrong asset, current factory

Escrow contract address `CC2K5JR33TQMVFGV45DRAM4QMSIBRHIILSDS2U3VSQ6ZTJJMOXH377ZS`. Deposit 100, extra 25 MANAUSD sent by mistake [`fab3490d5fcfdfc1b6f28f2e130ce198cf58e384eeb1f6657103c3fa701fa86b`](https://stellar.expert/explorer/testnet/tx/fab3490d5fcfdfc1b6f28f2e130ce198cf58e384eeb1f6657103c3fa701fa86b), wrong asset 1 USDC sent [`b723c8297340ff02b8b417e1dd2b68f7096a0d5a940d01c6fb5a9eca328dec9a`](https://stellar.expert/explorer/testnet/tx/b723c8297340ff02b8b417e1dd2b68f7096a0d5a940d01c6fb5a9eca328dec9a), surplus before sweep 250000000 smallest units. Third party sweep returned 25 MANAUSD to sender only [`251c19ac920c35d2c41455c733cb1858bbcce627c6faeb74787a1f57489eb3eb`](https://stellar.expert/explorer/testnet/tx/251c19ac920c35d2c41455c733cb1858bbcce627c6faeb74787a1f57489eb3eb), sweep_other returned 1 USDC to sender only [`1c6c0d06a324b1a9301ec3f7b4a6abe4168d0b0149f7cd382ce5c5e75d7fffa5`](https://stellar.expert/explorer/testnet/tx/1c6c0d06a324b1a9301ec3f7b4a6abe4168d0b0149f7cd382ce5c5e75d7fffa5), release paid locked 100 [`ef868441eeb3adf9cd6103006ac1cc377e7affab2e72af4dcb2edc2b32710fe7`](https://stellar.expert/explorer/testnet/tx/ef868441eeb3adf9cd6103006ac1cc377e7affab2e72af4dcb2edc2b32710fe7). State Released, escrow balance 0. Balances before: sender 660.0000000 MANAUSD and 4.0000000 USDC, recipient 1310.0000000 MANAUSD and 4.0000000 USDC. Balances after: sender 560.0000000 MANAUSD and 4.0000000 USDC, recipient 1410.0000000 MANAUSD and 4.0000000 USDC.

### Waiting accept and reject, current factory

Factory count was 8 when scanned. Scan by recipient address alone found 2 waiting deals. Accept escrow contract address `CCOVCIZFZ44MAJVUWBUFE5AJNGCGQ3KVZUK6YRSHQWEVU2HFL3Q2PPCS`, accept [`8f459a559f28220f5a50130362b61cfb8ce8fde8885a550cf7eccea464642d1f`](https://stellar.expert/explorer/testnet/tx/8f459a559f28220f5a50130362b61cfb8ce8fde8885a550cf7eccea464642d1f), state Accepted, no deposit. Reject escrow contract address `CAT2TVD4WXL3OU6BNSKMMJVDIOLRMILHSQQU4KJYNQAHTNILLBCV6NZF`, reject [`c475809ba3a313244d2239584aac8531aaa1dc4552775996cd57cfa5a9b88e04`](https://stellar.expert/explorer/testnet/tx/c475809ba3a313244d2239584aac8531aaa1dc4552775996cd57cfa5a9b88e04), state Cancelled, deposit on rejected deal blocked onchain. Balances before and after unchanged: sender 560.0000000 MANAUSD and 4.0000000 USDC, recipient 1410.0000000 MANAUSD and 4.0000000 USDC.

### Frozen pending claim, current arbiter

Escrow contract address `CD47TA3ZKTVHF3HQ3UMBTOVIVOIDUOALCCLL2UOBG4MX7KC5NTKMBMOU`. Deposit 100, dispute [`6b69e267b10ed9f9fdd9bd12850c35282b5bdb9aaa106276ad7c7cc9b7884207`](https://stellar.expert/explorer/testnet/tx/6b69e267b10ed9f9fdd9bd12850c35282b5bdb9aaa106276ad7c7cc9b7884207), recipient frozen by issuer, referee votes 60/40 [`ce52eae93d51910b3ea14a72e792ff3f911fe04b86a457231d620012944982b4`](https://stellar.expert/explorer/testnet/tx/ce52eae93d51910b3ea14a72e792ff3f911fe04b86a457231d620012944982b4) and [`510c99c256404036773372fa3c08345055bb584d0546510bbe0dd0fccd01022d`](https://stellar.expert/explorer/testnet/tx/510c99c256404036773372fa3c08345055bb584d0546510bbe0dd0fccd01022d). Sender paid 40, recipient pending 600000000 smallest units, sweep while pending returned 0, claim while frozen paid 0. Recipient unfrozen, claim pending paid 60 [`864daf612ebe59f2ccf20120b57dd526c9d90db3df6bb0e985c5c134e6df639a`](https://stellar.expert/explorer/testnet/tx/864daf612ebe59f2ccf20120b57dd526c9d90db3df6bb0e985c5c134e6df639a). Pending after 0, state Settled, escrow balance 0. Balances before: sender 560.0000000 MANAUSD and 4.0000000 USDC, recipient 1410.0000000 MANAUSD and 4.0000000 USDC. Balances after: sender 500.0000000 MANAUSD and 4.0000000 USDC, recipient 1470.0000000 MANAUSD and 4.0000000 USDC.

### CCTP funding, current receptionist v4 and factory v9

Escrow contract address `CCWX5U6VVWSZXIMVPC3M7426FUYTNIBBVRJM7XE42WC6X3LP3RKRHN7B`, created through factory v9 for 1 USDC with arbiter v3. Create [`aa34b49f710a7c0d6f3722df25034b581b2707dc63d2649f909206aadf6eefe5`](https://stellar.expert/explorer/testnet/tx/aa34b49f710a7c0d6f3722df25034b581b2707dc63d2649f909206aadf6eefe5), recipient accept [`d64496cee2928af10bceced7b8005fa96630c3abe6f5bc39f129442be77b123a`](https://stellar.expert/explorer/testnet/tx/d64496cee2928af10bceced7b8005fa96630c3abe6f5bc39f129442be77b123a). Base Sepolia sender address `0xe855a83c942BbC8349F5BdBbF670dD2BF9a3d3d1` was verified before burn at 20.000000 test USDC and 0.011997994228602014 ETH. Approve 1 USDC [`0x3351f33c8b2a2f1ee6d0f7654f8c5550e81bea4be858af8337b2e4ec486265cd`](https://sepolia.basescan.org/tx/0x3351f33c8b2a2f1ee6d0f7654f8c5550e81bea4be858af8337b2e4ec486265cd), burn 1 USDC with hook naming receptionist v4 `CCGDWBXCOPLR5TEVSQWIDBINCNHX4QUS2ISOUHBPB2LWQLXUY5IKPLAG` and the escrow [`0xb5d3ee830e1547d6500c061dc282849ca2b42510e5a0f8f068c228949f514462`](https://sepolia.basescan.org/tx/0xb5d3ee830e1547d6500c061dc282849ca2b42510e5a0f8f068c228949f514462). Circle attestation completed after pending confirmations. Receptionist v4 receive minted and forwarded into escrow in one invocation [`f7a02be1362584c7e2912a41471983d664585bfb8e98f5eb93e545b01cf81e3e`](https://stellar.expert/explorer/testnet/tx/f7a02be1362584c7e2912a41471983d664585bfb8e98f5eb93e545b01cf81e3e), arrived 10000000 smallest units, funding code 0, shortfall 0. Release paid recipient 1 USDC [`31d2e5a738f057f21b18533bdb00983b205080190899f67e148df1cab2f4d363`](https://stellar.expert/explorer/testnet/tx/31d2e5a738f057f21b18533bdb00983b205080190899f67e148df1cab2f4d363), code 0, paid 10000000, shortfall 0, state Released, escrow balance 0. Balances before: Base sender 20 test USDC, Stellar sender 500.0000000 MANAUSD and 4.0000000 USDC, recipient 1470.0000000 MANAUSD and 4.0000000 USDC. Balances after: Base sender 19 test USDC and 0.011996969948806794 ETH, Stellar sender unchanged, recipient 1470.0000000 MANAUSD and 5.0000000 USDC.

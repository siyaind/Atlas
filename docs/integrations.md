# Local integration record

Reviewed on 12 December 2026. Public references below are read-only documentation and source pages. Atlas has no connection to a public chain, wallet or faucet. No public transaction was used to check compatibility.

## What executes locally

| Component | Implementation and scope |
| --- | --- |
| Gno runtime | The [Gno v1.8.1 release](https://github.com/gnolang/gno/releases/tag/v1.8.1) identifies commit `296f29ac3`. Atlas uses the Gno 0.9 language target, [gnodev local](https://docs.gno.land/resources/gnodev/) for block production, Gnoweb and RPC, and [gnokey](https://docs.gno.land/users/interact-with-gnokey/) for simulations and signatures. Unit tests run with the [Gno test runner](https://docs.gno.land/resources/gno-testing/). A unit test never establishes inclusion in a block. |
| Native balances | Local genesis balances belong to disposable signing accounts. Native transfers into the realm back cash and local wrapped inventory. Cash withdrawals use the Gno banker. The network charges and [storage deposits](https://docs.gno.land/resources/storage-deposit/) are local costs, separate from LP pricing. |
| Atlas protocol | [Core realm](../chain/atlas/core.gno) at `gno.land/r/atlas/atlas`, checked [math](../chain/math/fixed.gno), [Wide](../chain/wide) and [Active](../chain/active) receipt realms. Deposits, escrows, transfers, loans, liquidation, priority claims, leverage, project decisions and accounting run in Gno. The receipt realms share the core ledger. Local registration and signer restrictions constrain the GRC20 surface. |
| Simulated market | The [fixture realm](../chain/fixture/market.gno) calculates exact-input output, restricts recording to Atlas on local profiles and stores issuance, swap and LP checkpoint data. [Liquidity accounting](../chain/atlas/liquidity.gno) owns synthetic reserves, allocations, stakes, timed accruals, charges and exit entitlements in the same transaction. Simulations execute in Gno, including failure paths. |
| Local integration client | [Ledger service](../server/ledger.mjs) pins the chain and loopback transport. It signs reviewed actions with disposable keys and queries transaction results. Realm snapshots and native accounts are read independently of browser storage. No hosted indexer or market-data service is needed. |

## Token units

| Quantity | Integer basis and reference |
| --- | --- |
| GNOT | The [Gno glossary](https://docs.gno.land/resources/glossary/) defines 1 GNOT as 1,000,000 ugnot. Gas, storage and native transfers use ugnot. |
| wugnot | [Wrapped token source](https://gno.land/r/gnoland/wugnot$source&file=wugnot.gno) at genesis block 0 uses a zero-decimal GRC20 ledger. One wugnot represents one ugnot. The UI's **wGNOT** display divides wrapped units by 1,000,000. Public `Deposit` requires at least 1,000 ugnot and `Withdraw` at least one wugnot. Both require a direct origin call. Atlas wrapping is a local accounting adapter. Automated wrapping through a live realm would require a separately authorized route. |
| GNS | [GnoSwap GNS](https://gno.land/r/gnoswap/gns$source), publication block 77,250, uses six decimals. Atlas uses one million base units per GNS and local synthetic issuance. The public governance, emission roles, aggregate supply and halving schedule are outside the fixture. |
| Vault receipts | One aWIDE or aACTIVE share has 1,000,000 receipt base units. These are separate fungible claims on each vault. The public [GRC20 v0 library](https://gno.land/p/nt/grc20/v0$source) is a reference for amounts, approvals and transfers. Local facades expose the common methods and limit holders to registered sandbox identities. External token registration, arbitrary addresses and live wallet interoperability are unverified. |

## Source interfaces and differences

The observed Gno packages below target language version 0.9. Block numbers identify the displayed package publication. A proxy may route to a different implementation at a later height. No production deployment, governance configuration, ACL or pool state was exercised.

| Source reviewed | Public behavior | Atlas boundary |
| --- | --- | --- |
| [Pool](https://gno.land/r/gnoswap/pool$source), block 77,255 | Pool-level liquidity and swap accounting, callbacks, fees and tick crossings | The fixture uses a funded constant-product reserve and an independent controlled tick. It does not emulate concentrated-liquidity price curves, crossing history or actual pool callbacks. |
| [Position](https://gno.land/r/gnoswap/position$source), block 77,256, and [v1](https://gno.land/r/gnoswap/position/v1$source), block 77,266 | `Mint`, `IncreaseLiquidity`, `DecreaseLiquidity`, `CollectFee` and `Reposition` operate on identified NFT positions. The pool pulls approved contributions and returns actual usage. | Atlas tracks a position ID and inventory per vault, excludes queued liabilities and mints separate receipt tokens. No GRC721 is created or transferred. Local approvals and in-range fee weights approximate the integration. Vault deposits use inventory proportions, without simulating every tick's required token ratio. |
| [Router](https://gno.land/r/gnoswap/router/$source), block 77,257, and [v1](https://gno.land/r/gnoswap/router/v1$source), block 77,268 | `DrySwapRoute`, `ExactInSingleSwapRoute`, routed exact-input and exact-output modes support route-specific constraints. | One local pair supports exact input with a floor and charges. There is no multi-hop route optimizer, external approval flow, exact-output router, callback graph or Q64.96 price-limit interface. A zero-fee immediate exact inverse can reclaim rounding dust. |
| [Staker](https://gno.land/r/gnoswap/staker/$source), block 77,258, and [v1](https://gno.land/r/gnoswap/staker/v1$source), block 77,267 | `StakeToken`, `UnStakeToken`, `CollectReward` and `SetWarmUp` separate ownership, checkpoint creation, payout and template configuration. | Atlas models eligibility, tiered synthetic emission, collection, resets and recoverable checkpoints. It omits external incentive streams, community-pool penalty transfers and network-wide reward competition. Only credited rewards enter local inventory. |
| Price and automation | No live oracle or external keeper was selected. | A local signer sets an independent timestamped price. A separate keeper can take a bounded action after checking feasibility. A manual quote can be stale, inaccurate or inconsistent with the swap reserve. This arrangement gives no manipulation resistance. |

### Warm-up and exit interpretation

The [GnoSwap guide](https://docs.gnoswap.io/references/warm-up-periods) describes duration staked in range. The [v1 template](https://gno.land/r/gnoswap/staker/v1$source&file=reward_calculation_warmup.gno) creates successive deadlines based on the starting timestamp. The [v1 resolver](https://gno.land/r/gnoswap/staker/v1$source&file=type.gno) compares a supplied timestamp with those deadlines, while the reward calculation also uses pool and position history. That distinction matters after a period outside the range. No equivalence to the complete public reward computation is assumed.

Atlas deliberately advances its local eligibility clock only when staked, in range and unpaused. The lower bound is inclusive and the upper bound exclusive. Default finite stages last 5, 10 and 30 eligible days. Payout rates are 30%, 50%, 70% and then 100%. At an exact boundary the next second accrues at the higher rate. Harvest preserves age. Unstake and restake reset age. An actual swap fee and a GNS incentive are distinct entries even when both are denominated in GNS.

The [unstaking guide](https://docs.gnoswap.io/user-guide/staking/unstake-positions) describes the user experience of collecting on withdrawal. The [staker proxy](https://gno.land/r/gnoswap/staker$source&file=proxy.gno) records an exit checkpoint and permits later collection for the pinned owner. The local withdrawal queue likewise records an owner and separates checkpoint processing from a one-time claim. Series and leveraged routes have their own transaction boundaries.

## Design references and remaining work

[Kamino liquidity](https://kamino.com/liquidity), [Revert Lend](https://docs.revert.finance/revert/revert-lend), [Exponent risk tranching](https://docs.exponent.finance/user-documentation/risk-tranching) and [Arrakis](https://arrakis.finance/) informed the product categories. The supplied Kamino feature-document URL was unavailable during review, so its public liquidity page was used. None of these protocols are dependencies, backers or providers of quotes.

Before any real-fund work, independently review the arithmetic and custody model, resolve public proxy implementations and permissions at a pinned height, reproduce the full callback and authorization graph in isolation, test NFT exits and penalties, and validate unit conversion against public token contracts. Additional work includes resilient pricing, governance, gas and storage limits, transaction ordering, adversarial testing, incident response, custody design and independent security review. A local fixture demonstrates the Atlas integration contract only.

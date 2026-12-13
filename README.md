# Atlas

[**Open the Onyx testnet market**](https://atlas-onyx-testnet.vercel.app/) · [Try the six-module demo](https://atlas-liquidity.vercel.app/) · [Watch the 83-second demo](https://atlas-liquidity.vercel.app/atlas-demo.mp4) · [Review the accounting](docs/architecture.md)

**Onyx status on December 13, 2026** — The [Atlas realm](testnet/realm/atlas.gno) was uploaded at [block 1,826,250](https://onyx.rpc.onbloc.xyz/tx?hash=0x4b340204b58308360e87af1beaecc15a99825358f196fad05fba4db145cba4bf). Activation is pending. The testnet client checks the network before enabling transactions. [Read the verification notes and check the current status](testnet/README.md).

[![Atlas — Put your liquidity to work](public/social.png)](https://atlas-liquidity.vercel.app/)

Atlas lets liquidity providers sell part of a managed position, pledge another part for credit and keep the rest available. A shared ledger prevents the same shares from being sold, pledged and redeemed at once.

## Try one position across three markets

Open the [Wide vault](https://atlas-liquidity.vercel.app/app/vaults/wide) as **Depositor**. Approve and deposit 50 GNS and 50 wrapped GNOT. At the starting price, the vault issues 100 shares. In [Share market](https://atlas-liquidity.vercel.app/app/shares), offer 40 for sale at 1 GNOT each. In [Borrow](https://atlas-liquidity.vercel.app/app/borrow), lock 30. Switch to **Trader**, buy 15, then switch back to **Depositor** and cancel the open balance.

The original 100 shares now belong to two people. The seller has 55 available and 30 pledged. The buyer owns 15. The vault still holds the same liquidity position.

| Workflow | What to try | Implementation |
| --- | --- | --- |
| [Vaults](https://atlas-liquidity.vercel.app/app/vaults) | Compare Wide and Active, collect fees and settle an exit | [Liquidity](chain/atlas/liquidity.gno) |
| [Share market](https://atlas-liquidity.vercel.app/app/shares) | Fill part of a funded offer and redeem the buyer’s shares | [Exchange](chain/atlas/market.gno) |
| [Credit](https://atlas-liquidity.vercel.app/app/borrow) | Borrow, repay and stress the collateral price | [Credit](chain/atlas/credit.gno) |
| [Structured markets](https://atlas-liquidity.vercel.app/app/structured) | Fund a senior and junior series and compare losses | [Series](chain/atlas/series.gno) |
| [Leverage](https://atlas-liquidity.vercel.app/app/leverage?v=1) | Increase or reduce a position and check debt repayment | [Leverage](chain/atlas/credit.gno) |
| [Treasury](https://atlas-liquidity.vercel.app/app/treasury) | Collect two distinct votes, execute once and export activity | [Treasury](chain/atlas/treasury.gno) |

## Choose a runtime

**Onyx testnet.** The separate [wallet app](https://atlas-onyx-testnet.vercel.app/) supports native test GNOT collateral, lending, borrowing, repayment and withdrawals. Adena handles approvals. This market has no simulated balances, validator rewards or managed liquidity positions. Its public package path is `gno.land/r/g1zz7h0v5netp3w48aaylkvmqzpk88hhmwys80kp/atlas`.

**Browser demo.** Use a modern browser with WebAssembly and session storage. Nine simulated accounts share one scenario in your tab. No wallet, network fees, signing service or blockchain connection is involved. Use Restart demo to clear that tab's actions. The [browser adapter](src/demo/bridge.go) runs the shared integer accounting and checks ownership and inventory after every operation. The simulation cannot prove authorization or network execution.

**Local chain.** The React app talks to a loopback signer using disposable keys. The realms execute on a real local GnoVM. The server queries the chain to verify the result of each confirmed operation. The pool, staking, issuance, independent price feed and clock are local fixtures. See the [scope of the integrations](docs/integrations.md) and [risks](docs/risks.md). Use disposable assets only. Atlas is an independent experiment and has not been audited.

## Reproduce the browser demo

Install Node 24 and Go 1.26. On Windows, the compiler runs in the Ubuntu WSL distribution. The build uses the Go installation's matching WebAssembly runtime and license.

```sh
npm ci --no-audit --no-fund
npm run build:demo
npm run preview:demo
```

Open [the demo on port 18790](http://127.0.0.1:18790). Only the static contents of `dist-demo/` belong on a public host. The included routing file handles direct links to the application. Never expose the local service, node or keychain.

In a second terminal run `npx playwright install chromium firefox` once. Use `node tests/demo.mjs` and `node tests/demo.mjs http://127.0.0.1:18790 firefox` to exercise the six workflows, rejected requests, mobile routes, reloads and reset. After the local chain suite below, `node tests/replay-demo.mjs` compares operations, balance changes and times against the signed run.

## Run the local chain

Follow [the toolchain prerequisites](#prerequisites-and-recovery), then run `npm start`. This builds the local client, creates a disposable keychain and seeds the review profile at [127.0.0.1:18473](http://127.0.0.1:18473/). Keep the terminal open. A second start recognizes an existing session. Use another terminal for maintenance.

| Command | Effect |
| --- | --- |
| `npm start` | Start review on 127.0.0.1 port 18473 |
| `npm start -- --clean` | Start a distinct empty profile on port 18474 |
| `npm run status` | Read chain ID, tip, realm URL and seed state |
| `npm run logs` | Last local service events |
| `npm run seed` | Seed once at clean genesis, or report that it is already seeded |
| `npm run rebuild` | Reconstruct the recent receipt index from blocks and transaction results |
| `npm run keeper` | Read the current keeper plan without signing |
| `npm run keeper -- --step` | Authorize one eligible action as Keeper |
| `npm run keeper -- --schedule` | Run a local check every minute while the app is open |
| `npm run keeper -- --off` | Cancel the scheduled checks |
| `npm run stop` | Stop the review service and discard its volatile chain |
| `npm run reset` | Require the displayed confirmation text before replacing a session |
| `npm run verify` | Run isolated install, build, tests, browser checks and teardown. Review remains untouched. |

For commands addressing the clean profile, append `-- --clean`, for example `npm run stop -- --clean`. Leave ports for clean and test profiles free before verification. Each profile gets fresh disposable addresses. Restarting an in-memory node discards the previous positions and chain history. Reloading a page does not. The browser remembers only the actor index for its tab. The chain keeps balances and actions. Evidence saved on disk remains after shutdown.

## Five-minute local tour

The seeded profile starts with nine local signers. Each receives 5,000 GNOT in protocol cash, 5,000 GNS and 5,000 wrapped GNOT before allocations. Lab supplies 500 of each token to both strategies. Lender supplies 1,000 GNOT in each credit market. These balances are scenario inputs. Native bank balances are separate. The clean profile has funded native keys and the fixture reserve without user inventory, vault deposits or financing. Fund from Portfolio or seed before your first transaction.

1. **Depositor** opens [Wide](http://127.0.0.1:18473/app/vaults/wide). Approve a paired limit of 50, then deposit 50 GNS and 50 wrapped GNOT. Review both signatures separately. At the initial mark that issues 100 shares. Open a receipt to inspect the hash, signer and actual fee.
2. In [Share market](http://127.0.0.1:18473/app/shares), list 40 shares at 1 GNOT each. In [Borrow](http://127.0.0.1:18473/app/borrow), lock 30 and borrow 10 GNOT. The available balance is now 30 shares. Switch to **Trader** and fill 15. Back as Depositor, cancel the outstanding amount to see 55 free and 30 pledged.
3. **Trader** can swap wrapped GNOT for GNS in Vaults. Check accrued fees in Wide. Harvest, repay as Depositor and unlock. Withdraw an amount above instant capacity to see an exit entitlement. Settle with Keeper or a participant, then claim as owner. **Lender** can withdraw only available pool cash. **Liquidator** must supply cash and can take collateral only from unhealthy positions at a fresh price.
4. In [Leverage](http://127.0.0.1:18473/app/leverage?v=1), try 100 GNOT equity with a 50 GNOT advance. Inspect exposure and a stress scenario. Reducing the route pays the proportional debt first. The entire route can close at once.
5. In [Structured markets](http://127.0.0.1:18473/app/structured), create a dated series. Fund one side as Depositor and the other as Lender. Activate it, then compare payout scenarios. In [Treasury](http://127.0.0.1:18473/app/treasury), use **Operator A** to create, deposit and propose a Wide allocation. Approve separately as A and **Operator B** or **C**. Execute and export the audit CSV.
6. In [Scenario lab](http://127.0.0.1:18473/app/lab), **Lab** can advance 2,592,000 seconds for a 30-day maturity. Refresh the separate price feed, unwind and settle the series, then switch investors to claim. **Keeper** can inspect and advance eligible maintenance. The [activity drawer](http://127.0.0.1:18473/app/activity) links each receipt to current state.

## Prerequisites and recovery

- This build was exercised from PowerShell using Node 24.18.0, npm 12.0.0 and Ubuntu under WSL 2. The launcher expects the distribution name Ubuntu. Inside Ubuntu it uses Node 24, Go 1.26.11 and the Gno v1.8.1 tools. The pinned source commit is `296f29ac3a70e2110bdc84c0975aa43625b31132`. The launcher searches `~/go/bin`, `~/.local/bin`, `~/sdk/go/bin` and standard Linux paths. It defaults GNOROOT to `~/gno-src`. No changes to a global keychain are needed.
- On an equivalent new installation use `npm ci --no-audit --no-fund` and `npx playwright install chromium firefox` once. The [Gno source release](https://github.com/gnolang/gno/tree/v1.8.1) supplies the VM, standard libraries and CLI source. Build the pinned tools for Ubuntu, including the separate contribs/gnodev module. Run `npm run verify` for the complete reproducible check. The installed review bundle needs no public network or hosted fonts.
- Only open the printed IPv4 URL. The signer checks the Host and Origin exactly. A different hostname, occupied port or broken WSL loopback forwarding can prevent connection. Inspect status and logs. Never forward these ports to a network. The lab signer is deliberately available to anyone using this local browser session.
- If a review becomes stale, refresh and check available balances. Oracle time is simulated. Refresh the price as Lab after moving time by more than an hour. For a paused conversion, resume the dependency, get a new quote and retry the pending operation. For unknown receipts, inspect Activity and rebuild the index before repeating a payment. No automatic financial retry occurs.
- The review/test/clean port map, rounding, custody, fixture limits and local threat model are documented in [architecture and accounting](docs/architecture.md), [risks](docs/risks.md), [integrations](docs/integrations.md), [structured markets](docs/structured.md), [treasury](docs/treasury.md), [UI guide](docs/ui.md), [visual review](docs/design.md) and [review checklist](docs/review.md).

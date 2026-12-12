# Local workspace

Opening `/app` loads the portfolio for the selected local signer. The signer selector uses a numeric registry index. Only that index persists in session storage, separately for each tab. Balances, orders, entitlements, market state, execution timestamps and the transaction index are fetched from the local application service. Page reloads return to the default action on the current route.

| Page | Route | What to inspect |
| --- | --- | --- |
| Portfolio | `/app` | Local bank, cash, token inventory, positions, borrowing and exits. Use **Fund** to exchange twice the entered native amount for local cash and wrapped GNOT plus fixture GNS. |
| Vaults | `/app/vaults` | Compare ranges and swap in the fixture pool. |
| Vault detail | `/app/vaults/wide`, `/app/vaults/active` | Approve both tokens, deposit, withdraw, collect, reinvest or reposition. Large exits and paused withdrawals enter the queue. Settle before claiming as the recorded owner. |
| Share market | `/app/shares` | List, send, authorize, use an allowance, take another signer’s order or cancel your own. |
| Credit | `/app/borrow` | Lock, borrow, repay, release, fund, withdraw, opt in to repayment from fees or liquidate an eligible loan. |
| Series | `/app/structured` | Create, select the series ID, fund as two distinct users and activate. At maturity request an exit, settle and claim each side. Cancel and refund unmatched series. |
| Leverage | `/app/leverage` | Open with equity and an advance, increase, deleverage or close. A failed conversion leaves the route open. |
| Treasury | `/app/treasury` | Use Operators A, B and C. Creation and deposits are separate. Select a proposal ID to approve or execute. Export CSV includes inventory, earnings, votes and receipts. |
| Activity | `/app/activity` | Click a confirmed hash for a receipt with fees, signer and links. |
| Local guide | `/app/docs` | Guided setup, assumptions and unit definitions. |
| Scenario lab | `/app/lab` | Use Lab for scenario controls. Use Keeper for a dry run and one confirmed step. |

Append `?v=1` to the share, credit or leverage page to open the active vault. Wide is the default. On narrow screens the **More** button opens the complete navigation. Tables can receive keyboard focus and scroll independently. On phones, tables with four or more columns switch to labeled values in each row.

## Browser test contract

The signer selector is `[data-testid=actor]`. Form values use decimal text in whole displayed units. The app converts them to integers before review. A **Max** control copies the relevant available balance, without changing state. A blank field, more than six decimal places or an unsafe integer cannot be signed. The expiry fields for offers accept days. Swap and one-sided deposit deadlines accept minutes. The scenario clock accepts seconds. All times are UTC.

Field selectors use `<operation>-<field>` and review buttons use `review-<operation>`. Repeated row actions must be scoped to the corresponding offer, proposal, series side or exit. A dialog appears before the signature. Escape or `cancel-signature` dismisses review. Only `confirm` requests a local signature. A verified result has `receipt`, `receipt-hash` and `done`. A failed review cannot masquerade as a receipt. If signing was attempted and verification fails, inspect the index and current state before trying again.

| Operation family | Test IDs for values |
| --- | --- |
| Wallet | `fund-cash`, `wrap-amount`, `unwrap-amount`, `cashOut-amount`, `approveTokens-amount` |
| Deposit | `deposit-gns`, `deposit-wrapped`, `deposit-minShares`, `single-amount`, `single-minSwapOut`, `single-deadline` |
| Exit and trade | `withdraw-shares`, `rebalance-slipBps`, `swap-amount`, `swap-minOut`, `swap-deadline` |
| Ownership | `offer-shares`, `offer-price`, `offer-expiry`, `fill-shares`, `fill-maxPayment`, `transfer-to`, `transfer-shares`, `approve-spender`, `approve-shares`, `transferFrom-from`, `transferFrom-to`, `transferFrom-shares` |
| Credit | `lock-shares`, `unlock-shares`, `supply-cash`, `unsupply-cash`, `borrow-cash`, `repay-cash`, `feeRepay-amount`, `feeRepay-minOut`, `liquidate-owner`, `liquidate-amount` |
| Series | `seriesActivate-minShares`, `seriesSettle-minCash` |
| Leverage | `leverage-equity`, `leverage-advance`, `leverage-minShares`, `close-shares`, `close-minProceeds` |
| Treasury | `treasuryDeposit-amount`, `treasuryPropose-action`, `treasuryPropose-vault`, `treasuryPropose-amount`, `treasuryPropose-slipBps` |
| Lab | `advance-seconds`, `price-ugnot` (entered in displayed GNOT), `tick-tick`, `emissions-gns`, `costs-feeBps`, `costs-costBps`, `dry-run` |
| Warm-up | `warmup-firstDays`, `warmup-secondDays`, `warmup-thirdDays` set strictly increasing cumulative day thresholds in the range 1–365. Loading the reference days only changes the form. Signing updates future accrual while preserving accrued rewards and current eligible ages. |

The tests in `tests/journey.mjs` and `tests/structured.mjs` consume independent account and pool reads provided by the local verification runner. Browser test selectors are conveniences for interaction. The appearance of any particular element alone does not prove a financial postcondition.

## Workspace review notes

The first Chromium inspection covered the desktop portfolio, Wide vault, credit, structured markets and signed receipts. At phone widths it covered the portfolio, navigation, transaction drawer, vault explorer, share offers, credit and leverage. The initial mobile tables left later columns out of view and the vault approval was less prominent than the unavailable deposit. The layout now uses labeled mobile rows, a regular two-row credit selector, a neutral disabled treatment and a primary approval action above the deposit summary when needed. The scenario guide’s funding link gained an underline after the contrast check. Signed changes now group separately by asset and receipt shares have an explicit unit.

The real-node financial journey uses two signers, including a phone-sized Chromium viewport for the buyer. Its assertions reconcile account cash, both token inventories, sale escrow, pledged collateral, debt, the lender pool, pending claims and both vaults. It also checks a paused settlement, once-only redemption and a leveraged close after recovery. See `tests/ui.test.mjs` for separate amount-formatting, precision, freshness, pool quote and cost-rounding checks.

# Dated senior and junior markets

Open **Structured markets** at `/app/structured`. Each series is an isolated two-investor account. It can own one vault's receipt shares or hold GNOT. Its shares never enter either investor's transferable or borrowable balance. Series IDs increase monotonically. The sandbox retains eight records and may replace the oldest completed series only after all claims have been consumed.

## Walkthrough

1. As Depositor, create a Wide series and fund senior with 100 GNOT. Switch to Lender and fund junior with 100 GNOT. One identity cannot fill both sides.
2. Before the seventh day, review the activation quote. Choose the minimum shares to accept. Either investor or Keeper can activate. The realm uses the full 200 GNOT, converts half to GNS and deploys both assets to the chosen vault. It records the actual minted shares.
3. In the local scenario panel advance time to 30 days after creation. Request exit with either investor or Keeper. The pending series still owns all shares, even if a conversion is paused. There is no withdrawable cash yet.
4. Review the updated minimum net GNOT and settle. The transaction burns the series shares, takes its proportional inventory, swaps returned GNS into wrapped units, charges exit costs and books the resulting cash. A failed exit leaves the previous pending state available for retry after recovery.
5. Each investor claims separately. Claim order has no effect on priority. A zero entitlement is acknowledged once. The other party need not stay online.

The local clock uses whole Unix seconds. Funding and activation close at exactly creation plus seven days. Maturity is inclusive at creation plus 30 days, irrespective of activation time. One day equals 86,400 seconds. The swap tolerance is 100 basis points. On exit, the exit charge consumes part of that allowance. The signed minimum is an additional floor. A pause, a failed minimum or an unfillable swap cannot be settled with another account's cash.

## Cancellation

An empty series can be cancelled by its creator. A lone contributor can cancel an unmatched series. When both sides have paid, neither can unilaterally withdraw during the activation window. Anyone can cancel a still-inactive series once its deadline has passed, including a matched series that never deployed. Cancellation reserves each contributor's original deposit for their separate refund claim.

## Payouts

All contract amounts use ugnot. For a realized net amount `R`, senior receives `min(R, 103000000)` and junior receives the exact remainder. This calculation introduces no split dust. Senior starts losing principal below 100 GNOT. Junior starts losing principal below 203 GNOT and receives zero at or below 103 GNOT. A 103 GNOT cap gives senior priority, without guaranteeing any payment.

| Recovered GNOT | Senior payout | Senior gain or loss | Junior payout | Junior gain or loss |
| ---: | ---: | ---: | ---: | ---: |
| 240 | 103 | +3 | 137 | +37 |
| 215 | 103 | +3 | 112 | +12 |
| 200 | 103 | +3 | 97 | −3 |
| 160 | 103 | +3 | 57 | −43 |
| 90 | 90 | −10 | 0 | −100 |

These illustrative scenarios come from [priority.json](../fixtures/priority.json). The [parity test](../tests/priority.test.mjs) compares the chart inputs to independent Gno expectations. In the operating realm the funding and recovery amounts can only come from actual local ledger debits and returned inventory. There is no caller-supplied recovery override.

## Review references

The [series code](../chain/atlas/series.gno) dispatches `seriesCreate`, `seriesFund`, `seriesCancel`, `seriesActivate`, `seriesUnwind`, `seriesSettle` and `seriesClaim`. Side 0 is senior and side 1 is junior. Each claim flag permanently consumes that side's entitlement. The published recovery remains historical after payouts, while `cash` tracks the residual balance.

See [series tests](../chain/atlas/series_test.gno), [shared accounting properties](../chain/atlas/property_test.gno) and the [signed browser and RPC workflow](../tests/structured.mjs). The tests cover priority at the base-unit boundary, separate refunds, duplicate claims, expiry, interrupted settlement and co-investment with the treasury.

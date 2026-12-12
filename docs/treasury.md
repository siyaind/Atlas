# Treasury authority and accounting

Open **Treasury** at `/app/treasury`. One project per sandbox starts with Wide allowed, a 500 GNOT aggregate exposure cap and a 100 basis-point maximum slippage setting. Creation and deposits require one of the three local operators. A deposit makes the funds project property. A contributor receives no personal withdrawal right.

## Operators and approvals

Operator A, B and C are separate local addresses at signer indices 3, 4 and 5. Operator A is the fixed project recipient. No proposal can insert a different beneficiary. Keeper, Lab, investors and the liquidator have no treasury role.

1. Create the project as an operator and contribute local GNOT.
2. Propose an action. The proposal records an increasing ID, action, vault, amount, slippage limit, applicable minimum, creator, policy version and expiration. Proposing does not cast a vote.
3. Approve once as one operator, then switch identity and approve with a second operator. Repeating a signature adds no vote. A proposer may cast a separate vote. Any operator may cancel a pending proposal.
4. Execute as an operator before the end of the third day. The realm checks the original terms, valid authorizations and current limits again. Execution takes only the proposal ID. Additional nonzero parameters are rejected. A failed execution leaves the proposal available until it expires or is superseded. A successful execution cannot be replayed.

Approvals do not reserve inventory. Concurrent approved allocations may compete for the same remaining capacity. The first accepted action can leave the other infeasible. Policy changes, pause, resume and an emergency distribution supersede older pending approvals. The latest 16 proposal slots retain terms and signer votes. Only terminal records may be replaced, and their IDs are never reused. The local transaction index provides the activity history for this running session.

## Available actions

| ID | Action | Bound terms and effects |
| ---: | --- | --- |
| 0 | Set policy | Select Wide, Active or both, an aggregate cap in ugnot and a maximum from 0 to 300 basis points. Existing positions must fit the new policy. |
| 1 | Allocate | Spend idle GNOT in an allowed vault. Convert half to GNS, mint shares and retain them in project custody. Commit a minimum share output from the proposal's marked share price less tolerance. |
| 2 | Collect | Checkpoint the entire vault's earned fees and incentives. Project earnings remain embedded in receipt value. No payment goes to the caller. |
| 3 | Rebalance | Use the vault's benefit and execution-cost test. A new range resets eligible stake age. The treasury must meet its exposure and slippage policy. |
| 4 | Withdraw | Pay a specified amount from idle GNOT to Operator A. A withdrawal cannot spend committed LP assets. |
| 5 | Pause | Stop deposits and ordinary treasury actions. A subsequent emergency proposal or resume requires fresh votes. |
| 6 | Resume | Restore ordinary project operations and invalidate pending emergency decisions. |
| 7 | Emergency exit | While paused, unwind both positions and pay all remaining GNOT to Operator A in one transaction. The project stays paused. The swap limit applies to current spot, so a stale oracle offers no price protection. A paused dependency or excessive conversion cost blocks the entire exit. |
| 8 | Redeem | Burn a specified amount of receipt shares. Return net GNOT to project cash. The proposal commits a minimum from the marked value of those exact shares less tolerance. |

Normal allocations, redemptions, rebalances and policy changes with existing investments require a fresh price. The realm checks swap tolerance independently of proposal minimums. A tolerance below applicable costs can make a proposal impossible to execute. Cancel it and submit revised terms for new approval. The treasury pause governs project actions. Other vault users can still affect the shared investment's value and stake age.

## Inventory reconciliation

- Exposure adds the greater of remaining cost and current marked value for each vault. Price increases alone can push exposure above the cap. The project must redeem enough or obtain approval for a higher cap before adding exposure.
- The cost released on redemption is the old cost multiplied by the burned fraction, rounded down. Any residual cost remains with the surviving shares until the last redemption.
- Realized gain or loss is the sum of actual net recoveries less released cost. Unrealized gain or loss compares the current marks with remaining cost. The reconciliation in ugnot is `idle cash + remaining cost + distributions = deposits + realized P&L`.
- GNS swap fees, wrapped fees and GNS incentives are separate gross earnings counters. Each ownership change checkpoints earned amounts. An entry subtracts pre-existing accrual purchased with the new shares. Each pro-rata base-unit calculation rounds down. A harvest checkpoints the counters before resetting outstanding vault accrual. The counters are informational and must never be added a second time to project cash or marked value.
- **Export CSV** includes observation time, positions, proposals and indexed treasury events with their units. Timestamps refer to the local scenario clock. A new sandbox starts a separate history.

See the [realm](../chain/atlas/treasury.gno), [permissions tests](../chain/atlas/treasury_test.gno), [accounting properties](../chain/atlas/property_test.gno) and [signed browser and RPC workflow](../tests/structured.mjs). This local role model does not include operator rotation, key recovery, beneficiary changes or a production timelock.

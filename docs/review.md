# Review checklist

Use the [seeded review profile](http://127.0.0.1:18473/). All amounts and history refer to that live local session.

- Drag the illustrative price marker past the band, then compare the separate local market strip. The illustration has no effect on protocol state.
- Open Portfolio and change the signer. Check that the bank address and any positions follow the account. Compare the chain name and time with the [local realm](http://127.0.0.1:8893/r/atlas/atlas).
- In Wide, review a deposit. Inspect the allowance, unused input and minimum share count. The signed receipt shows the block and transaction hash. Reload to see the same inventory.
- In Share market and Borrow, compare free, posted and pledged quantities. A filled listing changes who can redeem. Vault ownership of the LP stays put.
- In Structured markets, move recovery below 103 and then below 100. Junior reaches zero first. Review the actual pending and settled series states separately from the illustration.
- In Leverage, compare stressed equity with the debt and closing minimum. In Treasury, compare one vote with two distinct approvals. Inspect the export's units and timestamps.
- In Scenario lab, distinguish the independent price observation from the pool tick. Check the dry run, pause warning and stale-price behavior. A paused exit retains its owner.
- Run `npm run verify` to produce the transaction ledger, browser screenshots and check results in `evidence/`. Its hashes belong to the isolated test session.

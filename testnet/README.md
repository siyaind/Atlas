# Atlas on Onyx

[Wallet app](https://atlas-onyx-testnet.vercel.app/) · [Upload receipt](https://onyx.rpc.onbloc.xyz/tx?hash=0x4b340204b58308360e87af1beaecc15a99825358f196fad05fba4db145cba4bf) · [Approval service](https://gpas.onyx.testnets.gno.land/?path=gno.land/r/g1zz7h0v5netp3w48aaylkvmqzpk88hhmwys80kp/atlas) · [Separate browser demo](https://atlas-liquidity.vercel.app/)

## Deployment status

| Field | Verified on December 13, 2026 |
| --- | --- |
| Chain | Onyx testnet, `onyx-1` |
| Package | `gno.land/r/g1zz7h0v5netp3w48aaylkvmqzpk88hhmwys80kp/atlas` |
| Gnoweb | [Atlas realm](https://onyx.testnets.gno.land/r/g1zz7h0v5netp3w48aaylkvmqzpk88hhmwys80kp/atlas) returned HTTP 404 while awaiting activation |
| Upload | Successful add-package transaction at height 1,826,250. The transaction contains the [realm source](realm/atlas.gno) and manifest in this repository. |
| Activation | The chain listed the path under `vm/qinertpaths`. Public financial calls remain unverified. |
| Funding | [50 test GNOT from the faucet](https://onyx.rpc.onbloc.xyz/tx?hash=0x69cee23c7a8c7bf22b0ad9bf4bb4e3dd7943a50437dba7cd3e1e546afc309bdc) and [10 transferred to a second test account](https://onyx.rpc.onbloc.xyz/tx?hash=0x2319067c8f0dabccafae97fb6d94343664eef256c0f955de45cc57f02871fbce) |

Run `npm run status:testnet` in the repository root with Node 24. It checks the network, raw transaction hash, delivery result, source, pool query and Gnoweb page without opening a wallet. Exit code 2 means the end-to-end activation check is incomplete. The site reads the chain on refresh and enables reviews only when it can load valid market data. If the approval service is behind, its website may temporarily have no record of the upload.

## Using the market after activation

1. Connect [Adena](https://www.adena.app/) on Onyx, then use the [testnet faucet](https://faucet.gno.land/). Keep some test GNOT available for network fees and storage. Atlas never asks for a seed phrase or private key.
2. A lender supplies 5 GNOT. In a separate wallet, a borrower stakes 4 GNOT. Staking here locks collateral. It earns no validator rewards.
3. Borrow 1.5 GNOT. The borrower receives 1.485 and owes 1.5. The 0.015 origination fee stays in the pool for lenders. There are 3.515 GNOT available to withdraw before repayment, assuming no other activity.
4. Repay 1.5 GNOT. Unstake 4 GNOT. With a single lender and no other activity, that lender can now withdraw 5.015 GNOT. Wallet balances also reflect network fees and storage deposits or refunds.

The first draw sets a seven-day maturity. Further draws share that date. Debt cannot exceed half of staked collateral. Anyone can call `Execute` with `settle`, the oldest matured loan's full debt in ugnot and the current revision. Attach no funds. Settlement uses the borrower's own collateral one for one. There is no keeper bounty. Read the head debt, due time and revision from the realm's `state` view. Liquidity can remain locked until someone settles or repays.

## Transaction safety

The [client](app/model.ts) uses [Adena's Onyx RPC](https://github.com/onbloc/adena-wallet/blob/main/packages/adena-extension/src/resources/chains/chains.json) and rejects other chain IDs or stale blocks. The wallet rechecks the active signer and network. The contract binds each operation to the caller, attached amount, and reviewed market revision. [Receipt checks](app/receipt.ts) compare the transaction bytes to the SHA-256 hash, decode the intended call and check the node's delivery result. Clients trust that RPC for network state and inclusion. No server signs on a visitor's behalf.

Deposits mint integer shares rounded down. Partial withdrawals burn shares rounded up. The final lender receives any residual rounding dust. Fees round up to whole ugnot. The minimum stake, loan or supply is 0.01 GNOT. Supply and collateral are each capped at one million GNOT. There is no interest clock, price oracle, artificial yield, pooled token pair or admin withdrawal. This is unaudited test software for test tokens only.

## Verification

From the repository root with Node 24 and dependencies installed, run the following.

```sh
npm run lint:testnet
npm run test:testnet
npm run build:testnet
npm run preview:testnet
```

The preview listens on [127.0.0.1:18791](http://127.0.0.1:18791/). Serve only `dist-testnet` on the public testnet site. The six-module browser demo uses a separate build.

With Linux or Ubuntu on WSL, Gno v1.8.1, `GNOROOT` set, and `gnodev`, `gnokey` and `gno` on PATH, run the following from the root.

```sh
(cd testnet/realm && gno fmt -diff -imports=false . && gno lint . && gno test -v .)
node testnet/tests/integration.mjs
node testnet/tests/integration.mjs --export-replay
```

With the preview running and Playwright Chromium and Firefox installed, run `npm run test:testnet:browser`. This test intercepts the wallet and RPC in a private browser context and replays the exported local receipts. Fresh disposable signers are generated each run. No private key is included in the replay.

The December 13 verification passed seven realm tests, 20 client tests, 22 successful signed local transactions and 13 expected local reverts. Both browsers completed six operations and rejected a changed quote. The integration suite substitutes a private chain ID in a temporary copy. Live extension approval and public market execution have not been verified.

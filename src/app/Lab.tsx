import { useState } from 'react'
import { dryRun } from '../api'
import { hosted } from '../hosted'
import { localRealmPath, sourceLinks } from './sourceLinks'
import { Field, Fields, Review, useAmount, useDesk } from './forms'
import { Badge, Callout, Facts, LinkButton, Panel, Table, Title } from './primitives'
import { bps, fresh, gnot, gns, stamp, wrapped } from './units'
import { ActivityTable, recent } from './Transactions'

function Scenarios() {
  const { s } = useDesk()
  const seconds = useAmount(86400, 'integer')
  const price = useAmount(s.price)
  const tick = useAmount(s.tick, 'signed')
  const emission = useAmount(s.emission)
  const fee = useAmount(s.feeBps, 'integer')
  const cost = useAmount(s.costBps, 'integer')
  const first = useAmount(s.tiers[0], 'integer')
  const second = useAmount(s.tiers[1], 'integer')
  const third = useAmount(s.tiers[2], 'integer')
  const tiers = [first.n, second.n, third.n]
  const validTiers = tiers.every(
    (n, i) => Number.isSafeInteger(n) && n >= 1 && n <= 365 && (!i || n > tiers[i - 1]),
  )
  return (
    <div className="a-grid">
      <Panel title="Scenario clock" detail="Applies to all accounts and markets. A day is 86,400 seconds.">
        <Field id="advance-seconds" label="Advance by" field={seconds} unit="seconds" />
        <div className="a-actions">
          {[3601, 86400, 432000, 2592000].map((n, i) => (
            <button
              key={n}
              type="button"
              className="a-btn a-small"
              onClick={() => seconds.setText(String(n))}
            >
              {['1h + 1s', '1 day', '5 days', '30 days'][i]}
            </button>
          ))}
        </div>
        <Review
          op="advance"
          args={[seconds.n]}
          title="Advance time"
          rows={[
            ['Current time', stamp(s.now)],
            ['New time', stamp(s.now + seconds.n)],
            ['Elapsed', seconds.n + ' seconds'],
          ]}
          invalid={(seconds.n <= 0 || seconds.n > 365 * 86400) && 'Advance by one second to one year.'}
          risk="Time can only move forward. This accrues interest and eligible emissions, ages the oracle and may expire offers and proposals."
        />
      </Panel>
      <Panel
        title="Independent feed"
        tools={<Badge tone={fresh(s) ? 'positive' : 'warn'}>{fresh(s) ? 'Fresh' : 'Stale'}</Badge>}
      >
        <Field
          id="price-ugnot"
          label="GNS price"
          field={price}
          unit="GNOT / GNS"
          hint="Submitting the same price refreshes the observation."
        />
        <Review
          op="price"
          args={[price.n]}
          title="Set price"
          rows={[
            ['Previous / GNS', gnot(s.price)],
            ['New / GNS', gnot(price.n)],
            ['Observation', stamp(s.now)],
          ]}
          risk="This changes collateral marks and may make loans liquidatable. It does not move swap reserves or pool ticks."
        />
        <Review
          op="stale"
          args={[]}
          title="Mark stale"
          primary={false}
          rows={[['Observation', stamp(s.now - 3601)]]}
          risk="A stale feed blocks risk-increasing transactions and liquidation until a new price is submitted. Repayment remains available."
        />
      </Panel>
      <Panel title="Pool range & availability">
        <Field
          id="tick-tick"
          label="Pool tick"
          field={tick}
          unit="tick"
          hint="A signed integer from −50,000 to 50,000."
        />
        <Review
          op="tick"
          args={[tick.n]}
          title="Set tick"
          rows={[
            ['Current', s.tick],
            ['New tick', tick.n],
          ]}
          risk="A change can stop fee and reward accrual. Only in-range, staked positions remain eligible."
        />
        <Review
          op="pause"
          args={[s.paused ? 0 : 1]}
          title={s.paused ? 'Resume pool' : 'Pause pool'}
          primary={false}
          rows={[['Pool after', s.paused ? 'Available' : 'Paused']]}
          risk="While paused, exchanges and settlement cannot complete. Exits can be queued and debt continues accruing."
        />
      </Panel>
      <Panel title="Emissions & execution costs">
        <Field id="emissions-gns" label="Gross daily emission per position" field={emission} unit="GNS" />
        <Review
          op="emissions"
          args={[emission.n]}
          title="Set emissions"
          rows={[['Daily gross', gns(emission.n)]]}
          risk="Changes future reward accrual and the cost of a warm-up reset."
        />
        <Field id="costs-feeBps" label="Swap fee" field={fee} unit="bps" />
        <Field id="costs-costBps" label="Execution cost" field={cost} unit="bps" />
        <Review
          op="costs"
          args={[fee.n, cost.n]}
          title="Set costs"
          primary={false}
          rows={[
            ['Swap fee', bps(fee.n)],
            ['Exit cost', bps(cost.n)],
          ]}
          invalid={(fee.n > 500 || cost.n > 500) && 'Each cost is capped at 500 bps.'}
          risk="Changing costs immediately affects conversion quotes, eligible collateral and existing risk limits."
        />
      </Panel>
      <Panel
        title="Staking warm-up"
        detail="Set cumulative eligible days for the three rate changes. The initial rate is 30%."
      >
        <Field id="warmup-firstDays" label="50% starts on day" field={first} unit="days" />
        <Field id="warmup-secondDays" label="70% starts on day" field={second} unit="days" />
        <Field id="warmup-thirdDays" label="100% starts on day" field={third} unit="days" />
        <div className="a-actions">
          <button
            type="button"
            className="a-btn a-small"
            onClick={() => {
              first.setText('5')
              second.setText('15')
              third.setText('45')
            }}
          >
            Load reference days
          </button>
        </div>
        {!validTiers && (
          <Callout tone="warn">
            Enter three strictly increasing whole days from 1 to 365. Each threshold must be later than the
            one above.
          </Callout>
        )}
        <Review
          op="warmup"
          args={tiers}
          title="Warm-up schedule"
          disabled={!validTiers}
          rows={[
            ['Existing days', s.tiers.join(' / ')],
            ['New 50% threshold', first.n + ' days'],
            ['New 70% threshold', second.n + ' days'],
            ['New 100% threshold', third.n + ' days'],
          ]}
          risk="This changes future earnings across both vaults. Existing eligible ages and previously accrued rewards stay intact. A later unstake still resets eligible age."
        />
      </Panel>
    </div>
  )
}
function Keeper() {
  const { s, actor } = useDesk()
  const [result, set] = useState<{ revision: number; plan: string }>()
  const [busy, working] = useState(false)
  const [error, fail] = useState('')
  async function check() {
    working(true)
    fail('')
    try {
      set({ revision: s.revision, plan: await dryRun() })
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Keeper unavailable')
    } finally {
      working(false)
    }
  }
  const current = result?.revision === s.revision ? result.plan : ''
  return (
    <Panel
      title="Keeper"
      detail={
        hosted
          ? 'Check one eligible action, then switch to Keeper to simulate it. This demo runs on demand.'
          : 'Inspect the next eligible action before signing a single step.'
      }
      tools={
        <button type="button" className="a-btn" data-testid="dry-run" disabled={busy} onClick={check}>
          {busy ? 'Checking…' : 'Dry run'}
        </button>
      }
    >
      {error && <Callout tone="danger">{error}</Callout>}
      {current && (
        <div role="status" className="a-code">
          {current}
        </div>
      )}
      {actor === 7 ? (
        <Review
          op="step"
          title="Keeper step"
          args={[]}
          rows={[
            ['Dry run', current],
            ['Revision', s.revision],
          ]}
          invalid={!current && 'Run the keeper check first.'}
          risk="The keeper can checkpoint exits, harvest or rebalance one eligible vault. A rebalance can reset staking age."
        />
      ) : (
        <p>Switch to Keeper for execution.</p>
      )}
      <Table
        name="Keeper run log"
        columns={['Recent decisions']}
        rows={s.keeper.map((entry) => [entry])}
        empty="No keeper decisions recorded."
      />
      <ActivityTable compact records={recent(s.history.filter((r) => r.actor === 7))} />
    </Panel>
  )
}
export function Lab() {
  const { s, actor } = useDesk()
  return (
    <>
      <Title
        label={hosted ? 'Browser demo' : 'Local development only'}
        intro={
          hosted
            ? 'Change market conditions for the demo accounts in this tab. Other visitors have independent sessions.'
            : 'Deterministic fixtures control this sandbox. Changes affect everyone connected to this profile.'
        }
      >
        Scenario lab
      </Title>
      <Panel
        title={hosted ? 'Your scenario' : s.chainId}
        tools={
          <Badge tone={s.paused ? 'warn' : 'positive'}>{s.paused ? 'Pool paused' : 'Pool available'}</Badge>
        }
      >
        <div className="a-grid">
          <Facts
            rows={[
              ['Profile', s.seeded ? 'Seeded' : 'Clean'],
              ['Clock', stamp(s.now)],
              ['Feed', gnot(s.price) + ' / GNS'],
              ['Observed', stamp(s.observed)],
              ['Pool tick', s.tick],
            ]}
          />
          <Facts
            rows={[
              ['Reserves', gns(s.poolGns) + ' + ' + wrapped(s.poolWrapped)],
              ['Gross daily emission', gns(s.emission)],
              ['Warm-up days', s.tiers.join(' / ')],
              ['Swap charge', bps(s.feeBps)],
              ['Exit cost', bps(s.costBps)],
              ['Revision', s.revision],
            ]}
          />
        </div>
      </Panel>
      {actor === 8 ? (
        <Scenarios />
      ) : (
        <Callout>
          Switch the {hosted ? 'demo account' : 'signer'} to Lab to adjust time, emissions, warm-up days,
          price, ticks, pause state and execution costs.
        </Callout>
      )}
      <Keeper />
      {hosted ? (
        <Panel title="Demo controls">
          <p>
            Manage simulated balances in <a href="/app#fund">Portfolio</a>. Use the restart icon in the top
            bar to restore the starting balances and clear this tab’s demo history after confirmation.
          </p>
        </Panel>
      ) : (
        <Panel title="Profile controls">
          <p>
            To add disposable funds use <a href="/app#fund">Portfolio</a>. To initialize or reset a profile,
            use the local stack commands in README.md. A reset requires explicit confirmation and discards
            that profile’s history.
          </p>
        </Panel>
      )}
    </>
  )
}
export function Docs() {
  const { s } = useDesk()
  return (
    <>
      <Title
        label={hosted ? 'Demo guide' : 'Local guide'}
        tools={
          <LinkButton href={hosted ? sourceLinks.realms : s.realmUrl}>
            {hosted ? 'Realm source' : 'Open realm'}
          </LinkButton>
        }
      >
        Docs
      </Title>
      {hosted && (
        <Panel
          title="How this demo works"
          tools={<LinkButton href={sourceLinks.repository}>Source on GitHub</LinkButton>}
        >
          <p>
            All six modules use shared simulated accounts in this browser tab. The accounting logic runs in
            WebAssembly. No wallet connects, no transaction is broadcast, and no real assets move.
          </p>
          <p>
            Switch accounts to explore both sides of a trade or cast distinct treasury votes. Reloading keeps
            this tab’s demo. Use the restart icon in the top bar to start over.
          </p>
        </Panel>
      )}
      <Panel title="Start with the wide vault">
        <ol className="a-steps">
          <li>
            Choose Depositor. In <a href="/app">Portfolio</a>,{' '}
            {hosted
              ? 'inspect the starting balances. You can add test assets from the simulated bank at any time.'
              : 'review funding if the local cash and token balances are empty. Signing transfers twice the entered amount from the disposable native bank.'}
          </li>
          <li>
            Open <a href="/app/vaults/wide">Wide</a>, approve both tokens, then deposit 50 GNS and 50 wGNOT.
            {hosted
              ? 'Review the minimum shares, confirm the simulation and open its demo receipt.'
              : 'Review the minimum receipt and the network cost. Confirm and open the receipt.'}
          </li>
          <li>
            In <a href="/app/borrow">Borrow</a>, lock 30 available shares. Borrow 5 GNOT once the market has
            cash. In a clean session, switch to Lender and supply first.
          </li>
          <li>
            List some remaining shares in the <a href="/app/shares">Share market</a>. Switch to Trader and
            take part of the offer. The vault retains the LP position.
          </li>
          <li>
            Explore the payout diagram in <a href="/app/structured">Structured</a> and preview an
            equity-plus-credit route in <a href="/app/leverage">Leverage</a>. For{' '}
            <a href="/app/treasury">Treasury</a>, select Operator A and use Operator B for a distinct second
            vote.
          </li>
          <li>
            {hosted ? 'Inspect your simulations' : 'Verify confirmed transactions'} in{' '}
            <a href="/app/activity">Activity</a>. In <a href="/app/lab">Scenario lab</a>, use Lab for
            controlled changes and Keeper to step one eligible action.
          </li>
        </ol>
      </Panel>
      <Panel id="risk" title="Risk model">
        <Callout tone="warn">
          This is an independent {hosted ? 'browser simulation' : 'local experiment'}. All prices, liquidity,
          history and emissions are synthetic. Never enter a real wallet or transfer public assets.
        </Callout>
        <div className="a-grid">
          <Fields>
            <h3>Liquidity &amp; shares</h3>
            <p>
              GNS marks use an independent {hosted ? 'simulated' : 'local'} price. Wrapped GNOT counts at par.
              Vault NAV includes accrued earnings and excludes queued liabilities. Transfer or sale passes the
              claim on earnings to the recipient. A buyer is never guaranteed.
            </p>
            <p>
              LP returns can trail holding the starting assets. Out-of-range positions stop earning.
              Harvesting preserves eligible age, while an unstake can lose warm-up progress. Queued exits need
              settlement and an owner claim.
            </p>
          </Fields>
          <Fields>
            <h3>Collateral &amp; liquidation</h3>
            <p>
              After exit costs and a 5% haircut, the borrow cap is 40% of eligible value. Debt above 60% can
              trigger liquidation with a 5% incentive. Rates are simple annual rates. Interest and market
              losses reduce health.
            </p>
            <p>
              Price observations older than one hour block additional risk and liquidation. Repayment stays
              available. Reserves absorb bad debt before suppliers. Loans in each vault are isolated.
            </p>
          </Fields>
          <Fields>
            <h3>Priority &amp; leverage</h3>
            <p>
              Junior receives proceeds only after the senior cap. Neither side is insured. Unsettled
              recoveries cannot pay claims. Leveraged shares are locked. Exit proceeds repay debt before
              equity and a failed conversion leaves the route open.
            </p>
          </Fields>
          <Fields>
            <h3>Treasury</h3>
            <p>
              Two distinct operators approve immutable actions. Proposals expire in three days. The fixed
              beneficiary is Operator A. Emergency exits require a pause and separate approvals. Slippage
              checks cannot guarantee a favorable price.
            </p>
          </Fields>
        </div>
      </Panel>
      <Panel id="integrations" title={hosted ? 'Simulation & units' : 'Local interfaces & units'}>
        <Facts
          rows={[
            [hosted ? 'Runtime' : 'Signing destination', hosted ? 'Browser · WebAssembly' : localRealmPath],
            [hosted ? 'Storage' : 'Chain ID', hosted ? 'This tab' : s.chainId],
            ['Scenario observation', stamp(s.now)],
            ['Native bank', '1 GNOT = 1,000,000 ugnot'],
            ['Wrapped token', '1 wGNOT = 1,000,000 wugnot'],
            ['Governance token', '1 GNS = 1,000,000 base units'],
            ['Receipt', '1 sh = 1,000,000 base units'],
            ['Basis points', '100 bps = 1%'],
          ]}
        />
        {hosted ? (
          <>
            <p>
              The pool, staking, oracle and clock follow fixed simulation rules. Market values and sample
              returns do not represent live performance. All amounts use integer base units.
            </p>
            <p>
              For the separate local Atlas application, inspect the{' '}
              <a href={sourceLinks.docs}>project documentation</a> and{' '}
              <a href={sourceLinks.integrations}>integration limits</a>.
            </p>
          </>
        ) : (
          <>
            <p>
              Atlas uses a local signer and stores realm state on the local chain. The pool, tick, staker,
              clock and oracle behaviors are local fixtures. Live integration and safety with real capital are
              unverified. See docs/integrations.md in the project for source versions.
            </p>
            <p>
              Quotes use integer base units. Partial entitlements generally round down and remaining dust
              stays with the pool. A signature can expire when another account changes state. Refresh and
              review again. If a receipt is unknown, inspect Activity and balances before retrying.
            </p>
          </>
        )}
      </Panel>
    </>
  )
}

import { useState } from 'react'
import { hosted } from '../hosted'
import { ArrowRight } from 'lucide-react'
import { Counterparty, Field, Fields, MarketTabs, Review, useAmount, useDesk, useMinimum } from './forms'
import {
  Badge,
  Callout,
  Facts,
  Help,
  LinkButton,
  Panel,
  Segments,
  Stat,
  Table,
  Title,
  names,
  pathFor,
  type Row,
} from './primitives'
import {
  actorName,
  bps,
  deploy,
  eligible,
  fmt,
  fresh,
  gnot,
  gns,
  mul,
  netOf,
  pct,
  seizedShares,
  shares,
  signed,
  stamp,
  unit,
  unwind,
  value,
  wrapped,
} from './units'

const limit = (n: number) => mul(n, 40, 100)
const line = (n: number) => mul(n, 60, 100)
const health = (collateral: number, debt: number) =>
  debt > 0 ? fmt(mul(line(collateral), unit, debt)) + '×' : 'No debt'
const loanOps = ['lock', 'borrow', 'repay', 'unlock', 'supply', 'unsupply']
const labels = ['Lock', 'Borrow', 'Repay', 'Unlock', 'Supply', 'Withdraw', 'Fee repay', 'Liquidate']
const risks = [
  'Locked shares cannot be sold or redeemed. If you borrow, those shares are subject to liquidation.',
  'Interest grows with time. A price drop or accrued interest can cause liquidation, including a bonus paid to the liquidator.',
  'Repayment reduces debt. Unlocking any remaining collateral is a separate action.',
  'Releasing collateral can lower health. Keep a margin above the liquidation line.',
  'Loans lock cash. Reserves absorb losses first. Suppliers bear any residual shortfall and withdrawals depend on market cash.',
  'Withdrawal reduces your lending position. Other borrowers or lenders can consume available cash before confirmation.',
]

function useTerms(id: number): Row[] {
  const { s } = useDesk()
  const v = s.vaults[id]
  return [
    ['Market', names[id]],
    ['Simple annual rate', bps(v.rate)],
    ['Utilization', pct(v.loans, v.loans + v.cash)],
    ['Haircut + exit cost', '5% + ' + bps(s.costBps)],
    ['Borrow limit', '40%'],
    ['Liquidation line', '60%'],
    ['Feed observed', stamp(s.observed)],
  ]
}

function RiskOverview({ id, route = false }: { id: number; route?: boolean }) {
  const { s, me } = useDesk()
  const p = me.positions[id]
  const qty = route ? p.leverage : p.locked
  const debt = route ? p.advance : p.debt
  const principal = route ? p.leveragePrincipal : p.principal
  const v = s.vaults[id]
  const collateral = eligible(s, id, qty)
  const healthy = debt <= line(collateral)
  const used = collateral ? Math.min(100, Math.floor((debt / collateral) * 100)) : debt ? 100 : 0
  return (
    <Panel
      title={route ? 'Route collateral' : 'Credit position'}
      tools={<Badge tone={fresh(s) ? 'positive' : 'warn'}>{fresh(s) ? 'Fresh feed' : 'Stale feed'}</Badge>}
    >
      <div className="a-stats">
        <Stat name="Eligible GNOT" hint={shares(qty) + ' locked'} test={'eligible-' + id}>
          {fmt(collateral)}
        </Stat>
        <Stat
          name="Debt · GNOT"
          hint={'Interest ' + gnot(debt - principal)}
          test={route ? 'advance' : 'debt'}
        >
          {fmt(debt)}
        </Stat>
      </div>
      <div className="a-gauge">
        <div className="a-section-head">
          <span>Debt / eligible value</span>
          <strong>{pct(debt, collateral)}</strong>
        </div>
        <div className="a-track" aria-hidden="true">
          <span style={{ width: used + '%', background: healthy ? 'var(--accent)' : 'var(--red)' }} />
          <i />
          <i />
        </div>
        <div className="a-section-head">
          <span>40% borrow cap</span>
          <span>60% liquidation</span>
        </div>
      </div>
      <Facts
        rows={[
          ['Health factor', health(collateral, debt)],
          ['Borrow cap', gnot(limit(collateral))],
          ['Liquidation line', gnot(line(collateral))],
          ['GNS price', gnot(s.price)],
          ['Feed observed', stamp(s.observed)],
          ['Exit cost + haircut', bps(s.costBps) + ' + 5%'],
          ['Annual interest', bps(v.rate)],
          [hosted ? 'Your demo cash' : 'Your local cash', gnot(me.cash)],
        ]}
      />
      {!fresh(s) && (
        <Callout tone="warn">
          Risk quotes are indicative only. Repayment remains open. Refresh the independent price in{' '}
          <a href="/app/lab">Scenario lab</a>.
        </Callout>
      )}
      {!healthy && fresh(s) && (
        <Callout tone="danger">Debt exceeds the liquidation threshold. Collateral may be seized.</Callout>
      )}
      <Help title="How is health calculated?">
        The independent feed marks GNS in the LP inventory. Wrapped balances count at par. Pending exit claims
        are excluded. Execution costs and a 5% haircut reduce eligible value. Health is 60% of eligible value
        divided by debt. A reading under 1× exposes this position to liquidation.
      </Help>
    </Panel>
  )
}

function LoanAction({ id, tab }: { id: number; tab: number }) {
  const { s, me } = useDesk()
  const p = me.positions[id]
  const v = s.vaults[id]
  const eligibleNow = eligible(s, id, p.locked)
  const n = useAmount(
    [
      Math.min(p.free, 30 * unit),
      Math.min(10 * unit, Math.max(0, limit(eligibleNow) - p.debt)),
      p.debt,
      p.locked,
      100 * unit,
      Math.min(p.supply, 100 * unit),
    ][tab],
  )
  const op = loanOps[tab]
  const collateral = tab === 0 || tab === 3
  const q = n.n
  const qty = p.locked + (tab === 0 ? q : tab === 3 ? -q : 0)
  const max = [
    p.free,
    Math.max(0, Math.min(v.cash, limit(eligibleNow) - p.debt)),
    Math.min(p.debt, me.cash),
    p.locked,
    me.cash,
    Math.min(p.supply, v.cash),
  ][tab]
  const after = eligible(s, id, qty)
  const afterDebt = p.debt + (tab === 1 ? q : tab === 2 ? -q : 0)
  const afterCash = me.cash + (tab === 1 || tab === 5 ? q : tab === 2 || tab === 4 ? -q : 0)
  const rows: Row[] = [[hosted ? 'Demo cash after' : 'Local cash after', gnot(afterCash)]]
  if (tab <= 3)
    rows.push(
      ['Pledged after', shares(qty)],
      ['Debt after', gnot(afterDebt)],
      ['Health after', health(after, afterDebt)],
      ['Credit cap after', gnot(limit(after))],
    )
  else rows.push(['Lending claim after', gnot(p.supply + (tab === 4 ? q : -q))], ['Pool cash', gnot(v.cash)])
  const terms = useTerms(id)
  return (
    <Fields>
      <Field
        id={op + (collateral ? '-shares' : '-cash')}
        field={n}
        max={max}
        label={labels[tab] + (collateral ? ' shares' : ' amount')}
        unit={collateral ? 'sh' : 'GNOT'}
      />
      <Facts rows={rows} />
      <Review
        op={op}
        title={labels[tab]}
        args={[id, q]}
        rows={[[labels[tab], collateral ? shares(q) : gnot(q)], ...rows, ...terms]}
        invalid={
          (tab === 1 || (tab === 3 && p.debt > 0)) && !fresh(s)
            ? 'Refresh the feed first.'
            : tab === 1 && !p.locked
              ? 'Lock some shares first.'
              : q <= 0
                ? 'Enter a positive amount.'
                : q > max &&
                  (tab === 1
                    ? 'Exceeds your credit limit or available pool cash.'
                    : 'Exceeds available balance.')
        }
        risk={risks[tab]}
      />
      {tab === 0 && !p.free && <LinkButton href={pathFor(id)}>Deposit to get shares</LinkButton>}
      {tab === 2 && !fresh(s) && <p>Repayment does not require a fresh oracle observation.</p>}
    </Fields>
  )
}
function FeeRepay({ id }: { id: number }) {
  const { s, me } = useDesk()
  const p = me.positions[id]
  const v = s.vaults[id]
  const max = Math.min(p.debt, v.shares ? mul(v.fees, p.locked, v.shares) : 0)
  const n = useAmount(max)
  const min = useMinimum(n.n)
  const terms = useTerms(id)
  const rows: Row[] = [
    ['Available to repay', wrapped(max)],
    ['Expected burn', shares(mul(n.n, v.shares, v.wrapped + mul(v.gns, s.price), true))],
    ['Minimum repayment', gnot(min.n)],
  ]
  return (
    <Fields>
      <Review
        op="optIn"
        title={p.opted ? 'Disable fee repayment' : 'Enable fee repayment'}
        args={[id, p.opted ? 0 : 1]}
        rows={[
          [names[id] + ' market', p.opted ? 'Disable' : 'Opt in'],
          ['Fee entitlement', wrapped(max)],
        ]}
        primary={false}
        risk={
          hosted
            ? 'This preference alone leaves shares unchanged. Repayment is a separate simulation that reduces locked collateral.'
            : 'This preference alone does not change your shares. Redemption for repayment requires another signature and reduces locked collateral.'
        }
      />
      {p.opted && (
        <>
          <Field id="feeRepay-amount" label="Fees to repay" unit="GNOT" field={n} max={max} />
          <Field id="feeRepay-minOut" label="Minimum repayment" unit="GNOT" field={min} />
          <Facts rows={rows} />
          <Review
            op="feeRepay"
            title="Fee repayment"
            args={[id, n.n, min.n]}
            rows={[...rows, ...terms]}
            invalid={
              (n.n <= 0 || min.n <= 0 || n.n > max) && 'Use up to your pending fees, capped at current debt.'
            }
            risk="The vault burns a corresponding amount of your pledged shares and harvests any remaining earnings for all holders. This fee claim cannot be used again."
          />
        </>
      )}
    </Fields>
  )
}
function Liquidate({ id }: { id: number }) {
  const { s, me } = useDesk()
  const [owner, setOwner] = useState(0)
  const [route, setRoute] = useState(0)
  const p = s.accounts[owner].positions[id]
  const qty = route ? p.leverage : p.locked
  const eligibleValue = eligible(s, id, qty)
  const debt = route ? p.advance : p.debt
  const recovery = Math.max(1, mul(eligibleValue, 10000, 10500))
  const max = Math.min(me.cash, debt > recovery ? recovery : mul(debt, 1, 2, true))
  const n = useAmount(10 * unit)
  const terms = useTerms(id)
  const seize = seizedShares(n.n, qty, eligibleValue)
  const rows: Row[] = [
    ['Owner', actorName(owner)],
    ['Current debt', gnot(debt)],
    ['Eligible value', gnot(eligibleValue)],
    ['Locked', shares(qty)],
    ['Health', health(eligibleValue, debt)],
    ['Seizure incentive', '5%'],
    ['Proposed payment', gnot(n.n)],
    ['Expected transfer', shares(seize)],
  ]
  return (
    <Fields>
      <Counterparty id="liquidate-owner" label="Borrower" value={owner} change={setOwner} />
      <Segments label="Loan type" value={route} onChange={setRoute} values={['Credit', 'Leverage']} />
      <Field id="liquidate-amount" label="Repay on behalf" field={n} max={max} unit="GNOT" />
      <Facts rows={rows} />
      <Review
        op="liquidate"
        title="Liquidation"
        args={[id, owner, n.n, route]}
        rows={[...rows, ...terms]}
        invalid={
          !fresh(s)
            ? 'Refresh the price first.'
            : debt <= line(eligibleValue)
              ? 'This position is healthy.'
              : n.n > max
                ? 'Payment exceeds the recovery limit or available cash.'
                : n.n <= 0 && 'Enter a positive payment.'
        }
        risk="Cash goes to the lender pool. Collateral transfers at a 5% incentive on the discounted eligible value, capped by available shares. Recovery may still be less than the payment."
      />
    </Fields>
  )
}
function LendingMarket({ id }: { id: number }) {
  const { s, me } = useDesk()
  const v = s.vaults[id]
  return (
    <Panel
      title={names[id] + ' credit pool'}
      detail="Each vault has separate cash, loans, reserves and losses."
    >
      <div className="a-stats">
        <Stat name="Utilization" hint="Debt / (debt + available cash)">
          {pct(v.loans, v.loans + v.cash)}
        </Stat>
        <Stat name="Available cash" hint="GNOT">
          {fmt(v.cash)}
        </Stat>
        <Stat name="Outstanding" hint="GNOT">
          {fmt(v.loans)}
        </Stat>
        <Stat name="Your supply" hint={'Withdrawable ' + gnot(Math.min(me.positions[id].supply, v.cash))}>
          {fmt(me.positions[id].supply)}
        </Stat>
      </div>
      <Facts
        rows={[
          ['Reserves', gnot(v.reserves)],
          ['Recorded bad debt', gnot(v.badDebt)],
          ['Uncovered losses', gnot(v.loss)],
        ]}
      />
      <Help title="Who absorbs bad debt?">
        A tenth of each interest accrual goes to reserves, rounded down. Lenders share the rest. Liquidation
        covers up to half the debt unless the collateral cannot cover debt plus the incentive. Reserves absorb
        shortfalls first. Uncovered amounts reduce suppliers’ claims in this pool.
      </Help>
    </Panel>
  )
}
function CreditDesk({ id }: { id: number }) {
  const [tab, set] = useState(0)
  return (
    <>
      <div className="a-split a-form-first">
        <RiskOverview id={id} />
        <Panel title="Credit actions">
          <Segments label="Credit action" value={tab} onChange={set} values={labels} />
          {tab < 6 ? (
            <LoanAction key={tab} tab={tab} id={id} />
          ) : tab === 6 ? (
            <FeeRepay id={id} />
          ) : (
            <Liquidate id={id} />
          )}
          <Callout tone={tab === 7 ? 'warn' : 'blue'}>
            {tab < 6
              ? risks[tab]
              : tab === 6
                ? 'Only your portion of unharvested wrapped fees can fund debt. Opt in separately.'
                : 'Liquidation requires a fresh independent price and health below 1×.'}
          </Callout>
        </Panel>
      </div>
      <LendingMarket id={id} />
    </>
  )
}
export function Borrow() {
  const [id, set] = useState(location.search.includes('v=1') ? 1 : 0)
  return (
    <>
      <Title label="Isolated credit" tools={<MarketTabs id={id} change={set} />}>
        Borrow
      </Title>
      <CreditDesk key={id} id={id} />
    </>
  )
}

function Stress({
  id,
  gnsQty,
  wQty,
  debt,
  equity,
}: {
  id: number
  gnsQty: number
  wQty: number
  debt: number
  equity: number
}) {
  const { s } = useDesk()
  return (
    <Panel
      title="Price stress"
      detail={
        'Illustrative ' +
        names[id].toLowerCase() +
        ' route after this action. Static inventory, current debt and exit cost. No future yield or additional swap impact.'
      }
    >
      <Table
        name="GNS price scenarios"
        columns={['GNS move', 'Gross GNOT', 'Net equity', 'vs cash in', 'Health']}
        rows={[-60, -30, -10, 0, 20].map((n) => {
          const gross = mul(gnsQty, mul(s.price, 100 + n, 100)) + wQty
          const after = netOf(gross, s.costBps)
          const net = after - debt
          return [
            (n > 0 ? '+' : '') + n + '%',
            fmt(gross),
            gnot(net),
            signed(net - equity) + ' GNOT',
            health(netOf(after, 500), debt),
          ]
        })}
      />
    </Panel>
  )
}
function LeverageDesk({ id }: { id: number }) {
  const { s, me } = useDesk()
  const p = me.positions[id]
  const v = s.vaults[id]
  const [tab, set] = useState(0)
  const equity = useAmount(100 * unit)
  const advance = useAmount(50 * unit)
  const gross = equity.n + advance.n
  const entry = deploy(s, id, gross)
  const minShares = useMinimum(netOf(entry.minted, 50))
  const qty = useMinimum(p.leverage)
  const exit = unwind(s, id, qty.n)
  const minCash = useMinimum(netOf(exit.cash, 50))
  const pay = p.leverage ? mul(qty.n, p.advance, p.leverage, true) : 0
  const multiplier = equity.n ? fmt(mul(gross, unit, equity.n)) + '×' : '—'
  const terms = useTerms(id)
  const entryRows: Row[] = [
    ['Equity', gnot(equity.n)],
    ['Credit advance', gnot(advance.n)],
    ['Gross deployment', gnot(gross) + ' · ' + multiplier],
    ['Swap', wrapped(entry.sold) + ' → ' + gns(entry.out)],
    ['Fee', wrapped(entry.fee)],
    ['Impact incl. fee', entry.impact],
    ['Estimated locked', shares(entry.minted)],
    ['Minimum locked', shares(minShares.n)],
    ['New annual interest', gnot(mul(advance.n, v.rate, 10000))],
    ['Marked equity on entry', gnot(entry.mark - advance.n)],
    ['Swap tolerance', '5%'],
    ['Health at entry', health(netOf(netOf(entry.mark, s.costBps), 500), advance.n)],
  ]
  const exitRows: Row[] = [
    ['Burn locked', shares(qty.n)],
    ['Sell', gns(exit.sold)],
    ['Swap fee', gns(exit.fee)],
    ['Execution cost', gnot(exit.cost)],
    ['Net proceeds · est.', gnot(exit.cash)],
    ['Minimum proceeds', gnot(minCash.n)],
    ['Debt first · est.', gnot(pay)],
    ['Residual · est.', gnot(exit.cash - pay)],
    ['Debt after · est.', gnot(p.advance - pay)],
    ['Exit tolerance incl. costs', '5%'],
    ['If exit restakes LP', qty.n > v.liquid ? bps(v.multiplier) + ' → 30%' : 'No reset'],
  ]
  const retained = tab ? Math.max(0, p.leverage - qty.n) : p.leverage
  const part = (remaining: number, afterEntry: number) =>
    tab
      ? v.shares
        ? mul(remaining, retained, v.shares)
        : 0
      : mul(afterEntry, p.leverage + entry.minted, entry.postShares)
  return (
    <>
      <div className="a-split a-form-first">
        <div className="a-stack">
          <RiskOverview id={id} route />
          <Panel title="Current route">
            <Facts
              rows={[
                ['Equity in', gnot(p.equity)],
                ['Gross mark', gnot(value(v, p.leverage, s.price))],
                ['Locked LP', shares(p.leverage)],
                ['Net mark', gnot(value(v, p.leverage, s.price) - p.advance)],
                ['Net P&L before exit', gnot(value(v, p.leverage, s.price) - p.advance - p.equity)],
              ]}
            />
            <Callout tone="warn">
              The credit advance goes directly into the LP. These shares cannot be pledged again. Use the
              liquidation tab in <a href={'/app/borrow?v=' + id}>Borrow</a> for distressed routes.
            </Callout>
          </Panel>
        </div>
        <Panel title="Route builder">
          <Segments
            label="Route action"
            value={tab}
            onChange={set}
            values={[p.leverage ? 'Increase' : 'Open', 'Reduce / close']}
          />
          {!tab ? (
            <>
              <div className="a-route">
                <span>Cash + loan</span>
                <ArrowRight size={14} />
                <span>Swap</span>
                <ArrowRight size={14} />
                <span>Lock LP</span>
              </div>
              <Field id="leverage-equity" label="Your equity" field={equity} unit="GNOT" max={me.cash} />
              <Field
                id="leverage-advance"
                label="Credit advance"
                field={advance}
                unit="GNOT"
                max={Math.min(mul(equity.n, 1, 2), v.cash)}
                hint="Maximum 1.5× exposure, subject to the final collateral check."
              />
              <Field id="leverage-minShares" label="Minimum shares" field={minShares} unit="sh" />
              <Facts rows={entryRows} />
              <Review
                op="leverage"
                title={p.leverage ? 'Increase' : 'Open leverage'}
                args={[id, equity.n, advance.n, minShares.n]}
                rows={[...entryRows, ...terms]}
                invalid={
                  me.positions.some((loan) => loan.debt > 0)
                    ? 'Repay ordinary credit before borrowing for this route.'
                    : !fresh(s)
                      ? 'Refresh the independent feed first.'
                      : equity.n > me.cash || advance.n > v.cash
                        ? 'Check available equity and pool cash.'
                        : equity.n <= 0 || advance.n <= 0 || minShares.n <= 0
                          ? 'Use positive amounts.'
                          : advance.n > mul(equity.n, 1, 2) && 'Maximum advance is half of your equity.'
                }
                risk="Borrowing magnifies loss. A price decline can transfer your locked shares to a liquidator. Interest accrues even when out of range."
              />
            </>
          ) : (
            <>
              <div className="a-route">
                <span>Sell LP</span>
                <ArrowRight size={14} />
                <span>Repay</span>
                <ArrowRight size={14} />
                <span>Return cash</span>
              </div>
              <Field
                id="close-shares"
                label="Shares to unwind"
                field={qty}
                unit="sh"
                max={p.leverage}
                hint="Select Max for full repayment and closure."
              />
              <Field id="close-minProceeds" label="Minimum net proceeds" field={minCash} unit="GNOT" />
              <Facts rows={exitRows} />
              <Review
                op="close"
                title={qty.n === p.leverage ? 'Full close' : 'Reduce exposure'}
                args={[id, qty.n, minCash.n]}
                rows={[...exitRows, ...terms]}
                invalid={
                  qty.n <= 0 || qty.n > p.leverage
                    ? 'Enter an available locked amount.'
                    : minCash.n <= 0 && 'Choose a positive minimum.'
                }
                risk="Principal and interest are paid before any residual equity. If conversion fails, the position remains open and debt keeps accruing. Requote after recovery."
              />
            </>
          )}
        </Panel>
      </div>
      <Stress
        id={id}
        gnsQty={part(v.gns, entry.newGns)}
        wQty={part(v.wrapped, entry.newWrapped)}
        debt={tab ? p.advance - pay : p.advance + advance.n}
        equity={tab ? (p.leverage ? mul(p.equity, retained, p.leverage, true) : 0) : p.equity + equity.n}
      />
      <LendingMarket id={id} />
    </>
  )
}
export function Leverage() {
  const [id, set] = useState(location.search.includes('v=1') ? 1 : 0)
  return (
    <>
      <Title label="Financed liquidity" tools={<MarketTabs id={id} change={set} />}>
        Leverage
      </Title>
      <LeverageDesk key={id} id={id} />
    </>
  )
}

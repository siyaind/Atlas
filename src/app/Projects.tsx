import { useState } from 'react'
import { hosted } from '../hosted'
import { Download } from 'lucide-react'
import type { Proposal, Series, Snapshot } from '../api'
import Payout from '../Payout'
import { Field, Fields, MarketTabs, Review, Select, useAmount, useDesk, useMinimum } from './forms'
import { Badge, Callout, Facts, Help, Pair, Panel, Stat, Table, Title, names, type Row } from './primitives'
import {
  actorName,
  bps,
  day,
  deploy,
  fmt,
  fresh,
  gnot,
  mul,
  netOf,
  raw,
  shares,
  signed,
  stamp,
  unit,
  unwind,
  value,
} from './units'
import { ActivityTable, recent } from './Transactions'

const seriesRisk =
  'Junior absorbs the first loss. Senior has priority but can lose principal too. Neither payout is guaranteed.'
const termRows = (id: number, deadline: number, maturity: number): Row[] => [
  ['Strategy', names[id] + ' range'],
  ['Funding closes', stamp(deadline)],
  ['Maturity', stamp(maturity)],
  ['Capital per side', '100 GNOT'],
  ['Senior cap', '103 GNOT'],
  ['Junior payout', 'Residual'],
  ['Maximum slippage', '1%'],
]
function SeriesView({ series: q }: { series: Series }) {
  const { actor, s } = useDesk()
  const terms: Row[] = [['Series', '#' + q.id], ...termRows(q.vault, q.deadline, q.maturity)]
  const owners = [q.senior, q.junior]
  const eligible = actor === 7 || owners.includes(actor)
  const activated = q.senior !== -1 && q.junior !== -1
  const open = q.stage === 'funding' && q.deadline > s.now
  const canCancel =
    q.stage === 'funding' &&
    (!open || (!activated && owners.includes(actor)) || (!q.cash && q.creator === actor))
  const finished = q.stage === 'settled' || q.stage === 'cancelled'
  const entry = deploy(s, q.vault, 200 * unit)
  const exit = unwind(s, q.vault, q.shares)
  const minShares = useMinimum(netOf(entry.minted, 100))
  const minCash = useMinimum(netOf(exit.cash, 100))
  const entryRows: Row[] = [
    ['Expected shares', shares(entry.minted)],
    ['Floor', shares(minShares.n)],
    ['Price impact incl. fee', entry.impact],
  ]
  const exitRows: Row[] = [
    ['Exit shares', shares(q.shares)],
    ['Expected recovery', gnot(exit.cash)],
    ['Floor', gnot(minCash.n)],
    ['Execution cost', gnot(exit.cost)],
  ]
  return (
    <Panel title={'Series #' + q.id} tools={<Badge tone={finished ? 'subtle' : 'blue'}>{q.stage}</Badge>}>
      <div className="a-grid">
        <Facts rows={terms} />
        <Fields>
          <Facts
            rows={[
              ['Creator', actorName(q.creator)],
              ['Reserved shares', shares(q.shares)],
              ['Isolated cash', gnot(q.cash)],
              ['Net recovery', q.stage === 'settled' ? gnot(q.recovery) : 'Unsettled'],
            ]}
          />
          {q.stage === 'pending' && (
            <Callout tone="warn">
              Exit requested. Funds remain reserved until conversion succeeds. The recovery is unknown.
            </Callout>
          )}
          {q.stage === 'active' && s.now < q.maturity && (
            <Callout>Locked until maturity. The scenario clock is currently {stamp(s.now)}.</Callout>
          )}
          {q.stage === 'funding' && !open && (
            <Callout tone="warn">
              Funding closed. Cancel the series to release each investor’s refund.
            </Callout>
          )}
          {open && !activated && owners.includes(actor) && (
            <Callout>A different account must fund the other side.</Callout>
          )}
          {open && activated && !eligible && (
            <Callout>Fully funded. An investor or the keeper can activate before the deadline.</Callout>
          )}
        </Fields>
      </div>
      <Table
        name="Investor entitlements"
        columns={['Priority', 'Owner', 'Funded', 'Entitlement', 'Action']}
        rows={owners.map((owner, side) => {
          const name = side ? 'Junior' : 'Senior'
          const claimed = side ? q.juniorClaimed : q.seniorClaimed
          const amount = side ? q.juniorDue : q.seniorDue
          return [
            name,
            actorName(owner),
            owner !== -1 ? '100 GNOT' : 'Open',
            finished && owner !== -1 ? gnot(amount) : '—',
            owner === -1 && open && !owners.includes(actor) ? (
              <Review
                title={'Fund ' + name.toLowerCase()}
                op="seriesFund"
                args={[q.id, side]}
                condensed
                rows={[['Debit', '100 GNOT'], ['Side', name], ...terms]}
                risk={seriesRisk}
              />
            ) : finished && owner === actor && !claimed ? (
              <Review
                title={q.stage === 'cancelled' ? 'Refund' : 'Claim'}
                op="seriesClaim"
                args={[q.id, side]}
                condensed
                rows={[
                  [name + ' claim', '#' + q.id],
                  ['Cash credited', gnot(amount)],
                ]}
                risk="This consumes the entire entitlement for this side, even when final recovery is zero."
              />
            ) : claimed ? (
              'Claimed'
            ) : (
              '—'
            ),
          ]
        })}
      />
      {canCancel && (
        <Review
          op="seriesCancel"
          title="Cancel series"
          primary={false}
          args={[q.id]}
          rows={terms}
          risk="Cancellation is final. Each funded side must claim its refund separately."
        />
      )}
      {open && activated && eligible && (
        <>
          <Field
            field={minShares}
            label="Minimum shares on activation"
            unit="sh"
            id="seriesActivate-minShares"
          />
          <Facts rows={entryRows} />
          <Review
            op="seriesActivate"
            title="Activate"
            args={[q.id, minShares.n]}
            rows={[...terms, ...entryRows]}
            risk="All 200 GNOT will be deployed in the selected LP. Neither investor can exit before maturity."
          />
        </>
      )}
      {q.stage === 'active' && eligible && s.now >= q.maturity && (
        <Review
          op="seriesUnwind"
          title="Request exit"
          args={[q.id]}
          rows={terms}
          risk="This opens the pending checkpoint. No investor is paid until the position has converted back to cash."
        />
      )}
      {q.stage === 'pending' && eligible && (
        <>
          <Field field={minCash} label="Minimum recovery" unit="GNOT" id="seriesSettle-minCash" />
          <Facts rows={exitRows} />
          <Review
            op="seriesSettle"
            title="Settle"
            args={[q.id, minCash.n]}
            rows={[...terms, ...exitRows]}
            risk="Actual proceeds after conversion and costs determine both claims. Settlement fixes the payout and cannot be repeated."
          />
        </>
      )}
    </Panel>
  )
}
export function Structured() {
  const { s } = useDesk()
  const [id, set] = useState(location.search.includes('v=1') ? 1 : 0)
  const [selected, select] = useState(-1)
  const terms = termRows(id, s.now + 7 * day, s.now + 30 * day)
  const series = [...s.series].sort((a, b) => b.id - a.id)
  const chosen = series.find((q) => q.id === selected) ?? series[0]
  return (
    <>
      <Title
        label="Dated strategies"
        intro="Two investors share one LP position. Senior is paid first up to the cap. Junior takes the remainder."
      >
        Structured markets
      </Title>
      <div className="a-grid">
        <Panel title="Create a series" tools={<MarketTabs id={id} change={set} />}>
          <Facts rows={terms} />
          <Review
            op="seriesCreate"
            title="Create series"
            args={[id]}
            rows={terms}
            risk="Creation starts the funding window. Funding each side and deploying the capital are separate transactions."
          />
        </Panel>
        <Panel
          title="Series ledger"
          detail="Select an ID to view funding, deployment, settlement and claims."
        >
          <Table
            name="Series list"
            columns={['Series', 'Vault', 'State', 'Funded cash']}
            empty="No live series. Create one to start the seven-day funding window."
            limit={4}
            rows={series.map((q) => [
              <button
                className="a-btn a-small"
                aria-pressed={q.id === chosen.id}
                onClick={() => select(q.id)}
              >
                #{q.id}
              </button>,
              names[q.vault],
              q.stage,
              gnot(q.cash),
            ])}
          />
          <Callout tone="warn">{seriesRisk}</Callout>
        </Panel>
      </div>
      {chosen && <SeriesView key={chosen.id} series={chosen} />}
      <Panel
        title="Priority waterfall"
        detail="Illustrative net proceeds for two 100 GNOT contributions. This does not change a series."
      >
        <Payout />
      </Panel>
    </>
  )
}

const actionNames = [
  'Set policy',
  'Allocate',
  'Collect fees',
  'Rebalance',
  'Withdraw',
  'Pause',
  'Resume',
  'Emergency exit',
  'Redeem',
]
const allowed = [...names, 'Both vaults']
const riskText = [
  'Changing policy supersedes other open proposals. A higher cap allows more treasury capital into liquidity pools.',
  'Idle cash converts into managed liquidity. The position carries price, fee and delayed-exit risk.',
  'Harvested earnings remain in the vault NAV. They are not a separate treasury payment.',
  'Rebalancing resets eligible stake age for this vault and may reduce earnings.',
  'Idle GNOT transfers to Operator A, the fixed recipient. It cannot be recalled.',
  'Pausing invalidates pending proposals. Only resume and emergency exit remain available.',
  'Resuming supersedes all open emergency actions and restores ordinary operation.',
  'Both vaults unwind to Operator A and all idle cash is transferred. Only swap slippage is bounded. A stale feed can hide loss.',
  'Shares burn and proceeds return to treasury cash. Price impact and execution costs reduce recovery.',
]
function motionRows(
  action: number,
  vault: number,
  amount: number,
  slip: number,
  expiry: number,
  minimum: number,
): Row[] {
  const rows: Row[] = [
    ['Action', actionNames[action]],
    ['Expires', stamp(expiry)],
  ]
  if ([0, 1, 2, 3, 8].includes(action))
    rows.push([action === 0 ? 'Allowed vaults' : 'Strategy', allowed[vault]])
  if ([0, 1, 4, 8].includes(action))
    rows.push([action === 0 ? 'New cap' : 'Amount', action === 8 ? shares(amount) : gnot(amount)])
  if ([0, 1, 3, 7, 8].includes(action)) rows.push(['Maximum slippage', bps(slip)])
  if ([1, 8].includes(action))
    rows.push(['Committed minimum', action === 1 ? shares(minimum) : gnot(minimum)])
  if ([4, 7].includes(action)) rows.push(['Fixed recipient', actorName(3)])
  return rows
}
function NewProposal() {
  const { s } = useDesk()
  const t = s.treasury
  const [action, change] = useState(t.paused ? 6 : 1)
  const [id, set] = useState(t.allowed === 1 ? 1 : 0)
  const size = useAmount(100 * unit)
  const tolerance = useAmount(t.slipBps, 'integer')
  const useVault = [0, 1, 2, 3, 8].includes(action)
  const useQty = [0, 1, 4, 8].includes(action)
  const useSlip = [0, 1, 3, 7, 8].includes(action)
  const vault = useVault ? id : 0
  const amount = useQty ? size.n : 0
  const slip = useSlip ? tolerance.n : 0
  const mark = s.vaults[vault]
  const min =
    action === 1
      ? netOf(mul(amount, unit, mark.nav || unit), slip)
      : action === 8
        ? netOf(value(mark, amount, s.price), slip)
        : 0
  const rows = motionRows(action, vault, amount, slip, s.now + day * 3, min)
  const problem =
    t.paused && ![6, 7].includes(action)
      ? 'Resume or request an emergency exit while paused.'
      : !t.paused && [6, 7].includes(action)
        ? 'This action requires an approved pause.'
        : slip > (action === 0 ? 300 : t.slipBps)
          ? 'Slippage exceeds the permitted maximum.'
          : useQty && amount <= 0 && 'Enter a positive amount.'
  return (
    <Panel title="New proposal" detail="A proposal is immutable. The creator must cast a separate vote.">
      <Select
        id="treasuryPropose-action"
        label="Action"
        options={actionNames}
        value={action}
        change={(n) => {
          change(n)
          if (id === 2) set(0)
        }}
      />
      {useVault && (
        <Select
          id="treasuryPropose-vault"
          label={action === 0 ? 'Allowed vaults' : 'Vault'}
          options={action === 0 ? allowed : [...names]}
          value={id}
          change={set}
        />
      )}
      {useQty && (
        <Field
          id="treasuryPropose-amount"
          label={action === 0 ? 'Aggregate cap' : 'Quantity'}
          field={size}
          unit={action === 8 ? 'sh' : 'GNOT'}
          max={action === 8 ? t.shares[id] : action !== 0 ? t.cash : undefined}
        />
      )}
      {useSlip && (
        <Field
          id="treasuryPropose-slipBps"
          label="Maximum slippage"
          field={tolerance}
          unit="bps"
          max={action === 0 ? 300 : t.slipBps}
        />
      )}
      <Facts rows={rows} />
      <Review
        op="treasuryPropose"
        title="Proposal"
        args={[action, vault, amount, slip]}
        rows={rows}
        risk={riskText[action]}
        invalid={problem}
      />
    </Panel>
  )
}
function ProposalView({ p, operator }: { p: Proposal; operator: boolean }) {
  const { actor } = useDesk()
  const rows: Row[] = [
    ['Proposal', '#' + p.id],
    ['Created by', actorName(p.creator)],
    ...motionRows(p.action, p.vault, p.amount, p.slipBps, p.expiry, p.minimum),
    ['Approved by', p.votes.map(actorName).join(', ') || 'No votes'],
  ]
  const risk = riskText[p.action]
  return (
    <Panel
      title={'Proposal #' + p.id}
      tools={
        <Badge tone={p.stage === 'pending' ? 'blue' : 'subtle'}>
          {p.stage} · {p.votes.length}/2
        </Badge>
      }
    >
      <Facts rows={rows} />
      <Callout tone="warn">{risk}</Callout>
      {operator && p.stage === 'pending' && (
        <div className="a-actions">
          <Review
            op="treasuryApprove"
            title="Approve"
            args={[p.id]}
            condensed
            rows={rows}
            risk={risk}
            disabled={p.votes.includes(actor)}
          />
          <Review
            op="treasuryExecute"
            title="Execute"
            args={[p.id]}
            condensed
            rows={rows}
            risk={risk}
            disabled={p.votes.length < 2}
          />
          <Review
            op="treasuryCancel"
            title="Cancel"
            args={[p.id]}
            condensed
            primary={false}
            rows={rows}
            risk="This invalidates all votes. A replacement proposal needs fresh approvals."
          />
        </div>
      )}
    </Panel>
  )
}
function csvExport(s: Snapshot) {
  const t = s.treasury
  const now = stamp(s.now)
  const rows = [
    [
      'record',
      'observed_utc',
      'vault',
      'receipt_shares',
      'mark_gnot',
      'cost_gnot',
      'fees_wgnot',
      'incentives_gns',
      'cash_gnot',
      'realized_gnot',
      'action',
      'actor',
      'event_utc',
      hosted ? 'demo_fee_ugnot' : 'fee_ugnot',
      hosted ? 'demo_receipt_id' : 'hash',
      'proposal',
      'quantity',
      'unit',
      'slippage_bps',
      'votes',
      'status',
      'fees_gns',
    ],
    ['cash', now, '', '', '', '', '', '', raw(t.cash), raw(t.realized)],
    ...s.vaults.map((v, i) => [
      'position',
      now,
      names[i],
      raw(t.shares[i]),
      raw(value(v, t.shares[i], s.price)),
      raw(t.cost[i]),
      raw(t.fees[i]),
      raw(t.rewards[i]),
      ...Array<string>(13).fill(''),
      raw(t.gnsFees[i]),
    ]),
    ...t.proposals.map((p) => [
      'proposal',
      now,
      allowed[p.vault],
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      actionNames[p.action],
      actorName(p.creator),
      '',
      '',
      '',
      String(p.id),
      raw(p.amount),
      p.action === 8 ? 'sh' : 'GNOT',
      String(p.slipBps),
      p.votes.map(actorName).join(' + '),
      p.stage,
    ]),
    ...recent(s.history.filter((r) => r.op.startsWith('treasury'))).map((r) => [
      hosted ? 'simulation' : 'transaction',
      now,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      r.op,
      actorName(r.actor),
      stamp(r.time),
      String(r.fee),
      r.hash,
    ]),
  ]
  const csv = rows
    .map((row) =>
      Array.from({ length: rows[0].length }, (_, i) => '"' + (row[i] || '').replaceAll('"', '""') + '"').join(
        ',',
      ),
    )
    .join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = (hosted ? 'atlas-demo-treasury-' : 'atlas-treasury-') + s.now + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function Treasury() {
  const { s, me, actor } = useDesk()
  const t = s.treasury
  const operator = actor >= 3 && actor <= 5
  const [id, select] = useState(-1)
  const amount = useAmount(200 * unit)
  const items = [...t.proposals].sort((a, b) => b.id - a.id)
  const chosen = items.find((p) => p.id === id) ?? items[0]
  const marks = s.vaults.map((v, i) => value(v, t.shares[i], s.price))
  const exposure = marks.reduce((acc, n, i) => acc + Math.max(n, t.cost[i]), 0)
  const unrealized = marks.reduce((acc, n, i) => acc + n - t.cost[i], 0)
  const policy: Row[] = [
    ['Required votes', '2 of 3'],
    ['Operators', 'A · B · C'],
    ['Fixed recipient', actorName(3)],
    ['Allowed asset', 'GNOT'],
    ['Proposal life', '3 days'],
  ]
  const initial: Row[] = [
    ...policy,
    ['Vaults', 'Wide only'],
    ['Exposure cap', '500 GNOT'],
    ['Max slippage', '1%'],
  ]
  return (
    <>
      <Title
        label="Project liquidity"
        tools={
          t.created && (
            <button className="a-btn" type="button" onClick={() => csvExport(s)}>
              <Download size={15} />
              Export CSV
            </button>
          )
        }
      >
        Treasury
      </Title>
      {!operator && (
        <Callout>
          Read-only account. Switch to Operator A, B or C to manage this project.{' '}
          {hosted
            ? 'Two distinct demo operators must approve each proposal.'
            : 'Each approval requires its own signature.'}
        </Callout>
      )}
      {!t.created ? (
        <Panel
          title={hosted ? 'Create a demo project' : 'Create the local project'}
          detail="No treasury exists yet. Creation starts with the following policy."
        >
          <Facts rows={initial} />
          {operator && (
            <Review
              title="Create treasury"
              op="treasuryCreate"
              args={[]}
              rows={initial}
              risk={
                hosted
                  ? 'This demo project has three fixed operators and one recipient. Creating it leaves balances unchanged.'
                  : 'The local project has three fixed operators and one recipient. Creating it does not yet move funds.'
              }
            />
          )}
        </Panel>
      ) : (
        <>
          <Panel
            title="Treasury inventory"
            tools={<Badge tone={t.paused ? 'warn' : 'positive'}>{t.paused ? 'Paused' : 'Operating'}</Badge>}
          >
            <div className="a-stats">
              <Stat name="Idle GNOT" test="treasury-cash">
                {fmt(t.cash)}
              </Stat>
              <Stat name="Exposure" hint={'Cap ' + gnot(t.cap)}>
                {fmt(exposure)}
              </Stat>
              <Stat name="Realized GNOT">{signed(t.realized)}</Stat>
              <Stat name="Unrealized GNOT" hint={fresh(s) ? 'At current feed' : 'Stale feed'}>
                {signed(unrealized)}
              </Stat>
            </div>
            <Table
              name="Treasury positions"
              columns={[
                'Strategy',
                'Shares',
                'Cost GNOT',
                'NAV GNOT',
                'Fees wGNOT',
                'Fees GNS',
                'Rewards GNS',
              ]}
              rows={s.vaults.map((_, i) => [
                <Pair id={i} />,
                fmt(t.shares[i]),
                fmt(t.cost[i]),
                fmt(marks[i]),
                fmt(t.fees[i]),
                fmt(t.gnsFees[i]),
                fmt(t.rewards[i]),
              ])}
            />
            <Help title="How do limits and earnings work?">
              Each vault contributes the larger of cost and marked value to exposure. Fees and rewards are
              embedded in NAV, not extra cash. Realized P&amp;L is recovery less released cost. Feed observed{' '}
              {stamp(s.observed)}.
            </Help>
          </Panel>
          <div className="a-grid">
            <Panel title="Policy & capital">
              <Facts
                rows={[
                  ...policy,
                  ['Vaults', allowed[t.allowed]],
                  ['Maximum slippage', bps(t.slipBps)],
                  ['Total deposited', gnot(t.deposited)],
                  ['Paid out', gnot(t.withdrawn)],
                ]}
              />
              {operator && !t.paused && (
                <>
                  <Field
                    id="treasuryDeposit-amount"
                    field={amount}
                    label={hosted ? 'Contribute from demo cash' : 'Contribute from local cash'}
                    unit="GNOT"
                    max={me.cash}
                  />
                  <Review
                    title="Treasury deposit"
                    op="treasuryDeposit"
                    args={[amount.n]}
                    primary={false}
                    rows={[
                      [actorName(actor), '−' + gnot(amount.n)],
                      ['Treasury', '+' + gnot(amount.n)],
                    ]}
                    invalid={amount.n <= 0 && 'Enter a positive amount.'}
                    risk="Capital becomes project property. Only the fixed recipient can receive authorized withdrawals."
                  />
                </>
              )}
            </Panel>
            {operator && <NewProposal />}
          </div>
          <div className="a-grid">
            <Panel
              title="Proposals"
              detail="Select a proposal to inspect its immutable terms. Two distinct approvals enable execution."
            >
              <Table
                name="Project proposals"
                columns={['ID', 'Action', 'Votes', 'State']}
                empty="No proposals yet."
                limit={6}
                rows={items.map((p) => [
                  <button
                    type="button"
                    className="a-btn a-small"
                    aria-pressed={p.id === chosen.id}
                    onClick={() => select(p.id)}
                  >
                    #{p.id}
                  </button>,
                  actionNames[p.action],
                  p.votes.length,
                  p.stage,
                ])}
              />
            </Panel>
            {chosen && <ProposalView p={chosen} operator={operator} />}
          </div>
          <Panel title="Execution history">
            <ActivityTable records={recent(s.history.filter((r) => r.op.startsWith('treasury')))} />
          </Panel>
        </>
      )}
    </>
  )
}

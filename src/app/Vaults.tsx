import { useState } from 'react'
import { hosted } from '../hosted'
import { MoveRight } from 'lucide-react'
import type { Vault } from '../api'
import { Field, Fields, Review, useAmount, useDesk, useMinimum } from './forms'
import {
  Badge,
  Callout,
  Facts,
  Help,
  LinkButton,
  Pair,
  Panel,
  Segments,
  Stat,
  Table,
  Title,
  names,
  pathFor,
} from './primitives'
import {
  actorName,
  age,
  bps,
  deploy,
  fmt,
  fresh,
  gnot,
  gns,
  inRange,
  mul,
  netOf,
  quoteSwap,
  shares,
  short,
  signed,
  stamp,
  total,
  unit,
  value,
  wrapped,
} from './units'
import { ActivityTable, recent } from './Transactions'

function WalletActions() {
  const { me } = useDesk()
  const [tab, setTab] = useState(0)
  const amount = useAmount(100 * unit)
  const ops = ['fund', 'cashOut', 'wrap', 'unwrap']
  const titles = ['Fund', 'Cash out', 'Wrap', 'Unwrap']
  const max = [Math.min(100000 * unit, Math.max(0, Math.floor(me.bank / 2))), me.cash, me.cash, me.wrapped][
    tab
  ]
  const n = amount.n
  const bank = hosted ? 'Demo bank' : 'Native bank'
  const cash = hosted ? 'Demo cash' : 'Local cash'
  const changes = [
    [
      [bank, '−' + gnot(n * 2)],
      [hosted ? 'To demo account' : 'To local account', '+' + gnot(n)],
      ['Wrapped balance', '+' + wrapped(n)],
      ['Fixture mint', '+' + gns(n)],
    ],
    [
      [cash, '−' + gnot(n)],
      [bank, '+' + gnot(n)],
    ],
    [
      [cash, '−' + gnot(n)],
      ['Wrapped balance', '+' + wrapped(n)],
    ],
    [
      ['Wrapped balance', '−' + wrapped(n)],
      [cash, '+' + gnot(n)],
    ],
  ][tab] as [string, string][]
  return (
    <Panel
      id="fund"
      title="Manage balance"
      detail={
        hosted
          ? 'Practice funding, wrapping and withdrawing test assets.'
          : 'Use disposable bank funds to get local assets.'
      }
    >
      <Segments label="Balance action" value={tab} onChange={setTab} values={titles} />
      <Field
        field={amount}
        id={ops[tab] + (tab === 0 ? '-cash' : '-amount')}
        label={tab === 0 ? 'Cash to credit' : 'Amount'}
        unit={tab === 3 ? 'wGNOT' : 'GNOT'}
        max={max}
        hint={
          tab === 0 ? 'The bank sends twice this amount. Half stays liquid and half wraps at 1:1.' : undefined
        }
      />
      <Facts rows={changes} />
      <Review
        op={ops[tab]}
        title={titles[tab]}
        args={[n]}
        rows={changes}
        invalid={n <= 0 ? 'Enter a positive amount.' : n > max && 'Amount exceeds available balance.'}
        risk={
          hosted
            ? 'This changes simulated balances in your tab. Demo assets have no cash value.'
            : tab === 0
              ? 'The realm takes custody of the bank transfer. The local GNS grant is synthetic and has no public value. Leave enough in the bank for network fees.'
              : 'Only the selected local account is affected. Network fees still come from its native bank.'
        }
      />
    </Panel>
  )
}

function WalletSummary() {
  const { me, actor, s } = useDesk()
  const pool = me.positions.reduce((sum, p, i) => sum + value(s.vaults[i], total(p), s.price), 0)
  const gnsMark = mul(me.gns, s.price)
  const breakdown = [me.cash, me.wrapped, gnsMark, pool]
  const sum = breakdown.reduce((a, b) => a + b, 0)
  let offset = 0
  return (
    <Panel className="a-overview">
      <div className="a-section-head">
        <span className="a-eyebrow">Liquid assets + direct shares</span>
        <Badge tone="blue">
          {actorName(actor)} · {hosted ? 'Demo' : short(me.address)}
        </Badge>
      </div>
      <div className="a-allocation">
        <div>
          <div className="a-big" data-testid="marked-value">
            {fmt(sum)}
          </div>
          <p>GNOT equivalent at the {hosted ? 'demo' : 'local'} feed</p>
        </div>
        <svg viewBox="0 0 120 120" width="112" height="112" aria-hidden="true">
          <circle cx="60" cy="60" r="48" fill="none" stroke="var(--line)" strokeWidth="11" />
          {breakdown.map((n, i) => {
            if (n <= 0 || !sum) return null
            const width = Number((BigInt(n) * 10000n) / BigInt(sum))
            const start = offset
            offset += width
            return (
              <circle
                key={i}
                cx="60"
                cy="60"
                r="48"
                fill="none"
                pathLength="10000"
                transform="rotate(-90 60 60)"
                strokeWidth="11"
                stroke={['var(--accent)', 'var(--blue)', '#b0bbb9', '#6599d0'][i]}
                strokeDasharray={Math.max(1, width - 92) + ' 10000'}
                strokeDashoffset={-start}
              />
            )
          })}
        </svg>
      </div>
      <div className="a-inventory">
        {[hosted ? 'Demo cash' : 'Local cash', 'Wrapped', 'Governance', 'Vault mark'].map((label, i) => (
          <div key={label}>
            <span>
              <i />
              {label}
            </span>
            <strong data-testid={['cash', 'wrapped', 'gns', 'vault-value'][i]}>
              {[gnot(me.cash), wrapped(me.wrapped), gns(me.gns), gnot(pool)][i]}
            </strong>
          </div>
        ))}
      </div>
      <Facts
        rows={[
          [hosted ? 'Demo bank' : 'Native bank', gnot(me.bank)],
          ['Token approval', fmt(me.approved) + ' each'],
          ['Scenario observation', stamp(s.observed)],
        ]}
      />
      <Help title="How is this mark calculated?">
        This adds cash, wrapped assets, GNS at the feed and free, pledged or listed vault shares at net asset
        value (NAV). Bank funds, loans, lending, queued claims, leveraged positions and structured stakes are
        separate. This gross mark does not subtract debt.
      </Help>
    </Panel>
  )
}

function ExitQueue({ vault }: { vault?: number }) {
  const { s, actor } = useDesk()
  const exits = s.exits.filter((e) => (vault == null ? e.owner === actor : e.vault === vault))
  return (
    <Panel
      title="Withdrawal queue"
      detail="Amounts belong to the recorded owner. A settled checkpoint becomes claimable once."
    >
      <Table
        name="Redemptions"
        columns={['Claim', 'Owner', 'Shares', 'GNS', 'wGNOT', 'State', 'Next step']}
        empty="No withdrawals recorded."
        rows={[...exits].reverse().map((e) => [
          '#' + e.id + ' · ' + names[e.vault],
          actorName(e.owner),
          fmt(e.shares),
          fmt(e.gns),
          fmt(e.wrapped),
          <Badge tone={e.stage === 'ready' ? 'positive' : 'subtle'}>{e.stage}</Badge>,
          e.stage === 'claimed' ? (
            'Paid'
          ) : e.stage === 'ready' && e.owner !== actor ? (
            'Owner only'
          ) : (
            <Review
              condensed
              op={e.stage === 'ready' ? 'claim' : 'settle'}
              title={e.stage === 'ready' ? 'Claim' : 'Settle'}
              args={[e.id]}
              rows={[
                [names[e.vault] + ' exit', '#' + e.id],
                ['Owner', actorName(e.owner)],
                ['Entitlement', gns(e.gns) + ' + ' + wrapped(e.wrapped)],
                ['Current multiplier', bps(s.vaults[e.vault].multiplier)],
                ['If restaked', '30%'],
              ]}
              risk={
                e.stage === 'ready'
                  ? 'Redemption pays this entitlement once and consumes the claim.'
                  : 'The LP exit checkpoints assets before the owner can claim. Unstaking can reset the position’s reward age.'
              }
            />
          ),
        ])}
      />
    </Panel>
  )
}
export function Portfolio() {
  const { s, me, actor } = useDesk()
  return (
    <>
      <Title
        label={
          hosted
            ? 'Browser demo / Simulated balances'
            : s.seeded
              ? 'Seeded market / Disposable balances'
              : 'Clean session / Disposable balances'
        }
        intro={
          hosted
            ? 'Try a strategy with test assets. Changes stay in this tab and reset when you close it.'
            : undefined
        }
        tools={
          <LinkButton primary href="/app/vaults">
            Explore vaults
          </LinkButton>
        }
      >
        Portfolio
      </Title>
      {s.paused && (
        <Callout tone="warn">
          {hosted ? 'Demo' : 'Local'} pool paused. Queued entitlements remain reserved.{' '}
          <a href="/app/lab">View scenario</a>
        </Callout>
      )}
      <div className="a-split">
        <WalletSummary />
        <WalletActions />
      </div>
      <Panel
        title="Vault ownership"
        detail="All amounts in vault-specific receipt shares. Only available shares can move."
        tools={
          <>
            <LinkButton href="/app/shares">Trade shares</LinkButton>
            <LinkButton href="/app/borrow">Borrow</LinkButton>
          </>
        }
      >
        <Table
          name="Your receipt shares"
          columns={['Vault', 'Available', 'Listed', 'Pledged', 'Leveraged', 'Pending exit', 'NAV / sh']}
          rows={me.positions.map((p, id) => [
            <Pair id={id} />,
            <span data-testid={'free-' + id}>{fmt(p.free)}</span>,
            fmt(p.posted),
            fmt(p.locked),
            fmt(p.leverage),
            fmt(p.queued),
            gnot(s.vaults[id].nav),
          ])}
        />
        {!me.positions.some((p) => total(p) || p.leverage || p.queued) && (
          <div className="a-empty">
            No shares yet. Fund a balance, approve both tokens, then make a deposit.
            <LinkButton href="/app/vaults/wide">Open wide vault</LinkButton>
          </div>
        )}
      </Panel>
      <Panel title="Credit & strategy balances">
        <Table
          name="Your isolated credit positions"
          columns={[
            'Market',
            'Supplied GNOT',
            'Borrowed GNOT',
            'Route debt GNOT',
            'Route equity in',
            'Manage',
          ]}
          rows={me.positions.map((p, i) => [
            names[i],
            fmt(p.supply),
            fmt(p.debt),
            fmt(p.advance),
            gnot(p.equity),
            <span>
              <a href={'/app/borrow?v=' + i}>Borrow</a> · <a href={'/app/leverage?v=' + i}>Leverage</a>
            </span>,
          ])}
        />
      </Panel>
      <ExitQueue />
      <Panel title="Recent activity" tools={<LinkButton href="/app/activity">All receipts</LinkButton>}>
        <ActivityTable compact records={recent(s.history.filter((r) => r.actor === actor)).slice(0, 5)} />
      </Panel>
    </>
  )
}

function RangeBand({ v }: { v: Vault }) {
  const { s } = useDesk()
  const inside = inRange(s.tick, v)
  const low = Math.min(-1500, v.lower - 90, s.tick - 50)
  const high = Math.max(1500, v.upper + 90, s.tick + 50)
  const x = (tick: number) => 10 + ((tick - low) * 380) / (high - low)
  return (
    <figure className="a-band">
      <div className="a-section-head">
        <span className="a-eyebrow">{v.shares ? 'LP #' + v.id : 'Unstaked'}</span>
        <Badge tone={inside ? 'positive' : 'warn'}>{inside ? 'In range' : 'Out of range'}</Badge>
      </div>
      <svg viewBox="0 0 400 68" width="100%" aria-hidden="true">
        <rect x="10" y="22" width="380" height="22" rx="3" fill="#252c31" />
        <rect
          x={x(v.lower)}
          y="15"
          width={x(v.upper) - x(v.lower)}
          height="36"
          rx="2"
          fill={inside ? 'var(--accent)' : 'var(--blue)'}
          opacity=".8"
        />
        {Array.from({ length: 75 }, (_, i) => (
          <path key={i} d={'M' + (15 + i * 5) + ' 22v22'} stroke="#0b0d0f" opacity=".44" />
        ))}
        <path d={'M' + x(s.tick) + ' 3v60'} stroke="var(--text)" strokeWidth="2" />
        <circle cx={x(s.tick)} cy="33" r="6" fill="var(--bg)" stroke="var(--text)" strokeWidth="2" />
      </svg>
      <figcaption>
        <span>Lower {v.lower}</span>
        <strong>Tick {s.tick}</strong>
        <span>Upper {v.upper}</span>
      </figcaption>
    </figure>
  )
}
export function Vaults() {
  const { s } = useDesk()
  return (
    <>
      <Title
        label="Managed liquidity"
        intro="Choose a price range. Only eligible in-range liquidity earns swap fees and staking rewards."
      >
        Vaults
      </Title>
      <div className="a-grid">
        {s.vaults.map((v, id) => (
          <Panel
            key={id}
            title={names[id] + ' range'}
            detail={id ? 'Narrow band · More frequent repositioning' : 'Broad band · Fewer range resets'}
          >
            <RangeBand v={v} />
            <Pair id={id} />
            <Facts
              rows={[
                ['Vault inventory', gnot(mul(v.gns, s.price) + v.wrapped)],
                ['NAV / share', gnot(v.nav)],
                ['Eligible age', age(v.age)],
                ['Reward rate', bps(v.multiplier)],
                ['Pool fee', bps(s.feeBps)],
              ]}
            />
            <LinkButton primary href={pathFor(id)}>
              Open {names[id].toLowerCase()} vault
            </LinkButton>
          </Panel>
        ))}
      </div>
      <Callout>
        {hosted
          ? 'Both vaults use simulated liquidity.'
          : s.seeded
            ? 'Both vaults include local seed liquidity.'
            : 'Clean local profile.'}{' '}
        The fee tier is a charge per swap. Actual returns depend on volume, eligibility, execution costs and
        inventory prices.
      </Callout>
      <PoolSwap />
    </>
  )
}

function PoolSwap() {
  const { s, me } = useDesk()
  const [dir, setDir] = useState(0)
  const amount = useAmount(20 * unit)
  const { out, impact, fee } = quoteSwap(s, dir, amount.n)
  const min = useMinimum(netOf(out, 50))
  const deadline = useAmount(15, 'integer')
  const end = s.now + deadline.n * 60
  const input = dir ? gns : wrapped
  const output = dir ? wrapped : gns
  const rows: [string, string][] = [
    ['Spent', input(amount.n)],
    ['Expected output', output(out)],
    ['Minimum output', output(min.n)],
    ['Pool charge', input(fee)],
    ['Impact incl. fee', impact],
    ['Price deadline', stamp(end)],
  ]
  return (
    <Panel
      title="Pool swap"
      id="swap"
      detail={
        hosted
          ? 'Trade demo assets against the same constant-product reserves used by the vaults.'
          : 'Trade local assets against the same constant-product reserves used by the vaults.'
      }
    >
      <div className="a-grid">
        <Fields>
          <Segments
            label="Swap direction"
            values={['wGNOT → GNS', 'GNS → wGNOT']}
            value={dir}
            onChange={setDir}
          />
          <Field
            id="swap-amount"
            label="Sell"
            unit={dir ? 'GNS' : 'wGNOT'}
            field={amount}
            max={dir ? me.gns : me.wrapped}
          />
          <Field id="swap-minOut" label="Minimum received" unit={dir ? 'wGNOT' : 'GNS'} field={min} />
          <Field id="swap-deadline" label="Valid for" unit="minutes" field={deadline} />
        </Fields>
        <Fields>
          <Facts rows={rows} />
          <Review
            title="Swap"
            op="swap"
            args={[dir, amount.n, min.n, end]}
            rows={rows}
            invalid={(amount.n <= 0 || min.n <= 0 || deadline.n <= 0) && 'Enter positive amounts and time.'}
            risk="Trading moves the reserve price. The minimum output protects this swap only. The collateral feed remains independent."
          />
        </Fields>
      </div>
    </Panel>
  )
}
function ApproveTokens({ needed }: { needed?: number }) {
  const { me } = useDesk()
  const n = useMinimum(needed ?? me.approved)
  return (
    <Fields>
      <Field
        id="approveTokens-amount"
        label="Set paired allowance"
        unit="each"
        field={n}
        hint="A deposit uses the larger of the two inputs from the shared GNS and wGNOT limit."
      />
      <Review
        title="Token approval"
        op="approveTokens"
        args={[n.n]}
        primary={needed !== undefined}
        rows={[
          ['Current limit', fmt(me.approved) + ' each'],
          ['New GNS limit', gns(n.n)],
          ['New wrapped limit', wrapped(n.n)],
        ]}
        risk="This replaces the spending limit for future vault deposits. Set it to zero to revoke. No shares are created here."
      />
    </Fields>
  )
}
function Deposit({ id }: { id: number }) {
  const { s, me } = useDesk()
  const v = s.vaults[id]
  const g = useAmount(50 * unit)
  const w = useAmount(50 * unit)
  const proportional = v.gns > 0 && v.wrapped > 0
  const matchWrapped = proportional && mul(g.n, v.wrapped, v.gns, true) <= w.n
  const gUsed = proportional && !matchWrapped ? mul(w.n, v.gns, v.wrapped, true) : g.n
  const wUsed = matchWrapped ? mul(g.n, v.wrapped, v.gns, true) : w.n
  const incoming = mul(gUsed, s.price) + wUsed
  const minted = v.shares ? mul(incoming, v.shares, mul(v.gns, s.price) + v.wrapped) : incoming
  const min = useMinimum(netOf(minted, 50))
  const needsApproval = Math.max(gUsed, wUsed) > me.approved
  const rows: [string, string][] = [
    ['Vault', names[id]],
    ['GNS used · est.', gns(gUsed)],
    ['Wrapped used · est.', wrapped(wUsed)],
    ['Unused inputs · est.', gns(g.n - gUsed) + ' + ' + wrapped(w.n - wUsed)],
    ['Token approval', fmt(me.approved) + ' each'],
    ['Expected shares', shares(minted)],
    ['Minimum shares', shares(min.n)],
  ]
  return (
    <Fields>
      <Field id="deposit-gns" label="GNS maximum" field={g} max={me.gns} unit="GNS" />
      <Field id="deposit-wrapped" label="Wrapped maximum" field={w} max={me.wrapped} unit="wGNOT" />
      <Field id="deposit-minShares" label="Minimum shares" field={min} unit="sh" />
      {needsApproval && (
        <div className="a-bordered">
          <ApproveTokens needed={Math.max(gUsed, wUsed)} />
        </div>
      )}
      <Facts rows={rows} />
      <Review
        title="Deposit"
        op="deposit"
        args={[id, g.n, w.n, min.n]}
        rows={rows}
        invalid={
          g.n <= 0 || w.n <= 0 || min.n <= 0
            ? 'Enter positive amounts.'
            : needsApproval
              ? 'Approve both tokens before depositing.'
              : (gUsed > me.gns || wUsed > me.wrapped) && 'Fund the account before depositing.'
        }
        risk="The vault owns both assets. Market movement can leave you with less value than holding the same inventory. Unstaking may delay withdrawals."
      />
      {!needsApproval && (
        <div className="a-bordered">
          <ApproveTokens />
        </div>
      )}
    </Fields>
  )
}
function Single({ id }: { id: number }) {
  const { s, me } = useDesk()
  const amount = useAmount(100 * unit)
  const { out, impact, fee, sold, minted } = deploy(s, id, amount.n)
  const min = useMinimum(netOf(out, 50))
  const deadline = useAmount(15, 'integer')
  const end = s.now + deadline.n * 60
  const rows: [string, string][] = [
    ['Vault', names[id]],
    ['Cash debit', gnot(amount.n)],
    ['Converted', wrapped(sold)],
    ['Expected output', gns(out)],
    ['Minimum output', gns(min.n)],
    ['Swap charge', wrapped(fee)],
    ['Impact incl. fee', impact],
    ['Expected shares', shares(minted)],
    ['Expires', stamp(end)],
    ['Approval', 'This route only'],
  ]
  return (
    <Fields>
      <Field id="single-amount" label="Cash to deploy" field={amount} max={me.cash} unit="GNOT" />
      <Field id="single-minSwapOut" label="Minimum conversion" field={min} unit="GNS" />
      <Field id="single-deadline" label="Valid for" field={deadline} unit="minutes" />
      <Facts rows={rows} />
      <Review
        title="One-sided deposit"
        op="single"
        args={[id, amount.n, min.n, end]}
        rows={rows}
        invalid={(amount.n <= 0 || min.n <= 0 || deadline.n <= 0) && 'Enter positive amounts and time.'}
        risk="GNOT wraps and half is swapped for GNS. Fees and price impact reduce entry value. Only the swap output has an explicit floor."
      />
    </Fields>
  )
}
function Withdraw({ id }: { id: number }) {
  const { s, me } = useDesk()
  const v = s.vaults[id]
  const quantity = useAmount(10 * unit)
  const q = quantity.n
  const queued = q > v.liquid || s.paused
  const rows: [string, string][] = [
    ['Burn', shares(q)],
    ['Settlement', queued ? 'Queue' : 'Instant'],
    ['GNS claim', gns(mul(q, v.gns, v.shares))],
    ['Wrapped claim', wrapped(mul(q, v.wrapped, v.shares))],
    ['Liquid capacity', shares(v.liquid)],
    ['After · available', shares(me.positions[id].free - q)],
    ['If exit restakes LP', queued ? bps(v.multiplier) + ' → 30%' : 'No reset'],
  ]
  return (
    <Fields>
      <Field
        id="withdraw-shares"
        label="Receipt shares"
        unit="sh"
        field={quantity}
        max={me.positions[id].free}
      />
      <Facts rows={rows} />
      <Review
        title="Withdrawal"
        op="withdraw"
        args={[id, q]}
        rows={rows}
        invalid={
          q <= 0
            ? 'Enter a positive amount.'
            : q > me.positions[id].free && 'Only available shares can be redeemed.'
        }
        risk={
          queued
            ? 'The vault reserves both tokens for this account. Settlement needs an available pool. You must claim separately and stop earning on the redeemed shares.'
            : 'You exit pro rata in two assets and stop earning on burned shares. Asset prices can change after redemption.'
        }
      />
    </Fields>
  )
}
function Operations({ id }: { id: number }) {
  const { s } = useDesk()
  const v = s.vaults[id]
  const slip = useAmount(100, 'integer')
  const accrued = v.fees + v.rewards + v.gnsFees
  const idle = v.idle
  const rows: [string, string][] = [
    ['Eligible stake age', age(v.age)],
    ['Reward multiplier', bps(v.multiplier)],
    ['After restake', '30%'],
    ['Accrued swap fees', wrapped(v.fees) + ' + ' + gns(v.gnsFees)],
    ['Uncollected rewards', gns(v.rewards)],
    ['Available to reinvest', gnot(idle)],
  ]
  const trade = mul(v.wrapped + mul(v.gns, s.price), s.feeBps + s.costBps, 10000, true)
  const keeper = v.shares > 0 ? 250000 : 0
  const costs: [string, string][] = [
    ['Incremental fees · 7d', gnot(v.forecast)],
    ['Lost emissions · 7d', gnot(Math.max(0, v.resetCost - trade - keeper))],
    ['Keeper gas budget', gnot(keeper)],
    ['Swap + execution', gnot(trade)],
    ['Total reset cost', gnot(v.resetCost)],
    ['Net forecast', gnot(v.forecast - v.resetCost)],
    ['Swap fee', bps(s.feeBps)],
    ['Execution cost', bps(s.costBps)],
    ['Max slippage', bps(slip.n)],
  ]
  return (
    <Panel
      title="Position management"
      detail="Harvest and compound keep the current stake age. A rebalance exits the old range."
    >
      <div className="a-grid">
        <Fields>
          <Facts rows={rows} />
          <Review
            title="Harvest"
            op="harvest"
            args={[id]}
            rows={rows}
            primary={false}
            invalid={s.paused ? 'Resume the pool first.' : !accrued && 'Nothing has accrued yet.'}
            risk={
              hosted
                ? 'Simulated fees and rewards remain in the vault and accrue to all holders. Your demo account receives no separate payment.'
                : 'Accrued fees and rewards become realized vault assets, shared by current shares. Nothing is paid to your wallet.'
            }
          />
          <Review
            title="Compound"
            op="compound"
            args={[id]}
            rows={rows}
            primary={false}
            invalid={
              s.paused
                ? 'Resume the pool first.'
                : !accrued && idle === 0 && 'No earnings available to reinvest.'
            }
            risk="Collected balances stay exposed to this pair. Compounding is a vault-wide change, not a personal withdrawal."
          />
        </Fields>
        <Fields>
          <Facts rows={costs} />
          <Field id="rebalance-slipBps" label="Maximum slippage" unit="bps" field={slip} />
          <Review
            title="Rebalance"
            op="rebalance"
            args={[id, slip.n]}
            rows={rows.concat(costs)}
            invalid={
              s.paused
                ? 'Resume the pool first.'
                : v.forecast <= v.resetCost
                  ? 'Expected fees do not cover the reset.'
                  : (slip.n < s.feeBps + s.costBps || slip.n > 500) &&
                    'Use at least the execution and swap fees, up to 500 bps.'
            }
            risk={
              hosted
                ? 'Restaking resets the warm-up clock. Compare expected fees with execution costs, keeper costs and lost emissions.'
                : 'Restaking resets the warm-up clock. Incremental fees are uncertain. Compare them with swap, keeper and execution costs and lost emissions before signing.'
            }
          />
        </Fields>
      </div>
    </Panel>
  )
}

export function VaultDetail({ id }: { id: number }) {
  const { s, me } = useDesk()
  const v = s.vaults[id]
  const [tab, setTab] = useState(0)
  const mark = mul(v.gns, s.price) + v.wrapped
  const hold = mul(v.holdGns, s.price) + v.holdWrapped
  return (
    <>
      <Title
        label={v.shares ? 'Vault / LP #' + v.id : 'Vault / Unstaked'}
        tools={<LinkButton href={pathFor(1 - id)}>View {names[1 - id].toLowerCase()}</LinkButton>}
      >
        GNS / wGNOT <span className="a-subtle">· {names[id]}</span>
      </Title>
      {!fresh(s) && (
        <Callout tone="warn">
          The independent feed is stale. Deposits and rebalancing require an updated observation in{' '}
          <a href="/app/lab">Scenario lab</a>.
        </Callout>
      )}
      <div className="a-split a-form-first">
        <div className="a-stack">
          <Panel
            title="Position inventory"
            tools={
              <Badge tone={s.paused ? 'warn' : 'subtle'}>
                {s.paused ? 'Pool paused' : bps(s.feeBps) + ' swap fee'}
              </Badge>
            }
          >
            <RangeBand v={v} />
            <div className="a-stats">
              <Stat name="Vault value" hint="GNOT equivalent">
                {fmt(mark)}
              </Stat>
              <Stat name="NAV / share" hint="GNOT equivalent">
                {fmt(v.nav)}
              </Stat>
            </div>
            <Facts
              rows={[
                ['Inventory', gns(v.gns) + ' + ' + wrapped(v.wrapped)],
                ['Receipt supply', shares(v.shares)],
                ['Your available', shares(me.positions[id].free)],
                ['Original inventory basis', gnot(v.basis)],
                ['Change vs basis', signed(mark - v.basis) + ' GNOT'],
                ['Hold benchmark', gnot(hold)],
                ['LP vs holding', signed(mark - hold) + ' GNOT'],
                ['Uncollected fees', wrapped(v.fees) + ' + ' + gns(v.gnsFees)],
                ['Uncollected emissions', gns(v.rewards)],
                ['Realized fees', wrapped(v.realized)],
                ['Realized total', gnot(v.harvested)],
                ['Cumulative costs', gnot(v.costs)],
                ['Reserved exits', gns(v.pendingGns) + ' + ' + wrapped(v.pendingWrapped)],
              ]}
            />
            <Help title="What does NAV include?">
              NAV marks the active GNS inventory at the independent feed plus wrapped balances, including
              accrued earnings. Reserved exits are excluded. The first deposit issues one share per GNOT
              equivalent. Later shares are issued pro rata, rounded down. Basis measures contributed value,
              not a promised return.
            </Help>
          </Panel>
          <Panel title="Staking eligibility">
            <div className="a-stats">
              <Stat name="Eligible age">{age(v.age)}</Stat>
              <Stat name="Reward share">{bps(v.multiplier)}</Stat>
            </div>
            <div className="a-milestones">
              {[0, ...s.tiers].map((start, i) => (
                <span key={start} className={v.multiplier === [3000, 5000, 7000, 10000][i] ? 'a-on' : ''}>
                  {i === 3 ? start + 'd+' : start + '–' + s.tiers[i] + 'd'} · {[30, 50, 70, 100][i]}%
                </span>
              ))}
            </div>
            <p>
              Eligible time counts in range. Harvest keeps the clock. An unstake resets it. Gross emission per
              position is {gns(s.emission)} per day.
            </p>
            <Facts
              rows={[
                ['Last stake', v.stake ? stamp(v.stake) : 'Not staked'],
                ['Feed / GNS', gnot(s.price)],
                ['Feed observed', stamp(s.observed)],
              ]}
            />
          </Panel>
        </div>
        <Panel title="Manage shares">
          <Segments
            label="Vault action"
            value={tab}
            onChange={setTab}
            values={['Deposit', 'One-sided', 'Withdraw']}
          />
          {tab === 0 ? <Deposit id={id} /> : tab === 1 ? <Single id={id} /> : <Withdraw id={id} />}
          <a className="a-inline-link" href={'/app/borrow?v=' + id}>
            Use shares as collateral <MoveRight size={16} />
          </a>
        </Panel>
      </div>
      <ExitQueue vault={id} />
      <Operations id={id} />
    </>
  )
}

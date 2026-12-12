import { useEffect, useState } from 'react'
import { CircleCheck, Clock3, Loader } from 'lucide-react'
import type { Preview, Receipt } from '../api'
import { hosted } from '../hosted'
import { localRealmPath, sourceLinks } from './sourceLinks'
import { useDesk, type Action } from './forms'
import {
  Badge,
  Callout,
  Drawer,
  Facts,
  Help,
  LinkButton,
  Panel,
  Table,
  Title,
  names,
  pathFor,
  type Row,
} from './primitives'
import { actorName, fmt, gnot, parse, short, stamp } from './units'

export type Sheet =
  | { state: 'activity' }
  | { state: 'preview'; action: Action }
  | { state: 'review' | 'pending'; action: Action; preview: Preview }
  | { state: 'receipt'; receipt: Receipt; href?: string }
  | { state: 'error'; message: string; attempted: boolean }
export const labelOp = (op: string) => {
  const name = op.replace(/[A-Z]/g, (letter) => ' ' + letter.toLowerCase())
  return name[0].toUpperCase() + name.slice(1)
}
function routeFor(r: Receipt) {
  if (r.op.startsWith('series')) return '/app/structured'
  if (r.op.startsWith('treasury')) return '/app/treasury'
  if (['deposit', 'single', 'withdraw', 'compound', 'harvest', 'rebalance'].includes(r.op))
    return pathFor(r.args[0])
  if (
    ['supply', 'unsupply', 'borrow', 'repay', 'lock', 'unlock', 'liquidate', 'optIn', 'feeRepay'].includes(
      r.op,
    )
  )
    return '/app/borrow?v=' + r.args[0]
  if (['leverage', 'close'].includes(r.op)) return '/app/leverage?v=' + r.args[0]
  if (['transfer', 'transferFrom', 'approve', 'offer'].includes(r.op)) return '/app/shares?v=' + r.args[0]
  if (['fill', 'cancel'].includes(r.op)) return '/app/shares'
  if (r.op === 'swap') return '/app/vaults#swap'
  return r.actor >= 7 ? '/app/lab' : '/app'
}
function Changes({ detail }: { detail: string }) {
  const chunks = detail.trim().split(/\s{2,}/)
  const parts = chunks.map((item) => item.match(/^([+-])(\d+\.\d{6}) (.+)$/))
  if (parts.some((part) => !part)) return <div className="a-code">{detail}</div>
  return (
    <div className="a-code">
      <Facts
        rows={parts.map((part) => {
          const [, sign, amount, asset] = part!
          const q = parse(amount)
          return [
            asset,
            sign + (Number.isSafeInteger(q) ? fmt(q) : amount) + (/^(Wide|Active) /.test(asset) ? ' sh' : ''),
          ]
        })}
      />
    </div>
  )
}
function parameters(r: Receipt): Row[] {
  const [a, b, c, d] = r.args
  const vault: Row = ['Vault', names[a]]
  switch (r.op) {
    case 'approveTokens':
      return [['Paired allowance', fmt(a) + ' each']]
    case 'approve':
      return [vault, ['Spender', actorName(b)], ['Allowance', fmt(c, 'sh')]]
    case 'deposit':
      return [
        vault,
        ['GNS maximum', fmt(b, 'GNS')],
        ['Wrapped maximum', fmt(c, 'wGNOT')],
        ['Minimum shares', fmt(d, 'sh')],
      ]
    case 'single':
      return [vault, ['Input', gnot(b)], ['Minimum output', fmt(c, 'GNS')], ['Deadline', stamp(d)]]
    case 'optIn':
      return [vault, ['Repay with fees', b ? 'Enabled' : 'Disabled']]
    case 'rebalance':
      return [vault, ['Slippage cap', b + ' bps']]
    case 'compound':
    case 'harvest':
      return [vault]
    case 'seriesCreate':
      return [vault]
    case 'offer':
      return [vault, ['Quantity', fmt(b, 'sh')], ['Price per share', gnot(c)], ['Expiration', stamp(d)]]
    case 'fill':
    case 'cancel':
      return [['Offer', '#' + a]]
    case 'claim':
    case 'settle':
      return [['Exit', '#' + a]]
    case 'treasuryApprove':
    case 'treasuryExecute':
    case 'treasuryCancel':
      return [['Proposal', '#' + a]]
    case 'price':
      return [['Price per GNS', gnot(a)]]
    case 'tick':
      return [['Pool tick', a]]
    case 'pause':
      return [['Dependency', a ? 'Paused' : 'Available']]
    case 'emissions':
      return [['Gross per day', fmt(a, 'GNS')]]
    case 'warmup':
      return [['Eligible day thresholds', [a, b, c].join(' / ')]]
    case 'advance':
      return [['Elapsed', a + ' s']]
    case 'costs':
      return [
        ['Swap fee', a + ' bps'],
        ['Exit cost', b + ' bps'],
      ]
    default:
      return r.op.startsWith('series') ? [['Series', '#' + a]] : []
  }
}
function HashButton({ receipt }: { receipt: Receipt }) {
  const { inspect } = useDesk()
  return (
    <button type="button" className="a-hash" onClick={() => inspect(receipt.hash)}>
      {short(receipt.hash)}
    </button>
  )
}
function ReceiptDetail({ receipt: r, href, close }: { receipt: Receipt; href?: string; close: () => void }) {
  const { s } = useDesk()
  const contextRows: Row[] = hosted
    ? [
        ['Demo account', actorName(r.actor)],
        ['Saved in', 'This browser tab'],
        ['Revision', r.revision],
      ]
    : [
        ['Signed by', actorName(r.actor)],
        ['Network', s.chainId],
        ['Block height', r.height],
        ['Revision', r.revision],
        ['Gas used', r.gas.toLocaleString('en-US')],
        ['Network fee', r.fee.toLocaleString('en-US') + ' ugnot'],
        ['Storage', r.storage.toLocaleString('en-US') + ' ugnot'],
      ]
  return (
    <>
      <div data-testid="receipt" className="a-success" role="status">
        <CircleCheck size={19} />
        {hosted ? 'Simulated' : 'Verified'} · {labelOp(r.op)}
      </div>
      {hosted && (
        <Callout>
          This receipt records a simulation in your browser. No wallet or blockchain transaction was involved.
        </Callout>
      )}
      <Facts rows={[...contextRows, ['Scenario time', stamp(r.time)], ...parameters(r)]} />
      {r.delta && (
        <div>
          <h3>{hosted ? 'Demo changes' : 'Confirmed changes'}</h3>
          <Changes detail={r.delta} />
        </div>
      )}
      <div>
        <div className="a-eyebrow">{hosted ? 'Demo receipt ID' : 'Transaction hash'}</div>
        <div className="a-code" data-testid="receipt-hash">
          {r.hash}
        </div>
      </div>
      <Help title={hosted ? 'Simulation inputs' : 'Signed parameters'}>
        <code>
          Execute({r.revision - 1}, &quot;{r.op}&quot;, {r.args.join(', ')})
        </code>
        <p>Raw integer arguments. Asset amounts use base units. Timestamps use whole seconds.</p>
      </Help>
      <div className="a-actions">
        <a href={href || routeFor(r)} className="a-btn">
          View state
        </a>
        <a href={hosted ? sourceLinks.realms : s.realmUrl} className="a-btn">
          {hosted ? 'Realm source' : 'Open realm'}
        </a>
      </div>
      <div className="a-sticky a-actions">
        <button type="button" className="a-btn a-primary" data-testid="done" onClick={close}>
          Done
        </button>
      </div>
    </>
  )
}
export function ActivityTable({ records, compact = false }: { records: Receipt[]; compact?: boolean }) {
  if (hosted)
    return (
      <Table
        name="Demo activity"
        columns={
          compact
            ? ['Action', 'Revision', 'Demo receipt']
            : ['Action', 'Account', 'Status', 'Revision', 'Scenario time', 'Demo receipt']
        }
        rows={records.map((r) =>
          compact
            ? [labelOp(r.op), r.revision, <HashButton receipt={r} />]
            : [
                labelOp(r.op),
                actorName(r.actor),
                <Badge tone="blue">Simulated</Badge>,
                r.revision,
                stamp(r.time),
                <HashButton receipt={r} />,
              ],
        )}
        empty="No demo activity yet. Confirm a simulation to see its receipt here."
      />
    )
  return (
    <Table
      name="Transaction history"
      columns={
        compact
          ? ['Action', 'Block', 'Receipt']
          : ['Action', 'Signer', 'Status', 'Network fee', 'Block', 'Scenario time', 'Receipt']
      }
      rows={records.map((r) =>
        compact
          ? [labelOp(r.op), r.height, <HashButton receipt={r} />]
          : [
              labelOp(r.op),
              actorName(r.actor),
              <Badge tone="positive">Verified</Badge>,
              r.fee + ' ugnot',
              r.height,
              stamp(r.time),
              <HashButton receipt={r} />,
            ],
      )}
      empty="No verified writes yet. Signed transactions will appear here."
    />
  )
}
export function recent(rows: Receipt[]) {
  return [...rows].sort((a, b) => b.revision - a.revision)
}
export function Activity() {
  const { s, actor } = useDesk()
  const [mine, setMine] = useState(false)
  const records = recent(s.history.filter((r) => !mine || r.actor === actor))
  return (
    <>
      <Title
        label={hosted ? 'Browser simulation' : 'Local ledger'}
        tools={
          <LinkButton href={hosted ? sourceLinks.realms : s.realmUrl}>
            {hosted ? 'Realm source' : 'Realm view'}
          </LinkButton>
        }
      >
        Activity
      </Title>
      <Panel
        title={hosted ? 'Demo receipts' : 'Verified transactions'}
        detail={
          hosted
            ? 'Select a demo receipt ID to inspect its simulated changes. Time follows the scenario clock.'
            : 'Latest 500 confirmed writes. Select a hash for costs and resulting changes. Scenario time follows the local clock.'
        }
        tools={
          <label className="a-choice">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
            Only {actorName(actor)}
          </label>
        }
      >
        <ActivityTable records={records} />
      </Panel>
      <Callout>
        {hosted
          ? 'These actions exist only in this tab. Restarting the demo clears them.'
          : 'This index tracks local signatures. It can be rebuilt from the chain. Rejected requests never appear as confirmed.'}
      </Callout>
    </>
  )
}
function ReviewBody({
  preview: p,
  action,
  close,
  confirm,
}: {
  preview: Preview
  action: Action
  close: () => void
  confirm: () => void
}) {
  const { s } = useDesk()
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(id)
  }, [])
  const delta = p.delta
  const remaining = p.expires - now
  const expired = remaining <= 0 || p.revision !== s.revision
  const rows: Row[] = hosted
    ? [
        ['Demo account', actorName(p.intent.actor)],
        ['Execution', 'Browser simulation'],
        ['Action', labelOp(p.intent.op)],
        ['Quote validity', expired ? 'Expired' : remaining + ' seconds'],
      ]
    : [
        ['Local signer', actorName(p.intent.actor)],
        ['Address', short(s.accounts[p.intent.actor].address)],
        ['Network', s.chainId],
        ['Realm', localRealmPath],
        ['Action', p.intent.op],
        ['Bank transfer', gnot(p.send)],
        ['Network fee', p.fee.toLocaleString('en-US') + ' ugnot'],
        ['Storage deposit cap', p.deposit.toLocaleString('en-US') + ' ugnot'],
        ['Quote validity', expired ? 'Expired' : remaining + ' seconds'],
      ]
  return (
    <>
      <Facts rows={action.rows} />
      <Callout tone="warn">{action.risk}</Callout>
      {delta && (
        <div>
          <div className="a-eyebrow">Simulated changes</div>
          <Changes detail={delta} />
        </div>
      )}
      <div className="a-bordered">
        <Facts rows={rows} />
      </div>
      {expired ? (
        <Callout tone="danger">
          {hosted
            ? 'Your preview expired or the scenario changed.'
            : 'This preview has expired or chain state has changed.'}{' '}
          Cancel and review the latest quote.
        </Callout>
      ) : (
        <p>
          {hosted
            ? 'This action changes the demo in this tab only. No wallet, signature or real funds are involved.'
            : 'Confirm to sign once with this disposable local account. No public funds can move.'}
        </p>
      )}
      <div className="a-actions a-sticky">
        <button className="a-btn" type="button" onClick={close} data-testid="cancel-signature">
          Cancel
        </button>
        <button
          className="a-btn a-primary"
          type="button"
          disabled={expired}
          onClick={confirm}
          data-testid="confirm"
        >
          {hosted ? 'Confirm simulation' : 'Sign locally'}
        </button>
      </div>
    </>
  )
}
export function TransactionDrawer({
  sheet,
  close,
  confirm,
}: {
  sheet: Sheet
  close: () => void
  confirm: () => void
}) {
  const { s } = useDesk()
  const title =
    sheet.state === 'review'
      ? sheet.action.title
      : {
          activity: hosted ? 'Recent simulations' : 'Recent transactions',
          receipt: hosted ? 'Demo receipt' : 'Transaction receipt',
          pending: hosted ? 'Applying simulation' : 'Signing & verifying',
          preview: hosted ? 'Checking action' : 'Checking transaction',
          error: hosted ? 'Simulation unavailable' : 'Transaction unconfirmed',
        }[sheet.state]
  return (
    <Drawer
      label={
        hosted
          ? 'Atlas / Browser simulation'
          : sheet.state === 'review'
            ? 'Review / Local signature'
            : 'Atlas / Local ledger'
      }
      title={title}
      close={close}
      busy={sheet.state === 'pending'}
    >
      {sheet.state === 'review' && (
        <ReviewBody action={sheet.action} preview={sheet.preview} close={close} confirm={confirm} />
      )}
      {sheet.state === 'activity' && (
        <>
          <ActivityTable records={recent(s.history).slice(0, 8)} compact />
          <LinkButton href="/app/activity">All transactions</LinkButton>
        </>
      )}
      {sheet.state === 'receipt' && <ReceiptDetail receipt={sheet.receipt} href={sheet.href} close={close} />}
      {sheet.state === 'preview' && (
        <div className="a-actions" role="status">
          <Loader className="a-spin" size={18} />
          {hosted
            ? 'Checking the scenario and account limits…'
            : 'Checking limits and simulating on the local Atlas chain…'}
        </div>
      )}
      {sheet.state === 'pending' && (
        <div role="status" className="a-actions">
          <Clock3 size={18} />
          {hosted
            ? 'Updating demo balances in this tab…'
            : 'Pending receipt and state verification. Please keep this page open.'}
        </div>
      )}
      {sheet.state === 'error' && (
        <>
          <Callout tone="danger">{sheet.message}</Callout>
          {hosted ? (
            <p>Review your demo balances, account and scenario conditions before trying again.</p>
          ) : sheet.attempted ? (
            <p>
              Check activity and current balances before retrying. A network interruption can hide an included
              transaction.
            </p>
          ) : (
            <p>No signature was requested. Check inputs, available balances and the active account.</p>
          )}
          <div className="a-actions">
            <button type="button" className="a-btn" data-testid="done" onClick={close}>
              Close
            </button>
            <LinkButton href="/app/activity">Check activity</LinkButton>
          </div>
        </>
      )}
    </Drawer>
  )
}

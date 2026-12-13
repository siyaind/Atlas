import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleAlert,
  Copy,
  LoaderCircle,
  LogOut,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react'
import AtlasMark from '../../src/AtlasMark'
import { hasWallet, connect, submit, watch } from './wallet'
import { EXPLORER, PENDING, UPLOAD_URL } from './config'
import { loadSnapshot, confirmTx, quote, format, parse, type Snapshot, type Op } from './model'
import '../../src/theme.css'
import './style.css'

const demo = 'https://atlas-liquidity.vercel.app/'
const faucet = 'https://faucet.gno.land/'
const install = 'https://www.adena.app/'
const pendingKey = 'atlas.onyx.pending'
const actions: Op[] = ['stake', 'lend', 'borrow', 'unstake', 'withdraw', 'repay']
const names: Record<Op, string> = {
  stake: 'Stake',
  unstake: 'Unstake',
  lend: 'Lend',
  withdraw: 'Withdraw',
  borrow: 'Borrow',
  repay: 'Repay',
}
const explanations: Record<Op, string> = {
  stake:
    'Lock GNOT as collateral. Each 2 GNOT staked backs up to 1 GNOT of debt. This earns no validator rewards.',
  unstake: 'Return free collateral to your wallet. Twice your remaining debt must stay locked.',
  lend: 'Supply GNOT to the pool for a share of borrowing fees. Earnings depend on demand and withdrawals depend on pool cash.',
  withdraw:
    'Return your lending balance to your wallet, including your share of fees. Only available pool cash can be withdrawn.',
  borrow:
    'Receive GNOT after a one-time 1% fee. You owe the full amount within seven days of the first draw.',
  repay: 'Pay down your debt from your wallet. Your collateral stays staked until you unstake it.',
}
const settlement =
  'After seven days, anyone can settle the oldest overdue loan from its collateral, one GNOT per GNOT owed. Further draws do not extend the term.'
const money = (amount: bigint) => format(amount) + ' GNOT'
const shorten = (id: string) => id.slice(0, 7) + '…' + id.slice(-5)
const utc = (seconds: bigint) =>
  seconds > 8_640_000_000_000n
    ? 'Invalid timestamp'
    : new Date(Number(seconds * 1000n)).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
const message = (e: unknown) =>
  e instanceof Error ? e.message : 'The request did not complete. Please check your connection.'
const stakeOrSupply = (op: Op) => op === 'stake' || op === 'lend'
const minimum = (op: Op) => (stakeOrSupply(op) || op === 'borrow' ? '0.01' : '0.000001')
const available = (s: Snapshot, op: Op) =>
  ({
    stake: s.balance,
    lend: s.balance,
    unstake: s.canUnstake,
    withdraw: s.canWithdraw,
    borrow: s.canBorrow,
    repay: s.debt < s.balance ? s.debt : s.balance,
  })[op]

type Row = [string, ReactNode]
type Draft = {
  address: string
  op: Op
  amount: bigint
  revision: bigint
  snapshot: Snapshot
  result: ReturnType<typeof quote>
}
type Sheet =
  | { kind: 'review' | 'signing'; draft: Draft }
  | { kind: 'checking'; hash: string }
  | { kind: 'unknown' | 'failed'; hash: string; reason: string }
  | { kind: 'confirmed'; hash: string; height: bigint }
  | { kind: 'error'; reason: string }

function storedHash() {
  try {
    const value = sessionStorage.getItem(pendingKey)
    return value && /^[0-9a-f]{64}$/i.test(value) ? value : undefined
  } catch {
    return undefined
  }
}

function External({ url, children }: { url: string; children: ReactNode }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {children}
      <ArrowUpRight size={15} aria-hidden="true" />
    </a>
  )
}
function Spin() {
  return <LoaderCircle className="o-spin" size={18} aria-hidden="true" />
}
function Notice({ children, risk = false }: { children: ReactNode; risk?: boolean }) {
  return (
    <div className={'o-note' + (risk ? ' o-risk' : '')} role={risk ? 'alert' : undefined}>
      <CircleAlert size={17} aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}
function Facts({ rows }: { rows: Row[] }) {
  return (
    <dl className="o-facts">
      {rows.map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <div className="o-copy">
      <code data-testid={label === 'transaction hash' ? 'receipt-hash' : undefined}>{value}</code>
      <button
        type="button"
        className="o-icon"
        aria-label={'Copy ' + label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value)
            setCopied(true)
            setFailed(false)
            setTimeout(() => setCopied(false), 2400)
          } catch {
            setFailed(true)
          }
        }}
      >
        {copied ? <Check size={17} /> : <Copy size={17} />}
      </button>
      <span role="status">{copied ? 'Copied' : failed ? 'Select the text to copy it.' : ''}</span>
    </div>
  )
}

function Pool({ s, loading }: { s?: Snapshot; loading: boolean }) {
  const largeTotals = s && [s.poolStake, s.poolSupply, s.poolDebt].some((n) => format(n).length > 8)
  const ratio = s && s.poolSupply > 0n ? (s.poolDebt * 10000n) / s.poolSupply : undefined
  const usage =
    ratio === undefined
      ? '—'
      : (ratio / 100n).toString() + '.' + String(ratio % 100n).padStart(2, '0') + '%'
  return (
    <section className="o-card o-pool" aria-labelledby="pool-heading" aria-busy={loading}>
      <div className="o-pool-main">
        <div>
          <h2 id="pool-heading">Available liquidity</h2>
          <div className="o-amount" data-testid="cash">
            {s ? format(s.cash) : '—'} <small>GNOT</small>
          </div>
          <p>
            {!s
              ? loading
                ? 'Reading the pool…'
                : 'Waiting for pool data.'
              : s.poolSupply === 0n
                ? 'No GNOT supplied yet. Lenders can add liquidity.'
                : 'Cash available for withdrawals and loans.'}
          </p>
        </div>
        <div className="o-ring">
          <svg viewBox="0 0 150 150" fill="none" aria-hidden="true">
            <circle cx="75" cy="75" r="72" stroke="#667783" strokeWidth="4" strokeDasharray="1 6.07" />
            <circle cx="75" cy="75" r="61" stroke="#303a42" strokeWidth="10" />
            {ratio !== undefined && (
              <circle
                cx="75"
                cy="75"
                r="61"
                stroke="var(--accent)"
                strokeWidth="10"
                pathLength="10000"
                strokeDasharray={String(ratio) + ' 10000'}
                transform="rotate(-90 75 75)"
              />
            )}
          </svg>
          <div>
            <strong>{usage}</strong>
            <span>Utilization</span>
          </div>
        </div>
      </div>
      <dl className={largeTotals ? 'o-stats o-long-totals' : 'o-stats'}>
        {(
          [
            ['Staked', s?.poolStake],
            ['Supplied', s?.poolSupply],
            ['Borrowed', s?.poolDebt],
          ] as const
        ).map(([title, value]) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>
              {value === undefined ? '—' : format(value)} <small>GNOT</small>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function Position({ s, address, loading }: { s?: Snapshot; address?: string; loading: boolean }) {
  return (
    <section className="o-card o-position" aria-labelledby="position-heading">
      <h2 id="position-heading">Your position</h2>
      {!address ? (
        <div className="o-intro">
          <div className="o-wallet-icon">
            <Wallet size={25} aria-hidden="true" />
          </div>
          <div>
            <h3>Get started with Adena</h3>
            <p>
              Connect your wallet on Onyx to see your balance and manage your position. Need test tokens?
              Use the faucet after connecting.
            </p>
            <div className="o-links">
              <External url={install}>Get Adena</External>
              <External url={faucet}>Open faucet</External>
            </div>
          </div>
        </div>
      ) : !s ? (
        <p role="status">
          {loading ? 'Reading your position…' : 'Your balances are unavailable. Refresh to try again.'}
        </p>
      ) : (
        <>
          <div className="o-wallet-line">
            <span>
              <Wallet size={18} aria-hidden="true" />
              Wallet balance
            </span>
            <strong data-testid="wallet-balance">{money(s.balance)}</strong>
          </div>
          <div className="o-details">
            <Facts
              rows={[
                ['Staked', money(s.staked)],
                ['Free to unstake', money(s.canUnstake)],
                ['Lending balance', money(s.supplied)],
                ['Withdrawable', money(s.canWithdraw)],
              ]}
            />
            <Facts
              rows={[
                ['Outstanding debt', money(s.debt)],
                ['Collateral limit', money(s.borrowLimit)],
                ['Available to borrow', money(s.canBorrow)],
                ['Repay by', s.due ? utc(s.due) : 'No loan'],
              ]}
            />
          </div>
          {s.due > 0n && (
            <Notice risk={s.now >= s.due}>
              {s.now >= s.due && <strong>Your loan is overdue. </strong>}
              {settlement}
            </Notice>
          )}
          {s.balance === 0n && (
            <Notice>
              Keep enough test GNOT in your wallet for network fees.{' '}
              <External url={faucet}>Get test GNOT</External>
            </Notice>
          )}
          <details>
            <summary>Connected address</summary>
            <CopyValue label="address" value={address} />
          </details>
        </>
      )}
    </section>
  )
}

function terms(s: Snapshot, op: Op, n: bigint, q: ReturnType<typeof quote>): Row[] {
  const rows: Row[] = []
  if (stakeOrSupply(op) || op === 'repay') rows.push(['From wallet', money(q.send)])
  if (op === 'stake' || op === 'unstake') {
    const stake = s.staked + (op === 'stake' ? n : -n)
    rows.push(['Stake after', money(stake)], ['Borrowing limit after', money(stake / 2n)])
  }
  if (op === 'borrow') rows.push(['Upfront fee · 1%', money(q.fee)])
  if (op === 'unstake' || op === 'withdraw' || op === 'borrow') rows.push(['To wallet', money(q.receive)])
  if (op === 'borrow' || op === 'repay') {
    const debt = s.debt + (op === 'borrow' ? n : -n)
    rows.push(
      ['Debt after', money(debt)],
      ['Collateral required', money(2n * debt)],
      ['Repay by', !debt ? 'Repaid in full' : s.due ? utc(s.due) : '7 days from first draw'],
    )
  }
  if (op === 'lend' || op === 'withdraw')
    rows.push(['Lending balance now', money(s.supplied)], ['Pool cash now', money(s.cash)])
  return rows
}

function Order({
  s,
  op,
  setOp,
  text,
  setText,
  connected,
  blocked,
  request,
  login,
  connecting,
}: {
  s?: Snapshot
  op: Op
  setOp: (op: Op) => void
  text: string
  setText: (v: string) => void
  connected: boolean
  blocked: boolean
  request: (amount: bigint) => void
  login: () => void
  connecting: boolean
}) {
  const max = s ? available(s, op) : 0n
  const reserveFees = stakeOrSupply(op) || (op === 'repay' && s && s.debt >= s.balance)
  let amount: bigint | undefined
  let error = ''
  let result: ReturnType<typeof quote> | undefined
  if (text.trim()) {
    try {
      amount = parse(text)
      if (amount <= 0n) error = 'Enter an amount above zero.'
      else if (s) {
        result = quote(s, op, amount)
        error = result.error ?? ''
      }
    } catch (e) {
      error = message(e)
    }
  }
  return (
    <section className="o-card o-order" aria-label="Manage GNOT">
      <div className="o-tabs" role="group" aria-label="Action">
        {actions.map((action) => (
          <button
            type="button"
            data-testid={'op-' + action}
            key={action}
            aria-pressed={op === action}
            onClick={() => {
              if (action !== op) {
                setText('')
                setOp(action)
              }
            }}
          >
            {names[action]}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!connected) {
            if (!connecting) login()
            return
          }
          if (s && amount && result && !error && !blocked) request(amount)
        }}
      >
        <div className="o-explain">
          <h2>{names[op]} GNOT</h2>
          <p>{explanations[op]}</p>
        </div>
        <div>
          <label className="o-field-label" htmlFor="amount">
            {op === 'borrow' ? 'Amount before fee' : 'Amount'}
          </label>
          <div className="o-field">
            <input
              id="amount"
              data-testid="amount"
              autoComplete="off"
              inputMode="decimal"
              spellCheck={false}
              placeholder="0.00"
              value={text}
              maxLength={32}
              aria-invalid={Boolean(error)}
              aria-describedby="amount-info amount-error"
              onChange={(e) => setText(e.target.value.trim())}
            />
            <strong>GNOT</strong>
          </div>
          <div className="o-available" id="amount-info">
            <span>
              {s
                ? (stakeOrSupply(op) ? 'Wallet ' : op === 'repay' ? 'Repayable ' : 'Available ') +
                  money(max)
                : 'Up to six decimal places'}
            </span>
            {s && max > 0n && (
              <div>
                <button type="button" onClick={() => setText(format(max / 2n))}>
                  50%
                </button>
                <button type="button" onClick={() => setText(format(reserveFees ? (max * 3n) / 4n : max))}>
                  {reserveFees ? '75%' : 'Max'}
                </button>
              </div>
            )}
          </div>
          <div id="amount-error" className="o-inline-error" aria-live="polite">
            {error}
          </div>
        </div>
        {s && amount !== undefined && result && !error ? (
          <Facts rows={terms(s, op, amount, result)} />
        ) : (
          <Facts
            rows={[
              ['Minimum', minimum(op) + ' GNOT'],
              ['Protocol fee', op === 'borrow' ? '1% from proceeds' : 'None'],
              ['Network fee', 'Shown in Adena'],
            ]}
          />
        )}
        {op === 'borrow' && <Notice>{settlement}</Notice>}
        <button
          className="o-primary o-submit"
          data-testid="review"
          type="submit"
          disabled={connecting || blocked || (connected && (!s || !amount || !result || !!error))}
        >
          {connected
            ? 'Review ' + names[op].toLowerCase()
            : connecting
              ? 'Connecting…'
              : 'Connect to ' + names[op].toLowerCase()}
          <ArrowRight size={18} aria-hidden="true" />
        </button>
        <p className="o-disclaimer">
          Every confirmed action changes public testnet state. Use only test GNOT.
        </p>
      </form>
    </section>
  )
}

const titles: Record<Sheet['kind'], string> = {
  review: 'Review transaction',
  signing: 'Waiting for Adena',
  checking: 'Verifying transaction',
  unknown: 'Confirmation pending',
  failed: 'Transaction failed',
  confirmed: 'Transaction confirmed',
  error: 'Action interrupted',
}

function ReviewDialog({
  sheet,
  close,
  sign,
  recheck,
}: {
  sheet: Sheet
  close: () => void
  sign: (draft: Draft) => void
  recheck: (hash: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const busy = sheet.kind === 'signing' || sheet.kind === 'checking'
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  useEffect(() => {
    dialog.current?.querySelector('h2')?.focus({ preventScroll: true })
    if (dialog.current) dialog.current.scrollTop = 0
  }, [sheet.kind])
  const d = 'draft' in sheet ? sheet.draft : undefined
  return (
    <dialog
      className="o-dialog"
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="o-dialog-head">
        <div>
          <div className="o-meta">Atlas / Onyx testnet</div>
          <h2 id={titleId} tabIndex={-1}>
            {titles[sheet.kind]}
          </h2>
        </div>
        {!busy && (
          <button type="button" className="o-icon" aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        )}
      </div>
      <div className="o-dialog-body">
        {d && (
          <>
            <div className="o-size">
              <span>{names[d.op]}</span>
              <strong>{money(d.amount)}</strong>
            </div>
            <Facts rows={terms(d.snapshot, d.op, d.amount, d.result)} />
            <p>{explanations[d.op]}</p>
            {(d.op === 'borrow' || (d.op === 'repay' && d.amount < d.snapshot.debt)) && (
              <Notice>{settlement}</Notice>
            )}
            {d.op === 'borrow' && (
              <p>The fee is rounded up to the next micro-GNOT and credited to lenders.</p>
            )}
            {d.op === 'lend' && <p>Share rounding can cost up to 1 ugnot (0.000001 GNOT).</p>}
            {d.op === 'withdraw' && <p>Fractional lending shares round in favor of the pool.</p>}
            <div>
              <div className="o-meta">Signing address</div>
              <CopyValue label="signing address" value={d.address} />
            </div>
            <Facts
              rows={[
                ['Market revision', String(d.revision)],
                ['Network fee', 'Review in Adena'],
              ]}
            />
            <p>Keep enough test GNOT for the network fee and any storage deposit.</p>
          </>
        )}
        {busy && (
          <div className="o-busy" role="status">
            <Spin />
            {sheet.kind === 'checking'
              ? 'Checking the receipt on Onyx…'
              : 'Checking your quote and waiting for wallet approval. Do not submit again.'}
          </div>
        )}
        {'reason' in sheet && <Notice risk>{sheet.reason}</Notice>}
        {sheet.kind === 'confirmed' && (
          <div className="o-success" role="status">
            <Check size={18} />
            Verified at block {String(sheet.height)}
          </div>
        )}
        {'hash' in sheet && (
          <div>
            <div className="o-meta">Transaction hash</div>
            <CopyValue label="transaction hash" value={sheet.hash} />
          </div>
        )}
        {sheet.kind === 'unknown' && (
          <p>
            Check this hash again before starting another transaction. Closing this window does not cancel a
            broadcast.
          </p>
        )}
      </div>
      {!busy && (
        <div className="o-dialog-actions">
          {sheet.kind === 'review' && (
            <>
              <button type="button" data-testid="cancel" className="o-secondary" onClick={close}>
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm"
                className="o-primary"
                onClick={() => sign(sheet.draft)}
              >
                Confirm in Adena
                <ArrowUpRight size={17} aria-hidden="true" />
              </button>
            </>
          )}
          {sheet.kind === 'unknown' && (
            <button type="button" className="o-secondary" onClick={() => recheck(sheet.hash)}>
              Check status
            </button>
          )}
          {sheet.kind !== 'review' && (
            <button type="button" data-testid="done" className="o-primary" onClick={close}>
              Done
            </button>
          )}
        </div>
      )}
    </dialog>
  )
}

function Guide() {
  return (
    <section className="o-guide" aria-labelledby="guide-heading">
      <h2 id="guide-heading">How the pool works</h2>
      <details>
        <summary>Staking and loan terms</summary>
        <p>
          Staked GNOT secures your loans and earns no staking rewards. You can borrow up to half of your
          stake, subject to liquidity. Each draw costs 1% of the amount borrowed, rounded up to a whole
          ugnot. You receive the difference and owe the full amount.
        </p>
        <p>{settlement} Repay in full before maturity to free your collateral.</p>
      </details>
      <details>
        <summary>Lender earnings and withdrawals</summary>
        <p>
          Lenders share the 1% origination fees in proportion to their pool shares. Your lending balance
          includes these earnings. There is no fixed return. Share rounding favors the pool.
        </p>
        <p>
          Utilization is outstanding debt divided by total supply. Withdrawals and loans use the same pool
          cash. If cash runs low, wait for a repayment or new supply.
        </p>
      </details>
      <details>
        <summary>Wallet and network costs</summary>
        <p>
          Use Adena on Onyx testnet (onyx-1). One test GNOT equals 1,000,000 ugnot. Leave some in your
          wallet for network fees and storage. Check the amounts in Adena before signing.
        </p>
        <p>
          Test GNOT has no monetary value. Disconnecting removes your account from this page. Manage
          extension permissions in Adena.
        </p>
        <div className="o-links">
          <External url={install}>Get Adena</External>
          <External url={faucet}>Testnet faucet</External>
        </div>
      </details>
    </section>
  )
}

export default function App() {
  const [address, setAddress] = useState<string>()
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const awaitingApproval = loadError === PENDING
  const [walletError, setWalletError] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [text, setText] = useState('')
  const [op, setOp] = useState<Op>('stake')
  const [sheet, setSheet] = useState<Sheet>()
  const [pending, setPending] = useState(storedHash)
  const requestId = useRef(0)
  const account = useRef<string | undefined>(undefined)
  const connectingNow = useRef(false)
  const busy = useRef(false)
  const requiredHeight = useRef(0n)
  const lastDraft = useRef<Draft | undefined>(undefined)
  const refresh = useCallback(async () => {
    const request = ++requestId.current
    const who = account.current
    setLoading(true)
    try {
      const data = await loadSnapshot(who)
      if (request !== requestId.current || account.current !== who) return
      if (data.height < requiredHeight.current)
        throw Error('The pool read predates your receipt. Refresh in a moment.')
      setSnapshot(data)
      setLoadError('')
    } catch (e) {
      if (request === requestId.current) {
        setSnapshot(undefined)
        setLoadError(message(e))
      }
    } finally {
      if (request === requestId.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    return () => {
      requestId.current++
    }
  }, [refresh])

  const disconnect = useCallback(
    (changed: boolean) => {
      account.current = undefined
      setAddress(undefined)
      setText('')
      setSnapshot(undefined)
      setSheet((current) => (current?.kind === 'review' ? undefined : current))
      setWalletError(changed ? 'Your Adena account or network changed. Reconnect on Onyx to continue.' : '')
      void refresh()
    },
    [refresh],
  )

  useEffect(() => {
    if (address)
      return watch(() => {
        if (account.current) disconnect(true)
      })
  }, [address, disconnect])

  useEffect(() => {
    if (sheet || connecting) return
    const update = () => {
      if (!document.hidden && !busy.current) void refresh()
    }
    const id = setInterval(update, 60_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', update)
    }
  }, [refresh, sheet, connecting])

  async function login() {
    if (connectingNow.current || account.current) return
    connectingNow.current = true
    setConnecting(true)
    setWalletError('')
    try {
      if (!hasWallet())
        throw Error('Adena was not detected. Install the browser extension, then reload this page.')
      const next = await connect()
      account.current = next
      setAddress(next)
      setSnapshot(undefined)
      await refresh()
    } catch (e) {
      setWalletError(message(e))
    } finally {
      connectingNow.current = false
      setConnecting(false)
    }
  }

  function remember(hash?: string) {
    setPending(hash)
    if (!hash) lastDraft.current = undefined
    try {
      if (hash) sessionStorage.setItem(pendingKey, hash)
      else sessionStorage.removeItem(pendingKey)
    } catch {
      /* The current tab can still verify without persistent storage. */
    }
  }

  function review(amount: bigint) {
    if (!snapshot || !address || loading || pending || busy.current || sheet) return
    const result = quote(snapshot, op, amount)
    if (result.error) return
    setSheet({
      kind: 'review',
      draft: { op, address, amount, revision: snapshot.revision, snapshot, result },
    })
  }

  async function verify(hash: string) {
    setSheet({ kind: 'checking', hash })
    try {
      const height = await confirmTx(hash, lastDraft.current)
      requiredHeight.current = height
      remember()
      setText('')
      setSheet({ kind: 'confirmed', height, hash })
      void refresh()
    } catch (e) {
      const reason = message(e)
      if (reason === 'Transaction failed on Onyx. Refresh balances before retrying.') {
        remember()
        setSheet({ kind: 'failed', hash, reason })
        void refresh()
      } else setSheet({ kind: 'unknown', hash, reason })
    }
  }
  async function recheck(hash: string) {
    if (busy.current || hash !== pending) return
    busy.current = true
    try {
      await verify(hash)
    } finally {
      busy.current = false
    }
  }
  async function sign(draft: Draft) {
    if (busy.current || pending || draft.address !== account.current) return
    busy.current = true
    setSheet({ kind: 'signing', draft })
    try {
      // Check the exact reviewed revision immediately before opening the wallet.
      const latest = await loadSnapshot(draft.address)
      if (account.current !== draft.address) throw Error('Your wallet changed. Reconnect and review again.')
      if (latest.revision !== draft.revision || latest.height < draft.snapshot.height)
        throw Error('The market changed. Review the latest quote before signing.')
      const result = quote(latest, draft.op, draft.amount)
      if (result.error) throw Error(result.error)
      if (
        result.fee !== draft.result.fee ||
        result.send !== draft.result.send ||
        result.receive !== draft.result.receive
      )
        throw Error('Your quote changed. Review the updated amounts.')
      const hash = await submit(draft.address, draft.op, draft.amount, draft.revision)
      lastDraft.current = draft
      remember(hash)
      await verify(hash)
    } catch (e) {
      setSheet({ kind: 'error', reason: message(e) })
      void refresh()
    } finally {
      busy.current = false
    }
  }

  return (
    <div className="onyx">
      <a className="o-skip" href="#market">
        Skip to market
      </a>
      <header className="o-header">
        <div className="o-width o-bar">
          <a className="o-brand" href="./" aria-label="Atlas home">
            <AtlasMark size={35} />
            Atlas
          </a>
          <span className="o-network">Onyx testnet</span>
          <nav aria-label="Resources">
            <External url={demo}>Browser demo</External>
            <External url={faucet}>Faucet</External>
          </nav>
          {address ? (
            <button
              type="button"
              className="o-secondary o-account"
              data-testid="disconnect"
              aria-label={'Disconnect ' + shorten(address)}
              title="Disconnect from this page"
              onClick={() => disconnect(false)}
            >
              <span>{shorten(address)}</span>
              <LogOut size={16} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="connect"
              className="o-primary o-account"
              disabled={connecting}
              onClick={login}
            >
              {connecting ? <Spin /> : <Wallet size={17} aria-hidden="true" />}
              {connecting ? 'Connecting…' : 'Connect Adena'}
            </button>
          )}
        </div>
      </header>
      <main className="o-width" id="market" tabIndex={-1}>
        <div className="o-title">
          <div>
            <h1>
              GNOT market<span>.</span>
            </h1>
            <p>Stake, lend and borrow on Onyx. Test tokens have no monetary value.</p>
          </div>
          <div className="o-update">
            <span role="status">
              {loading
                ? 'Reading Onyx…'
                : snapshot
                  ? 'Block ' + String(snapshot.height)
                  : awaitingApproval
                    ? 'Approval pending'
                    : 'Pool unavailable'}
            </span>
            <button
              type="button"
              className="o-icon"
              data-testid="refresh"
              disabled={loading}
              onClick={() => void refresh()}
              aria-label="Refresh balances"
              title="Refresh balances"
            >
              <RefreshCw size={16} aria-hidden="true" className={loading ? 'o-spin' : ''} />
            </button>
          </div>
        </div>
        {loadError && (
          <Notice risk>
            {loadError}{' '}
            {awaitingApproval ? (
              <External url={UPLOAD_URL}>View upload</External>
            ) : (
              <External url={EXPLORER}>Check realm</External>
            )}
          </Notice>
        )}
        {walletError && (
          <Notice risk>
            {walletError} {!hasWallet() && <External url={install}>Get Adena</External>}
          </Notice>
        )}
        {pending && !sheet && (
          <div className="o-pending" role="status">
            <div>
              <strong>Transaction awaiting verification</strong>
              <p>Keep the hash and check the receipt before submitting again.</p>
              <CopyValue label="pending transaction hash" value={pending} />
            </div>
            <button type="button" className="o-secondary" onClick={() => recheck(pending)}>
              Check status
            </button>
          </div>
        )}
        <div className="o-layout">
          <Pool s={snapshot} loading={loading} />
          <Order
            s={address ? snapshot : undefined}
            op={op}
            setOp={setOp}
            text={text}
            setText={setText}
            connected={!!address}
            blocked={!!pending || !!sheet || (!!address && (loading || awaitingApproval))}
            request={review}
            login={login}
            connecting={connecting}
          />
          <Position s={snapshot} address={address} loading={loading} />
          <Guide />
        </div>
      </main>
      <footer className="o-width o-footer">
        <div>
          <AtlasMark size={24} />
          Atlas · Onyx testnet
        </div>
        <div className="o-links">
          {awaitingApproval ? (
            <External url={UPLOAD_URL}>View upload</External>
          ) : (
            <External url={EXPLORER}>View realm</External>
          )}
          <External url={demo}>Browser demo</External>
          <External url={faucet}>Faucet</External>
        </div>
      </footer>
      {sheet && (
        <ReviewDialog
          sheet={sheet}
          close={() => {
            if (!busy.current) setSheet(undefined)
          }}
          sign={sign}
          recheck={recheck}
        />
      )}
    </div>
  )
}

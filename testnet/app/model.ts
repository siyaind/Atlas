import { CHAIN, REALM, RPC, PENDING } from './config.ts'
import { verifyReceipt } from './receipt.ts'

export type Op = 'stake' | 'unstake' | 'lend' | 'withdraw' | 'borrow' | 'repay'
const UNIT = 1_000_000n
const CAP = 1_000_000_000_000n
const MIN = 10_000n
const fields = [
  'revision',
  'poolStake',
  'poolSupply',
  'poolDebt',
  'shares',
  'totalShares',
  'staked',
  'supplied',
  'debt',
  'due',
  'now',
  'headDue',
  'headDebt',
] as const
type State = Record<(typeof fields)[number], bigint>
export type Snapshot = State & {
  height: bigint
  balance: bigint
  cash: bigint
  borrowLimit: bigint
  canUnstake: bigint
  canWithdraw: bigint
  canBorrow: bigint
}
const min = (a: bigint, b: bigint) => (a < b ? a : b)
export function format(value: bigint): string {
  if (value < 0n) return '-' + format(-value)
  return (
    String(value / UNIT) +
    (value % UNIT
      ? '.' +
        String(value % UNIT)
          .padStart(6, '0')
          .replace(/0+$/, '')
      : '')
  )
}
export function parse(text: string): bigint {
  const trimmed = text.trim()
  if (!/^(?:[0-9]{1,12}(?:\.[0-9]{0,6})?|\.[0-9]{1,6})$/.test(trimmed))
    throw Error('Enter an amount with up to six decimal places.')
  const [units, fraction = ''] = trimmed.split('.')
  const amount = BigInt(units) * UNIT + BigInt(fraction.padEnd(6, '0'))
  if (amount <= 0n || amount > CAP) throw Error('Enter an amount above zero and at most 1,000,000 GNOT.')
  return amount
}
export function quote(
  s: Snapshot,
  op: Op,
  amount: bigint,
): { error?: string; fee: bigint; receive: bigint; send: bigint } {
  const sends = op === 'stake' || op === 'lend' || op === 'repay'
  const fee = op === 'borrow' ? (amount + 99n) / 100n : 0n
  const send = sends ? amount : 0n
  const receive = sends ? 0n : amount - fee
  let error: string | undefined
  if (amount <= 0n || amount > CAP) error = 'Enter a valid amount.'
  else if ((op === 'stake' || op === 'lend' || op === 'borrow') && amount < MIN)
    error = 'The minimum is 0.01 GNOT.'
  else if (sends && send >= s.balance) error = 'Leave enough test GNOT for network fees and storage.'
  else if (!sends && s.balance === 0n) error = 'Get test GNOT to cover network fees.'
  else if (op === 'stake' && s.poolStake + amount > CAP) error = 'The collateral limit would be exceeded.'
  else if (
    op === 'lend' &&
    (s.poolSupply + amount > CAP || (s.poolSupply > 0n && s.totalShares < s.poolSupply))
  )
    error = 'The pool cannot accept this deposit.'
  else if (op === 'unstake' && amount > s.canUnstake) error = 'Only free collateral can be unstaked.'
  else if (op === 'withdraw' && amount > s.supplied) error = 'This exceeds your supplied balance.'
  else if (op === 'repay' && amount > s.debt) error = 'This exceeds your outstanding debt.'
  else if (op === 'borrow' && s.due > 0n && s.now >= s.due)
    error = 'This loan matured. Repay the outstanding debt first.'
  else if (op === 'borrow' && amount > s.borrowLimit - s.debt)
    error = 'Stake at least twice the total amount you want to borrow.'
  else if (op === 'borrow' && s.poolSupply + fee > CAP)
    error = 'The supply cap leaves too little room for the fee.'
  else if ((op === 'borrow' || op === 'withdraw') && amount > s.cash)
    error = 'There is not enough available cash in the pool.'
  return { error, fee, receive, send }
}
const offline = 'Onyx is unreachable. Refresh to check the network again.'
async function rpc<R>(path: string): Promise<R> {
  const response = await fetch(RPC + path, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(14500),
  }).catch(() => {
    throw Error(offline)
  })
  if (!response.ok) throw Error(offline)
  const data = await response.json()
  if (!data?.result || data.error) throw Error('Onyx could not confirm the request.')
  return data.result as R
}
async function chainHeight() {
  const info = await rpc<{
    node_info: { network: string }
    sync_info: {
      catching_up: boolean
      latest_block_height: string
      latest_block_time: string
    }
  }>('/status')
  if (info.node_info.network !== CHAIN) throw Error('Wrong network. Only Onyx testnet is supported.')
  const sync = info.sync_info
  const offset = Date.now() - Date.parse(sync.latest_block_time)
  if (
    sync.catching_up !== false ||
    !Number.isFinite(offset) ||
    Math.abs(offset) > 120_000 ||
    !/^\d+$/.test(sync.latest_block_height) ||
    BigInt(sync.latest_block_height) < 1n
  )
    throw Error('Onyx is catching up. Transactions are paused until a current block is available.')
  return BigInt(sync.latest_block_height)
}
async function query(route: string, input?: string): Promise<unknown> {
  const hex = input
    ? Array.from(new TextEncoder().encode(input), (n) => n.toString(16).padStart(2, '0')).join('')
    : ''
  const result = await rpc<{
    response: { ResponseBase: { Error: unknown; Data: string; Log: string } }
  }>('/abci_query?path=' + encodeURIComponent(JSON.stringify(route)) + (hex ? '&data=0x' + hex : ''))
  const base = result.response.ResponseBase
  if (base.Error || !base.Data) {
    if (route === 'vm/qrender') {
      if (/disabled|inert|not enabled|not yet approved|parked|pending approval/i.test(base.Log))
        throw Error(PENDING)
      const pending = await query('vm/qinertpaths', REALM).catch(() => false)
      if (pending === true) throw Error(PENDING)
    }
    throw Error(
      route === 'vm/qrender'
        ? 'The Atlas realm is not available on Onyx yet.'
        : 'Could not read this Onyx account.',
    )
  }
  if (route === 'vm/qinertpaths') return atob(base.Data).split(/\s+/).includes(REALM)
  try {
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(base.Data), (c) => c.charCodeAt(0))))
  } catch {
    throw Error('Unexpected Onyx response. Refresh to retry.')
  }
}
async function walletBalance(address: string) {
  const account = (await query('auth/accounts/' + address)) as {
    BaseAccount?: { address: string; coins: string }
  } | null
  if (account === null) return 0n
  const bank = account?.BaseAccount
  if (!bank || bank.address !== address || typeof bank.coins !== 'string')
    throw Error('Could not verify your Onyx balance.')
  return BigInt(bank.coins.match(/(?:^|,)(\d+)ugnot(?:,|$)/)?.[1] ?? '0')
}
export function readState(data: unknown, balance: bigint, height: bigint): Snapshot {
  const invalid = 'Inconsistent Onyx state. Refresh the pool.'
  const state = {} as State
  for (const key of fields) {
    const value = (data as Record<string, unknown>)?.[key]
    if (typeof value !== 'string' || !/^\d{1,19}$/.test(value)) throw Error(invalid)
    state[key] = BigInt(value)
  }
  const {
    staked,
    debt,
    due,
    poolStake,
    poolSupply,
    poolDebt,
    shares,
    totalShares,
    supplied,
    now,
    headDebt,
    headDue,
  } = state
  if (
    poolStake > CAP ||
    poolSupply > CAP ||
    poolStake < poolDebt * 2n ||
    poolDebt > poolSupply ||
    staked > poolStake ||
    debt > poolDebt ||
    debt * 2n > staked ||
    shares > totalShares ||
    (poolSupply === 0n) !== (totalShares === 0n) ||
    (debt === 0n) !== (due === 0n) ||
    (poolDebt === 0n) !== (headDue === 0n) ||
    (poolDebt === 0n) !== (headDebt === 0n) ||
    headDebt > poolDebt ||
    supplied !== (totalShares ? (shares * poolSupply) / totalShares : 0n)
  )
    throw Error(invalid)
  const cash = poolSupply - poolDebt
  const borrowLimit = staked / 2n
  const canBorrow =
    due > 0n && now >= due ? 0n : min(min(cash, borrowLimit - debt), (CAP - poolSupply) * 100n)
  return {
    ...state,
    balance,
    height,
    cash,
    borrowLimit,
    canBorrow,
    canUnstake: staked - 2n * debt,
    canWithdraw: min(cash, supplied),
  }
}
export async function loadSnapshot(address?: string): Promise<Snapshot> {
  if (address && !/^g1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(address))
    throw Error('Invalid Onyx address.')
  const height = await chainHeight()
  const [data, balance] = await Promise.all([
    query('vm/qrender', REALM + ':state' + (address ? '/' + address : '')),
    address ? walletBalance(address) : Promise.resolve(0n),
  ])
  return readState(data, balance, height)
}
export async function confirmTx(
  hash: string,
  expected?: { address: string; op: Op; amount: bigint; revision: bigint },
): Promise<bigint> {
  if (!/^[a-fA-F0-9]{64}$/.test(hash)) throw Error('Invalid Onyx receipt hash.')
  await chainHeight()
  for (let i = 0; i < 9; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, 2000))
    const tx = await rpc<unknown>('/tx?hash=0x' + hash.toUpperCase()).catch(() => null)
    if (tx) return verifyReceipt(tx, hash.toUpperCase(), expected)
  }
  throw Error('Receipt pending. Check wallet activity before retrying.')
}

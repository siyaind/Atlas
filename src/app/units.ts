import type { Position, Snapshot, Vault } from '../api'
import { actors } from '../api'
export const unit = 1_000_000
export const day = 86400
export const actorName = (id: number) => actors[id] ?? 'Unfunded'
export const short = (id: string) => (id.length > 16 ? id.slice(0, 7) + '…' + id.slice(-6) : id)
export const stamp = (time: number) =>
  Number.isSafeInteger(time) && time > 0 && time <= 8_640_000_000_000
    ? new Date(time * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC')
    : 'No observation'
export const age = (seconds: number) =>
  Math.floor(seconds / day) +
  'd ' +
  Math.floor((seconds % day) / 3600) +
  'h ' +
  Math.floor((seconds % 3600) / 60) +
  'm'
export const inRange = (tick: number, v: Vault) => tick >= v.lower && tick < v.upper
export const signed = (n: number) => (n > 0 ? '+' + fmt(n) : fmt(n))
export const bps = (n: number) => (Number.isSafeInteger(n) ? decimal(BigInt(n), 2) + '%' : 'Unavailable')
export const pct = (a: number, b: number) => (b === 0 ? '—' : bps(mul(a, 10000, b)))
export function mul(a: number, b: number, denominator = unit, ceil = false) {
  if (
    !Number.isSafeInteger(a) ||
    !Number.isSafeInteger(b) ||
    !Number.isSafeInteger(denominator) ||
    denominator <= 0
  )
    return NaN
  const product = BigInt(a) * BigInt(b)
  const value = Number((product + (ceil && product > 0n ? BigInt(denominator - 1) : 0n)) / BigInt(denominator))
  return Number.isSafeInteger(value) ? value : NaN
}
function decimal(n: bigint, places: number) {
  const unsigned = n < 0n ? -n : n
  const scale = 10n ** BigInt(places)
  const fraction = (unsigned % scale).toString().padStart(places, '0').replace(/0+$/, '')
  return (n < 0n ? '-' : '') + String(unsigned / scale) + (fraction ? '.' + fraction : '')
}
export function raw(n: number) {
  return Number.isSafeInteger(n) ? decimal(BigInt(n), 6) : ''
}
export function fmt(n: number, suffix = '') {
  if (!Number.isSafeInteger(n)) return 'Unavailable'
  const [whole, fraction] = raw(n).split('.')
  return (
    whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') +
    (fraction ? '.' + fraction : '') +
    (suffix ? ' ' + suffix : '')
  )
}
export const gnot = (n: number) => fmt(n, 'GNOT')
export const gns = (n: number) => fmt(n, 'GNS')
export const wrapped = (n: number) => fmt(n, 'wGNOT')
export const shares = (n: number) => fmt(n, 'sh')
export function parse(text: string, type: 'token' | 'integer' | 'signed' = 'token') {
  if (text.length > 24) return NaN
  if (type !== 'token') {
    if (!(type === 'integer' ? /^\d+$/ : /^-?\d+$/).test(text)) return NaN
    const n = Number(text)
    return Number.isSafeInteger(n) ? n : NaN
  }
  if (!/^(?:\d+\.?\d{0,6}|\.\d{1,6})$/.test(text)) return NaN
  const [whole, fraction = ''] = text.split('.')
  const amount = Number(BigInt(whole + fraction.padEnd(6, '0')))
  return Number.isSafeInteger(amount) ? amount : NaN
}

export function value(v: Vault, amount: number, price?: number) {
  if (price !== undefined) return v.shares ? mul(amount, v.wrapped + mul(v.gns, price), v.shares) : amount
  return mul(amount, v.nav)
}
export function total(p: Position) {
  return p.free + p.posted + p.locked
}
export function quoteSwap(s: Snapshot, dir: number, amount: number) {
  const x = dir ? s.poolGns : s.poolWrapped
  const y = dir ? s.poolWrapped : s.poolGns
  const net = mul(amount, 10000 - s.feeBps, 10000)
  const quoted = mul(y, net, x + net)
  const out = dir === 1 && s.feeBps === 0 && s.reverseOut === amount ? Math.max(quoted, s.reverseIn) : quoted
  const spot = mul(amount, y, x)
  return { out, impact: pct(spot - out, spot), fee: amount - net }
}
// The realm rounds once, after applying both the incentive and the share ratio.
export function seizedShares(payment: number, locked: number, eligibleValue: number) {
  if (![payment, locked, eligibleValue].every((n) => Number.isSafeInteger(n) && n >= 0)) return NaN
  const value = BigInt(eligibleValue),
    paid = BigInt(payment),
    shares = BigInt(locked)
  if (paid === 0n) return 0
  if (paid >= (value * 100n) / 105n) return locked
  return Number((paid * 105n * shares + 100n * value - 1n) / (100n * value))
}
export function netOf(amount: number, costs: number) {
  return mul(amount, 10000 - costs, 10000)
}
export function fresh(s: Snapshot) {
  return s.price > 0 && s.observed > 0 && s.now >= s.observed && s.now - s.observed <= 3600
}
export function eligible(s: Snapshot, id: number, qty: number) {
  const v = s.vaults[id]
  const gross = value(v, qty, s.price)
  return netOf(netOf(gross, s.costBps), 500)
}
export function deploy(s: Snapshot, id: number, cash: number) {
  const v = s.vaults[id]
  const sold = mul(cash, 1, 2)
  const swap = quoteSwap(s, 0, sold)
  // Eligible incumbents receive the entry swap fee before the new shares are minted.
  const weights = s.vaults.map((pool, i) => (pool.shares > 0 && inRange(s.tick, pool) ? i + 1 : 0))
  const weight = weights.reduce((sum, n) => sum + n, 0)
  const distributed = weight ? mul(swap.fee, weights[id], weight) : 0
  const mark = mul(swap.out, s.price) + (cash - sold)
  const newGns = v.gns + swap.out
  const newWrapped = v.wrapped + distributed + (cash - sold)
  const minted = v.shares ? mul(mark, v.shares, v.wrapped + distributed + mul(v.gns, s.price)) : mark
  const postShares = v.shares + minted
  const entryValue = mul(newWrapped + mul(newGns, s.price), minted, postShares)
  return { ...swap, sold, mark: entryValue, minted, newGns, newWrapped, postShares }
}
export function unwind(s: Snapshot, id: number, qty: number) {
  const v = s.vaults[id]
  const parts = (n: number) => (v.shares ? mul(qty, n, v.shares) : 0)
  const sold = parts(v.gns)
  const swap = quoteSwap(s, 1, sold)
  const gross = parts(v.wrapped) + swap.out
  const cash = netOf(gross, s.costBps)
  return { ...swap, sold, cash, cost: gross - cash }
}

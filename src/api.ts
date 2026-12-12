import { hosted } from './hosted'

export const actors = [
  'Depositor',
  'Lender',
  'Trader',
  'Operator A',
  'Operator B',
  'Operator C',
  'Liquidator',
  'Keeper',
  'Lab',
]
export const vaults = ['Wide', 'Active']
export type Intent = { actor: number; op: string; args: number[] }
export type Preview = {
  delta?: string
  intent: Intent
  token: string
  fee: number
  deposit: number
  expires: number
  revision: number
  send: number
}
export type Receipt = {
  hash: string
  height: number
  actor: number
  op: string
  args: number[]
  revision: number
  time: number
  gas: number
  fee: number
  storage: number
  status: 'verified' | 'simulated'
  delta: string
}
export type Position = {
  leveragePrincipal: number
  free: number
  locked: number
  posted: number
  queued: number
  debt: number
  principal: number
  supply: number
  leverage: number
  advance: number
  equity: number
  opted: boolean
  allowances: number[]
}
export type Account = {
  address: string
  cash: number
  gns: number
  wrapped: number
  bank: number
  approved: number
  positions: Position[]
}
export type Vault = {
  idle: number
  gnsFees: number
  holdGns: number
  holdWrapped: number
  id: number
  lower: number
  upper: number
  age: number
  multiplier: number
  gns: number
  wrapped: number
  fees: number
  rewards: number
  realized: number
  costs: number
  shares: number
  nav: number
  pendingGns: number
  pendingWrapped: number
  rate: number
  cash: number
  loans: number
  reserves: number
  badDebt: number
  loss: number
  forecast: number
  resetCost: number
  stake: number
  basis: number
  harvested: number
  liquid: number
}
export type Offer = {
  id: number
  vault: number
  seller: number
  remaining: number
  price: number
  expiry: number
  stage: string
}
export type Exit = {
  id: number
  vault: number
  owner: number
  shares: number
  gns: number
  wrapped: number
  stage: string
}
export type Series = {
  id: number
  vault: number
  creator: number
  deadline: number
  maturity: number
  senior: number
  junior: number
  stage: string
  cash: number
  shares: number
  recovery: number
  seniorDue: number
  juniorDue: number
  seniorClaimed: boolean
  juniorClaimed: boolean
}
export type Proposal = {
  minimum: number
  id: number
  action: number
  vault: number
  amount: number
  slipBps: number
  creator: number
  expiry: number
  votes: number[]
  stage: string
}
export type Treasury = {
  gnsFees: number[]
  created: boolean
  paused: boolean
  allowed: number
  cap: number
  slipBps: number
  cash: number
  deposited: number
  withdrawn: number
  shares: number[]
  cost: number[]
  fees: number[]
  rewards: number[]
  realized: number
  proposals: Proposal[]
}
export type Snapshot = {
  tiers: number[]
  revision: number
  now: number
  tick: number
  price: number
  observed: number
  paused: boolean
  emission: number
  feeBps: number
  costBps: number
  accounts: Account[]
  vaults: Vault[]
  offers: Offer[]
  exits: Exit[]
  series: Series[]
  treasury: Treasury
  history: Receipt[]
  realmUrl: string
  chainId: string
  seeded: boolean
  keeper: string[]
  poolGns: number
  poolWrapped: number
  reverseIn: number
  reverseOut: number
}
async function api<T>(path: string, body?: unknown): Promise<T> {
  if (hosted) return (await import('./demo/transport')).simulate(path, body) as Promise<T>
  const r = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Atlas': 'local' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await r.json()
  if (!r.ok) throw Error(data.error ?? 'Local RPC unavailable')
  return data as T
}
export const load = () => api<Snapshot>('state')
export const review = (intent: Intent) => api<Preview>('review', intent)
export const sign = (preview: Preview) => api<Receipt>('sign', { token: preview.token, confirmed: true })

export const dryRun = () => api<string>('keeper')

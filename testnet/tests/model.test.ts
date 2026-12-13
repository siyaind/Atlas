import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { REALM, RPC, CHAIN } from '../app/config.ts'
import { format, parse, quote, readState, loadSnapshot } from '../app/model.ts'

const initial = {
  revision: '3',
  poolStake: '4000000',
  poolSupply: '5015000',
  poolDebt: '1500000',
  shares: '5000000000000',
  totalShares: '5000000000000',
  staked: '4000000',
  supplied: '5015000',
  debt: '1500000',
  due: '1604800',
  now: '1000000',
  headDue: '1604800',
  headDebt: '1500000',
}
const snapshot = readState(initial, 10_000_000n, 10n)
test('the browser and realm use one Onyx path, isolated from demo and mainnet', () => {
  const module = readFileSync(new URL('../realm/gnomod.toml', import.meta.url), 'utf8')
  assert.equal(module.split('"')[1], REALM)
  assert.equal(CHAIN, 'onyx-1')
  assert.equal(RPC, 'https://onyx.rpc.onbloc.xyz')
})
test('decimal entry is exact and rejects hidden precision, negatives and exponent notation', () => {
  for (const value of [1n, 999n, 1_010_001n, 1_000_000_000_000n]) assert.equal(parse(format(value)), value)
  assert.equal(parse('.01'), 10000n)
  assert.equal(format(10_123_400n), '10.1234')
  for (const value of ['0', '-1', '1e5', '1.0000001', '.', 'Infinity', '0x22', '1000000.000001'])
    assert.throws(() => parse(value))
})
test('a funded loan with a single lender shows net fee, lock, and withdrawable cash', () => {
  assert.equal(snapshot.cash, 3_515_000n)
  assert.equal(snapshot.canBorrow, 500_000n)
  assert.equal(snapshot.canWithdraw, 3_515_000n)
  assert.equal(snapshot.canUnstake, 1_000_000n)
  assert.equal(quote(snapshot, 'borrow', 10_001n).fee, 101n)
  assert.equal(quote(snapshot, 'borrow', 10_001n).receive, 9900n)
  assert.equal(quote(snapshot, 'repay', 1_500_000n).send, 1_500_000n)
  assert.equal(quote(snapshot, 'withdraw', 3_515_000n).receive, 3_515_000n)
  for (const op of ['stake', 'lend', 'repay'] as const)
    assert.equal(quote(snapshot, op, 120_000n).send, 120_000n)
  for (const op of ['borrow', 'unstake', 'withdraw'] as const)
    assert.equal(quote(snapshot, op, 120_000n).send, 0n)
})
test('prevents stale or excessive amounts and balance exhaustion', () => {
  for (const op of ['borrow', 'stake', 'lend'] as const) assert.ok(quote(snapshot, op, 9_999n).error)
  for (const [op, amount] of [
    ['repay', 1_500_001n],
    ['withdraw', 3_515_001n],
    ['unstake', 1_000_001n],
    ['borrow', 500_001n],
    ['lend', 10_000_000n],
  ] as const)
    assert.ok(quote(snapshot, op, amount).error)
  const mature = readState({ ...initial, now: initial.due }, 100_000n, 1n)
  assert.equal(mature.canBorrow, 0n)
  assert.ok(quote(mature, 'borrow', 10000n).error)
  assert.ok(!quote(mature, 'repay', 10000n).error)
})
test('untrusted or malformed ledger data cannot enable signing', () => {
  for (const overrides of [
    { poolStake: '2' },
    { supplied: '999999999' },
    { shares: '1.1' },
    { due: '0' },
    { debt: -11 },
    { poolDebt: '10' },
    { poolSupply: '0' },
  ])
    assert.throws(() => readState({ ...initial, ...overrides }, 1n, 1n))
})
test('RPC guard stops wrong chain, catching-up node and old blocks before reading any positions', async (t) => {
  const status = {
    node_info: { network: 'gnoland-1' },
    sync_info: {
      catching_up: false,
      latest_block_height: '12',
      latest_block_time: new Date().toISOString(),
    },
  }
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ result: status }))
  await assert.rejects(loadSnapshot(), /Wrong network/)
  status.node_info.network = CHAIN
  status.sync_info.catching_up = true
  await assert.rejects(loadSnapshot(), /catching up/)
  status.sync_info.catching_up = false
  status.sync_info.latest_block_time = new Date(0).toISOString()
  await assert.rejects(loadSnapshot(), /catching up/)
  assert.equal(fetch.mock.callCount(), 3)
})
test('verifies the address, parses a real-format wallet account and distinguishes inactive realms', async (t) => {
  const address = REALM.split('/')[2]
  const status = {
    node_info: { network: CHAIN },
    sync_info: {
      catching_up: false,
      latest_block_height: '12',
      latest_block_time: new Date().toISOString(),
    },
  }
  let inactive = false
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.ok(url.startsWith(RPC))
    if (url.endsWith('/status')) return Response.json({ result: status })
    const isAccount = url.includes('accounts')
    const data = isAccount ? { BaseAccount: { address, coins: '3431278ugnot' } } : initial
    const ResponseBase = inactive
      ? { Error: {}, Log: 'package is not enabled' }
      : { Error: null, Data: btoa(JSON.stringify(data)) }
    return Response.json({ result: { response: { ResponseBase } } })
  })
  assert.equal((await loadSnapshot(address)).balance, 3431278n)
  assert.equal((await loadSnapshot()).balance, 0n)
  await assert.rejects(loadSnapshot('g1///'), /Invalid/)
  inactive = true
  await assert.rejects(loadSnapshot(), /approval is pending/)
})

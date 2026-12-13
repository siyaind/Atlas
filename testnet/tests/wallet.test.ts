import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { CHAIN, REALM, RPC } from '../app/config.ts'
import { connect, hasWallet, submit, watch } from '../app/wallet.ts'

const address = 'g1' + 'q'.repeat(38)
const other = 'g1' + 'a'.repeat(38)
const hex = 'AB00FA01'.repeat(8)
const base64 = Buffer.from(hex, 'hex').toString('base64')

function success(data: Record<string, unknown> = {}) {
  return { code: 0, status: 'success', data }
}
function failure(type: string) {
  return { code: 4001, status: 'failure', type, data: {} }
}

// This stub is the only wallet available to the tests. It records requests in memory.
function mockWallet(t: TestContext) {
  const calls: unknown[] = []
  const events = new Map<string, () => void>()
  const state = {
    connection: success(),
    network: CHAIN as string,
    account: success({ address, chainId: CHAIN }),
    result: success({ hash: base64 }),
  }
  const wallet = {
    async AddEstablish(name: string, chain: string) {
      assert.equal(name, 'Atlas')
      assert.equal(chain, 'onyx-1')
      return state.connection
    },
    async GetNetwork() {
      return success({ chainId: state.network })
    },
    async GetAccount() {
      return state.account
    },
    async SwitchNetwork(chain: string) {
      assert.equal(chain, 'onyx-1')
      state.network = chain
      return success()
    },
    async DoContract(request: unknown) {
      calls.push(request)
      return state.result
    },
    On(event: string, callback: () => void) {
      assert.ok(!events.has(event))
      events.set(event, callback)
      return true
    },
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { adena: wallet } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  })
  return { calls, events, state, wallet }
}

test('no injected wallet means no fallback or signature', async () => {
  assert.equal(hasWallet(), false)
  watch(() => assert.fail())()
  await assert.rejects(connect(), /Adena browser extension/)
  await assert.rejects(submit(address, 'stake', 1n, 0n), /Adena browser extension/)
})

test('connect requests Onyx once and rechecks any approved network change', async (t) => {
  const { state, wallet } = mockWallet(t)
  assert.equal(hasWallet(), true)
  state.network = 'different-network'
  assert.equal(await connect(), address)
  assert.equal(state.network, 'onyx-1')
  state.connection = failure('ALREADY_CONNECTED')
  assert.equal(await connect(), address)
  state.connection = failure('CONNECTION_REJECTED')
  await assert.rejects(connect(), /declined/)
  state.connection = success()
  state.network = 'different-network'
  wallet.SwitchNetwork = async () => success()
  await assert.rejects(connect(), /Onyx/)
})

test('each action submits one Execute call with exact int64 arguments and its allowed transfer', async (t) => {
  const { calls } = mockWallet(t)
  const amount = 9007199254740993n
  const revision = 9007199254740995n
  for (const op of ['stake', 'borrow', 'unstake', 'lend', 'withdraw', 'repay', 'settle']) {
    const send = ['stake', 'lend', 'repay'].includes(op) ? '9007199254740993ugnot' : ''
    assert.equal(await submit(address, op, amount, revision), hex)
    assert.deepEqual(calls.splice(0), [
      {
        networkInfo: { chainId: 'onyx-1', rpcUrl: RPC },
        messages: [
          {
            type: '/vm.m_call',
            value: {
              caller: address,
              send,
              pkg_path: REALM,
              func: 'Execute',
              args: [op, '9007199254740993', '9007199254740995'],
            },
          },
        ],
      },
    ])
  }
})

test('signing stops if the selected chain or caller no longer matches', async (t) => {
  const { calls, state } = mockWallet(t)
  const signer = await connect()
  state.network = 'different-network'
  await assert.rejects(submit(signer, 'stake', 5n, 0n), /Onyx/)
  assert.equal(state.network, 'different-network')
  state.network = CHAIN
  state.account = success({ address, chainId: 'different-network' })
  await assert.rejects(submit(signer, 'stake', 5n, 0n), /Onyx/)
  state.account = success({ address: other, chainId: CHAIN })
  await assert.rejects(submit(signer, 'stake', 5n, 0n), /changed accounts/)
  state.account = success({ address: 'g1invalid', chainId: CHAIN })
  await assert.rejects(connect(), /valid account/)
  assert.equal(calls.length, 0)
})

test('unsupported operations, invalid integer ranges and overlapping prompts never reach the wallet', async (t) => {
  const { calls } = mockWallet(t)
  await assert.rejects(submit(address, 'send', 1n, 0n), /Unknown/)
  for (const invalid of [-1n, 0n, 1n << 63n])
    await assert.rejects(submit(address, 'stake', invalid, 0n), /amount/)
  for (const invalid of [-1n, 1n << 63n])
    await assert.rejects(submit(address, 'stake', 1n, invalid), /revision/)
  assert.equal(calls.length, 0)
  const first = submit(address, 'stake', 1n, 0n)
  await assert.rejects(submit(address, 'stake', 1n, 0n), /existing Adena request/)
  await first
  assert.equal(calls.length, 1)
})

test('hash handling accepts canonical base64 or hex and fails on missing hashes and rejected calls', async (t) => {
  const { state } = mockWallet(t)
  const send = () => submit(address, 'repay', 1n, 0n)
  state.result = failure('TRANSACTION_REJECTED')
  await assert.rejects(send(), /declined/)
  for (const hash of [undefined, '', 'a'.repeat(63), 'x'.repeat(44), 'x'.repeat(43) + '=']) {
    state.result = success({ hash })
    await assert.rejects(send(), /hash/)
  }
  for (const hash of [base64, hex, '0x' + hex.toLowerCase()]) {
    state.result = success({ hash })
    assert.equal(await send(), hex)
  }
})

test('account and network changes invalidate active views and respect unmount', (t) => {
  const { events } = mockWallet(t)
  let changes = 0
  const unsubscribe = watch(() => changes++)
  events.get('changedAccount')!()
  events.get('changedNetwork')!()
  assert.equal(changes, 2)
  unsubscribe()
  const stop = watch(() => changes++)
  events.get('changedNetwork')!()
  stop()
  events.get('changedAccount')!()
  assert.equal(changes, 3)
})

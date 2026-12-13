import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { REALM } from '../app/config.ts'
import { verifyReceipt } from '../app/receipt.ts'

const invalid = /Could not verify this Onyx receipt/
const address = 'g1' + 'q'.repeat(38)
const expected = { address, op: 'lend', amount: 10001n, revision: 9007199254740993n }

// Synthetic wire fixtures. Dummy signature bytes stand in for data validated
// by the node. No wallet, keyring or network is used in these unit tests.
function field(id: number, data: string | Buffer) {
  const value = Buffer.from(data)
  const n = value.length
  assert.ok(n < 16384)
  const length = n < 128 ? [n] : [128 | (n & 127), n >> 7]
  return Buffer.concat([Buffer.from([id * 8 + 2, ...length]), value])
}

function transaction({
  op = expected.op,
  amount = String(expected.amount),
  revision = String(expected.revision),
  send = undefined as string | undefined,
  caller = address,
  realm = REALM as string,
  method = 'Execute',
  type = '/vm.m_call',
  extra = Buffer.alloc(0),
  messages = 1,
  signatures = 1,
} = {}) {
  const payment = send ?? (['stake', 'lend', 'repay'].includes(op) ? amount + 'ugnot' : '')
  const call = Buffer.concat([
    field(1, caller),
    ...(payment ? [field(2, payment)] : []),
    field(3, '10000000ugnot'),
    field(4, realm),
    field(5, method),
    field(6, op),
    field(6, amount),
    field(6, revision),
    extra,
  ])
  const message = field(1, Buffer.concat([field(1, type), field(2, call)]))
  const fee = field(2, Buffer.concat([Buffer.from([8, 100]), field(2, '50ugnot')]))
  const signature = field(3, field(2, Buffer.alloc(64, 7)))
  return Buffer.concat([
    ...Array(messages).fill(message),
    fee,
    ...Array(signatures).fill(signature),
    field(4, 'local fixture'),
  ])
}

function fixture(tx = transaction(), op = expected.op, next = expected.revision + 1n) {
  const digest = createHash('sha256').update(tx).digest()
  const hash = digest.toString('hex').toUpperCase()
  const data = Buffer.from('("' + op + ' confirmed at revision ' + next + '" string)\n').toString('base64')
  const receipt = {
    hash: digest.toString('base64'),
    height: '9007199254741101',
    index: 0,
    tx: tx.toString('base64'),
    tx_result: { ResponseBase: { Error: null, Data: data } },
  }
  return { receipt, hash }
}

test('all seven Execute calls check attached funds, full int64 arguments and committed height', async () => {
  for (const op of ['stake', 'lend', 'borrow', 'repay', 'withdraw', 'unstake', 'settle']) {
    const { receipt, hash } = fixture(transaction({ op }), op)
    assert.equal(await verifyReceipt(receipt, hash, { ...expected, op }), 9007199254741101n)
    assert.equal(await verifyReceipt(receipt, hash), 9007199254741101n)
  }
})

test('wallet hash, RPC hash and SHA-256 of the raw transaction must all match', async () => {
  const { receipt, hash } = fixture()
  await assert.rejects(verifyReceipt(receipt, '0'.repeat(64)), invalid)
  await assert.rejects(
    verifyReceipt({ ...receipt, hash: Buffer.alloc(32).toString('base64') }, hash),
    invalid,
  )
  const changed = transaction()
  changed[changed.length - 1] ^= 1
  await assert.rejects(verifyReceipt({ ...receipt, tx: changed.toString('base64') }, hash), invalid)
  for (const tx of ['', receipt.tx + '\n', '!!!', 'A'.repeat(1_333_340)]) {
    await assert.rejects(verifyReceipt({ ...receipt, tx }, hash), invalid)
  }
})

test('a valid receipt for another signer or reviewed intent is never accepted', async () => {
  const { receipt, hash } = fixture()
  for (const change of [
    { address: 'g1' + 'a'.repeat(38) },
    { op: 'stake' },
    { amount: 10002n },
    { revision: 9007199254740992n },
  ]) {
    await assert.rejects(verifyReceipt(receipt, hash, { ...expected, ...change }), invalid)
  }
})

test('only one correctly encoded Atlas call is valid even without an expected intent', async () => {
  for (const options of [
    { messages: 0 },
    { messages: 2 },
    { signatures: 0 },
    { signatures: 2 },
    { realm: REALM + '2' },
    { type: '/vm.m_run' },
    { method: 'Render' },
    { caller: 'invalid' },
    { op: 'send' },
    { amount: '0' },
    { amount: '010001' },
    { amount: '9223372036854775808' },
    { revision: '-1' },
    { revision: '1e4' },
    { send: '' },
    { send: '10000ugnot' },
    { send: '10001ugnot,1other' },
    { op: 'borrow', send: '1ugnot' },
    { extra: field(1, address) },
    { extra: field(2, '10001ugnot') },
    { extra: field(6, '0') },
    { extra: field(7, 'unsupported') },
  ]) {
    const { receipt, hash } = fixture(transaction(options), options.op)
    await assert.rejects(verifyReceipt(receipt, hash), invalid)
  }
})

test('malformed protobuf is rejected before any delivery can be confirmed', async () => {
  const valid = transaction()
  for (const raw of [
    valid.subarray(0, valid.length - 1),
    Buffer.concat([valid, Buffer.from([10, 128])]),
    Buffer.concat([valid, Buffer.from([0, 0])]),
    Buffer.concat([valid, Buffer.from([16, 0])]),
    Buffer.concat([valid, Buffer.from([34, 255, 255, 255, 1])]),
    Buffer.concat([valid, Buffer.from([34, 128, 0])]),
  ]) {
    const { receipt, hash } = fixture(raw)
    await assert.rejects(verifyReceipt(receipt, hash), invalid)
  }
})

test('a committed ABCI failure is distinct from malformed data and a mismatched result', async () => {
  const { receipt, hash } = fixture()
  const failure = { ResponseBase: { Error: { '@type': '/abci.StringError', value: 'market changed' } } }
  await assert.rejects(verifyReceipt({ ...receipt, tx_result: failure }, hash, expected), {
    message: 'Transaction failed on Onyx. Refresh balances before retrying.',
  })
  for (const tx_result of [
    null,
    {},
    { ResponseBase: {} },
    { ResponseBase: { Error: null } },
    { ResponseBase: { Error: false, Data: receipt.tx_result.ResponseBase.Data } },
    fixture(transaction(), 'borrow').receipt.tx_result,
    fixture(transaction(), 'lend', expected.revision).receipt.tx_result,
  ]) {
    await assert.rejects(verifyReceipt({ ...receipt, tx_result }, hash), invalid)
  }
  for (const height of [0, 1, null, '0', '-1', '01', '2.5', '9223372036854775808']) {
    await assert.rejects(verifyReceipt({ ...receipt, height }, hash), invalid)
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { initLedger } from '../server/ledger.mjs'
const chainId = 'atlas-test',
  remote = '127.0.0.1:40529',
  rpc = 'http://127.0.0.1:26955'
test('Signer rejects nonloopback and redirected destination forms before starting', () => {
  for (const url of [
    'https://example.invalid',
    'http://127.0.0.1:26955/url',
    'http://localhost:26955',
    'http://127.0.0.1:26955@invalid.example',
    'http://[::1]:26955',
  ]) {
    assert.throws(() => initLedger({ rpc: url, chainId, remote }), /loopback/)
  }
  assert.throws(() => initLedger({ rpc, chainId, remote: 'localhost:26955' }), /loopback/)
})
test('Reject wrong chain, including another local profile', () => {
  for (const id of ['dev', 'atlas-clean', 'atlas-review', 'gnoland-1']) {
    assert.throws(() => initLedger({ rpc, chainId: id, remote }), /Network pin/)
  }
})
test('Refuse arbitrary messages and caller overrides before contacting a signer', async () => {
  const ledger = initLedger({ rpc, chainId, remote })
  for (const intent of [
    { op: 'maketx' },
    { op: 'fund', caller: 'attacker' },
    { op: 'fund', args: [1.5] },
    { op: 'fund', actor: 10 },
    { op: 'borrow', pkgpath: 'other' },
  ]) {
    await assert.rejects(ledger.review({ actor: 0, op: 'fund', args: [1], ...intent }), /Unsupported|Unknown/)
  }
  await assert.rejects(ledger.confirm('missing'), /Missing/)
})

// Public reads only. This check never creates or loads a wallet.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { RPC, REALM, CHAIN, UPLOAD_HASH, EXPLORER, PENDING } from '../app/config.ts'
import { loadSnapshot } from '../app/model.ts'

async function rpc(path) {
  const r = await fetch(RPC + path, { redirect: 'error', signal: AbortSignal.timeout(15000) })
  assert.ok(r.ok, 'Onyx query failed')
  const body = await r.json()
  assert.ok(body.result && !body.error, 'Missing Onyx result')
  return body.result
}
const status = await rpc('/status')
assert.equal(status.node_info.network, CHAIN)
assert.equal(status.sync_info.catching_up, false)
assert.ok(
  Math.abs(Date.now() - Date.parse(status.sync_info.latest_block_time)) < 120000,
  'RPC behind network',
)
const tx = await rpc('/tx?hash=0x' + UPLOAD_HASH)
const bytes = Buffer.from(tx.tx, 'base64')
assert.equal(createHash('sha256').update(bytes).digest('hex'), UPLOAD_HASH)
assert.equal(Buffer.from(tx.hash, 'base64').toString('hex'), UPLOAD_HASH)
assert.equal(tx.height, '1826250')
assert.equal(tx.tx_result.ResponseBase.Error, null)
assert.ok(bytes.includes(REALM))
const source = readFileSync(new URL('../realm/atlas.gno', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
assert.ok(bytes.includes(source), 'Local realm source differs from upload')
const manifest = readFileSync(new URL('../realm/gnomod.toml', import.meta.url), 'utf8').replaceAll(
  '\r\n',
  '\n',
)
assert.ok(
  bytes.toString('utf8').replaceAll('\r\n', '\n').includes(manifest),
  'Manifest differs from upload',
)
console.log('Verified chain, transaction, package path and source', CHAIN, tx.height, REALM)
let live = false
try {
  const market = await loadSnapshot()
  console.log('Active at block', market.height.toString(), 'revision', market.revision.toString())
  live = true
} catch (e) {
  if (e.message !== PENDING) throw e
  console.log(PENDING)
}
const page = await fetch(EXPLORER, { redirect: 'error', signal: AbortSignal.timeout(15000) })
const html = await page.text()
console.log('Gnoweb', page.status, EXPLORER)
if (!live || !page.ok || !html.includes('Native GNOT credit market')) {
  console.error(
    'Submission check incomplete. Confirm a working Gnoweb page and signed workflows after activation.',
  )
  process.exitCode = 2
} else console.log('The page renders. Verify signed market actions separately.')

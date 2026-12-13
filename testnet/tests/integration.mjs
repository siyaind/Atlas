// Run in Linux with gnodev and gnokey on PATH and GNOROOT set.
// This test never loads the web app's RPC configuration or the user's keyring.
// --export-replay runs just the browser scenario and writes an ignored local fixture.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'

const network = 'atlas-onyx-integration'
const replay = process.argv.includes('--export-replay') ? [] : null
const source = fileURLToPath(new URL('../realm/', import.meta.url))
const manifest = readFileSync(source + 'gnomod.toml', 'utf8')
const realm = manifest.match(/^module = "(gno\.land\/r\/g1[a-z0-9]{38}\/atlas)"$/m)?.[1]
assert.ok(realm, 'Expected an Atlas realm path')
assert.equal(process.platform, 'linux')
const dir = mkdtempSync('/tmp/atlas-onyx-integration-')
const home = dir + '/keys'
const pwd = randomBytes(32).toString('base64') + '\n'
const environment = {
  HOME: dir,
  PATH: process.env.PATH,
  GNOROOT: process.env.GNOROOT,
  XDG_CONFIG_HOME: dir + '/config',
  GOPROXY: 'off',
}
const initial = 100_000_000
const fee = 75_000
const wallets = ['supplier', 'borrower']
let remote, node, addresses, current
let accepted = 0,
  rejected = 0

// Isolate the test's genesis packages, addresses, password, home and RPC listener.
async function start() {
  mkdirSync(dir + '/atlas')
  writeFileSync(dir + '/atlas/gnomod.toml', manifest)
  let replaced = 0
  for (const file of readdirSync(source)) {
    if (!file.endsWith('.gno') || file.endsWith('_test.gno')) continue
    const code = readFileSync(source + file, 'utf8').replaceAll('"onyx-1"', () => {
      replaced++
      return JSON.stringify(network)
    })
    writeFileSync(dir + '/atlas/' + file, code)
  }
  assert.equal(replaced, 1, 'Expected one chain ID guard in the testnet realm')
  addresses = []
  for (const name of wallets) {
    const { ok, output } = await key(['add', '-nobackup'], name, pwd + pwd)
    const addr = output.match(/addr: (g1[a-z0-9]{38})/)?.[1]
    assert.ok(ok && addr, 'Unable to generate a temporary signer')
    addresses.push(addr)
  }
  assert.equal(new Set(addresses).size, 2)
  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  remote = '127.0.0.1:' + socket.address().port
  socket.close()
  await once(socket, 'close')
  node = spawn(
    'gnodev',
    [
      'local',
      '-no-watch',
      '-no-web',
      '-no-examples',
      '-unsafe-api=false',
      '-home',
      home,
      '-chain-id',
      network,
      '-node-rpc-listener',
      remote,
      '-extra-root',
      dir + '/atlas',
      ...addresses.flatMap((addr) => ['-add-account', addr + '=' + initial + 'ugnot']),
    ],
    { cwd: dir + '/atlas', env: environment, stdio: 'ignore' },
  )
  const timeout = Date.now() + 60_000
  while (Date.now() < timeout) {
    assert.ok(node.exitCode === null, 'Local gnodev stopped during genesis')
    const info = await rpc('/status').catch(() => null)
    if (info) {
      assert.equal(info.node_info.network, network)
      if (+info.sync_info.latest_block_height > 0) {
        current = await snapshot().catch(() => null)
        if (current) return
      }
    }
    await wait(250)
  }
  throw Error('Local genesis state unavailable')
}

function key(args, name, input) {
  return new Promise((resolve) => {
    const child = execFile(
      'gnokey',
      [...args, '-home', home, '-insecure-password-stdin', name],
      { cwd: dir, env: environment, timeout: 30_000 },
      (err, output) => resolve({ ok: !err, output }),
    )
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

async function rpc(path) {
  const response = await fetch('http://' + remote + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  assert.ok(response.ok, 'Local RPC unavailable')
  const { result, error } = await response.json()
  assert.ok(result && !error, 'Local RPC read failed')
  return result
}

async function query(path, data = '') {
  const { response } = await rpc(
    '/abci_query?path=' +
      encodeURIComponent(JSON.stringify(path)) +
      (data ? '&data=0x' + Buffer.from(data).toString('hex') : ''),
  )
  const base = response.ResponseBase
  assert.ok(!base.Error && base.Data, 'Failed to read committed state')
  return JSON.parse(Buffer.from(base.Data, 'base64').toString())
}

function ugnot(coin) {
  if (coin == null) return 0
  assert.match(coin, /^\d+ugnot$/)
  return parseInt(coin, 10)
}

async function snapshot() {
  const [pool, a, b, ...bank] = await Promise.all([
    query('vm/qrender', realm + ':state'),
    ...addresses.map((address) => query('vm/qrender', realm + ':state/' + address)),
    ...addresses.map((address) => query('auth/accounts/' + address)),
  ])
  for (const view of [pool, a, b]) {
    for (const prop of [
      'revision',
      'poolStake',
      'poolSupply',
      'poolDebt',
      'totalShares',
      'headDue',
      'headDebt',
    ]) {
      assert.equal(view[prop], pool[prop], 'Mismatch in ' + prop)
    }
    for (const v of Object.values(view)) assert.match(v, /^\d+$/)
    if (!replay) delete view.now // Wall time can advance on a reverted transaction.
  }
  assert.equal(+a.staked + +b.staked, +pool.poolStake)
  assert.equal(+a.debt + +b.debt, +pool.poolDebt)
  assert.equal(BigInt(a.shares) + BigInt(b.shares), BigInt(pool.totalShares))
  const remainder = +pool.poolSupply - +a.supplied - +b.supplied
  assert.ok(remainder === 0 || remainder === 1)
  assert.ok(+pool.poolSupply >= +pool.poolDebt)
  for (const p of [a, b]) assert.ok(+p.staked >= 2 * +p.debt)
  return { pool, a, b, balances: bank.map((account) => ugnot(account.BaseAccount.coins)) }
}

// Skip CLI simulation so failures are signed and committed too. Only the
// network fee should survive reversal of a failed call's attached payment.
async function send(signer, op, amount, { revision = accepted, attach, reason } = {}) {
  assert.equal((await rpc('/status')).node_info.network, network)
  const payment = attach ?? (['stake', 'lend', 'repay'].includes(op) ? amount : 0)
  const label = wallets[signer] + ' ' + op + ' ' + amount
  const { ok, output } = await key(
    [
      'maketx',
      'call',
      '-chainid',
      network,
      '-remote',
      remote,
      '-gas-wanted',
      '75000000',
      '-gas-fee',
      fee + 'ugnot',
      '-max-deposit',
      '10000000ugnot',
      '-pkgpath',
      realm,
      '-func',
      'Execute',
      '-simulate',
      'skip',
      ...[op, amount, revision].flatMap((arg) => ['-args', String(arg)]),
      ...(payment ? ['-send', payment + 'ugnot'] : []),
    ],
    wallets[signer],
    pwd,
  )
  const hash = output.match(/TX HASH:\s*(\S+)/)?.[1]
  assert.ok(hash, label + ' produced no signed transaction hash')
  const receipt = await rpc('/tx?hash=0x' + Buffer.from(hash, 'base64').toString('hex'))
  assert.ok(receipt.hash === hash && +receipt.height > 0 && +receipt.tx_result.GasUsed > 0)
  const base = receipt.tx_result.ResponseBase
  const after = await snapshot()
  const balances = current.balances.slice()
  balances[signer] -= fee
  if (reason) {
    assert.ok(!ok && base.Error, label + ' should revert')
    assert.ok(base.Log?.includes(reason), label + ' unexpected rejection, expected ' + reason)
    assert.deepEqual(after, { ...current, balances }, label + ' rollback')
    rejected++
  } else {
    assert.ok(ok && !base.Error, label + ' rejected')
    accepted++
    assert.equal(+after.pool.revision, accepted, label)
    assert.ok(
      Buffer.from(base.Data, 'base64')
        .toString()
        .includes(op + ' confirmed at revision ' + accepted),
    )
    if (op === 'borrow') {
      const position = signer === 0 ? 'a' : 'b'
      const { block } = await rpc('/block?height=' + receipt.height)
      const firstDue = Math.floor(Date.parse(block.header.time) / 1000) + 7 * 86400
      assert.equal(+after[position].due, +current[position].due || firstDue, 'Seven-day maturity')
    }
    for (const e of base.Events ?? []) {
      balances[signer] -= ugnot(e.fee_delta)
      if (!e.refund_withheld) balances[signer] += ugnot(e.fee_refund)
    }
    const payout =
      op === 'borrow' ? amount - Math.ceil(amount / 100) : ['withdraw', 'unstake'].includes(op) ? amount : 0
    balances[signer] += payout - payment
    assert.deepEqual(after.balances, balances, label + ' bank reconciliation')
    if (replay) {
      replay.push({
        op,
        amount,
        signer,
        hash: Buffer.from(hash, 'base64').toString('hex').toUpperCase(),
        receipt,
        before: current,
        after,
      })
    }
  }
  current = after
}

async function exportReplay() {
  await start()
  assert.deepEqual(current.balances, [initial, initial])
  assert.equal(current.pool.revision, '0')
  await send(0, 'lend', 5_000_000)
  await send(1, 'stake', 4_000_000)
  await send(1, 'borrow', 1_500_000)
  assert.equal(current.a.supplied, '5015000')
  assert.equal(current.b.debt, '1500000')
  await send(1, 'repay', 1_500_000)
  await send(1, 'unstake', 4_000_000)
  await send(0, 'withdraw', 5_015_000)
  assert.equal(current.pool.revision, '6')
  for (const key of ['poolStake', 'poolDebt', 'poolSupply', 'totalShares'])
    assert.equal(current.pool[key], '0')
  const output = new URL('../../.local/onyx/', import.meta.url)
  mkdirSync(output, { recursive: true })
  // Include RPC data and public addresses only. The temporary keys are deleted below.
  writeFileSync(new URL('replay.json', output), JSON.stringify({ addresses, steps: replay }))
  console.log('Exported six signed local calls to .local/onyx/replay.json')
}

async function run() {
  await start()
  assert.deepEqual(current.balances, [initial, initial])
  const empty = current.pool
  assert.ok(Object.values(empty).every((v) => v === '0'))
  const a = 0,
    b = 1
  await send(a, 'lend', 5_000_000)
  await send(b, 'stake', 4_000_000, { revision: 0, reason: 'market changed' })
  await send(b, 'stake', 4_000_000, { attach: 0, reason: 'attach exact ugnot' })
  await send(b, 'stake', 4_000_000)
  await send(a, 'unstake', 10_000, { reason: 'insufficient free stake' })
  await send(b, 'borrow', 2_000_001, { reason: 'insufficient collateral' })
  await send(b, 'borrow', 1_500_000)
  assert.equal(current.a.supplied, '5015000')
  assert.equal(current.b.debt, '1500000')
  assert.equal(+current.pool.poolSupply - +current.pool.poolDebt, 3_515_000)
  assert.ok(+current.b.due > 0)
  assert.equal(current.b.due, current.pool.headDue)
  await send(a, 'withdraw', 3_515_001, { reason: 'insufficient liquidity' })
  await send(b, 'withdraw', 10_000, { reason: 'insufficient supply' })
  await send(b, 'unstake', 1_000_001, { reason: 'insufficient free stake' })
  await send(b, 'unstake', 1_000_000)
  await send(a, 'settle', 1_500_000, { reason: 'loan not ready' })
  await send(b, 'repay', 1_500_001, { reason: 'repayment exceeds debt' })
  await send(b, 'repay', 1_500_000)
  await send(a, 'withdraw', 5_015_000)
  await send(b, 'borrow', 10_000, { reason: 'insufficient liquidity' })
  await send(b, 'unstake', 3_000_000)
  assert.deepEqual(current.pool, { ...empty, revision: String(accepted) })
  console.log('Single-loan lifecycle and rollback checks passed')

  // Two simultaneous borrowers. A top-up must keep the original maturity,
  // and closing the second loan first must leave the queue head intact.
  await send(a, 'lend', 9_999, { reason: 'minimum is' })
  await send(a, 'lend', 20_000, { attach: 20_001, reason: 'attach exact ugnot' })
  for (const actor of [a, b]) {
    await send(actor, 'lend', 20_000)
    await send(actor, 'stake', 80_000)
  }
  await send(a, 'borrow', 10_001, { attach: 1, reason: 'no payment expected' })
  await send(a, 'borrow', 10_001)
  const due = current.a.due
  await send(b, 'borrow', 10_099)
  await send(a, 'borrow', 10_001)
  assert.equal(current.pool.headDebt, '20002')
  assert.equal(current.a.due, due)
  assert.equal(current.pool.poolSupply, '40303')
  await send(a, 'repay', 10_001)
  await send(b, 'repay', 10_099)
  assert.equal(current.b.due, '0')
  assert.equal(current.pool.headDue, due)
  assert.equal(current.pool.headDebt, '10001')
  await send(a, 'repay', 10_001)
  assert.equal(current.a.supplied, '20151')
  await send(a, 'withdraw', 10_000)
  assert.equal(current.a.supplied, '10151')
  await send(a, 'withdraw', 10_151)
  assert.equal(current.b.supplied, '20152')
  await send(b, 'withdraw', 20_152)
  await send(a, 'unstake', 80_000)
  await send(b, 'unstake', 80_000)
  assert.deepEqual(current.pool, { ...empty, revision: String(accepted) })
  console.log('Multiple loans, fee rounding, repayment queue and final redemption passed')
  console.log(
    network,
    accepted,
    'accepted and',
    rejected,
    'reverted signed calls, all bank deltas reconciled',
  )
}

try {
  if (replay) await exportReplay()
  else await run()
} finally {
  if (node && node.exitCode === null && !node.signalCode) {
    node.kill('SIGTERM')
    await once(node, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}

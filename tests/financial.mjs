import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { chromium } from '@playwright/test'
import { journey } from './journey.mjs'
import { structured } from './structured.mjs'

const base = 'http://127.0.0.1:18475'
const rpc = 'http://127.0.0.1:26955'
const unit = 1000000
const txs = [],
  negative = []
const target = 'gno.land/r/atlas/atlas'
const rpcJSON = async (path) => {
  const r = await fetch(rpc + path, { redirect: 'error' })
  assert.equal(r.status, 200)
  const body = await r.json()
  assert.ok(!body.error, JSON.stringify(body.error))
  return body.result
}
async function query(path, input) {
  const route =
    '/abci_query?path=' +
    encodeURIComponent(JSON.stringify(path)) +
    (input ? '&data=0x' + Buffer.from(input).toString('hex') : '')
  const base = (await rpcJSON(route)).response.ResponseBase
  assert.equal(base.Error, null, base.Log)
  return Buffer.from(base.Data, 'base64').toString()
}
async function state() {
  const s = JSON.parse(await query('vm/qrender', target + ':state'))
  for (const v of [0, 1]) {
    const f = s.vaults[v],
      accounts = s.accounts.map((a) => a.positions[v])
    const standalone = accounts.reduce((n, p) => n + p.free + p.locked + p.posted + p.leverage, 0)
    assert.equal(
      f.shares,
      standalone +
        s.treasury.shares[v] +
        s.series.filter((b) => b.vault === v).reduce((n, b) => n + b.shares, 0),
    )
    assert.equal(
      f.loans,
      accounts.reduce((n, p) => n + p.debt + p.advance, 0),
    )
    assert.equal(
      f.loans + f.cash,
      accounts.reduce((n, p) => n + p.supply, f.reserves),
    )
  }
  return s
}
const post = async (url, data, origin = base) => {
  const res = await fetch(base + '/api/' + url, {
    method: 'POST',
    redirect: 'error',
    headers: { origin, 'x-atlas': 'local', 'content-type': 'application/json' },
    body: JSON.stringify(data),
  })
  return { code: res.status, ...(await res.json()) }
}
async function verify(hash, op, actor, before, driver) {
  const t = await rpcJSON('/tx?hash=0x' + hash)
  assert.equal(t.tx_result.ResponseBase.Error, null)
  assert.equal(createHash('sha256').update(Buffer.from(t.tx, 'base64')).digest('hex'), hash)
  assert.ok(+t.height > 0)
  const result = Buffer.from(t.tx_result.ResponseBase.Data, 'base64').toString()
  const after = await state()
  assert.equal(after.revision, before.revision + 1)
  assert.ok(result.includes('("' + after.revision + '|' + actor + '|' + op + '|'), result)
  assert.ok(Buffer.from(t.tx, 'base64').includes(Buffer.from(before.accounts[actor].address)))
  if (op === 'deposit' || op === 'fill') {
    const facade = 'gno.land/r/atlas/wide.'
    const supply = await query('vm/qeval', facade + 'TotalSupply()')
    const free = await query('vm/qeval', facade + 'BalanceOf(address("' + after.accounts[actor].address + '"))')
    assert.equal(supply.trim(), '(' + after.vaults[0].shares + ' int64)')
    assert.equal(free.trim(), '(' + after.accounts[actor].positions[0].free + ' int64)')
  }
  const compact = {
    driver,
    hash,
    height: +t.height,
    gas: +t.tx_result.GasUsed,
    actor,
    op,
    revision: after.revision,
    result: result.trim(),
  }
  txs.push(compact)
  writeFileSync('evidence/transactions.json', JSON.stringify({ txs, negative }, null, 2))
  console.log(driver, op, '✓', after.revision)
  return after
}
async function tx(actor, op, ...args) {
  const before = await state()
  const preview = await post('review', { actor, op, args })
  assert.equal(preview.code, 200, op + ' ' + preview.error)
  const r = await post('sign', { token: preview.token, confirmed: true })
  assert.equal(r.code, 200, op + ' ' + r.error)
  return verify(r.hash, op, actor, before, 'integration')
}
async function reject(actor, op, ...args) {
  const before = await state()
  const preview = await post('review', { actor, op, args })
  assert.equal(preview.code, 400, op + ' unexpectedly accepted ' + args)
  assert.ok(
    preview.error &&
      !/node unavailable|realm unavailable|missing execution|fetch failed|unverified|unknown operation/i.test(
        preview.error,
      ),
    preview.error,
  )
  assert.deepEqual(await state(), before)
  negative.push({ op, actor, args, error: preview.error, revision: before.revision })
}
async function context(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('/api/review')) errors.push(r.status() + ' ' + r.url())
  })
  const ready = () => page.locator('[data-testid="actor"]:enabled').waitFor()
  const go = async (path) => {
    await page.goto(base + path)
    await ready()
  }
  const actor = async (id) => {
    await page.getByTestId('actor').selectOption(String(id))
    assert.equal(await page.getByTestId('actor').inputValue(), String(id))
  }
  async function write(op, fields = {}) {
    const before = await state(),
      signer = Number(await page.getByTestId('actor').inputValue())
    for (const [k, val] of Object.entries(fields)) {
      const el = page.getByTestId(op + '-' + k)
      if ((await el.evaluate((e) => e.tagName)) === 'SELECT') await el.selectOption(val)
      else await el.fill(val)
    }
    await page.getByTestId('review-' + op).click()
    try {
      await page.getByTestId('confirm').click()
      await page.getByTestId('receipt').waitFor({ timeout: 70000 })
    } catch (e) {
      console.error(op, await page.getByRole('dialog').allTextContents())
      throw e
    }
    const hash = await page.getByTestId('receipt-hash').innerText()
    const after = await verify(hash, op, signer, before, 'chromium')
    if (['deposit', 'fill', 'borrow', 'leverage', 'seriesActivate', 'treasuryExecute'].includes(op))
      await page.screenshot({ path: 'evidence/receipts/' + op + '.png' })
    await page.getByTestId('done').click()
    const update = page.waitForResponse((r) => r.url() === base + '/api/state' && r.status() === 200)
    await page.reload()
    await ready()
    const snapshot = await (await update).json()
    assert.equal(snapshot.history[0].hash, hash)
    assert.equal(snapshot.revision, after.revision)
    for (const k of ['vaults', 'offers', 'exits', 'series', 'treasury']) assert.deepEqual(snapshot[k], after[k])
    for (let i = 0; i < 9; i++) {
      const account = { ...snapshot.accounts[i] }
      delete account.bank
      assert.deepEqual(account, after.accounts[i])
    }
    assert.equal(await page.getByTestId('actor').inputValue(), String(signer))
    return after
  }
  return { page, go, actor, write, tx, state, reject, unit, base, errors }
}
async function conflicts(browser) {
  const a = await context(browser),
    b = await context(browser)
  await Promise.all([a.go('/app'), b.go('/app')])
  const before = await state()
  for (const { page } of [a, b]) {
    await page.getByTestId('fund-cash').fill('1')
    await page.getByTestId('review-fund').click()
    await page.getByTestId('confirm').waitFor()
  }
  await Promise.all([a, b].map(({ page }) => page.getByTestId('confirm').click()))
  await Promise.all([a, b].map(({ page }) => page.getByTestId('done').waitFor({ timeout: 60000 })))
  const wins = await Promise.all([a, b].map(({ page }) => page.getByTestId('receipt').isVisible()))
  assert.equal(wins.filter(Boolean).length, 1)
  const winner = wins[0] ? a : b,
    other = wins[0] ? b : a
  assert.match(await other.page.getByRole('dialog').innerText(), /state changed|stale/i)
  const s = await verify(
    await winner.page.getByTestId('receipt-hash').innerText(),
    'fund',
    0,
    before,
    'concurrent',
  )
  assert.equal(s.accounts[0].cash, before.accounts[0].cash + unit)
  await Promise.all([a.page.close(), b.page.close()])
}
async function security() {
  const start = await state()
  assert.equal(
    (await post('review', { actor: 0, op: 'fund', args: [unit] }, 'https://example.invalid')).code,
    403,
  )
  assert.equal((await post('sign', { confirmed: false })).code, 403)
  await reject(9, 'fund', unit)
  await reject(0, 'bootstrap')
  await reject(0, 'advance', 1)
  await reject(0, 'fund', Number.MAX_SAFE_INTEGER)
  await reject(0, 'unknown')
  await reject(1, 'step')
  const q = await post('review', { actor: 0, op: 'wrap', args: [1] })
  assert.equal(q.code, 200)
  const results = await Promise.all([1, 2].map(() => post('sign', { confirmed: true, token: q.token })))
  assert.deepEqual(results.map((s) => s.code).sort(), [200, 400])
  await verify(results.find((s) => s.code === 200).hash, 'wrap', 0, start, 'double-submit')
  await tx(0, 'unwrap', 1)
}
async function additional() {
  const u = unit
  await tx(8, 'price', u)
  let s = await tx(0, 'single', 0, 100 * u, 40 * u, (await state()).now + 300)
  const shares = s.accounts[0].positions[0].free
  assert.ok(shares > 0)
  await tx(0, 'approve', 0, 2, 5 * u)
  await tx(2, 'transferFrom', 0, 0, 2, 5 * u)
  await reject(2, 'transferFrom', 0, 0, 2, 1)
  await tx(2, 'transfer', 0, 0, 5 * u)
  await tx(0, 'lock', 0, shares)
  await tx(0, 'borrow', 0, 30 * u)
  await tx(8, 'stale')
  await reject(0, 'borrow', 0, 1)
  await reject(6, 'liquidate', 0, 0, 1, 0)
  await tx(0, 'repay', 0, u)
  await tx(8, 'price', u)
  await tx(2, 'swap', 0, 100 * u, 1, s.now + 200)
  await reject(0, 'feeRepay', 0, 1000, 1)
  await tx(0, 'optIn', 0, 1)
  await reject(0, 'feeRepay', 0, 1000, 1001)
  s = await tx(0, 'feeRepay', 0, 1000, 1000)
  assert.equal(s.accounts[0].positions[0].debt, 29 * u - 1000)
  await reject(0, 'feeRepay', 0, 1000, 1000)
  await tx(8, 'advance', 365 * 86400)
  await tx(8, 'price', 1000)
  s = await tx(6, 'liquidate', 0, 0, 5 * u, 0)
  assert.ok(s.accounts[6].positions[0].free > 0)
  await tx(0, 'repay', 0, s.accounts[0].positions[0].debt)
  await tx(0, 'unlock', 0, s.accounts[0].positions[0].locked)
  await tx(8, 'price', u)
  await tx(1, 'unsupply', 1, 100 * u)
  await tx(1, 'supply', 1, 100 * u)
  await reject(0, 'single', 0, 100 * u, 1, s.now - 1)
  await reject(0, 'swap', 0, u, 10 * u, s.now + 100)
  await tx(0, 'transfer', 0, 2, 1)
  s = await tx(2, 'offer', 0, 1, 1, s.now + 1)
  const id = s.offers.find((o) => o.stage === 'open').id
  await tx(8, 'advance', 2)
  await reject(0, 'fill', id, 1, 1)
  await tx(2, 'cancel', id)
  await tx(8, 'price', u)
  await tx(0, 'compound', 0)
  await tx(8, 'emissions', 0)
  await tx(8, 'tick', 1500)
  await reject(7, 'rebalance', 1, 1)
  await tx(7, 'rebalance', 1, 100)
  await tx(8, 'tick', 0)
  await tx(8, 'emissions', 2 * u)
  await tx(0, 'cashOut', u)
  await reject(8, 'warmup', 2, 1, 3)
  const custom = await tx(8, 'warmup', 2, 4, 8)
  assert.deepEqual(custom.tiers, [2, 4, 8])
  await tx(8, 'warmup', 5, 15, 45)

  // Recover a deliberately insolvent leveraged route at the exact collateral bound.
  // The independent mark moves on the lab feed, without a swap or receipt sale.
  await tx(8, 'price', 100 * u)
  await tx(0, 'leverage', 1, 100 * u, 50 * u, 1)
  const opened = await tx(0, 'leverage', 1, 20 * u, 10 * u, 1)
  const initial = opened.accounts[0].positions[1]
  assert.equal(initial.advance, 60 * u)
  const reduced = await tx(0, 'close', 1, Math.floor(initial.leverage / 4), 1)
  const partial = reduced.accounts[0].positions[1]
  assert.ok(partial.advance > 0 && partial.advance < initial.advance)
  await tx(8, 'advance', 365 * 86400)
  const distressed = await tx(8, 'price', 1000)
  const remaining = distressed.accounts[0].positions[1]
  const pool = distressed.vaults[1]
  assert.ok(pool.reserves > 0 && remaining.advance > partial.advance)
  const ratio = (a, b, d) => Number((BigInt(a) * BigInt(b)) / BigInt(d))
  const inventory = pool.wrapped + ratio(pool.gns, distressed.price, u)
  const mark = ratio(inventory, remaining.leverage, pool.shares)
  const eligible = ratio(ratio(mark, 10000 - distressed.costBps, 10000), 95, 100)
  const recovery = ratio(eligible, 100, 105)
  assert.ok(recovery > 0 && recovery + pool.reserves < remaining.advance, 'scenario must exhaust reserves')
  await reject(6, 'liquidate', 1, 0, recovery + 1, 1)
  const retired = await tx(6, 'liquidate', 1, 0, recovery, 1)
  const shortfall = remaining.advance - recovery
  assert.equal(retired.vaults[1].badDebt, pool.badDebt + shortfall)
  assert.equal(retired.vaults[1].loss, pool.loss + Math.max(0, shortfall - pool.reserves))
  assert.equal(retired.accounts[0].positions[1].advance, 0)
  assert.equal(retired.accounts[0].positions[1].leverage, 0)
  assert.equal(
    retired.accounts[6].positions[1].free - distressed.accounts[6].positions[1].free,
    remaining.leverage,
  )
  await reject(6, 'liquidate', 1, 0, 1, 1)
  await tx(8, 'price', u)
}
export async function financial(mode = 'all') {
  assert.equal((await rpcJSON('/status')).node_info.network, 'atlas-test')
  mkdirSync('evidence/receipts', { recursive: true })
  const browser = await chromium.launch()
  const ctx = await context(browser)
  try {
    if (mode === 'all' || mode === 'journey') await journey(ctx)
    if (mode === 'all' || mode === 'structured') await structured(ctx)
    if (mode === 'all' || mode === 'additional') {
      await conflicts(browser)
      await security()
      await additional()
      const s = await state()
      const result = execFileSync(process.execPath, ['server/control.mjs', 'rebuild', '--test'], {
        encoding: 'utf8',
      })
      assert.equal(JSON.parse(result).revision, s.revision)
      const reloaded = await context(browser)
      await reloaded.go('/app/activity')
      assert.ok((await reloaded.page.locator('main').innerText()).length > 0)
      const api = await (await fetch(base + '/api/state')).json()
      assert.equal(api.history.length, s.revision)
      assert.equal(api.history[0].hash, txs.at(-1).hash)
    }
    assert.deepEqual(ctx.errors, [])
    return {
      verified: txs.length,
      browser: txs.filter((r) => r.driver === 'chromium').length,
      rejected: negative.length,
    }
  } catch (e) {
    console.error('At', ctx.page.url(), (await ctx.page.locator('body').innerText()).slice(-600))
    await ctx.page.screenshot({ path: '.local/failure.png' }).catch(() => {})
    throw e
  } finally {
    await browser.close()
  }
}
if (process.argv[1]?.endsWith('financial.mjs')) console.log(await financial(process.argv[2]))

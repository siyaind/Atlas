// Exercise the browser-only adapter. The signed chain has its own suite in
// financial.mjs. These checks do not use an RPC or simulated HTTP responses.
import assert from 'node:assert/strict'
import { chromium, firefox } from '@playwright/test'
import { journey } from './journey.mjs'
import { structured } from './structured.mjs'

const base = process.argv[2] || 'http://127.0.0.1:18790'
const routes = [
  '',
  '/app',
  '/app/vaults',
  '/app/vaults/wide',
  '/app/vaults/active',
  '/app/shares',
  '/app/borrow',
  '/app/structured',
  '/app/leverage',
  '/app/treasury',
  '/app/activity',
  '/app/docs',
  '/app/lab',
]
const engine = process.argv[3] || 'chromium'
const browser = await { chromium, firefox }[engine].launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
const errors = []
page.setDefaultTimeout(20000)
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (r) => {
  const url = new URL(r.url())
  if (url.protocol !== 'blob:' && (url.origin !== base || url.pathname.startsWith('/api/')))
    errors.push('Unexpected request ' + url.pathname)
})
page.on('response', (r) => {
  if (r.status() >= 400) errors.push('HTTP ' + r.status() + ' ' + r.url())
})
const ready = () => page.locator('[data-testid=actor]:enabled').waitFor()
const go = async (path) => {
  const res = await page.goto(base + path)
  // Firefox exposes a revalidated cached document as HTTP 304.
  assert.ok([200, 304].includes(res.status()), 'Unexpected HTTP ' + res.status() + ' for ' + path)
  await ready()
}
const actor = async (i) => {
  await page.getByTestId('actor').selectOption(String(i))
}
const run = (path, body) =>
  page.evaluate(
    async ([path, body]) => {
      const script = performance
        .getEntriesByType('resource')
        .find((e) => e.name.includes('/assets/transport-'))
      if (!script) throw Error('Browser transport missing')
      return (await import(script.name)).simulate(path, body)
    },
    [path, body],
  )
const state = () => run('state')
let reviews = 0,
  applied = 0,
  refusals = 0
async function tx(actor, op, ...args) {
  const preview = await run('review', { actor, op, args })
  const result = await run('sign', { token: preview.token, confirmed: true })
  assert.equal(result.status, 'simulated')
  assert.equal(result.revision, preview.revision + 1)
  applied++
  return state()
}
async function reject(actor, op, ...args) {
  const before = await state()
  await assert.rejects(
    run('review', { actor, op, args }),
    (e) => !/transport missing|error loading|cannot read|unavailable.*demo/i.test(e.message),
  )
  assert.deepEqual(await state(), before)
  refusals++
}
async function write(op, fields = {}) {
  const before = await state()
  for (const [name, val] of Object.entries(fields)) {
    const el = page.getByTestId(op + '-' + name)
    if (await el.evaluate((e) => e.tagName === 'SELECT')) await el.selectOption(val)
    else await el.fill(val)
  }
  await page.getByTestId('review-' + op).click()
  assert.match(await page.getByTestId('confirm').innerText(), /Confirm simulation/i)
  await page.getByTestId('confirm').click()
  assert.match(await page.getByTestId('receipt').innerText(), /Simulated/i)
  const next = await state()
  assert.equal(next.revision, before.revision + 1)
  assert.equal(next.history[0].op, op)
  assert.equal(next.history[0].status, 'simulated')
  assert.equal(await page.getByTestId('receipt-hash').innerText(), next.history[0].hash)
  await page.getByTestId('done').click()
  await page.reload()
  await ready()
  assert.deepEqual(await state(), next)
  reviews++
  return next
}
try {
  await page.goto(base)
  await page
    .getByRole('link', { name: /Launch demo/i })
    .first()
    .click()
  await ready()
  assert.equal((await state()).chainId, 'atlas-demo')
  assert.equal((await state()).revision, 15)
  const ctx = { state, tx, actor, unit: 1_000_000, page, go, write, reject, base }
  if (!process.argv.includes('--smoke')) {
    await journey(ctx)
    console.log('Vaults, share trading, borrowing and leverage passed')
    await structured(ctx)
    console.log('Structured markets, treasury and CSV passed')
  } else {
    await go('/app/vaults/wide')
    await write('approveTokens', { amount: '50' })
    await write('deposit', { gns: '50', wrapped: '50', minShares: '100' })
    assert.equal((await state()).accounts[0].positions[0].free, 100000000)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  for (const route of routes) {
    if (route) await go(route)
    else {
      await page.goto(base)
      await page
        .getByRole('link', { name: /Launch demo/i })
        .first()
        .waitFor()
    }
    assert.ok(
      await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth + 1),
      route,
    )
    assert.deepEqual(await page.locator('a[href*="127.0.0.1"],a[href*="localhost"]').allTextContents(), [])
  }
  await page.getByTestId('restart-demo').click()
  await page.getByTestId('confirm-restart').click()
  await page.waitForFunction(() => sessionStorage.getItem('atlas-demo-log') === null)
  await ready()
  assert.equal((await state()).revision, 15)
  assert.deepEqual(errors, [])
  console.log(
    JSON.stringify({
      base,
      engine,
      version: browser.version(),
      reviews,
      applied,
      refusals,
      phoneRoutes: routes.length,
      reset: true,
      errors,
    }),
  )
} catch (e) {
  console.error(
    page.url(),
    (
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(-1000),
    errors,
  )
  throw e
} finally {
  await browser.close()
}

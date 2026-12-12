/* global document */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import AxeBuilder from '@axe-core/playwright'
import { chromium, firefox } from '@playwright/test'

const routes = [
  '/',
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
const payoutExamples = JSON.parse(await readFile(new URL('../fixtures/priority.json', import.meta.url), 'utf8'))
const desktop = [1440, 1280]
const mobile = [390, 360, 768]
const viewport = (width) => ({ width, height: width === 768 ? 1024 : width < 768 ? 844 : 920 })
const filename = (route) =>
  route === '/' ? 'landing' : route === '/app' ? 'portfolio' : route.slice(5).replace('/', '-')

function local(url) {
  const location = new URL(url)
  assert.equal(location.protocol, 'http:', 'Only the local HTTP sandbox is allowed')
  assert.equal(location.hostname, '127.0.0.1', 'Only IPv4 loopback is allowed')
  assert.ok(!location.username && !location.password, 'Credentials in a URL are forbidden')
  return location
}

async function loaded(page, route) {
  if (route === '/') {
    await page.locator('.lp-observed').filter({ hasText: 'Local Atlas chain' }).waitFor()
  } else {
    await page.locator('.a-status:not(.a-offline)').waitFor()
    await page.locator('.a-stack h1').waitFor()
    assert.equal(await page.getByTestId('actor').isEnabled(), true)
  }
  assert.equal(await page.locator('h1').count(), 1, route + ' needs a unique heading')
  await page.evaluate(async () => {
    await document.fonts.ready
  })
}

async function inspectedLayout(page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth
    const faults = []
    if (document.documentElement.scrollWidth > width + 1) faults.push('Document overflows horizontally')
    // Tables have their own keyboard-accessible scrolling regions.
    for (const node of document.querySelectorAll(
      'h1,h2,button,a,input,select,textarea,.a-stat,.lp-key,.a-panel',
    )) {
      if (node.closest('.a-scroll, .a-skip, .lp-skip')) continue
      const bounds = node.getBoundingClientRect()
      if (!bounds.width || !bounds.height) continue
      if (bounds.left < -1 || bounds.right > width + 1) {
        faults.push(
          node.tagName +
            '.' +
            node.className +
            ' outside viewport (' +
            Math.round(bounds.left) +
            '–' +
            Math.round(bounds.right) +
            ')',
        )
      }
    }
    return {
      width,
      faults,
      title: document.title,
      links: Array.from(document.querySelectorAll('a[href]'), (el) => el.href),
      ids: Array.from(document.querySelectorAll('[id]'), (el) => el.id),
    }
  })
}

async function checkLinks(context, base, ids, links) {
  const checked = []
  for (const href of links) {
    const target = local(href)
    if (target.origin === base && ids.has(target.pathname)) {
      if (target.hash)
        assert.ok(
          ids.get(target.pathname).has(decodeURIComponent(target.hash.slice(1))),
          'Missing anchor ' + href,
        )
    } else {
      assert.ok(
        target.pathname.startsWith('/r/') ||
          (target.origin === base && /\.(md|txt|json|pdf|csv)$/.test(target.pathname)),
        'Unknown destination ' + href,
      )
      const response = await context.request.get(href, { maxRedirects: 0, timeout: 30000 })
      assert.equal(response.status(), 200, 'Inaccessible destination ' + href)
      await response.dispose()
    }
    checked.push(href)
  }
  return checked
}

async function landingControls(page, touch) {
  if (touch) {
    const toggle = page.getByRole('button', { name: 'Open menu' })
    await toggle.tap()
    await page.waitForFunction(() => document.activeElement?.matches('#lp-links a'))
    await page.keyboard.press('Escape')
    await toggle.waitFor()
    assert.ok(await toggle.evaluate((el) => el === document.activeElement))
  } else {
    await page.keyboard.press('Tab')
    assert.ok(await page.locator('.lp-skip').evaluate((el) => el === document.activeElement))
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.activeElement?.id === 'lp-main')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const pause = page.getByRole('button', { name: 'Pause pool animation' })
    await pause.click()
    assert.equal(await page.locator('.lp-pool.is-moving').count(), 0)
    await page.getByRole('button', { name: 'Play pool animation' }).click()
    await page.locator('.lp-pool.is-moving').waitFor()
    await page.locator('.lp-waterfall').scrollIntoViewIfNeeded()
    await page.locator('.lp-pool.is-moving').waitFor({ state: 'detached' })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await pause.waitFor({ state: 'detached' })
  }
  const tick = page.getByRole('slider', { name: 'Illustrative tick' })
  await tick.press('End')
  assert.equal(await tick.inputValue(), '500')
  assert.match(await page.locator('.lp-key').innerText(), /Out of range/)
  await tick.press('Home')
  for (let i = 0; i < 3; i++) await tick.press('PageUp')
  // Range step size on PageUp is engine-dependent. Use arrow keys near the boundary.
  const steps = (-200 - Number(await tick.inputValue())) / 10
  for (let i = 0; i < Math.abs(steps); i++) await tick.press(steps > 0 ? 'ArrowRight' : 'ArrowLeft')
  assert.equal(await tick.inputValue(), '-200')
  assert.match(await page.locator('.lp-key').innerText(), /In range/)
  await tick.press('ArrowLeft')
  assert.match(await page.locator('.lp-key').innerText(), /Out of range/)
  const act = async (control) => (touch ? control.tap() : control.click())
  for (const name of ['Receive shares', 'Borrow GNOT', 'Deposit a pair']) {
    const control = page.getByRole('button', { name: new RegExp(name) })
    await act(control)
    assert.equal(await control.getAttribute('aria-expanded'), 'true')
  }
  await act(page.locator('.atlas-payout summary'))
  for (const example of payoutExamples) {
    await act(page.getByRole('button', { name: 'Plot ' + example.recovery + ' GNOT recovery' }))
    const payouts = await page.locator('.ap-legend strong').allInnerTexts()
    assert.deepEqual(
      payouts.map((value) => Number.parseInt(value)),
      [example.senior, example.junior],
    )
  }
  await page.getByRole('slider', { name: 'Net recovery' }).press('Home')
  assert.deepEqual(
    (await page.locator('.ap-legend strong').allInnerTexts()).map((x) => Number.parseInt(x)),
    [0, 0],
  )
  await act(page.getByRole('link', { name: 'Launch local app' }))
  await page.waitForURL('**/app')
  await loaded(page, '/app')
}

async function workspaceControls(page, touch, inspect) {
  const drawer = page.getByRole('dialog')
  if (touch) {
    const more = page.getByRole('button', { name: 'More', exact: true })
    await more.tap()
    await drawer.waitFor()
    await inspect('menu')
    await drawer.getByRole('link', { name: 'Vaults' }).tap()
  } else {
    await page.keyboard.press('Tab')
    assert.ok(await page.locator('.a-skip').evaluate((el) => el === document.activeElement))
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.activeElement?.id === 'workspace')
    await page.locator('.a-rail a[href="/app/vaults"]').press('Enter')
  }
  await page.waitForURL('**/app/vaults')
  await loaded(page, '/app/vaults')
  const history = page.getByRole('button', { name: 'Open transaction history' })
  await history.focus()
  await page.keyboard.press('Enter')
  await drawer.waitFor()
  await page.waitForFunction(() => Boolean(document.activeElement?.closest('dialog')))
  await inspect('history')
  await page.keyboard.press('Escape')
  await drawer.waitFor({ state: 'detached' })
  assert.ok(await history.evaluate((el) => el === document.activeElement), 'Return focus to history button')
  async function signer(index) {
    const observed = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/state')
    await page.getByTestId('actor').selectOption(index)
    const response = await observed
    assert.ok(response.ok())
    await response.finished()
  }
  await signer('1')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await loaded(page, '/app/vaults')
  assert.equal(await page.getByTestId('actor').inputValue(), '1', 'Local signer selection survives reload')
  await signer('0')
}

async function fallbacks(browser, base, folder) {
  // No fixture responses. Refuse a single read, then reconnect to the original node.
  const context = await browser.newContext({ viewport: viewport(360), reducedMotion: 'reduce' })
  try {
    const page = await context.newPage()
    await page.route(base + '/api/state', (route) => route.abort('failed'), { times: 1 })
    await page.goto(base + '/app')
    const reconnect = page.getByRole('button', { name: 'Reconnect' })
    await reconnect.waitFor()
    assert.equal(await page.locator('.a-stack').count(), 0)
    assert.ok(await page.getByTestId('actor').isDisabled())
    await reconnect.click()
    await loaded(page, '/app')
    assert.equal(await reconnect.count(), 0)
  } finally {
    await context.close()
  }
  const staticView = await browser.newContext({ viewport: viewport(360), javaScriptEnabled: false })
  try {
    const page = await staticView.newPage()
    await page.goto(base)
    const art = page.getByRole('img', { name: 'Atlas liquidity pool cutaway' })
    await art.waitFor()
    assert.ok(await art.evaluate((el) => el.complete && el.naturalWidth > 0))
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360)
    await page.screenshot({ path: join(folder, 'static-360.png') })
  } finally {
    await staticView.close()
  }
}

/** Read-only UI checks. This suite never sends signing, scenario or review requests. */
export async function visual({ browser, base, engine }) {
  assert.equal(local(base).origin, base)
  assert.ok(['chromium', 'firefox'].includes(engine))
  const folder = resolve('evidence/ui', engine)
  await mkdir(folder, { recursive: true })
  const report = {
    engine,
    version: browser.version(),
    base,
    startedAt: new Date().toISOString(),
    layouts: [],
    screenshots: [],
    scans: [],
    issues: [],
    links: [],
    controls: [],
    fontsUnavailable: 0,
  }
  const links = new Set()
  const ids = new Map()
  const problem = (text) => report.issues.push(text)
  async function session(widths, noFonts = false) {
    const touch = widths[0] < 800
    const context = await browser.newContext({
      viewport: viewport(widths[0]),
      reducedMotion: 'reduce',
      hasTouch: touch,
      ...(engine === 'chromium' ? { isMobile: touch } : {}),
      serviceWorkers: 'block',
    })
    const page = await context.newPage()
    page.setDefaultTimeout(30000)
    const blockedFonts = new Set()
    const note = (text) =>
      problem(new URL(page.url()).pathname + ' ' + page.viewportSize().width + 'px ' + text)
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== base || request.method() !== 'GET') {
        note('Blocked non-local or non-GET request to ' + url.origin + url.pathname)
        return route.abort()
      }
      if (noFonts && request.resourceType() === 'font') {
        blockedFonts.add(request.url())
        return route.abort('blockedbyclient')
      }
      return route.continue()
    })
    page.on('pageerror', (e) => note('Page error ' + e.message))
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return
      if (
        noFonts &&
        (blockedFonts.has(msg.location().url) ||
          /downloadable font|font-face|ERR_BLOCKED_BY_CLIENT/i.test(msg.text()))
      )
        return
      note('Console error ' + msg.text().slice(0, 260))
    })
    page.on('requestfailed', (req) => {
      if (!blockedFonts.has(req.url())) note('Request failure ' + req.url() + ' ' + req.failure()?.errorText)
    })
    page.on('response', (response) => {
      if (response.status() >= 400) note('HTTP ' + response.status() + ' ' + response.url())
    })
    async function scan(label) {
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
      report.scans.push({
        label,
        width: page.viewportSize().width,
        axe: results.testEngine.version,
        passedRules: results.passes.length,
        violations: results.violations.length,
        manualReview: results.incomplete.map((item) => item.id),
        manualTargets: results.incomplete.flatMap((item) =>
          item.nodes.map((node) => ({ rule: item.id, target: node.target.join(' ') })),
        ),
      })
      for (const rule of results.violations) {
        for (const node of rule.nodes)
          note(label + ' ' + rule.id + ' ' + node.target.join(' ') + ' ' + node.failureSummary)
      }
    }
    async function capture(label) {
      const file = label + '-' + page.viewportSize().width + '.png'
      // A full-page composite would put the fixed mobile navigation or an open
      // modal over the middle of a page, concealing unrelated controls.
      const fullPage = label === 'landing' || (!touch && label !== 'history')
      await page.screenshot({ path: join(folder, file), fullPage, animations: 'disabled' })
      report.screenshots.push(file)
      if (label === 'landing' && widths[0] === page.viewportSize().width) {
        const first = 'hero-' + widths[0] + '.png'
        await page.screenshot({ path: join(folder, first), animations: 'disabled' })
        report.screenshots.push(first)
      }
    }
    try {
      for (const route of noFonts ? ['/', '/app'] : routes) {
        await page.setViewportSize(viewport(widths[0]))
        const response = await page.goto(base + route, { waitUntil: 'domcontentloaded' })
        assert.equal(response.status(), 200, route)
        assert.equal(page.url(), base + route, 'Unexpected navigation')
        await loaded(page, route)
        for (const width of widths) {
          await page.setViewportSize(viewport(width))
          const layout = await inspectedLayout(page)
          assert.equal(layout.width, width)
          report.layouts.push({ route, width, title: layout.title, noFonts })
          for (const issue of layout.faults) note(issue)
          for (const link of layout.links) links.add(link)
          ids.set(route, new Set([...(ids.get(route) ?? []), ...layout.ids]))
          if (
            !noFonts &&
            (route === '/' || route === '/app' || (width === widths[0] && engine === 'chromium'))
          ) {
            await capture(filename(route))
          }
          if (!noFonts && width === widths[0]) await scan(route)
        }
        if (!noFonts && route === '/') {
          await page.setViewportSize(viewport(widths[0]))
          await landingControls(page, touch)
          await workspaceControls(page, touch, async (name) => {
            await capture(name)
            await scan(name)
          })
          report.controls.push(
            touch ? 'touch, menu, payout, drawer, reload' : 'keyboard, motion, payout, drawer, reload',
          )
        }
      }
      if (noFonts) {
        assert.ok(blockedFonts.size > 0, 'Expected local fonts to be deliberately unavailable')
        report.fontsUnavailable = blockedFonts.size
      } else if (touch) {
        report.links = await checkLinks(context, base, ids, links)
      }
    } finally {
      await context.close()
    }
  }
  try {
    await session(desktop)
    await session(mobile)
    await session([360], true)
    await fallbacks(browser, base, folder)
    report.screenshots.push('static-360.png')
    report.controls.push('Offline RPC recovery and static SVG without JavaScript')
  } catch (error) {
    problem(String(error))
  } finally {
    report.endedAt = new Date().toISOString()
    await writeFile(resolve(folder, '..', engine + '.json'), JSON.stringify(report, null, 2) + '\n')
  }
  assert.equal(report.issues.length, 0, report.issues.join('\n'))
  return report
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const base = process.argv[2] || 'http://127.0.0.1:18475'
  const engines = { chromium, firefox }
  for (const engine of process.argv[3] ? [process.argv[3]] : Object.keys(engines)) {
    const browser = await engines[engine].launch()
    try {
      const result = await visual({ browser, base, engine })
      console.log(
        engine,
        result.layouts.length,
        'layouts,',
        result.scans.length,
        'axe scans,',
        result.links.length,
        'links',
      )
    } finally {
      await browser.close()
    }
  }
}

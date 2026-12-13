/* global window, document, innerWidth */
// Replays receipts captured on a private gnodev by integration.mjs --export-replay.
// Intercepts all external requests. No browser extension, real signer or public writes.
import { chromium, firefox } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { CHAIN, RPC, REALM } from '../app/config.ts'

const local = 'http://127.0.0.1:18791'
const { steps, addresses } = JSON.parse(fs.readFileSync('.local/onyx/replay.json', 'utf8'))
const dir = 'evidence/onyx/replay'
fs.mkdirSync(dir, { recursive: true })
for (const engine of [chromium, firefox]) {
  const browser = await engine.launch({ headless: true })
  try {
    const desktop = engine === chromium
    const context = await browser.newContext({
      viewport: desktop ? { width: 1365, height: 970 } : { width: 390, height: 844 },
    })
    const page = await context.newPage()
    page.setDefaultTimeout(7000)
    let state = steps[0].before,
      account = 0,
      signed = 0,
      simulatedStale = false
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin === local) return route.continue()
      if (url.origin !== RPC) return route.abort()
      let result
      if (url.pathname === '/status')
        result = {
          node_info: { network: CHAIN },
          sync_info: {
            catching_up: false,
            latest_block_height: String(20 + signed),
            latest_block_time: new Date().toISOString(),
          },
        }
      else if (url.pathname === '/tx') {
        const step = steps[signed - 1]
        assert.equal(url.searchParams.get('hash'), '0x' + step.hash)
        result = step.receipt
      } else {
        assert.equal(url.pathname, '/abci_query')
        const path = JSON.parse(url.searchParams.get('path'))
        const query = Buffer.from((url.searchParams.get('data') || '').slice(2), 'hex').toString()
        let data
        if (path === 'vm/qrender') {
          assert.ok(query.startsWith(REALM + ':state'))
          const addr = query.split(':state/')[1]
          data = addr ? state[addresses.indexOf(addr) === 0 ? 'a' : 'b'] : state.pool
          if (simulatedStale) data = { ...data, revision: String(Number(data.revision) + 1) }
        } else {
          const addr = path.split('/').at(-1)
          assert.ok(addresses.includes(addr))
          data = { BaseAccount: { address: addr, coins: state.balances[addresses.indexOf(addr)] + 'ugnot' } }
        }
        result = {
          response: {
            ResponseBase: { Error: null, Data: Buffer.from(JSON.stringify(data)).toString('base64') },
          },
        }
      }
      await route.fulfill({ json: { result }, headers: { 'access-control-allow-origin': '*' } })
    })
    await page.exposeFunction('atlasAccount', () => addresses[account])
    await page.exposeFunction('replaySigned', (req) => {
      const step = steps[signed]
      assert.equal(account, step.signer)
      const payment = ['stake', 'lend', 'repay'].includes(step.op) ? step.amount + 'ugnot' : ''
      assert.deepEqual(req, {
        networkInfo: { chainId: CHAIN, rpcUrl: RPC },
        messages: [
          {
            type: '/vm.m_call',
            value: {
              caller: addresses[account],
              send: payment,
              pkg_path: REALM,
              func: 'Execute',
              args: [step.op, String(step.amount), state.pool.revision],
            },
          },
        ],
      })
      signed++
      state = step.after
      return step.hash
    })
    await page.addInitScript(() => {
      const ok = (data) => ({ status: 'success', code: 0, data })
      window.adena = {
        AddEstablish: async () => ok({}),
        GetNetwork: async () => ok({ chainId: 'onyx-1' }),
        GetAccount: async () => ok({ address: await window.atlasAccount(), chainId: 'onyx-1' }),
        On: () => true,
        DoContract: async (input) => ok({ hash: await window.replaySigned(input) }),
      }
    })
    await page.goto(local)
    const by = (id) => page.getByTestId(id)
    const click = async (id) => by(id).click()
    await click('connect')
    await by('wallet-balance').waitFor()
    for (const step of steps) {
      if (account !== step.signer) {
        await click('disconnect')
        account = step.signer
        await click('connect')
        await by('wallet-balance').waitFor()
      }
      await click('op-' + step.op)
      await by('amount').fill(String(step.amount / 1e6))
      await click('review')
      if (step.op === 'lend') {
        simulatedStale = true
        await click('confirm')
        await page.getByText(/market changed/i).waitFor()
        assert.equal(signed, 0)
        simulatedStale = false
        await click('done')
        await click('refresh')
        await click('review')
      }
      if (step.op === 'borrow') {
        const txt = await page.locator('dialog').innerText()
        assert.match(txt, /1\.485 GNOT/)
        assert.match(txt, /0\.015 GNOT/)
        await page.screenshot({ path: dir + '/' + engine.name() + '-borrow-review.png' })
        if (desktop) {
          const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
          assert.deepEqual(
            axe.violations.map((x) => [x.id, x.nodes[0].target]),
            [],
          )
        }
      }
      await click('confirm')
      await page.getByRole('heading', { name: 'Transaction confirmed' }).waitFor()
      assert.ok((await page.locator('dialog').innerText()).includes(step.hash))
      await click('done')
      await page.waitForFunction(() => !document.querySelector('[data-testid="refresh"]').disabled)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      if (step.op === 'borrow')
        await page.screenshot({ path: dir + '/' + engine.name() + '-borrowed.png', fullPage: true })
      console.log(engine.name(), step.op, step.receipt.height, 'verified')
    }
    assert.equal(signed, 6)
    assert.deepEqual(errors, [])
    assert.match(await by('cash').innerText(), /^0\s+GNOT/)
  } finally {
    await browser.close()
  }
}

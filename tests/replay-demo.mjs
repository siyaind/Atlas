// Compare the browser engine with the local receipts after running npm run verify.
// Only operation names and integer inputs enter the local in-memory engine.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const { txs, negative } = JSON.parse(readFileSync('evidence/transactions.json', 'utf8'))
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:18790/app')
  await page.locator('[data-testid=actor]:enabled').waitFor()
  const run = (path, body) =>
    page.evaluate(
      async ([path, body]) => {
        const url = performance
          .getEntriesByType('resource')
          .find((e) => e.name.includes('/assets/transport-')).name
        return (await import(url)).simulate(path, body)
      },
      [path, body],
    )
  assert.equal((await run('state')).revision, 15)
  let n = 0
  for (const tx of txs) {
    for (const { actor, op, args } of negative.filter((x) => x.revision === tx.revision - 1)) {
      await assert.rejects(
        run('review', { actor, op, args }),
        (e) => !/engine unavailable|undefined|failed to fetch/i.test(e.message),
      )
      assert.equal((await run('state')).revision, tx.revision - 1)
      n++
    }
    const fields = tx.result.match(/^\("(.+)" string\)$/)[1].split('|')
    const args = fields.slice(3, 7).map(Number)
    const p = await run('review', { actor: tx.actor, op: tx.op, args })
    const r = await run('sign', { token: p.token, confirmed: true })
    assert.equal(r.status, 'simulated')
    assert.equal(r.revision, tx.revision)
    assert.equal(r.time, Number(fields[7]))
    assert.equal(r.delta.trim(), fields[8].trim(), tx.op + ' at revision ' + tx.revision)
  }
  assert.equal(n, negative.length)
  console.log(
    txs.length,
    'matching Gno receipt deltas and times,',
    n,
    'rejected cases reproduced in WebAssembly',
  )
} finally {
  await browser.close()
}

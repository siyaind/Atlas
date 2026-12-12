import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

// Test the same browser module without booting a development server. No network
// response or transaction is substituted here.
const output = await build({
  configFile: false,
  logLevel: 'silent',
  build: {
    write: false,
    minify: false,
    lib: { entry: fileURLToPath(new URL('../src/app/units.ts', import.meta.url)), formats: ['es'] },
  },
})
const code = (Array.isArray(output) ? output[0] : output).output.find((file) => file.type === 'chunk').code
const { parse, raw, fmt, mul, fresh, eligible, inRange, quoteSwap, deploy, unwind, stamp, seizedShares } =
  await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))

const u = 1_000_000
test('one ceiling on incentive and shares, including fractional ugnot and insolvent bounds', () => {
  assert.equal(seizedShares(10_000_001, 1_052_631_579, 600_000_000), 18_421_055)
  assert.equal(seizedShares(200_000_000, 1_052_631_579, 600_000_000), 368_421_053)
  assert.equal(seizedShares(1, 13, 0), 13)
  assert.equal(seizedShares(10, 99, 11), 99)
})
test('immediate zero-fee inverse displays the restored base unit', () => {
  const quote = quoteSwap(
    {
      feeBps: 0,
      poolGns: 999_925_005_625,
      poolWrapped: 1_000_075_000_000,
      reverseIn: 75_000_000,
      reverseOut: 74_994_375,
    },
    1,
    74_994_375,
  )
  assert.equal(quote.out, 75_000_000)
})
const pool = { lower: -240, upper: 240, gns: 500 * u, wrapped: 500 * u, shares: 1000 * u }
const market = {
  price: u,
  tick: 0,
  poolGns: 1_000_000 * u,
  poolWrapped: 1_000_000 * u,
  feeBps: 30,
  costBps: 10,
  vaults: [{ ...pool, lower: -1200, upper: 1200 }, pool],
}

test('decimal boundary rejects malformed and unrepresentable values', () => {
  assert.equal(parse('0.000001'), 1)
  assert.equal(parse('.25'), 250000)
  assert.equal(parse('-1200', 'signed'), -1200)
  for (const x of ['', '-1', '+1', '3.0000001', '1e3', 'Infinity', '23,001', '9007199254.740992']) {
    assert.ok(Number.isNaN(parse(x)), x)
  }
  assert.equal(fmt(NaN), 'Unavailable')
  assert.equal(stamp(9007199254740000), 'No observation')
})
test('integer formatting round-trips 2,048 deterministic local quantities', () => {
  let state = 213419
  for (let i = 0; i < 2048; i++) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    const amount = state * 199943 + i
    assert.equal(parse(raw(amount)), amount)
    assert.equal(fmt(amount).replaceAll(',', ''), raw(amount))
  }
})
test('large base-unit ratios and floor/ceil directions stay exact', () => {
  assert.equal(mul(9_000_000_000_000, 8_000_000_000_000, 900_000_000_000), 80_000_000_000_000)
  assert.ok(Number.isNaN(mul(9007199254740991, 2, 1)))
  assert.equal(mul(4, 5, 3), 6)
  assert.equal(mul(4, 5, 3, true), 7)
  assert.ok(Number.isNaN(mul(4, 5, 0)))
})
test('feed validity and LP boundaries match the inclusive lower, exclusive upper interval', () => {
  const times = { price: u, observed: 10000, now: 13600 }
  assert.equal(fresh(times), true)
  for (const change of [{ price: 0 }, { observed: 0 }, { now: 13601 }, { now: 9999 }])
    assert.equal(fresh({ ...times, ...change }), false)
  assert.equal(inRange(-240, pool), true)
  assert.equal(inRange(240, pool), false)
})
test('credit quotes use inventory once, after exit charge then haircut', () => {
  assert.equal(eligible(market, 0, 100 * u), 94_905_000)
  const s = { ...market, price: u / 2 }
  assert.equal(eligible(s, 1, 100 * u), 71_178_750)
})
test('deployment quotes include incumbent fee allocation before issuance', () => {
  const x = 100_000_000n
  const expected = (1_000_000_000_000n * 99_700_000n) / 1_000_099_700_000n
  assert.equal(quoteSwap(market, 0, Number(x)).out, Number(expected))
  // The narrow incumbent gets two of the three in-range fee parts.
  const active = deploy(market, 1, 200 * u)
  assert.equal(active.fee, 300000)
  assert.equal(active.minted, Number(((x + expected) * 1_000_000_000n) / 1_000_200_000n))
  assert.equal(active.newWrapped, 600_200_000)
  const excluded = deploy({ ...market, tick: 240 }, 1, 200 * u)
  assert.equal(excluded.minted, Number(x + expected))
})
test('unwind quotes deduct the ceiling of execution costs from pro-rata assets', () => {
  const exit = unwind(market, 0, 200 * u)
  const gross = 100_000_000n + (1_000_000_000_000n * 99_700_000n) / 1_000_099_700_000n
  assert.equal(exit.cost, Number((gross + 999n) / 1000n))
  assert.equal(exit.cash, Number(gross) - exit.cost)
})

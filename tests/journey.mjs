import assert from 'node:assert/strict'

const div = (amount, numerator, denominator) =>
  Number((BigInt(amount) * BigInt(numerator)) / BigInt(denominator))
const asInput = (n) => {
  const base = BigInt(n)
  return String(base / 1000000n) + '.' + String(base % 1000000n).padStart(6, '0')
}
const positions = (s, who, v = 0) => s.accounts[who].positions[v]
const wallet = (account) => [account.cash, account.gns, account.wrapped]
const ownership = (p) => [p.free, p.locked, p.posted, p.queued, p.leverage]
const credit = (v) => [v.cash, v.loans, v.reserves, v.badDebt, v.loss]
const vault = (s, id) => {
  const v = s.vaults[id]
  return [v.gns, v.wrapped, v.shares, v.pendingGns, v.pendingWrapped]
}

// This independent calculation deliberately does not import the UI's quote functions.
function xyQuote(input, reserveIn, reserveOut, feeBps) {
  const net = div(input, 10000 - feeBps, 10000)
  return div(reserveOut, net, reserveIn + net)
}
function checkLedgers(s) {
  for (let id = 0; id < 2; id++) {
    const v = s.vaults[id]
    const claims = s.accounts.map((a) => a.positions[id])
    const sum = (fn) => claims.reduce((n, p) => n + fn(p), 0)
    const liveExits = s.exits.filter((e) => e.vault === id && e.stage !== 'claimed')
    assert.equal(
      sum((p) => p.free + p.locked + p.posted + p.leverage),
      v.shares,
    )
    assert.equal(
      sum((p) => p.posted),
      s.offers.filter((o) => o.vault === id).reduce((n, o) => n + o.remaining, 0),
    )
    assert.equal(
      sum((p) => p.queued),
      liveExits.reduce((n, e) => n + e.shares, 0),
    )
    assert.equal(
      v.pendingGns,
      liveExits.reduce((n, e) => n + e.gns, 0),
    )
    assert.equal(
      v.pendingWrapped,
      liveExits.reduce((n, e) => n + e.wrapped, 0),
    )
    assert.equal(
      sum((p) => p.debt + p.advance),
      v.loans,
    )
    assert.equal(sum((p) => p.supply) + v.reserves, v.loans + v.cash)
  }
}

export async function journey({ page, go, actor, write, tx, state, reject, unit: u }) {
  const initial = await state()
  const tab = (name) => page.getByRole('button', { name, exact: true }).click()
  const wide = '/app/vaults/wide'
  const viewport = page.viewportSize()
  assert.equal(u, 1_000_000)
  assert.equal(initial.feeBps, 30)
  assert.equal(initial.price, u)
  assert.equal(initial.tick, 0)
  assert.deepEqual(vault(initial, 0), [500 * u, 500 * u, 1000 * u, 0, 0])
  assert.deepEqual(vault(initial, 1), [500 * u, 500 * u, 1000 * u, 0, 0])
  checkLedgers(initial)

  await go(wide)
  await actor(0)
  await page.getByTestId('review-approveTokens').click()
  await page.getByTestId('confirm').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal((await state()).revision, initial.revision, 'cancelling a review must not sign')
  await reject(0, 'deposit', 0, 50 * u, 50 * u, 1)
  let s = await write('approveTokens', { amount: '50' })
  assert.equal(s.accounts[0].approved, 50 * u)
  await reject(0, 'deposit', 0, 50 * u, 50 * u, 101 * u)
  await reject(0, 'deposit', 0, 0, 50 * u, 1)
  s = await write('deposit', { gns: '50', wrapped: '50', minShares: '100' })
  assert.equal(s.accounts[0].approved, 0)
  assert.deepEqual(ownership(positions(s, 0)), [100 * u, 0, 0, 0, 0])
  assert.deepEqual(vault(s, 0), [550 * u, 550 * u, 1100 * u, 0, 0])
  assert.deepEqual(wallet(s.accounts[0]), [
    initial.accounts[0].cash,
    initial.accounts[0].gns - 50 * u,
    initial.accounts[0].wrapped - 50 * u,
  ])
  const lp = s.vaults[0].id
  s = await tx(0, 'approve', 0, 2, 100 * u)
  assert.equal(positions(s, 0).allowances[2], 100 * u)
  await go('/app/shares')
  s = await write('offer', { shares: '40', price: '1', expiry: '7' })
  const order = s.offers.find((o) => o.stage === 'open' && o.seller === 0)
  assert.equal(order.remaining, 40 * u)
  await go('/app/borrow')
  s = await write('lock', { shares: '30' })
  assert.deepEqual(ownership(positions(s, 0)), [30 * u, 30 * u, 40 * u, 0, 0])
  checkLedgers(s)
  await reject(2, 'transferFrom', 0, 0, 2, 31 * u)
  await reject(2, 'fill', order.id, 41 * u, 41 * u)
  await reject(2, 'fill', order.id, 15 * u, 15 * u - 1)
  await reject(0, 'fill', order.id, 15 * u, 15 * u)
  await reject(2, 'cancel', order.id)
  s = await tx(0, 'approve', 0, 2, 0)
  assert.equal(positions(s, 0).allowances[2], 0)
  await go('/app/shares')
  await actor(2)
  await page.setViewportSize({ width: 390, height: 844 })
  s = await write('fill', { shares: '15', maxPayment: '15' })
  if (viewport) await page.setViewportSize(viewport)
  assert.equal(positions(s, 2).free, 15 * u)
  assert.equal(positions(s, 0).posted, 25 * u)
  assert.equal(s.accounts[2].cash, initial.accounts[2].cash - 15 * u)
  assert.equal(s.accounts[0].cash, initial.accounts[0].cash + 15 * u)
  assert.equal(s.vaults[0].id, lp)
  await actor(0)
  s = await write('cancel')
  assert.deepEqual(ownership(positions(s, 0)), [55 * u, 30 * u, 0, 0, 0])
  assert.equal(s.offers.find((o) => o.id === order.id).stage, 'cancelled')
  checkLedgers(s)
  await reject(0, 'withdraw', 0, 56 * u)
  await reject(0, 'borrow', 0, 12 * u)
  await reject(0, 'borrow', 1, 1)
  await go('/app/borrow')
  await tab('Borrow')
  s = await write('borrow', { cash: '10' })
  assert.equal(positions(s, 0).debt, 10 * u)
  assert.equal(s.vaults[0].cash, initial.vaults[0].cash - 10 * u)
  assert.equal(s.accounts[0].cash, initial.accounts[0].cash + 25 * u)
  await reject(0, 'unlock', 0, 30 * u)
  await reject(0, 'repay', 0, 10 * u + 1)
  await reject(6, 'liquidate', 0, 0, 1, 0)
  await go('/app/vaults')
  await actor(2)
  const bought = xyQuote(100 * u, s.poolWrapped, s.poolGns, 30)
  s = await write('swap', { amount: '100', minOut: asInput(bought) })
  assert.equal(s.poolGns, initial.poolGns - bought)
  assert.equal(s.poolWrapped, initial.poolWrapped + 100 * u - 300000)
  assert.equal(s.vaults[0].fees, 100000)
  assert.equal(s.vaults[1].fees, 200000)
  await go(wide)
  await actor(0)
  s = await write('harvest')
  assert.equal(s.vaults[0].fees, 0)
  assert.equal(s.vaults[0].realized, initial.vaults[0].realized + 100000)
  assert.equal(s.vaults[0].id, lp)
  await reject(0, 'harvest', 0)
  await go('/app/borrow')
  await tab('Repay')
  s = await write('repay', { cash: '4' })
  assert.equal(positions(s, 0).debt, 6 * u)
  await tab('Repay')
  s = await write('repay', { cash: '6' })
  assert.equal(positions(s, 0).debt, 0)
  await tab('Unlock')
  s = await write('unlock', { shares: '30' })
  assert.deepEqual(ownership(positions(s, 0)), [85 * u, 0, 0, 0, 0])
  assert.deepEqual(credit(s.vaults[0]), credit(initial.vaults[0]))
  await reject(0, 'withdraw', 0, 85 * u + 1)
  await tx(8, 'pause', 1)
  await go(wide)
  await tab('Withdraw')
  s = await write('withdraw', { shares: '85' })
  const ticket = s.exits.find((e) => e.stage === 'queued' && e.owner === 0)
  const sellerG = div(550 * u, 85, 1100)
  const sellerW = div(550 * u + 100000, 85, 1100)
  assert.deepEqual([ticket.gns, ticket.wrapped], [sellerG, sellerW])
  assert.deepEqual(ownership(positions(s, 0)), [0, 0, 0, 85 * u, 0])
  checkLedgers(s)
  await reject(0, 'settle', ticket.id)
  await reject(0, 'claim', ticket.id)
  await tx(8, 'pause', 0)
  await go(wide)
  s = await write('settle')
  assert.equal(s.exits.find((e) => e.id === ticket.id).stage, 'ready')
  await reject(2, 'claim', ticket.id)
  s = await write('claim')
  await reject(0, 'claim', ticket.id)
  assert.deepEqual(ownership(positions(s, 0)), [0, 0, 0, 0, 0])
  assert.deepEqual(wallet(s.accounts[0]), [
    initial.accounts[0].cash + 15 * u,
    initial.accounts[0].gns - 50 * u + sellerG,
    initial.accounts[0].wrapped - 50 * u + sellerW,
  ])
  const buyerG = div(550 * u - sellerG, 15, 1015)
  const buyerW = div(550 * u + 100000 - sellerW, 15, 1015)
  await actor(2)
  await tab('Withdraw')
  s = await write('withdraw', { shares: '15' })
  assert.deepEqual(ownership(positions(s, 2)), [0, 0, 0, 0, 0])
  assert.deepEqual(wallet(s.accounts[2]), [
    initial.accounts[2].cash - 15 * u,
    initial.accounts[2].gns + bought + buyerG,
    initial.accounts[2].wrapped - 100 * u + buyerW,
  ])
  assert.deepEqual(vault(s, 0), [
    550 * u - sellerG - buyerG,
    550 * u + 100000 - sellerW - buyerW,
    1000 * u,
    0,
    0,
  ])
  assert.deepEqual(vault(s, 1), [500 * u, 500 * u + 200000, 1000 * u, 0, 0])
  for (let i = 0; i < initial.accounts.length; i++) {
    if (i !== 0 && i !== 2) assert.deepEqual(wallet(s.accounts[i]), wallet(initial.accounts[i]))
    for (let j = 0; j < 2; j++) {
      assert.deepEqual(ownership(positions(s, i, j)), ownership(positions(initial, i, j)))
      assert.equal(positions(s, i, j).supply, positions(initial, i, j).supply)
    }
  }
  for (const v of [0, 1]) assert.deepEqual(credit(s.vaults[v]), credit(initial.vaults[v]))
  checkLedgers(s)

  await reject(0, 'leverage', 1, 100 * u, 50 * u + 1, 1)
  await reject(0, 'leverage', 1, 100 * u, 50 * u, 151 * u)
  await reject(0, 'close', 1, 1, 1)
  await go('/app/leverage?v=1')
  await actor(0)
  const before = s
  const cash = s.accounts[0].cash
  const converted = xyQuote(75 * u, s.poolWrapped, s.poolGns, s.feeBps)
  const minted = div(75 * u + converted, 1000 * u, 1000 * u + 200000 + 150000)
  s = await write('leverage', { equity: '100', advance: '50', minShares: '145' })
  assert.deepEqual(ownership(positions(s, 0, 1)), [0, 0, 0, 0, minted])
  assert.equal(positions(s, 0, 1).advance, 50 * u)
  assert.equal(s.accounts[0].cash, cash - 100 * u)
  checkLedgers(s)
  await reject(0, 'lock', 1, 1)
  await reject(0, 'withdraw', 1, 1)
  await reject(0, 'close', 1, minted, 151 * u)
  await tx(8, 'pause', 1)
  await reject(0, 'close', 1, minted, 1)
  s = await tx(8, 'pause', 0)
  assert.equal(positions(s, 0, 1).leverage, minted)
  const sold = div(500 * u + converted, minted, 1000 * u + minted)
  const released = div(500 * u + 200000 + 150000 + 75 * u, minted, 1000 * u + minted)
  const exitQuote = xyQuote(sold, s.poolGns, s.poolWrapped, s.feeBps) + released
  const proceeds = div(exitQuote, 10000 - s.costBps, 10000)
  await go('/app/leverage?v=1')
  await tab('Reduce / close')
  s = await write('close', { shares: asInput(minted), minProceeds: asInput(proceeds) })
  assert.equal(s.accounts[0].cash, cash - 100 * u + proceeds - 50 * u)
  assert.equal(positions(s, 0, 1).advance, 0)
  assert.deepEqual(ownership(positions(s, 0, 1)), [0, 0, 0, 0, 0])
  assert.equal(s.vaults[1].shares, before.vaults[1].shares)
  assert.equal(s.vaults[1].costs, before.vaults[1].costs + exitQuote - proceeds)
  assert.deepEqual(credit(s.vaults[1]), credit(initial.vaults[1]))
  assert.equal(s.paused, false)
  assert.equal(s.tick, 0)
  assert.equal(s.now, s.observed)
  assert.equal(
    s.exits.some((e) => e.stage !== 'claimed'),
    false,
  )
  checkLedgers(s)
}

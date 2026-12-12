import { writeFileSync, unlinkSync } from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'

const path = 'gno.land/r/atlas/atlas'
const ops = new Set(
  'fund cashOut wrap unwrap approveTokens deposit withdraw claim settle harvest compound rebalance single swap transfer transferFrom approve offer cancel fill lock unlock borrow repay supply unsupply liquidate optIn feeRepay leverage close step advance price tick pause costs stale warmup emissions seriesCreate seriesFund seriesCancel seriesActivate seriesUnwind seriesSettle seriesClaim treasuryCreate treasuryDeposit treasuryPropose treasuryApprove treasuryCancel treasuryExecute'.split(
    ' ',
  ),
)
const b64 = (x) => Buffer.from(x, 'base64')
const fee = 250000,
  gas = 250000000,
  deposit = 10000000,
  unit = 1000000
function check(value, reason) {
  if (!value) throw Error(reason)
}
function validate(body) {
  const { actor, op, args } = body
  check(
    Number.isInteger(actor) &&
      actor >= 0 &&
      actor < 9 &&
      ops.has(op) &&
      Array.isArray(args) &&
      args.length <= 4 &&
      args.every((x) => Number.isSafeInteger(x) && Math.abs(x) <= 1e12),
    'Unsupported local transaction',
  )
  check(
    Object.keys(body).every((k) => ['actor', 'op', 'args'].includes(k)),
    'Unknown transaction parameters',
  )
  return { actor, op, args }
}
function record(text) {
  const msg = text.match(/\("(\d+\|[^"\n]*)" string\)/)?.[1]
  check(msg, 'Missing execution record')
  const [revision, actor, op, a, b, c, d, time, delta] = msg.split('|')
  return { revision: +revision, actor: +actor, op, args: [+a, +b, +c, +d], time: +time, delta: delta.trim() }
}
export function initLedger({
  dir,
  chainId,
  rpc,
  remote,
  keys,
  addresses,
  pubkeys,
  key,
  password,
  realmUrl,
  say,
}) {
  check(
    /^http:\/\/127\.0\.0\.1:2695[345]$/.test(rpc) && /^127\.0\.0\.1:\d+$/.test(remote),
    'Only loopback is permitted',
  )
  check(
    chainId === ['atlas-review', 'atlas-clean', 'atlas-test'][Number(rpc.at(-1)) - 3],
    'Network pin mismatch',
  )
  let history = [],
    seeded = false,
    tail = Promise.resolve(),
    unknown = false
  const pending = new Map()
  const serial = (fn) => {
    const result = tail.then(fn)
    tail = result.catch(() => {})
    return result
  }
  async function get(route) {
    const r = await fetch(rpc + route, { redirect: 'error', signal: AbortSignal.timeout(15000) })
    check(r.ok, 'Node unavailable')
    const data = await r.json()
    check(data.result && !data.error, 'RPC read failed')
    return data.result
  }
  async function status() {
    const s = await get('/status')
    check(s.node_info.network === chainId, 'Wrong network. Signing disabled.')
    return { chainId, height: Number(s.sync_info.latest_block_height), realmUrl, seeded }
  }
  async function query(route, data = '') {
    const result = await get(
      '/abci_query?path=' +
        encodeURIComponent(JSON.stringify(route)) +
        (data ? '&data=0x' + Buffer.from(data).toString('hex') : ''),
    )
    const base = result.response.ResponseBase
    if (base.Error) say('Read failed', base.Log?.slice(0, 350))
    check(!base.Error && base.Data, 'Local realm unavailable')
    return b64(base.Data).toString()
  }
  const render = (name) => query('vm/qrender', path + ':' + name)
  const dry = () => render('keeper')
  async function state() {
    await status()
    const [snapshot, ...balances] = await Promise.all([
      render('state'),
      ...addresses.map((a) => query('auth/accounts/' + a)),
    ])
    const data = JSON.parse(snapshot)
    data.accounts.forEach((a, i) => {
      check(a.address === addresses[i], 'Local signer mismatch')
      const bank = JSON.parse(balances[i]).BaseAccount
      check(/^\d+ugnot$/.test(bank.coins), 'Bank balance unavailable')
      a.bank = parseInt(bank.coins, 10)
    })
    return {
      ...data,
      chainId,
      realmUrl,
      seeded,
      history: history.slice(0, 500),
      keeper: history.filter((x) => x.op === 'step').map((x) => 'Block ' + x.height + ' · ' + x.delta),
    }
  }
  async function readReceipt(hash) {
    const result = await get('/tx?hash=0x' + hash)
    const base = result.tx_result.ResponseBase
    check(
      !base.Error && b64(result.hash).toString('hex') === hash && +result.height > 0,
      'Rejected or missing receipt',
    )
    const entry = record(b64(base.Data).toString())
    const storage = (base.Events ?? []).reduce((s, e) => s + (parseInt(e.fee_delta, 10) || 0), 0)
    return {
      ...entry,
      hash,
      height: +result.height,
      gas: +result.tx_result.GasUsed,
      fee,
      storage,
      status: 'verified',
    }
  }
  async function rebuild() {
    const { height } = await status(),
      receipts = []
    for (let i = height; i > 0 && receipts.length < 500; i--) {
      const { block } = await get('/block?height=' + i)
      for (const raw of block.data?.txs ?? []) {
        const hash = createHash('sha256').update(b64(raw)).digest('hex')
        if (!b64(raw).includes(Buffer.from('Execute'))) continue
        const receipt = await readReceipt(hash)
        receipts.push(receipt)
      }
    }
    const rev = Number(await render('revision'))
    check((receipts[0]?.revision ?? 0) === rev, 'Index is incomplete. Further writes are paused.')
    history = receipts
    unknown = false
    return { receipts: receipts.length, revision: rev, latest: history[0]?.hash }
  }
  async function prepare(intent) {
    await status()
    if (unknown) await rebuild()
    const { actor, op, args } = intent
    const revision = Number(await render('revision'))
    const values = args.concat([0, 0, 0, 0]).slice(0, 4)
    const send = op === 'fund' ? values[0] * 2 : op === 'bootstrap' ? 1e12 : 0
    check(send >= 0 && send <= 1e12, 'Funding outside the local limit')
    const payload = [revision, op, ...values].map(String)
    const token = randomUUID()
    const tmp = dir + '/' + token + '.json'
    const message = {
      '@type': '/vm.m_call',
      caller: addresses[actor],
      send: send ? send + 'ugnot' : '',
      max_deposit: deposit + 'ugnot',
      pkg_path: path,
      func: 'Execute',
      args: payload,
    }
    // A nil simulation slot cannot authorize a transaction.
    writeFileSync(
      tmp,
      JSON.stringify({
        msg: [message],
        fee: { gas_wanted: String(gas), gas_fee: fee + 'ugnot' },
        signatures: [{ pub_key: pubkeys[actor], signature: null }],
        memo: '',
      }),
      { mode: 0o600 },
    )
    let simulation
    try {
      simulation = await key(['broadcast', '-home', keys, '-remote', remote, '-dry-run', tmp])
    } finally {
      unlinkSync(tmp)
    }
    const simulated = record(simulation)
    check(
      simulated.args.every((x, i) => x === values[i]) &&
        simulated.revision === revision + 1 &&
        simulated.actor === actor &&
        simulated.op === op,
      'Unverified simulation',
    )
    const preview = {
      intent,
      token,
      revision,
      send,
      deposit,
      fee,
      delta: simulated.delta,
      expires: Math.floor(Date.now() / 1000) + 120,
    }
    for (const [id, q] of pending) if (q.preview.expires * 1000 <= Date.now()) pending.delete(id)
    check(pending.size < 128, 'Too many pending reviews')
    pending.set(token, { preview, payload, simulated })
    return preview
  }
  async function sign(token) {
    const q = pending.get(token)
    check(q, 'Missing or already used confirmation')
    pending.delete(token)
    const { preview: p, payload, simulated } = q
    check(p.expires * 1000 > Date.now(), 'Review expired')
    await status()
    if (unknown) await rebuild()
    check(Number(await render('revision')) === p.revision, 'State changed. Review a new quote.')
    const args = [
      'maketx',
      'call',
      '-home',
      keys,
      '-insecure-password-stdin',
      '-remote',
      remote,
      '-chainid',
      chainId,
      '-gas-wanted',
      String(gas),
      '-gas-fee',
      fee + 'ugnot',
      '-max-deposit',
      deposit + 'ugnot',
      '-pkgpath',
      path,
      '-func',
      'Execute',
      '-simulate',
      'skip',
      ...payload.flatMap((a) => ['-args', a]),
    ]
    if (p.send) args.push('-send', p.send + 'ugnot')
    unknown = true
    const out = await key([...args, 'actor' + p.intent.actor], password)
    const encoded = out.match(/TX HASH:\s*(\S+)/)?.[1]
    check(encoded, 'Broadcast status unknown. Reconcile before retrying.')
    const hash = b64(encoded).toString('hex')
    let receipt
    for (let i = 0; i < 6; i++) {
      try {
        receipt = await readReceipt(hash)
        break
      } catch {
        await wait(200)
      }
    }
    check(
      receipt &&
        receipt.revision === p.revision + 1 &&
        receipt.op === p.intent.op &&
        receipt.actor === p.intent.actor &&
        receipt.delta === simulated.delta &&
        receipt.args.every((x, i) => x === simulated.args[i]) &&
        Number(await render('revision')) === receipt.revision,
      'Receipt still unverified. Reconcile before retrying.',
    )
    history.unshift(receipt)
    history.length = Math.min(history.length, 500)
    unknown = false
    say('Verified', receipt.revision, receipt.op, hash)
    return receipt
  }
  const perform = async (actor, op, ...args) => sign((await prepare({ actor, op, args })).token)
  async function seed() {
    if (seeded) return 'Already seeded'
    check(+(await render('revision')) === 1, 'Clean genesis required to seed')
    for (let i = 0; i < 9; i++) await perform(i, 'fund', 5000 * unit)
    await perform(8, 'approveTokens', 1000 * unit)
    for (let v = 0; v < 2; v++) {
      await perform(8, 'deposit', v, 500 * unit, 500 * unit, 1000 * unit)
      await perform(1, 'supply', v, 1000 * unit)
    }
    seeded = true
    return 'Seeded'
  }
  async function bootstrap(withSeed) {
    await perform(8, 'bootstrap')
    if (withSeed) await seed()
    await state()
  }
  return {
    status,
    bootstrap,
    dry,
    state: () => serial(state),
    seed: () => serial(seed),
    rebuild: () => serial(rebuild),
    step: () =>
      serial(async () => {
        const work = await dry()
        if (!/^(Rebalance|Harvest|Settle)/.test(work)) return work
        return perform(7, 'step')
      }),
    review: (body) => serial(() => prepare(validate(body))),
    confirm: (token) => serial(() => sign(token)),
  }
}

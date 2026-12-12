import type { Intent, Preview, Receipt, Snapshot } from '../api'

type Output = { state: Snapshot; bank: number[]; entries: { time: number; delta: string }[]; plan: string }
type Engine = (calls: string) => string | { error: string }
declare global {
  interface Window {
    Go: new () => {
      importObject: WebAssembly.Imports
      run: (instance: WebAssembly.Instance) => Promise<void>
    }
    atlasReplay?: Engine
  }
}
const key = 'atlas-demo-log'
const unit = 1_000_000
function action(actor: number, op: string, ...args: number[]): Intent {
  return { actor, op, args }
}
const base: Intent[] = [
  action(8, 'bootstrap'),
  ...Array.from({ length: 9 }, (_, i) => action(i, 'fund', 5000 * unit)),
  action(8, 'approveTokens', 1000 * unit),
  ...[0, 1].flatMap((v) => [
    action(8, 'deposit', v, 500 * unit, 500 * unit, 1000 * unit),
    action(1, 'supply', v, 1000 * unit),
  ]),
]

let engine: Promise<Engine> | undefined
let pending: Preview | undefined
async function boot() {
  const go = new window.Go()
  const engineLink = document.querySelector<HTMLLinkElement>('#atlas-engine')
  if (!engineLink || new URL(engineLink.href).origin !== location.origin)
    throw Error('Invalid demo engine URL.')
  const response = await fetch(engineLink.href, { redirect: 'error', signal: AbortSignal.timeout(30000) })
  if (!response.ok || !response.body) throw Error('Demo engine unavailable. Refresh and retry.')
  const bytes = response.body.pipeThrough(new DecompressionStream('gzip'))
  const { instance } = await WebAssembly.instantiate(await new Response(bytes).arrayBuffer(), go.importObject)
  void go.run(instance)
  if (!window.atlasReplay) throw Error('WebAssembly unavailable. Use a current browser.')
  return window.atlasReplay
}
function check(o: Intent) {
  if (
    !o ||
    !Number.isInteger(o.actor) ||
    o.actor < 0 ||
    o.actor >= 9 ||
    typeof o.op !== 'string' ||
    !/^[a-zA-Z]{1,30}$/.test(o.op) ||
    o.op === 'bootstrap' ||
    !Array.isArray(o.args) ||
    o.args.length > 4 ||
    !o.args.every((a) => Number.isSafeInteger(a) && Math.abs(a) <= 1e12)
  )
    throw Error('Invalid demo action')
  return action(o.actor, o.op, ...o.args)
}

function play(fn: Engine, events: Intent[]) {
  const calls = base.concat(events.map(check))
  const out = fn(JSON.stringify(calls))
  if (typeof out !== 'string') throw Error(out.error)
  const { state, bank, entries, plan } = JSON.parse(out) as Output
  if (state.revision !== calls.length || entries.length !== calls.length) throw Error('Incomplete simulation')
  state.accounts.forEach((a, i) => {
    a.bank = bank[i]
  })
  const history: Receipt[] = calls.map((call, i) => ({
    ...call,
    args: [...call.args, 0, 0, 0, 0].slice(0, 4),
    ...entries[i],
    hash: 'demo-' + call.op + '-' + String(i + 1).padStart(5, '0'),
    height: i + 1,
    revision: i + 1,
    status: 'simulated',
    gas: 0,
    fee: 0,
    storage: 0,
  }))
  state.history = history.reverse().slice(0, 500)
  state.keeper = state.history
    .filter((e) => e.op === 'step')
    .map((e) => 'Step ' + e.revision + ' · ' + e.delta)
  state.realmUrl = 'https://github.com/siyaind/Atlas/tree/main/chain/atlas'
  state.chainId = 'atlas-demo'
  state.seeded = true
  return { state, plan }
}

// Reconstruct from tab-scoped inputs. Review is a dry run. Commit an input
// only after explicit confirmation, a fresh revision check and deterministic replay.
export async function simulate(path: string, body?: unknown) {
  engine ??= boot().catch((e) => {
    engine = undefined
    throw e
  })
  const fn = await engine
  const raw = sessionStorage.getItem(key)
  const events: Intent[] = JSON.parse(raw ?? '[]')
  if (!Array.isArray(events) || events.length > 500) throw Error('Invalid session. Restart the demo.')
  if (path === 'state') return play(fn, events).state
  if (path === 'keeper') return play(fn, events).plan
  const revision = base.length + events.length
  if (path === 'review') {
    const intent = check(body as Intent)
    const { state } = play(fn, [...events, intent])
    pending = {
      intent,
      token: crypto.randomUUID(),
      revision,
      deposit: 0,
      fee: 0,
      delta: state.history[0].delta,
      send: intent.op === 'fund' ? 2 * intent.args[0] : 0,
      expires: Math.floor(Date.now() / 1000) + 120,
    }
    return structuredClone(pending)
  }
  const p = pending
  const confirmation = body as { confirmed: boolean; token: string }
  if (path !== 'sign' || !p || confirmation?.confirmed !== true || p.token !== confirmation.token)
    throw Error('Review the demo action again.')
  pending = undefined
  if (p.expires * 1000 <= Date.now() || revision !== p.revision)
    throw Error('Demo state or quote changed. Review again.')
  const next = [...events, p.intent]
  const receipt = play(fn, next).state.history[0]
  if (receipt.delta !== p.delta || receipt.revision !== p.revision + 1)
    throw Error('Demo result changed. Review again.')
  sessionStorage.setItem(key, JSON.stringify(next))
  return receipt
}

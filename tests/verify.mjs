import { spawnSync, spawn } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  openSync,
  rmSync,
} from 'node:fs'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const node = process.execPath,
  npm = process.env.npm_execpath
const root = resolve('.')
const sources = [
  'src',
  'chain',
  'fixtures',
  'server',
  'public',
  'tests',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'index.html',
  'eslint.config.mjs',
]
mkdirSync('evidence', { recursive: true })
mkdirSync('.local', { recursive: true })
function fingerprint() {
  const hash = createHash('sha256')
  for (const f of sources) {
    if (f.includes('.')) hash.update(readFileSync(f))
    else
      for (const file of readdirSync(f, { recursive: true, withFileTypes: true })
        .filter((r) => r.isFile())
        .map((r) => join(r.parentPath, r.name))
        .sort()) {
        hash.update(file.replaceAll('\\', '/'))
        hash.update(readFileSync(file))
      }
  }
  return hash.digest('hex')
}
const digest = fingerprint()
function run(cmd, args, file, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 16000000, ...opts })
  const output = (r.stdout ?? '') + (r.stderr ?? '')
  if (file) writeFileSync('evidence/' + file + '.log', output)
  if (r.status !== 0)
    throw Error(args.slice(-3).join(' ') + ' failed (' + r.status + ') ' + output.slice(-2000))
  if (file) console.log('PASS', file)
  return output
}
async function isolated() {
  const dir = mkdtempSync(resolve('.local', 'verification-'))
  try {
    for (const f of sources) cpSync(f, join(dir, f), { recursive: true })
    run(node, [npm, 'ci', '--prefer-offline', '--no-audit', '--no-fund'], 'install', { cwd: dir })
    const r = spawnSync(node, ['tests/verify.mjs', '--worker'], {
      cwd: dir,
      windowsHide: true,
      stdio: 'inherit',
    })
    if (existsSync(join(dir, 'evidence'))) cpSync(join(dir, 'evidence'), 'evidence', { recursive: true })
    assert.equal(r.status, 0, 'Full verification failed')
    assert.equal(fingerprint(), digest, 'Source changed mid-verification')
    assert.equal(JSON.parse(readFileSync('evidence/results.json', 'utf8')).source, digest)
    console.log('All gates passed. Evidence in ' + join(root, 'evidence'))
  } finally {
    if (dir.startsWith(join(root, '.local', 'verification-')))
      rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 500 })
  }
}
async function worker() {
  const result = {
    source: digest,
    node: process.version,
    npm: run(node, [npm, '--version']).trim(),
    started: new Date().toISOString(),
    completed: false,
    skips: [],
    failures: [],
    controls: [],
    visual: {},
  }
  const save = () => writeFileSync('evidence/results.json', JSON.stringify(result, null, 2))
  save()
  const isWin = process.platform === 'win32'
  const ports = { clean: 18474, test: 18475 }
  const base = (name) => 'http://127.0.0.1:' + ports[name]
  const command = (cmd, p, ...args) => run(node, ['server/control.mjs', cmd, '--' + p, ...args])
  const state = async (p) => {
    const r = await fetch(base(p) + '/api/state', { redirect: 'error', signal: AbortSignal.timeout(30000) })
    assert.ok(r.ok)
    return r.json()
  }
  const live = async (p) => {
    try {
      const r = await fetch(base(p) + '/api/status', { redirect: 'error', signal: AbortSignal.timeout(2500) })
      return r.ok && (await r.json()).chainId === 'atlas-' + p
    } catch {
      return false
    }
  }
  let proc
  async function start(name) {
    assert.ok(!(await live(name)), 'Verification port occupied. Leave existing sessions untouched.')
    const log = openSync('evidence/start-' + name + '.log', 'w')
    const args = name === 'test' ? ['reset', '--confirm-test'] : ['start']
    proc = spawn(node, ['server/control.mjs', ...args, '--built', '--' + name], {
      stdio: ['ignore', log, log],
      windowsHide: true,
    })
    for (let i = 0; i < 170; i++) {
      await delay(1000)
      if (await live(name)) {
        console.log('PASS start', name)
        return
      }
      if (proc.exitCode !== null) break
    }
    throw Error('Profile unavailable. ' + readFileSync('evidence/start-' + name + '.log', 'utf8').slice(-750))
  }
  async function stop(name) {
    command('stop', name)
    for (let i = 0; i < 50 && proc.exitCode === null; i++) await delay(200)
    assert.equal(proc.exitCode, 0)
    assert.ok(!(await live(name)), 'Profile still running')
    console.log('PASS teardown', name)
  }
  try {
    const g = run(
      isWin ? 'wsl.exe' : 'bash',
      isWin ? ['-d', 'Ubuntu', '-e', 'bash', 'server/check-gno.sh'] : ['server/check-gno.sh'],
      'gno',
    )
    result.gno = (g.match(/^--- PASS:/gm) || []).length
    assert.ok(result.gno >= 26 && !g.includes('--- SKIP:'))
    run(node, ['node_modules/typescript/bin/tsc', '--noEmit'], 'typecheck')
    run(node, [npm, 'run', 'lint'], 'lint')
    const unit = run(
      node,
      [
        '--test',
        '--test-reporter=tap',
        ...readdirSync('tests')
          .filter((f) => f.endsWith('.test.mjs'))
          .map((f) => 'tests/' + f),
      ],
      'unit',
    )
    result.unit = Number(unit.match(/# pass (\d+)/)?.[1])
    assert.ok(result.unit > 0 && unit.includes('# skipped 0'))
    run(node, [npm, 'run', 'build'], 'build')
    const { chromium, firefox } = await import('@playwright/test')
    const { visual } = await import('./visual.mjs')
    const { financial } = await import('./financial.mjs')
    await start('clean')
    try {
      const empty = await state('clean')
      assert.equal(empty.seeded, false)
      assert.equal(empty.revision, 1)
      assert.ok(empty.accounts.every((a) => a.bank > 0 && !a.cash && !a.gns && !a.wrapped))
      assert.ok(empty.vaults.every((v) => !v.shares))
      assert.match(command('status', 'clean'), /atlas-clean/)
      assert.match(command('logs', 'clean'), /Ready/)
      const cancelled = run(node, ['server/control.mjs', 'reset', '--clean'], null, { input: 'cancel\n' })
      assert.match(cancelled, /Cancelled/)
      assert.equal((await state('clean')).revision, 1)
      assert.match(command('seed', 'clean'), /Seeded/)
      assert.match(command('seed', 'clean'), /Already seeded/)
      const s = await state('clean')
      assert.equal(s.revision, 15)
      assert.equal(s.accounts[0].cash, 5000000000)
      const signed = s.history.find((r) => r.actor === 0 && r.op === 'fund')
      assert.equal(s.accounts[0].bank, empty.accounts[0].bank - 10000000000 - signed.fee - signed.storage)
      const browser = await firefox.launch()
      try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
        await page.goto(base('clean') + '/app')
        await page.getByTestId('fund-cash').fill('1')
        await page.getByTestId('review-fund').tap()
        await page.getByTestId('confirm').tap()
        await page.getByTestId('receipt').waitFor({ timeout: 50000 })
        result.firefoxWrite = await page.getByTestId('receipt-hash').innerText()
        const read = async (path) =>
          (await (await fetch('http://127.0.0.1:26954/' + path, { redirect: 'error' })).json()).result
        const tx = await read('tx?hash=0x' + result.firefoxWrite)
        assert.equal(tx.tx_result.ResponseBase.Error, null)
        const data = await read(
          'abci_query?path=%22vm%2Fqrender%22&data=0x' +
            Buffer.from('gno.land/r/atlas/atlas:state').toString('hex'),
        )
        assert.equal(
          JSON.parse(Buffer.from(data.response.ResponseBase.Data, 'base64')).accounts[0].cash,
          5001000000,
        )
        await page.reload()
        await page.locator('[data-testid=actor]:enabled').waitFor()
        assert.equal((await state('clean')).accounts[0].cash, 5001000000)
      } finally {
        await browser.close()
      }
      assert.match(command('keeper', 'clean'), /No eligible work/)
      const post = async (url, data) =>
        await (
          await fetch(base('clean') + '/api/' + url, {
            method: 'POST',
            redirect: 'error',
            headers: { origin: base('clean'), 'content-type': 'application/json', 'x-atlas': 'local' },
            body: JSON.stringify(data),
          })
        ).json()
      const q = await post('review', { actor: 8, op: 'advance', args: [86400] })
      assert.equal((await post('sign', { token: q.token, confirmed: true })).status, 'verified')
      assert.match(command('keeper', 'clean'), /Harvest/)
      const step = JSON.parse(command('keeper', 'clean', '--step'))
      assert.equal(step.op, 'step')
      assert.match(step.delta, /Harvest/)
      assert.equal((await state('clean')).vaults[0].rewards, 0)
      assert.match(command('keeper', 'clean', '--schedule'), /scheduled/)
      assert.match(command('keeper', 'clean', '--off'), /stopped/)
      assert.equal(JSON.parse(command('rebuild', 'clean')).revision, step.revision)
      result.controls = [
        'startup',
        'bank funding',
        'empty profile',
        'status',
        'logs',
        'cancel reset',
        'seed',
        'repeat seed',
        'Firefox mobile write',
        'keeper dry run',
        'keeper one step',
        'schedule on/off',
        'index rebuild',
      ]
    } finally {
      await stop('clean')
    }
    save()
    await start('test')
    try {
      result.controls.push('confirmed test reset')
      for (const [engine, launcher] of Object.entries({ chromium, firefox })) {
        const browser = await launcher.launch()
        try {
          const r = await visual({ browser, engine, base: base('test') })
          result.visual[engine] = {
            version: browser.version(),
            layouts: r.layouts.length,
            axe: r.scans.length,
            screenshots: r.screenshots.length,
            links: r.links.length,
            issues: r.issues,
          }
          console.log('PASS', engine, JSON.stringify(result.visual[engine]))
          save()
        } finally {
          await browser.close()
        }
      }
      result.financial = await financial()
    } finally {
      await stop('test')
    }
    result.completed = true
  } catch (e) {
    result.failures.push(String(e))
    throw e
  } finally {
    result.ended = new Date().toISOString()
    save()
  }
}
if (process.argv.includes('--worker')) await worker()
else await isolated()

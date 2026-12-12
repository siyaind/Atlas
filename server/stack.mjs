import { createServer } from 'node:http'
import { createServer as ipc, createConnection } from 'node:net'
import {
  mkdtempSync,
  cpSync,
  writeFileSync,
  readFileSync,
  rmSync,
  mkdirSync,
  chmodSync,
  unlinkSync,
} from 'node:fs'
import { resolve, extname, sep } from 'node:path'
import { spawn, execFile } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { createInterface } from 'node:readline'
import { initLedger } from './ledger.mjs'

const [profile, command] = process.argv.slice(2)
const suffix = { review: 3, clean: 4, test: 5 }[profile]
if (![3, 4, 5].includes(suffix) || !process.getuid) throw Error('Use the isolated Ubuntu launcher')
const port = 18470 + suffix,
  host = '127.0.0.1',
  rpcPort = 26950 + suffix,
  webPort = 8890 + suffix
const chainId = 'atlas-' + profile,
  rpc = 'http://' + host + ':' + rpcPort
const realmUrl = 'http://' + host + ':' + webPort + '/r/atlas/atlas'
const root =
  '/tmp/atlas-' + process.getuid() + '-' + createHash('sha256').update(resolve('.')).digest('hex').slice(0, 12)
mkdirSync(root, { mode: 0o700, recursive: true })
chmodSync(root, 0o700)
const sock = root + '/' + profile + '.sock'
if (command !== 'start') {
  const client = createConnection(sock, () => client.end(command))
  client.on('data', (b) => {
    console.log(b.toString())
    if (b.toString().startsWith('ERROR')) process.exitCode = 1
  })
  client.on('error', () => {
    console.error('Profile is not running')
    process.exitCode = 1
  })
} else await start()

async function start() {
  const dir = mkdtempSync(root + '/' + profile + '-')
  const keys = dir + '/keys'
  const password = randomBytes(32).toString('base64') + '\n'
  const say = (...v) => console.log(new Date().toISOString(), ...v)
  let node,
    scheduled,
    ledger,
    closed = false,
    ownsSocket = false
  async function finish(code) {
    if (closed) return
    closed = true
    clearInterval(scheduled)
    if (ownsSocket)
      try {
        unlinkSync(sock)
      } catch {
        /* socket already closed */
      }
    if (node && node.exitCode === null) node.kill('SIGTERM')
    await wait(300)
    if (dir.startsWith(root + '/' + profile + '-')) rmSync(dir, { force: true, recursive: true })
    process.exit(code)
  }
  for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => finish(0))
  function key(args, input = '') {
    return new Promise((ok, fail) => {
      const child = execFile('gnokey', args, { timeout: 60000, maxBuffer: 500000 }, (e, out, err) => {
        if (e) {
          const s = err + ' ' + out
          const reason =
            s.match(/Data: ([^\n]+)\n/)?.[1] ??
            s.match(
              /(?:panic:|Data: (?:vm\.)?[^\n]*?panic:|[Mm]essage:|[Ll]og: panic:|\breason:|[Pp]anicked with:?)\s*([^\n]+)/,
            )?.[1]
          if (!args.includes('add')) say('RPC request refused', s.replace(/\s+/g, ' ').slice(0, 420))
          fail(
            Error(
              reason?.slice(0, 160) ??
                (s.includes('insufficient')
                  ? 'Insufficient funds'
                  : 'Local transaction refused. Review the quote and balances.'),
            ),
          )
          return
        }
        ok(out)
      })
      child.stdin.on('error', () => {})
      child.stdin.end(input)
    })
  }
  try {
    say('Starting', chainId)
    const addresses = [],
      pubkeys = []
    for (let i = 0; i < 9; i++) {
      const output = await key(
        ['add', '-home', keys, '-insecure-password-stdin', '-nobackup', 'actor' + i],
        password + password,
      )
      const addr = output.match(/addr: (g1[a-z0-9]{38})/)?.[1]
      if (!addr) throw Error('Missing generated address')
      addresses.push(addr)
      const bech = output.match(/pub: gpub1([a-z0-9]+)/)?.[1]
      if (!bech) throw Error('Missing generated public metadata')
      const bits = [...bech.slice(0, -6)]
        .map((c) => 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.indexOf(c).toString(2).padStart(5, '0'))
        .join('')
      const compressed = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))).subarray(-33)
      pubkeys.push({ '@type': '/tm.PubKeySecp256k1', value: compressed.toString('base64') })
    }
    cpSync('chain', dir + '/chain', { recursive: true, filter: (p) => !p.endsWith('_test.gno') })
    writeFileSync(
      dir + '/chain/atlas/signers.gno',
      'package atlas\nvar signers = [9]address{' + addresses.map((a) => '"' + a + '"').join(',') + '}\n',
    )
    const opts = [
      'local',
      '-no-watch',
      '-unsafe-api=false',
      '-home',
      keys,
      '-chain-id',
      chainId,
      '-node-rpc-listener',
      host + ':' + rpcPort,
      '-web-listener',
      host + ':' + webPort,
      '-web-home',
      '/r/atlas/atlas',
      '-web-analytics=false',
      '-web-ipfs-gateway=',
      '-extra-root',
      dir + '/chain',
      ...addresses.flatMap((a) => ['-add-account', a + '=3000000000000ugnot']),
    ]
    node = spawn('gnodev', opts, { cwd: dir + '/chain', stdio: ['ignore', 'pipe', 'pipe'] })
    for (const stream of [node.stdout, node.stderr])
      createInterface({ input: stream }).on('line', (line) => {
        if (
          !/TX_RESULT|proxy error: dial|mnemonic|password|private.?key|seed phrase|secret/i.test(line) &&
          /error|panic|ready|fail|invalid|unexpected|^\s*at |\.gno:/i.test(line)
        )
          say(line.slice(0, 350))
      })
    node.on('exit', (code) => {
      if (!closed) {
        say('gnodev ended', code)
        finish(1)
      }
    })
    // gnokey talks only to this single-destination redirect-rejecting relay.
    const relay = createServer(async (req, res) => {
      try {
        if (req.method !== 'POST' || req.url !== '/') throw Error('Only JSON RPC is permitted')
        const chunks = []
        for await (const b of req) chunks.push(b)
        const r = await fetch(rpc + '/', {
          method: 'POST',
          redirect: 'error',
          headers: { 'content-type': 'application/json' },
          body: Buffer.concat(chunks),
        })
        if (!r.ok) throw Error('RPC unavailable')
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(Buffer.from(await r.arrayBuffer()))
      } catch (e) {
        say('Relay blocked', e.message)
        res.writeHead(502)
        res.end()
      }
    })
    await new Promise((ok) => relay.listen(0, host, ok))
    ledger = initLedger({
      dir,
      chainId,
      rpc,
      remote: host + ':' + relay.address().port,
      keys,
      addresses,
      pubkeys,
      key,
      password,
      realmUrl,
      say,
    })
    // The RPC listener can serve status before the genesis packages are live.
    // Retry only unsigned reads. Never retry the first funding transaction.
    const deadline = Date.now() + 90000
    for (;;) {
      let genesis
      try {
        const tip = await ledger.status()
        if (tip.height > 0) genesis = await ledger.state()
      } catch (error) {
        if (
          !['fetch failed', 'Node unavailable', 'RPC read failed', 'Local realm unavailable'].includes(
            error.message,
          )
        )
          throw error
      }
      if (genesis) {
        if (genesis.revision !== 0 || genesis.accounts.length !== addresses.length)
          throw Error('Expected a new local chain with the complete signer registry')
        say('Verified genesis and', genesis.accounts.length, 'local bank accounts')
        break
      }
      if (Date.now() > deadline) throw Error('Local genesis did not become readable within 90 seconds')
      await wait(500)
    }
    await ledger.bootstrap(profile !== 'clean')
    const app = createServer(async (req, res) => {
      const json = (status, obj) => {
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify(obj))
      }
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      )
      res.setHeader('Referrer-Policy', 'no-referrer')
      if (
        req.headers.host !== host + ':' + port ||
        (req.headers.origin && req.headers.origin !== 'http://' + host + ':' + port)
      )
        return json(403, { error: 'Local origin required' })
      const path = req.url.split('?')[0]
      try {
        if (req.method === 'POST') {
          if (
            req.headers.origin !== 'http://' + host + ':' + port ||
            req.headers['x-atlas'] !== 'local' ||
            req.headers['content-type'] !== 'application/json'
          )
            return json(403, { error: 'Explicit same-origin JSON required' })
          let raw = ''
          for await (const b of req) {
            raw += b
            if (raw.length > 2048) throw Error('Oversized request')
          }
          const body = JSON.parse(raw)
          if (path === '/api/review') return json(200, await ledger.review(body))
          if (path === '/api/sign' && body.confirmed === true)
            return json(200, await ledger.confirm(body.token))
          return json(403, { error: 'No authorized operation' })
        }
        if (req.method !== 'GET') return json(405, { error: 'Unsupported method' })
        if (path === '/api/state') return json(200, await ledger.state())
        if (path === '/api/status') return json(200, await ledger.status())
        if (path === '/api/keeper') return json(200, await ledger.dry())
        const page = path === '/' || path === '/app' || path.startsWith('/app/')
        const file = resolve('dist', page ? 'index.html' : '.' + path)
        if (!file.startsWith(resolve('dist') + sep)) return json(404, { error: 'Missing file' })
        const types = {
          '.js': 'text/javascript',
          '.css': 'text/css',
          '.svg': 'image/svg+xml',
          '.html': 'text/html',
          '.woff2': 'font/woff2',
          '.woff': 'font/woff',
          '.txt': 'text/plain',
          '.png': 'image/png',
        }
        let data
        try {
          data = readFileSync(file)
        } catch {
          return json(404, { error: 'Missing local file' })
        }
        res.writeHead(200, {
          'Content-Type': types[extname(file)] || 'application/octet-stream',
          'Cache-Control': page ? 'no-store' : 'private, max-age=300',
        })
        res.end(data)
      } catch (e) {
        json(e.message === 'fetch failed' ? 503 : 400, {
          error: e.message === 'fetch failed' ? 'Local node unavailable' : e.message.slice(0, 240),
        })
      }
    })
    app.on('error', (e) => {
      say(e.message)
      finish(1)
    })
    try {
      unlinkSync(sock)
    } catch {
      /* fresh profile */
    }
    ipc({ allowHalfOpen: true }, (client) => {
      let op = ''
      client.on('data', (c) => (op += c))
      client.on('end', async () => {
        try {
          if (op === 'stop') {
            client.end('Stopped ' + profile)
            await finish(0)
            return
          }
          if (op === 'schedule') {
            if (!scheduled) scheduled = setInterval(() => ledger.step().catch((e) => say(e.message)), 60000)
            client.end('Keeper scheduled every minute')
            return
          }
          if (op === 'off') {
            clearInterval(scheduled)
            scheduled = undefined
            client.end('Keeper stopped')
            return
          }
          if (!['seed', 'step', 'dry', 'rebuild'].includes(op)) throw Error('Unsupported control')
          client.end(JSON.stringify(await ledger[op]()))
        } catch (e) {
          client.end('ERROR ' + e.message)
        }
      })
    }).listen(sock, () => {
      ownsSocket = true
      app.listen(port, host, () => say('Ready', port))
    })
  } catch (e) {
    say('Bootstrap failed', e.message)
    await finish(1)
  }
}

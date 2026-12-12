// Build a static, isolated simulation. The browser receives no signer, keys,
// RPC endpoints or live node data. Go is used only at build time.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  existsSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
const root = 'dist-demo'
mkdirSync(root, { recursive: true })
mkdirSync('.local', { recursive: true })
const dir = mkdtempSync('.local/browser-ledger-')
const get = (f) => readFileSync(f, 'utf8').replaceAll('\r\n', '\n')
const put = (name, text) => writeFileSync(join(dir, name), text)
const split = (s, marker) => {
  const at = s.indexOf(marker)
  if (at === -1) throw Error('Missing source boundary ' + marker)
  return [s.slice(0, at), s.slice(at)]
}
try {
  put('go.mod', 'module atlas\n\ngo 1.24\n')
  mkdirSync(join(dir, 'p/atlas/math'), { recursive: true })
  mkdirSync(join(dir, 'r/atlas/fixture'), { recursive: true })
  put('p/atlas/math/fixed.go', get('chain/math/fixed.gno'))
  const output = split(split(get('chain/fixture/market.gno'), 'func Output(')[1], 'func Render(')[0]
  put('r/atlas/fixture/market.go', 'package fixture\nimport "atlas/p/atlas/math"\n' + output)
  const globals = []
  for (const file of readdirSync('chain/atlas').sort()) {
    if (!file.endsWith('.gno') || file.endsWith('_test.gno') || file === 'signers.gno') continue
    let code = get('chain/atlas/' + file).replace('package atlas', 'package main')
    code = code.replace(/"[^"/]+\/([pr])\/atlas\//g, '"atlas/$1/atlas/')
    if (file === 'core.gno') {
      code = split(code, 'func signer(')[0] + split(code, 'func delta(')[1]
      code = code.replace(/^\s*"(?:chain(?:\/[^"]*)?|atlas\/r\/atlas\/fixture)"$/gm, '')
    }
    if (file === 'market.gno') code = split(code, '// GRC20 facades')[0]
    if (file === 'render.gno') code = split(code, 'func Render(')[0]
    // All mutable realm variables are value types (including the fixed arrays).
    // Capture their initial values after Go runs init, before the first replay.
    for (const [, block, single] of code.matchAll(/^var (?:\(\n([\s\S]*?)\n\)|([^\n]+))/gm)) {
      for (const line of (block ?? single).split('\n')) {
        const names = line.trim().match(/^([\w]+(?:,\s*\w+)*)\s+/)?.[1]
        if (!names) throw Error('Unknown ledger declaration: ' + line)
        globals.push(...names.split(/,\s*/))
      }
    }
    put(file.replace(/\.gno$/, '.go'), code)
  }
  const names = globals.join(',')
  const initial = globals.map((s) => 'base_' + s).join(',')
  put(
    'reset.go',
    'package main\nvar restoreGenesis func()\nfunc captureGenesis(){\n' +
      initial +
      ' := ' +
      names +
      '\nrestoreGenesis = func(){ ' +
      names +
      ' = ' +
      initial +
      ' }\n}\n',
  )
  put('bridge.go', get('src/demo/bridge.go'))
  const out = relative(dir, root).replaceAll('\\', '/')
  const windows = process.platform === 'win32'
  const command =
    'set -eu; export PATH="$HOME/sdk/go/bin:$PATH"; export GOTOOLCHAIN=local; GOOS=js GOARCH=wasm go build -buildvcs=false -trimpath -ldflags="-s -w" -o atlas.wasm .; cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" wasm_exec.js; cp "$(go env GOROOT)/LICENSE" "$1/GO-LICENSE.txt"'
  execFileSync(
    windows ? 'wsl.exe' : 'bash',
    [...(windows ? ['-d', 'Ubuntu', '-e', 'bash'] : []), '-c', command, 'build', out],
    { cwd: dir, stdio: 'inherit' },
  )
  const html = join(root, 'index.html')
  if (existsSync(html)) {
    // Version both runtime files so navigation can reuse immutable assets.
    const asset = (name, ext, bytes) => {
      const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
      const path = 'assets/' + name + '-' + hash + ext
      writeFileSync(join(root, path), bytes)
      return '/' + path
    }
    const binary = asset('ledger', '.bin', gzipSync(readFileSync(join(dir, 'atlas.wasm')), { level: 9 }))
    const runtime = asset('runtime', '.js', readFileSync(join(dir, 'wasm_exec.js')))
    const meta = [
      '<link id="atlas-engine" rel="preload" href="' + binary + '" as="fetch" crossorigin />',
      '<meta name="description" content="Explore Atlas vaults, share trading, borrowing and risk allocation in an isolated browser demo. No wallet or funds required." />',
      '<meta property="og:title" content="Atlas · Managed liquidity" />',
      '<meta property="og:description" content="Explore six liquidity workflows with simulated balances. No wallet required." />',
      '<meta property="og:image" content="https://atlas-liquidity.vercel.app/social.png" />',
      '<meta name="twitter:card" content="summary_large_image" />',
    ].join('\n    ')
    writeFileSync(
      html,
      get(html)
        .replace('<meta name="robots" content="noindex,nofollow" />', meta)
        .replace('Local liquidity lab', 'Managed liquidity')
        .replace('the local Atlas sandbox', 'the Atlas browser demo')
        .replace('</head>', '  <script src="' + runtime + '"></script>\n  </head>'),
    )
    copyFileSync('src/demo/vercel.json', join(root, 'vercel.json'))
  }
  console.log('Compiled the browser ledger with', globals.length, 'resettable variables')
} finally {
  if (dir.startsWith('.local/browser-ledger-') || dir.startsWith('.local\\browser-ledger-'))
    rmSync(dir, { force: true, recursive: true, maxRetries: 10, retryDelay: 150 })
}

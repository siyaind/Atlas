import { spawn, spawnSync } from 'node:child_process'
import { openSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
const args = process.argv.slice(2)
const profile = args.includes('--test') ? 'test' : args.includes('--clean') ? 'clean' : 'review'
const port = { review: 18473, clean: 18474, test: 18475 }[profile]
const url = 'http://127.0.0.1:' + port
const log = '.local/' + profile + '.log'
const w = process.platform === 'win32'
const exe = w ? 'wsl.exe' : 'bash',
  argv = w ? ['-d', 'Ubuntu', '-e', 'bash'] : []
const run = (cmd, ar) => {
  const r = spawnSync(cmd, ar, { stdio: 'inherit', windowsHide: true })
  if (r.status !== 0) throw Error('Command failed ' + cmd)
}
function control(action) {
  run(exe, [...argv, 'server/launch.sh', profile, action])
}
async function health() {
  try {
    let r = await fetch(url + '/api/status', { signal: AbortSignal.timeout(3000), redirect: 'error' })
    return r.ok && (await r.json()).chainId === 'atlas-' + profile
  } catch {
    return false
  }
}
async function start() {
  if (await health()) {
    console.log('Already running at ' + url)
    return
  }
  if (!args.includes('--built') || !existsSync('dist/index.html'))
    run(process.execPath, [process.env.npm_execpath, 'run', 'build'])
  mkdirSync('.local', { recursive: true })
  const fd = openSync(log, 'a')
  const child = spawn(exe, [...argv, 'server/launch.sh', profile, 'start'], {
    detached: !w,
    stdio: ['ignore', fd, fd],
    windowsHide: true,
  })
  child.on('exit', (code) => {
    if (code) process.exitCode = code
  })
  console.log('Starting isolated ' + profile + ' profile, see ' + log)
  for (let i = 0; i < 180; i++) {
    await wait(1000)
    if (await health()) {
      console.log(url)
      console.log('Keep this terminal open. Stop with npm run stop.')
      return
    }
    if (child.exitCode !== null) break
  }
  throw Error('Local process stopped (' + child.exitCode + '). ' + readFileSync(log, 'utf8').slice(-1400))
}
switch (args[0]) {
  case 'start':
    await start()
    break
  case 'status':
    if (!(await health())) throw Error(profile + ' is stopped or unavailable')
    console.log(await (await fetch(url + '/api/status', { redirect: 'error' })).json())
    break
  case 'logs':
    console.log(readFileSync(log, 'utf8').slice(-5000))
    break
  case 'reset': {
    if (profile !== 'test' || !args.includes('--confirm-test')) {
      const cli = createInterface({ input: stdin, output: stdout })
      const answer = await cli.question(
        'This erases the in-memory ' + profile + ' chain. Type RESET ' + profile + ' to proceed: ',
      )
      cli.close()
      if (answer !== 'RESET ' + profile) {
        console.log('Cancelled')
        break
      }
    }
    if (await health()) control('stop')
    await wait(1500)
    await start()
    break
  }
  case 'stop':
  case 'seed':
  case 'rebuild':
    control(args[0])
    break
  case 'keeper':
    control(
      args.includes('--step')
        ? 'step'
        : args.includes('--schedule')
          ? 'schedule'
          : args.includes('--off')
            ? 'off'
            : 'dry',
    )
    break
  default:
    throw Error('Unknown local command')
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { actors, load, review, sign, type Snapshot } from './api'
import { Context, type Action } from './app/forms'
import { Callout, Panel, Title, LinkButton } from './app/primitives'
import { Shell, detail, route } from './app/Shell'
import { Activity, TransactionDrawer, type Sheet } from './app/Transactions'
import { Portfolio, Vaults, VaultDetail } from './app/Vaults'
import { Shares } from './app/Shares'
import { Borrow, Leverage } from './app/Credit'
import { Structured, Treasury } from './app/Projects'
import { Docs, Lab } from './app/Lab'
import { stamp } from './app/units'
import { hosted } from './hosted'
import './app/app.css'

function Page() {
  switch (route) {
    case '':
      return <Portfolio />
    case 'vaults':
      if (!detail) return <Vaults />
      if (detail === 'wide' || detail === 'active') return <VaultDetail id={detail === 'active' ? 1 : 0} />
      break
    case 'shares':
      return <Shares />
    case 'borrow':
      return <Borrow />
    case 'structured':
      return <Structured />
    case 'leverage':
      return <Leverage />
    case 'treasury':
      return <Treasury />
    case 'activity':
      return <Activity />
    case 'docs':
      return <Docs />
    case 'lab':
      return <Lab />
  }
  return (
    <Panel title="This page is unavailable">
      <LinkButton href="/app">Portfolio</LinkButton>
    </Panel>
  )
}
function initialActor() {
  try {
    const id = Number(sessionStorage.getItem('atlas-actor'))
    return Number.isInteger(id) && actors[id] ? id : 0
  } catch {
    return 0
  }
}
const message = (e: unknown) =>
  e instanceof Error ? e.message : hosted ? 'Demo unavailable' : 'Local RPC unavailable'

export default function App() {
  const [actor, setActor] = useState(initialActor)
  const [s, setSnapshot] = useState<Snapshot>()
  const [offline, setOffline] = useState('')
  const [loading, setLoading] = useState(true)
  const [sheet, setSheet] = useState<Sheet>()
  const request = useRef(0)
  const sequence = useRef(0)
  const busy = useRef(false)
  const refresh = useCallback(async (quiet = false) => {
    const key = ++request.current
    if (!quiet) setLoading(true)
    try {
      const next = await load()
      if (key !== request.current) return
      setSnapshot(next)
      setOffline('')
    } catch (e) {
      if (key === request.current) setOffline(message(e))
    } finally {
      if (key === request.current) setLoading(false)
    }
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  useEffect(() => {
    if (sheet || loading) return
    const id = setInterval(() => {
      if (!document.hidden) void refresh(true)
    }, 14000)
    const resume = () => {
      if (!document.hidden) void refresh(true)
    }
    document.addEventListener('visibilitychange', resume)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [sheet, loading, refresh])
  const ready = Boolean(s)
  useEffect(() => {
    if (ready && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [ready])
  function change(index: number) {
    try {
      sessionStorage.setItem('atlas-actor', String(index))
    } catch {
      setOffline('Browser session storage unavailable. Allow storage and reload.')
      return
    }
    setActor(index)
    void refresh(true)
  }
  function close() {
    if (busy.current) return
    sequence.current++
    setSheet(undefined)
    if (sheet?.state === 'error' || sheet?.state === 'review') void refresh(true)
  }
  async function submit(action: Action) {
    if (!s || offline || busy.current || sheet) return
    const id = ++sequence.current
    setSheet({ state: 'preview', action })
    try {
      const preview = await review({ actor, op: action.op, args: action.args })
      if (sequence.current !== id) return
      if (
        preview.intent.actor !== actor ||
        preview.intent.op !== action.op ||
        action.args.some((n, i) => n !== preview.intent.args[i]) ||
        preview.revision !== s.revision
      )
        throw Error('State or intent changed. Refresh the account and review again.')
      setSheet({ state: 'review', action, preview })
    } catch (e) {
      if (sequence.current === id) setSheet({ state: 'error', attempted: false, message: message(e) })
    }
  }
  async function confirm() {
    if (sheet?.state !== 'review' || busy.current) return
    const { action, preview } = sheet
    busy.current = true
    setSheet({ state: 'pending', action, preview })
    try {
      const receipt = await sign(preview)
      if (
        receipt.status !== (hosted ? 'simulated' : 'verified') ||
        receipt.actor !== actor ||
        receipt.op !== action.op ||
        receipt.revision <= preview.revision ||
        !receipt.hash
      )
        throw Error('Receipt does not match the reviewed intent.')
      await refresh(true)
      setSheet({ state: 'receipt', receipt, href: action.href || location.pathname + location.search })
    } catch (e) {
      setSheet({ state: 'error', attempted: true, message: message(e) })
      void refresh(true)
    } finally {
      busy.current = false
    }
  }
  function inspect(hash: string) {
    const receipt = s?.history.find((r) => r.hash === hash)
    if (receipt) setSheet({ state: 'receipt', receipt })
  }
  const me = s?.accounts[actor]
  return (
    <Shell
      connected={Boolean(s && !offline)}
      actor={actor}
      actors={s ? actors : []}
      change={change}
      loading={loading}
      refresh={() => void refresh()}
      openActivity={() => {
        if (s && me) setSheet({ state: 'activity' })
        else void refresh()
      }}
      network={s?.chainId}
      time={s && stamp(s.now)}
      account={me?.address}
    >
      {offline && (
        <Panel title={hosted ? 'Browser simulation unavailable' : 'Local connection unavailable'}>
          <Callout tone="danger">{offline}</Callout>
          <p>
            {hosted
              ? 'This demo needs WebAssembly and session storage in your browser. Try again or restart the demo to clear its saved actions.'
              : 'Balances and signing are unavailable until the loopback chain and signer can be verified.'}
          </p>
          <div>
            <button type="button" className="a-btn" disabled={loading} onClick={() => void refresh()}>
              {hosted ? 'Retry' : 'Reconnect'}
            </button>
          </div>
        </Panel>
      )}
      {!s && !offline && (
        <div role="status">
          <Title label={hosted ? 'Browser simulation' : 'Local Atlas'}>
            {hosted ? 'Preparing your demo…' : 'Reading the chain…'}
          </Title>
        </div>
      )}
      {s && !me && !offline && (
        <Callout tone="danger">
          {hosted
            ? 'Demo account unavailable. Choose another identity.'
            : 'No local account for this signer. Switch to another disposable identity.'}
        </Callout>
      )}
      {s && me && (
        <Context.Provider value={{ s, me, actor, submit, inspect }}>
          {!offline && (
            <div key={actor} className="a-stack">
              <Page />
            </div>
          )}
          {sheet && <TransactionDrawer sheet={sheet} close={close} confirm={confirm} />}
        </Context.Provider>
      )}
    </Shell>
  )
}

import { useEffect, useState } from 'react'
import {
  Activity,
  ArrowUpDown,
  BookOpen,
  Boxes,
  ChartNoAxesCombined,
  ChevronDown,
  CircleDollarSign,
  FlaskConical,
  Landmark,
  Layers,
  Menu,
  RefreshCw,
  RotateCcw,
  UserRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import AtlasMark from '../AtlasMark'
import { hosted } from '../hosted'
import { Callout, Drawer, type Child } from './primitives'
import { sourceLinks } from './sourceLinks'

function RestartDemo() {
  const [open, show] = useState(false)
  const [error, setError] = useState(false)
  function restart() {
    if (!hosted) return
    try {
      sessionStorage.removeItem('atlas-demo-log')
      location.reload()
    } catch {
      setError(true)
    }
  }
  return (
    <>
      <button
        type="button"
        title="Restart demo"
        aria-label="Restart demo"
        className="a-icon a-restart"
        onClick={() => show(true)}
        aria-haspopup="dialog"
        data-testid="restart-demo"
      >
        <RotateCcw size={16} />
      </button>
      {open && (
        <Drawer title="Restart demo?" label="Atlas / Browser simulation" close={() => show(false)}>
          <p>
            This restores the starting balances and market conditions for all demo accounts in this tab. Your
            demo positions, proposals and activity will be lost.
          </p>
          <Callout tone="warn">This cannot be undone. Other tabs are unaffected.</Callout>
          {error && (
            <Callout tone="danger">
              Session storage is unavailable. Allow this site to use browser storage and try again.
            </Callout>
          )}
          <div className="a-sticky a-actions">
            <button type="button" className="a-btn" onClick={() => show(false)}>
              Cancel
            </button>
            <button type="button" className="a-btn a-primary" data-testid="confirm-restart" onClick={restart}>
              Restart demo
            </button>
          </div>
        </Drawer>
      )}
    </>
  )
}

const links: Array<[segment: string, name: string, icon: LucideIcon]> = [
  ['', 'Portfolio', Wallet],
  ['vaults', 'Vaults', Layers],
  ['shares', 'Share market', ArrowUpDown],
  ['borrow', 'Borrow', CircleDollarSign],
  ['structured', 'Structured', Boxes],
  ['leverage', 'Leverage', ChartNoAxesCombined],
  ['treasury', 'Treasury', Landmark],
  ['activity', 'Activity', Activity],
  ['docs', 'Docs', BookOpen],
  ['lab', 'Scenario lab', FlaskConical],
]

export const [, , route = '', detail = ''] = window.location.pathname.split('/')
const routeName = links.find(([slug]) => slug === route)?.[1] ?? 'Page unavailable'

function Nav({ compact = false }: { compact?: boolean }) {
  return (
    <>
      {links.map(([slug, name, Icon], i) =>
        compact && ![0, 1, 3, 7].includes(i) ? null : (
          <a
            key={slug}
            href={'/app' + (slug ? '/' + slug : '')}
            aria-current={slug === route ? 'page' : undefined}
          >
            <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
            {name}
          </a>
        ),
      )}
    </>
  )
}

export type ShellProps = {
  children: Child
  connected: boolean
  loading: boolean
  refresh: () => void
  actors: string[]
  actor: number
  change: (index: number) => void
  account?: string
  openActivity: () => void
  network?: string
  time?: string
}
export function Shell({
  children,
  connected,
  loading,
  refresh,
  actors,
  actor,
  change,
  account,
  openActivity,
  network,
  time,
}: ShellProps) {
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    document.title = routeName + (hosted ? ' · Atlas demo' : ' · Atlas')
  }, [])
  const brand = (
    <a className="a-logo" href="/" aria-label="Atlas home">
      <AtlasMark size={32} />
      <span>Atlas</span>
    </a>
  )
  return (
    <div className={hosted ? 'atlas-app atlas-demo' : 'atlas-app'}>
      <a href="#workspace" className="a-skip">
        Skip to workspace
      </a>
      <aside className="a-rail">
        {brand}
        <nav className="a-nav" aria-label="Workspace">
          <Nav />
        </nav>
        <div className="a-local">
          <span className="a-eyebrow">{hosted ? 'Browser demo' : 'Local sandbox'}</span>
          <p>
            {hosted
              ? 'Simulated assets and accounts. Changes stay in this tab.'
              : 'Disposable keys and simulated assets only.'}
          </p>
        </div>
      </aside>
      <div className="a-stage">
        <header className="a-bar">
          {brand}
          <div className="a-crumb">
            <span>Workspace</span>
            <span>/</span>
            {routeName}
          </div>
          <div className="a-bar-actions">
            <span
              className={'a-status' + (connected ? '' : ' a-offline')}
              title={hosted ? 'Simulation in this tab only' : network}
            >
              {connected ? (
                hosted ? (
                  <>
                    Demo<span>&nbsp;· Browser</span>
                  </>
                ) : (
                  <>
                    Local<span>&nbsp;Atlas</span>
                  </>
                )
              ) : loading ? (
                'Syncing'
              ) : (
                'Offline'
              )}
            </span>
            {hosted ? (
              <RestartDemo />
            ) : (
              <button
                className="a-icon a-refresh"
                aria-label="Refresh balances"
                title="Refresh balances"
                type="button"
                onClick={refresh}
                disabled={loading}
              >
                <RefreshCw size={16} className={loading ? 'a-spin' : ''} />
              </button>
            )}
            <button
              className="a-icon"
              aria-label={hosted ? 'Open demo history' : 'Open transaction history'}
              title={hosted ? 'Demo history' : 'Transaction history'}
              type="button"
              onClick={openActivity}
            >
              <Activity size={18} />
            </button>
            <label
              className="a-actor"
              title={hosted ? 'Switch demo account' : account || 'Switch local signer'}
            >
              <UserRound size={15} aria-hidden="true" />
              <select
                aria-label={hosted ? 'Demo account' : 'Local signer'}
                data-testid="actor"
                value={actor}
                disabled={!actors.length}
                onChange={(e) => change(Number(e.target.value))}
              >
                {actors.length ? (
                  actors.map((name, i) => (
                    <option key={name} value={i}>
                      {name}
                    </option>
                  ))
                ) : (
                  <option value={0}>{hosted ? 'Loading' : 'No signer'}</option>
                )}
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>
          </div>
        </header>
        <main id="workspace" tabIndex={-1}>
          {children}
        </main>
        <footer className="a-foot">
          <span>
            {hosted ? 'Browser simulation' : network || 'Awaiting local node'}
            {time && <> · {time}</>}
          </span>
          {hosted && <a href={sourceLinks.repository}>Source on GitHub</a>}
          <a href="/app/docs#risk">{hosted ? 'Simulation' : 'Fixture'} assumptions &amp; risks</a>
        </footer>
      </div>
      <nav className="a-bottom" aria-label="Quick links">
        <Nav compact />
        <button type="button" onClick={() => setMenu(true)} aria-haspopup="dialog" aria-expanded={menu}>
          <Menu size={18} />
          More
        </button>
      </nav>
      {menu && (
        <Drawer
          title="Workspace"
          label={hosted ? 'Atlas / Browser demo' : 'Atlas / Local sandbox'}
          close={() => setMenu(false)}
        >
          <nav className="a-nav" aria-label="All pages">
            <Nav />
          </nav>
        </Drawer>
      )}
    </div>
  )
}

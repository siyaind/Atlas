import { useEffect, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUpRight, BookOpen, CodeXml, Menu, ShieldAlert, X } from 'lucide-react'
import AtlasMark from './AtlasMark'
import HeroPool from './heroPool'
import Payout from './Payout'
import { hosted } from './hosted'
import { sourceLinks } from './app/sourceLinks'
import './hero.css'

type LocalMarket = {
  tick: number
  wide?: string
  active?: string
  time: string
  priceTime?: string
  stale?: boolean
  seeded?: boolean
}
type LandingProps = { market?: LocalMarket; realmUrl: string }

function Brand() {
  return (
    <a className="lp-brand" href="/" aria-label="Atlas home">
      <AtlasMark size={38} />
      Atlas
    </a>
  )
}

function Header() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (open) document.querySelector<HTMLAnchorElement>('#lp-links a')?.focus()
  }, [open])
  return (
    <header
      className="lp-header"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          setOpen(false)
          document.getElementById('lp-toggle')?.focus()
        }
      }}
    >
      <div className="lp-width lp-top">
        <Brand />
        <nav id="lp-links" aria-label="Main" data-open={open} onClick={() => setOpen(false)}>
          <a href="#markets">Markets</a>
          <a href="#strategies">Strategies</a>
          <a href="/app/docs">
            Docs <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </nav>
        <span className="lp-network">{hosted ? 'Browser demo' : 'Local sandbox'}</span>
        <a className="lp-launch" href="/app">
          {hosted ? 'Try demo' : 'Launch app'} <ArrowUpRight size={16} aria-hidden="true" />
        </a>
        <button
          type="button"
          id="lp-toggle"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          aria-controls="lp-links"
          onClick={() => setOpen((previous) => !previous)}
        >
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>
    </header>
  )
}

function MarketStrip({ market }: { market?: LocalMarket }) {
  return (
    <section className="lp-market" id="markets" aria-labelledby="lp-market-title">
      <div className="lp-market-main">
        <div className="lp-pair">
          <span aria-hidden="true">
            <i>G</i>
            <i>W</i>
          </span>
          <div>
            <h2 id="lp-market-title">GNS / Wrapped GNOT</h2>
            <p>
              {market?.seeded ? 'Seeded liquidity' : hosted ? 'Demo market' : 'Local market'} · Test assets
            </p>
          </div>
        </div>
        <dl>
          <div>
            <dt>Pool tick</dt>
            <dd>{market?.tick ?? '—'}</dd>
          </div>
          <div>
            <dt>
              <a href="/app/vaults/wide">Wide vault</a>
            </dt>
            <dd>
              {market?.wide ? (
                <>
                  {market.wide} <small>GNOT</small>
                </>
              ) : (
                '—'
              )}
            </dd>
          </div>
          <div>
            <dt>
              <a href="/app/vaults/active">Active vault</a>
            </dt>
            <dd>
              {market?.active ? (
                <>
                  {market.active} <small>GNOT</small>
                </>
              ) : (
                '—'
              )}
            </dd>
          </div>
        </dl>
        <a className="lp-inline" href="/app/vaults">
          View vaults <ArrowRight aria-hidden="true" size={18} />
        </a>
      </div>
      <p className="lp-observed">
        {market ? (
          <>
            {hosted ? 'Browser simulation' : 'Local Atlas chain'} · Scenario time {market.time} ·{' '}
            {market.stale ? (
              <span>Stale or invalid feed. Vault values unavailable.</span>
            ) : (
              'Vault values in GNOT equivalent.'
            )}
            {market.priceTime && <> Price observed {market.priceTime}.</>}
          </>
        ) : hosted ? (
          'Opening the browser simulation. Market values will appear when ready.'
        ) : (
          'Waiting for a local chain observation. Market values are unavailable.'
        )}
      </p>
    </section>
  )
}

const stages = [
  {
    title: 'Deposit a pair',
    text: 'Choose a wide or actively managed range. Only liquidity in range earns swap fees. Your token mix can shift as prices move.',
    href: '/app/vaults',
    action: 'Compare vaults',
  },
  {
    title: 'Receive shares',
    text: 'Shares represent your portion of the vault. Transfer them or post an offer. A buyer can take over your position, but a sale is never guaranteed.',
    href: '/app/shares',
    action: 'Open share market',
  },
  {
    title: 'Borrow GNOT',
    text: 'Lock available shares as collateral. Interest adds to your debt over time. If the collateral value falls, you may lose shares to liquidation.',
    href: '/app/borrow',
    action: 'Explore borrowing',
  },
]

function Pathway() {
  const [stage, setStage] = useState(0)
  return (
    <section className="lp-section lp-flow" id="strategies" aria-labelledby="lp-flow-title">
      <div className="lp-section-head">
        <div className="lp-kicker">01 / Strategies</div>
        <h2 id="lp-flow-title">Follow a position.</h2>
      </div>
      <div className="lp-stages">
        {stages.map(({ title, text, href, action }, index) => (
          <div key={title} data-active={stage === index}>
            <button
              aria-expanded={stage === index}
              aria-controls={'lp-step-' + index}
              type="button"
              onClick={() => setStage(stage === index ? -1 : index)}
            >
              <span>0{index + 1}</span>
              {title}
              <ArrowDown size={18} aria-hidden="true" />
            </button>
            <div id={'lp-step-' + index} hidden={stage !== index}>
              <p>{text}</p>
              <a className="lp-inline" href={href}>
                {action} <ArrowRight size={17} aria-hidden="true" />
              </a>
            </div>
          </div>
        ))}
      </div>
      <div className="lp-path" aria-hidden="true">
        <svg viewBox="0 0 480 190" fill="none" stroke="currentColor" strokeWidth="1.3">
          <path
            d="M125 94H182M176 88L182 94L176 100M297 94H353M347 88L353 94L347 100"
            strokeDasharray="3 3"
          />
          <g transform="translate(69,94) rotate(-23)" data-active={stage === 0}>
            {Array.from({ length: 10 }, (_, i) => (
              <ellipse key={i} cy={29 - i * 6.5} rx="48" ry="21" opacity={i % 3 ? '.6' : '1'} />
            ))}
          </g>
          <g transform="translate(240,94) skewY(-18)" data-active={stage === 1}>
            {Array.from({ length: 5 }, (_, i) => (
              <rect key={i} x={-28 - i * 5} y={-42 + i * 4} width="75" height="72" rx="4" fill="var(--bg)" />
            ))}
            <path d="M-34 -10H13M-34 0H-9M-34 31H13" />
            <circle cx="4" cy="15" r="9" />
          </g>
          <g transform="translate(410,94)" data-active={stage === 2}>
            <path d="M-48 -13L0 -40L48 -13V29L0 55L-48 29ZM-48 -13L0 14L48 -13M0 14V55" />
            {Array.from({ length: 5 }, (_, i) => (
              <ellipse key={i} cy={-52 + i * 7} rx="24" ry="12" fill="var(--bg)" />
            ))}
            <path d="M-34 7L-14 18M-34 15L-14 26" />
          </g>
        </svg>
      </div>
    </section>
  )
}

function localLink(url: string) {
  try {
    const location = new URL(url, window.location.origin)
    if (
      url &&
      location.protocol === 'http:' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
    ) {
      return location.href
    }
  } catch {
    /* Show the local docs when a realm address is unavailable. */
  }
  return '/app/docs#integrations'
}

export default function Landing({ market, realmUrl }: LandingProps) {
  return (
    <div className="landing">
      <a className="lp-skip" href="#lp-main">
        Skip to content
      </a>
      <Header />
      <main className="lp-width" id="lp-main" tabIndex={-1}>
        <div className="lp-hero">
          <div className="lp-intro">
            <div className="lp-eyebrow">
              <span className="lp-network">{hosted ? 'Browser demo' : 'Local sandbox'}</span>
              <span className="lp-eyebrow-text">
                {hosted ? 'Simulated liquidity' : 'Atlas liquidity lab'}
              </span>
            </div>
            <h1>
              Put your
              <br /> liquidity
              <br /> to work<span>.</span>
            </h1>
            <p>
              {hosted
                ? 'Try a GNS and wrapped GNOT vault, trade shares and borrow against them in your browser. No wallet or real funds needed.'
                : 'Deposit GNS and wrapped GNOT, trade your vault shares, or borrow against them without selling.'}
            </p>
            <div className="lp-actions">
              <a className="lp-primary" href="/app">
                {hosted ? 'Launch demo' : 'Launch local app'} <ArrowUpRight aria-hidden="true" size={20} />
              </a>
              <a className="lp-explore" href="#markets">
                Explore markets <ArrowDown aria-hidden="true" size={17} />
              </a>
            </div>
          </div>
          <HeroPool />
        </div>
        <MarketStrip market={market} />
        <Pathway />
        <section className="lp-section lp-tranches" aria-labelledby="lp-tranche-title">
          <div className="lp-section-head">
            <div className="lp-kicker">02 / Structured markets</div>
            <h2 id="lp-tranche-title">Who takes the first loss?</h2>
            <p>
              Move the recovery slider to see how two investors split the proceeds after costs. Senior gets
              paid first. Both investors can lose capital.
            </p>
            <a className="lp-inline" href="/app/structured">
              Explore structured markets <ArrowRight size={18} aria-hidden="true" />
            </a>
          </div>
          <div className="lp-waterfall">
            <div className="lp-kicker">Illustrative series / GNOT</div>
            <Payout />
          </div>
        </section>
        <section className="lp-section lp-docs" aria-labelledby="lp-docs-title">
          <div className="lp-section-head">
            <div className="lp-kicker">03 / Developers</div>
            <h2 id="lp-docs-title">Inspect Atlas.</h2>
            <p>
              {hosted
                ? 'This demo runs the Atlas accounting logic in WebAssembly inside your tab. Explore the realms and documentation for the separate local chain version.'
                : 'Explore the local realms and the assumptions behind the simulated pool, rewards and price feed. Use disposable test assets only.'}
            </p>
          </div>
          <div className="lp-resources">
            <a href={hosted ? sourceLinks.docs : '/app/docs'}>
              <BookOpen aria-hidden="true" size={20} />
              Documentation <ArrowUpRight aria-hidden="true" size={18} />
            </a>
            <a href={hosted ? sourceLinks.realms : localLink(realmUrl)}>
              <CodeXml aria-hidden="true" size={20} />
              {hosted ? 'Realm source' : 'Local realm views'} <ArrowUpRight aria-hidden="true" size={18} />
            </a>
            <a href="/app/docs#risk">
              <ShieldAlert aria-hidden="true" size={20} />
              Risk model <ArrowUpRight aria-hidden="true" size={18} />
            </a>
          </div>
        </section>
      </main>
      <footer className="lp-width">
        <Brand />
        {hosted && (
          <a className="lp-inline" href={sourceLinks.repository}>
            Source on GitHub <ArrowUpRight aria-hidden="true" size={16} />
          </a>
        )}
        <span>{hosted ? 'Browser simulation' : 'Independent local sandbox'} · No real funds</span>
      </footer>
    </div>
  )
}

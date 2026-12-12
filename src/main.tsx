import { lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { load, type Snapshot } from './api'
import { hosted } from './hosted'
import { fresh, stamp } from './app/units'
import './theme.css'

const Landing = lazy(() => import('./Landing'))
const App = lazy(() => import('./App'))

// Vault inventory includes accrued earnings and excludes queued liabilities.
// Keep the valuation in micro-GNOT, truncating only at the two-decimal display.
function headline(vault: Snapshot['vaults'][number], price: number) {
  if (!vault || ![vault.gns, vault.wrapped, price].every((n) => Number.isSafeInteger(n) && n >= 0)) return
  const micro = (BigInt(vault.gns) * BigInt(price)) / 1_000_000n + BigInt(vault.wrapped)
  if (micro > 0n && micro < 10_000n) return '<0.01'
  const whole = (micro / 1_000_000n).toLocaleString('en-US')
  const cents = String((micro % 1_000_000n) / 10_000n).padStart(2, '0')
  return whole + '.' + cents
}

function Home() {
  const [state, set] = useState<Snapshot>()
  useEffect(() => {
    if (hosted) document.title = 'Atlas · Liquidity simulator'
    let active = true
    let updating = false
    async function refresh() {
      if (document.hidden || updating) return
      updating = true
      try {
        const next = await load()
        if (active) set(next)
      } catch {
        if (active) set(undefined)
      } finally {
        updating = false
      }
    }
    void refresh()
    const timer = setInterval(refresh, 15_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const stale = !state || !fresh(state)
  const market =
    state && Number.isSafeInteger(state.tick)
      ? {
          wide: stale ? undefined : headline(state.vaults[0], state.price),
          active: stale ? undefined : headline(state.vaults[1], state.price),
          seeded: state.seeded,
          tick: state.tick,
          time: stamp(state.now),
          priceTime: state.observed > 0 ? stamp(state.observed) : undefined,
          stale,
        }
      : undefined
  return <Landing market={market} realmUrl={state?.realmUrl ?? '/app/docs#integrations'} />
}

createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<p role="status">Opening Atlas…</p>}>
    {location.pathname.startsWith('/app') ? <App /> : <Home />}
  </Suspense>,
)

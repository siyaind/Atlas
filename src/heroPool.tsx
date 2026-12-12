import { memo, useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'

const tau = Math.PI * 2
const fixed = (value: number) => Math.round(value * 10) / 10
const gap = Math.PI / 2 + 0.23
const from = gap + 0.41
const to = gap - 0.41 + tau
const crest = 0.23

// Orthographic projection of a cut torus. Each layer is a slice between
// the inner and outer walls. The walls taper towards the top and bottom.
function point(t: number, z: number, edge: number) {
  const width = 35 + 62 * Math.sqrt(1 - z * z)
  const radius = 191 + width * edge + 6 * Math.cos(t * 3 + z)
  const height = 120 * z + (17 + edge * 9) * Math.sin(2 * t + 0.8 + z * 0.7)
  return [fixed(radius * Math.cos(t)), fixed(radius * 0.476 * Math.sin(t) - height)]
}

function arc(z: number, edge: number, begin = from, end = to) {
  const count = 18
  const step = (end - begin) / count
  let path = point(begin, z, edge).join(',')
  for (let i = 1; i <= count; i++) {
    const t = begin + i * step
    const [x1, y1] = point(t - step, z, edge)
    const [x2, y2] = point(t, z, edge)
    const [mx, my] = point(t - step / 2, z, edge)
    path += 'Q' + fixed(2 * mx - (x1 + x2) / 2) + ',' + fixed(2 * my - (y1 + y2) / 2) + ' ' + x2 + ',' + y2
  }
  return path
}

function slice(z: number) {
  return 'M' + arc(z, 1) + 'L' + arc(z, -1, to, from) + 'Z'
}

const Cage = memo(function Cage({ top }: { top: boolean }) {
  const end = top ? 1 : -crest
  return (
    <g>
      {Array.from({ length: 30 }, (_, i) => {
        // Tighter spacing at each lip preserves continuity as the torus narrows.
        const f = top ? i / 29 : 1 - i / 29
        const z = (top ? 1 : -1) * (crest + (1 - crest) * (f + f * f - f * f * f))
        return (
          <path
            key={i}
            d={slice(z)}
            fill="url(#atlas-frost)"
            fillOpacity={i === 29 ? 0.36 : 0.29}
            stroke="url(#atlas-steel)"
            strokeOpacity={i % 5 === 0 || i === 29 ? 0.98 : 0.73}
            strokeWidth={i % 5 === 0 || i === 29 ? 1.2 : 0.8}
          />
        )
      })}
      {Array.from({ length: top ? 8 : 15 }, (_, i) => (
        <path
          key={i}
          d={'M' + arc(end, 1 - ((i + 1) * 2) / (top ? 9 : 16))}
          fill="none"
          stroke="url(#atlas-steel)"
          strokeOpacity=".5"
          strokeWidth=".8"
        />
      ))}
      {Array.from({ length: 81 }, (_, i) => {
        const t = from + (i * (to - from)) / 80
        return (
          <path
            key={i}
            d={'M' + point(t, end, -1) + 'L' + point(t, end, 1)}
            stroke="#e7f7ff"
            strokeWidth={i % 4 === 0 ? 1 : 0.65}
            opacity={i % 4 === 0 ? 0.33 : 0.14}
          />
        )
      })}
    </g>
  )
})

const ActiveBand = memo(function ActiveBand() {
  return (
    <g>
      <path d={slice(0)} fill="#bcff41" opacity=".44" filter="url(#atlas-blur)" />
      {Array.from({ length: 17 }, (_, i) => {
        const z = (i / 8 - 1) * 0.16
        return (
          <path
            key={i}
            d={slice(z)}
            fill="url(#atlas-phosphor)"
            fillOpacity=".58"
            stroke="url(#atlas-lime)"
            strokeWidth={i % 4 === 0 ? 1.5 : 1}
          />
        )
      })}
      {Array.from({ length: 19 }, (_, i) => (
        <path
          key={i}
          d={'M' + arc(0.16, 1 - (i + 1) / 10)}
          stroke="#ebff94"
          opacity=".68"
          strokeWidth=".8"
          fill="none"
        />
      ))}
    </g>
  )
})

const PoolObject = memo(function PoolObject() {
  return (
    <g>
      <g className="lp-lower">
        <Cage top={false} />
      </g>
      <ActiveBand />
      <g className="lp-upper">
        <Cage top />
      </g>
    </g>
  )
})

function PoolDiagram({ tick }: { tick: number }) {
  // Project the current tick onto the same surface used for the contour lines.
  // ±200 maps exactly to the upper and lower edges of the active band.
  const spill = Math.max(0, Math.abs(tick) - 200)
  const z = (tick * 0.16) / 200 + Math.sign(tick) * spill * 0.0013
  const [markerX, surfaceY] = point(1.02 + tick * 0.00048, z, 1)
  const markerY = fixed(151 * Math.sqrt(1 - (markerX / 342) ** 2))
  const offset = fixed(surfaceY - markerY)

  return (
    <svg
      viewBox="0 0 760 610"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="A cutaway pool with layers of liquidity. The bright middle band earns fees while the orbiting price marker stays in range."
    >
      <defs>
        <linearGradient id="atlas-steel">
          <stop stopColor="#83aaea" />
          <stop offset=".18" stopColor="#edf6ff" />
          <stop offset=".39" stopColor="#6c829d" />
          <stop offset=".59" stopColor="#50647e" />
          <stop offset=".86" stopColor="#f0f7ff" />
          <stop offset="1" stopColor="#95b2d5" />
        </linearGradient>
        <linearGradient id="atlas-frost" x2=".92" y2=".38">
          <stop stopColor="#344659" />
          <stop offset=".34" stopColor="#0c1219" />
          <stop offset=".74" stopColor="#203140" />
          <stop offset="1" stopColor="#111922" />
        </linearGradient>
        <linearGradient id="atlas-lime">
          <stop stopColor="#edffa7" />
          <stop offset=".28" stopColor="#c7ff39" />
          <stop offset=".52" stopColor="#88ce26" />
          <stop offset=".84" stopColor="#ddff83" />
          <stop offset="1" stopColor="#a2e222" />
        </linearGradient>
        <linearGradient id="atlas-phosphor" x2=".82" y2=".65">
          <stop stopColor="#749c15" />
          <stop offset=".35" stopColor="#29410e" />
          <stop offset=".63" stopColor="#7baa15" />
          <stop offset="1" stopColor="#426309" />
        </linearGradient>
        <radialGradient id="atlas-bead" cx=".35" cy=".26" r=".77">
          <stop stopColor="white" />
          <stop offset=".38" stopColor="#f2ffcb" />
          <stop offset=".71" stopColor="#ceff58" />
          <stop offset="1" stopColor="#75a117" />
        </radialGradient>
        <radialGradient id="atlas-halo">
          <stop stopColor="#cbfc50" stopOpacity=".65" />
          <stop offset="1" stopColor="#baff37" stopOpacity="0" />
        </radialGradient>
        <filter id="atlas-blur" x="-.4" y="-.65" width="1.8" height="2.3">
          <feGaussianBlur stdDeviation="19" />
        </filter>
      </defs>
      <g transform="translate(380 307) rotate(-20)">
        <ellipse
          cx="0"
          cy="0"
          rx="324"
          ry="170"
          stroke="#aec4d4"
          strokeDasharray="1 8"
          opacity=".55"
          fill="none"
        />
        <g className="lp-orbit" style={{ transform: 'translateY(' + offset + 'px)' }}>
          <path d="M-342 0A342 151 0 0 1 342 0" fill="none" stroke="#d3dfec" opacity=".44" />
        </g>
        <path d="M0 -290V290 M-374 0H374" fill="none" stroke="#c6d2d9" strokeDasharray="3 6" opacity=".32" />
        <PoolObject />
        <g className="lp-orbit" style={{ transform: 'translateY(' + offset + 'px)' }}>
          <path d="M-342 0A342 151 0 0 0 342 0" fill="none" stroke="#f1f8de" opacity=".89" />
          <path
            d="M-342 0A342 151 0 0 0 342 0"
            fill="none"
            stroke="#cafa52"
            opacity=".9"
            strokeWidth="2"
            strokeDasharray="54 780"
            className="lp-pulse"
          />
          <g className="lp-orbit" style={{ transform: 'translate(' + markerX + 'px,' + markerY + 'px)' }}>
            <circle r="47" fill="url(#atlas-halo)" />
            <circle r="18" stroke="#dfff88" opacity=".65" fill="none" />
            <circle r="11" fill="url(#atlas-bead)" />
          </g>
        </g>
      </g>
    </svg>
  )
}

export default function HeroPool() {
  const [tick, setTick] = useState(0)
  const [paused, setPaused] = useState(false)
  const [visible, setVisible] = useState(false)
  const [reduced, setReduced] = useState(false)
  const figure = useRef<HTMLElement>(null)
  const diagram = useRef<HTMLDivElement>(null)
  const earns = tick >= -200 && tick < 200
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(motion.matches)
    sync()
    motion.addEventListener('change', sync)
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    if (figure.current) observer.observe(figure.current)
    return () => {
      observer.disconnect()
      motion.removeEventListener('change', sync)
    }
  }, [])
  const playing = !paused && visible && !reduced
  return (
    <figure ref={figure} className={'lp-pool' + (playing ? ' is-moving' : '')}>
      <div
        className="lp-space"
        onPointerMove={(event) => {
          if (!playing || event.pointerType !== 'mouse' || !diagram.current) return
          const bounds = event.currentTarget.getBoundingClientRect()
          const x = (event.clientX - bounds.left) / bounds.width - 0.5
          const y = (event.clientY - bounds.top) / bounds.height - 0.5
          diagram.current.style.transform =
            'rotateY(' + x * 11 + 'deg) rotateX(' + -y * 13 + 'deg) translate(' + x * 12 + 'px,' + y * 8 + 'px)'
        }}
        onPointerLeave={() => {
          if (diagram.current) diagram.current.style.transform = ''
        }}
      >
        <div ref={diagram} className="lp-diagram">
          <PoolDiagram tick={tick} />
        </div>
        <span className="lp-cross lp-cross-a" aria-hidden="true">
          +
        </span>
        <span className="lp-cross lp-cross-b" aria-hidden="true">
          +
        </span>
        <span className="lp-cross lp-cross-c" aria-hidden="true">
          +
        </span>
        {!reduced && (
          <button
            type="button"
            className="lp-motion"
            aria-label={paused ? 'Play pool animation' : 'Pause pool animation'}
            onClick={() => setPaused((value) => !value)}
          >
            {paused ? <Play size={14} /> : <Pause size={14} />}
          </button>
        )}
      </div>
      <figcaption className="lp-control">
        <div className="lp-key">
          <span className="lp-current">
            <label htmlFor="lp-tick">Illustrative tick</label>{' '}
            <output htmlFor="lp-tick">
              {tick > 0 ? '+' : ''}
              {tick}
            </output>
          </span>
          <span data-earning={earns}>{earns ? 'In range · earning fees' : 'Out of range · no fees'}</span>
        </div>
        <input
          type="range"
          id="lp-tick"
          min="-500"
          max="500"
          value={tick}
          step="10"
          aria-describedby="lp-band"
          aria-valuetext={tick + (earns ? ', in range, earning fees' : ', out of range, no fees')}
          onChange={(e) => setTick(e.currentTarget.valueAsNumber)}
        />
        <div className="lp-axis">
          <span>−500</span>
          <span id="lp-band">Active band · −200 ≤ tick &lt; +200</span>
          <span>+500</span>
        </div>
      </figcaption>
    </figure>
  )
}

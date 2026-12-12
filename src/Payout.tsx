import { useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import examples from '../fixtures/priority.json'
import './heroPayout.css'

type PayoutProps = {
  recovery?: number
  onRecoveryChange?: (value: number) => void
  table?: boolean
}

// This illustrative series uses whole GNOT only. No live funds or quotes enter this view.
const maximum = 260
const cap = 103
const principal = 100
const pct = (value: number) => (100 * value) / maximum + '%'
const change = (value: number) => (value > principal ? '+' : '') + (value - principal)

export default function Payout({ recovery, onRecoveryChange, table = true }: PayoutProps) {
  const id = useId()
  const [selected, setSelected] = useState(examples[2].recovery)
  const amount = recovery ?? selected
  const senior = Math.min(amount, cap)
  const junior = amount - senior
  function select(value: number) {
    setSelected(value)
    onRecoveryChange?.(value)
  }

  return (
    <section className="atlas-payout" aria-label="Illustrative priority payouts">
      <div className="ap-legend">
        <div>
          <span>Senior</span>
          <strong>
            {senior} <small>GNOT</small>
          </strong>
          <em>{change(senior)} net</em>
        </div>
        <div>
          <span>Junior</span>
          <strong>
            {junior} <small>GNOT</small>
          </strong>
          <em>{change(junior)} net</em>
        </div>
      </div>
      <div className="ap-plot" aria-hidden="true">
        <span className="ap-axis">
          <span>Payout · </span>GNOT
        </span>
        <span className="ap-threshold" style={{ left: pct(100) }}>
          100
        </span>
        <span className="ap-threshold" style={{ left: pct(203) }}>
          203
        </span>
        <svg viewBox="0 0 260 180" preserveAspectRatio="none" width="100%" height="100%" fill="none">
          <path stroke="var(--line)" d="M0 30H260M0 80H260M0 130H260M0 180H260" />
          <path stroke="var(--muted)" strokeDasharray="2 4" d="M100 0V180M203 0V180" opacity=".65" />
          <path stroke="var(--blue)" strokeWidth="2.5" d="M0 180H103L260 23" />
          <path stroke="var(--accent)" strokeWidth="2.5" d="M0 180L103 77H260" />
          <line stroke="var(--text)" opacity=".8" x1={amount} x2={amount} y1="0" y2="180" />
        </svg>
        <i className="ap-dot" style={{ left: pct(amount), bottom: senior / 1.8 + '%' }} />
        <i className="ap-dot" style={{ left: pct(amount), bottom: junior / 1.8 + '%' }} />
        <div className="ap-scale">
          <span>0</span>
          <span>130</span>
          <span>260</span>
        </div>
      </div>
      <div className="ap-label">
        <label htmlFor={id}>Net recovery</label> <output htmlFor={id}>{amount} GNOT</output>
      </div>
      <input
        id={id}
        type="range"
        min="0"
        max={maximum}
        step="1"
        value={amount}
        aria-valuetext={
          amount + ' GNOT recovered. Senior receives ' + senior + ', junior receives ' + junior + ' GNOT.'
        }
        onChange={(e) => select(e.currentTarget.valueAsNumber)}
      />
      <p className="ap-note">
        Each side starts with 100 GNOT. Senior receives up to 103 first. Junior loses principal below 203
        recovered, senior below 100.
      </p>
      {table && (
        <details>
          <summary>
            Compare five outcomes <ChevronDown size={16} aria-hidden="true" />
          </summary>
          <table>
            <caption>
              Cash flows in GNOT. Both investors pay 100 at entry. Select a recovery to plot the payouts.
            </caption>
            <thead>
              <tr>
                <th scope="col">Recovery</th>
                <th scope="col">Senior</th>
                <th scope="col">Junior</th>
              </tr>
            </thead>
            <tbody>
              {examples.map((item) => (
                <tr key={item.recovery}>
                  <th scope="row">
                    <button
                      onClick={() => select(item.recovery)}
                      type="button"
                      aria-pressed={item.recovery === amount}
                      aria-label={'Plot ' + item.recovery + ' GNOT recovery'}
                    >
                      {item.recovery}
                    </button>
                  </th>
                  <td>{item.senior}</td>
                  <td>{item.junior}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  )
}

import { createContext, useContext, useId, useState, type ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { actors, type Account, type Snapshot } from '../api'
import { Segments, names, type Row } from './primitives'
import { fmt, parse, raw } from './units'
export type Action = {
  op: string
  title: string
  args: number[]
  risk: string
  rows: Row[]
  href?: string
  invalid?: string | false
  disabled?: boolean
  primary?: boolean
  condensed?: boolean
}

export type Workspace = {
  s: Snapshot
  actor: number
  me: Account
  submit: (action: Action) => void
  inspect: (hash: string) => void
}
export const Context = createContext<Workspace | null>(null)
export const useDesk = () => useContext(Context)!

export function useAmount(initial = 0, type: 'integer' | 'token' | 'signed' = 'token') {
  const [text, setText] = useState(type === 'token' ? raw(initial) : String(initial))
  return { text, setText, type, n: parse(text, type) }
}
type Amount = { text: string; n: number; setText: (text: string) => void; type: 'token' | 'integer' | 'signed' }
export function useMinimum(quote: number): Amount {
  const [override, setOverride] = useState<string>()
  const text = override ?? raw(quote)
  return { text, n: parse(text), setText: setOverride, type: 'token' }
}
export function Field({
  id,
  label,
  unit,
  field,
  max,
  hint,
}: {
  id: string
  label: ReactNode
  unit: string
  field: Amount
  max?: number
  hint?: ReactNode
}) {
  const uid = useId()
  const error = !Number.isSafeInteger(field.n) && field.text !== ''
  return (
    <div className="a-field">
      <div>
        <label htmlFor={uid}>{label}</label>
        {max != null && Number.isSafeInteger(max) && max >= 0 && (
          <button type="button" onClick={() => field.setText(field.type === 'token' ? raw(max) : String(max))}>
            Max {field.type === 'token' ? fmt(max) : max}
          </button>
        )}
      </div>
      <div className="a-input">
        <input
          id={uid}
          data-testid={id}
          autoComplete="off"
          spellCheck={false}
          inputMode={field.type === 'integer' ? 'numeric' : field.type === 'signed' ? 'text' : 'decimal'}
          value={field.text}
          onChange={(e) => field.setText(e.target.value.trim())}
          aria-invalid={error}
          aria-describedby={hint || error ? uid + '-hint' : undefined}
        />
        <span>{unit}</span>
      </div>
      {(hint || error) && (
        <small id={uid + '-hint'} className={error ? 'a-danger' : ''}>
          {error
            ? field.type === 'token'
              ? 'Use a nonnegative amount with up to six decimals.'
              : 'Enter a valid integer.'
            : hint}
        </small>
      )}
    </div>
  )
}
export function Select({
  id,
  label,
  options,
  value,
  change,
}: {
  id: string
  label: string
  options: string[]
  value: number
  change: (n: number) => void
}) {
  return (
    <label className="a-field">
      {label}
      <select data-testid={id} value={value} onChange={(e) => change(Number(e.target.value))}>
        {options.map((name, i) => (
          <option key={i} value={i}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Counterparty({ id, label, value, change }: Omit<Parameters<typeof Select>[0], 'options'>) {
  return <Select id={id} label={label} options={actors} value={value} change={change} />
}
export function MarketTabs({ id, change }: { id: number; change: (id: number) => void }) {
  function choose(v: number) {
    const url = new URL(location.href)
    url.searchParams.set('v', String(v))
    history.replaceState(null, '', url)
    change(v)
  }
  return <Segments label="Vault market" values={names} value={id} onChange={choose} />
}
export function Review(props: Action) {
  const { submit } = useDesk()
  const { op, title, args, invalid, disabled, primary = true, condensed } = props
  const problem = args.some((n) => !Number.isSafeInteger(n)) ? 'Check each amount.' : invalid
  return (
    <>
      <button
        type="button"
        data-testid={'review-' + op}
        className={'a-btn' + (primary ? ' a-primary' : '') + (condensed ? ' a-small' : ' a-wide')}
        disabled={Boolean(disabled || problem)}
        onClick={() => submit(props)}
      >
        {condensed ? (
          title
        ) : (
          <>
            Review · {title} <ArrowUpRight size={16} aria-hidden="true" />
          </>
        )}
      </button>
      {problem && !condensed && (
        <small className="a-hint" role="status">
          {problem}
        </small>
      )}
    </>
  )
}
export function Fields({ children }: { children: ReactNode }) {
  return <div className="a-fields">{children}</div>
}

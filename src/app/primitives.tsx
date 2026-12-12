import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Info,
  X,
} from 'lucide-react'

export type Child = ReactNode
export type Row = [term: Child, value: Child]
export type Tone = 'positive' | 'warn' | 'danger' | 'subtle' | 'blue'
export const names = ['Wide', 'Active'] as const
export const pathFor = (id: number) => '/app/vaults/' + names[id].toLowerCase()

export function Title({
  children,
  label,
  intro,
  tools,
}: {
  children: Child
  label: string
  intro?: Child
  tools?: Child
}) {
  return (
    <div className="a-title">
      <div>
        <div className="a-eyebrow">{label}</div>
        <h1>{children}</h1>
        {intro && <p>{intro}</p>}
      </div>
      {tools && <div className="a-actions">{tools}</div>}
    </div>
  )
}

export function Panel({
  title,
  detail,
  tools,
  children,
  id,
  className = '',
}: {
  title?: Child
  detail?: Child
  tools?: Child
  children: Child
  id?: string
  className?: string
}) {
  return (
    <section id={id} className={'a-panel ' + className}>
      {(title || tools) && (
        <div className="a-head">
          <div>
            {title && <h2>{title}</h2>}
            {detail && <p>{detail}</p>}
          </div>
          {tools && <div className="a-actions">{tools}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function Stat({
  name,
  children,
  hint,
  test,
}: {
  name: Child
  children: Child
  hint?: Child
  test?: string
}) {
  return (
    <div className="a-stat">
      <div>{name}</div>
      <strong data-testid={test}>{children}</strong>
      {hint && <span>{hint}</span>}
    </div>
  )
}

export function Facts({ rows }: { rows: Row[] }) {
  return (
    <dl className="a-facts">
      {rows.map(([term, value], i) => (
        <div key={i}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Badge({ tone = 'subtle', children }: { tone?: Tone; children: Child }) {
  return <span className={'a-badge a-' + tone}>{children}</span>
}

export function Callout({ tone = 'blue', children }: { tone?: Tone; children: Child }) {
  const Icon = tone === 'warn' || tone === 'danger' ? AlertTriangle : Info
  return (
    <div className={'a-note a-' + tone} role={tone === 'danger' ? 'alert' : undefined}>
      <Icon size={16} aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}

export function Help({ title, children }: { title: string; children: Child }) {
  return (
    <details className="a-help">
      <summary>
        <CircleHelp size={15} aria-hidden="true" />
        {title}
      </summary>
      <div>{children}</div>
    </details>
  )
}

export function Pair({ id }: { id: number }) {
  return (
    <a href={pathFor(id)} className="a-pair">
      <span className="a-symbols" aria-hidden="true">
        <span>G</span>
        <span>w</span>
      </span>
      <span>
        <b>GNS / wGNOT</b>
        <small>{names[id]} range</small>
      </span>
    </a>
  )
}

export function Table({
  name,
  columns,
  rows,
  empty = 'No records yet.',
  limit = 8,
}: {
  name: string
  columns: string[]
  rows: Child[][]
  empty?: Child
  limit?: number
}) {
  const [index, setIndex] = useState(0)
  const pages = Math.ceil(rows.length / limit)
  const page = Math.max(0, Math.min(index, pages - 1))
  if (!rows.length) return <div className="a-empty">{empty}</div>
  return (
    <>
      <div className="a-scroll" role="region" aria-label={name} tabIndex={0}>
        <table className={'a-table' + (columns.length > 3 ? ' a-responsive' : '')}>
          <caption className="a-sr">{name}</caption>
          <thead>
            <tr>
              {columns.map((column, i) => (
                <th key={i} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(page * limit, (page + 1) * limit).map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td data-label={columns[c]} key={c}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="a-pager">
          <span>
            {page * limit + 1}–{Math.min((page + 1) * limit, rows.length)} of {rows.length}
          </span>
          <button
            className="a-icon"
            aria-label="Previous page"
            disabled={!page}
            onClick={() => setIndex(page - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="a-icon"
            aria-label="Next page"
            disabled={page + 1 === pages}
            onClick={() => setIndex(page + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </>
  )
}

export function Segments({
  label,
  values,
  value,
  onChange,
}: {
  label: string
  values: readonly string[]
  value: number
  onChange: (v: number) => void
}) {
  return (
    <div className="a-tabs" role="group" aria-label={label}>
      {values.map((name, i) => (
        <button key={name} type="button" aria-pressed={i === value} onClick={() => onChange(i)}>
          {name}
        </button>
      ))}
    </div>
  )
}

export function Drawer({
  title,
  label,
  children,
  close,
  busy = false,
}: {
  title: string
  label: string
  children: Child
  close: () => void
  busy?: boolean
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    const prior = document.activeElement
    el.showModal()
    return () => {
      el.close()
      if (prior instanceof HTMLElement && prior.isConnected) prior.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    const pane = dialog.current?.querySelector<HTMLElement>('.a-sheet-body')
    if (pane) pane.scrollTop = 0
    dialog.current?.querySelector('h2')?.focus({ preventScroll: true })
  }, [title])
  return (
    <dialog
      className="a-sheet"
      ref={dialog}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current && !busy) close()
      }}
    >
      <div>
        <div className="a-sheet-head">
          <div>
            <div className="a-eyebrow">{label}</div>
            <h2 tabIndex={-1} id={id}>
              {title}
            </h2>
          </div>
          <button className="a-icon" type="button" aria-label="Close" disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        </div>
        <div className="a-sheet-body">{children}</div>
      </div>
    </dialog>
  )
}

export function LinkButton({
  href,
  children,
  primary = false,
  down = false,
}: {
  href: string
  children: Child
  primary?: boolean
  down?: boolean
}) {
  const Arrow = down ? ArrowDownLeft : ArrowUpRight
  return (
    <a href={href} className={'a-btn' + (primary ? ' a-primary' : '')}>
      {children}
      <Arrow size={16} aria-hidden="true" />
    </a>
  )
}

// src/pointzero/views/design-system/Entry.jsx — one component's entry on the library page.
//
// Every entry has the same parts in the same order (phase 3 plan §2): name,
// purpose and labels; live examples; when to use it; do and don't; keyboard,
// screen readers and sizes; tokens; and the Reuse row. The data is in
// catalog/*.js; this file only lays it out.

import { createElement } from 'react'
import { Check, X } from 'lucide-react'
import { Chip } from '../../design/components/Badge.jsx'

const RELEVANCE = { R: 'Recommended for PointZero', C: 'Included for completeness' }

function List({ items }) {
  if (!items?.length) return <p className="text-body text-ink-soft">None.</p>
  return <ul className="flex list-disc flex-col gap-1.5 pl-5 text-body text-ink">{items.map((t) => <li key={t}>{t}</li>)}</ul>
}

function Sub({ children }) {
  return <h4 className="mt-10 mb-3 text-body font-semibold text-title">{children}</h4>
}

function Overline({ children }) {
  return <p className="mb-2 text-overline text-ink-soft">{children}</p>
}

export function Stage({ children, label = null, className = '' }) {
  return (
    <div className={`rounded-md bg-canvas p-6 ${className}`}>
      {label && <p className="mb-4 text-overline text-ink-soft">{label}</p>}
      {children}
    </div>
  )
}

/** A demo with its caption below, for rows of variants and states. */
export function Cell({ caption, children }) {
  return (
    <div className="flex flex-col items-start gap-2">
      {children}
      <span className="text-caption font-normal text-ink-soft">{caption}</span>
    </div>
  )
}

function DoDont({ kind, item }) {
  const good = kind === 'do'
  return (
    <div className="overflow-hidden rounded-card border border-line bg-page">
      {item.Demo && <div className="flex min-h-24 flex-wrap items-center gap-3 bg-canvas p-6">{createElement(item.Demo)}</div>}
      <p className={`flex gap-2.5 border-t-[3px] px-4 py-3 text-caption font-normal text-ink ${good ? 'border-success' : 'border-error-accent'}`}>
        <strong className={`inline-flex shrink-0 items-center gap-1.5 font-semibold ${good ? 'text-success' : 'text-error'}`}>
          {good ? <Check size={16} strokeWidth={1.5} aria-hidden="true" /> : <X size={16} strokeWidth={1.5} aria-hidden="true" />}
          {good ? 'Do' : "Don't"}
        </strong>
        <span>{item.text}</span>
      </p>
    </div>
  )
}

function Rows({ rows }) {
  return (
    <table className="w-full border-collapse text-left text-caption font-normal text-ink">
      <tbody>
        {rows.filter(([, v]) => v != null && (!Array.isArray(v) || v.length)).map(([k, v]) => (
          <tr key={k} className="border-b border-line last:border-b-0">
            <th scope="row" className="w-44 py-3 pr-4 align-top font-semibold text-heading">{k}</th>
            <td className="py-3 align-top">{Array.isArray(v) ? v.join(', ') : v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Entry({ entry }) {
  const pageOnly = entry.status === 'Page only'
  return (
    <section id={`c-${entry.id}`} aria-labelledby={`c-${entry.id}-h`} className="scroll-mt-24 border-t border-line pt-8">
      <div className="flex flex-wrap items-center gap-3">
        <h3 id={`c-${entry.id}-h`} className="text-h2 text-heading">{entry.name}</h3>
        <Chip tone={entry.relevance === 'R' ? 'primary' : 'neutral'}>{RELEVANCE[entry.relevance]}</Chip>
        <Chip>{entry.status}{entry.source ? `: ${entry.source}` : ''}</Chip>
      </div>
      <p className="mt-2 max-w-[68ch] text-body text-ink">{entry.purpose}</p>
      {entry.why && <p className="mt-1 max-w-[68ch] text-caption font-normal text-ink-soft">Why it exists: {entry.why}</p>}

      {entry.Demo && (
        <>
          <Sub>{pageOnly ? 'Illustration' : 'Examples, variants and states'}</Sub>
          {pageOnly && <p className="-mt-1 mb-3 text-caption font-normal text-ink-soft">A picture of the pattern. PointZero screens do not use it, so it is not offered as a component.</p>}
          {createElement(entry.Demo)}
        </>
      )}

      <Sub>When to use it</Sub>
      <div className="grid gap-6 pg-md:grid-cols-2">
        <div><Overline>Use it</Overline><List items={entry.use} /></div>
        <div><Overline>Use something else</Overline><List items={entry.avoid} /></div>
      </div>

      {(entry.do || entry.dont) && (
        <>
          <Sub>Do and don't</Sub>
          <div className="grid gap-6 pg-md:grid-cols-2">
            {entry.do && <DoDont kind="do" item={entry.do} />}
            {entry.dont && <DoDont kind="dont" item={entry.dont} />}
          </div>
        </>
      )}

      <Sub>Keyboard, screen readers and sizes</Sub>
      <Rows rows={[['Keyboard', entry.keyboard], ['Screen readers', entry.screenReader], ['Responsive', entry.responsive], ['Variants', entry.variants]]} />

      {entry.tokens?.length > 0 && (
        <>
          <Sub>Tokens used</Sub>
          <div className="flex flex-wrap gap-2">{entry.tokens.map((t) => <code key={t}>{t}</code>)}</div>
        </>
      )}

      <Sub>Reuse</Sub>
      <Rows rows={[['Built from', entry.builtFrom?.length ? entry.builtFrom : 'Nothing else: a primitive'], ['Used by', entry.usedBy?.length ? entry.usedBy : 'No screen yet'], ['Not for', entry.notFor]]} />
    </section>
  )
}

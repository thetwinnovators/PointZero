// src/pointzero/views/path/OutputSample.jsx — what an output looks like,
// from the made-up sample project (CP-9): a small preview on each picker
// card, and the full example in a dialog. Always marked as a sample.

import { X } from 'lucide-react'
import { Dialog } from '../../design/components/Dialog.jsx'
import Button from '../../design/components/Button.jsx'
import { outputOf } from '../../core/outputs.js'
import { outputIcon } from './outputIcons.js'
import { SAMPLE_PROJECT, sampleOf } from '../../core/outputSamples.js'

const Tag = ({ children }) => (
  <span className="ml-2 inline-block rounded-sm border border-line bg-subtle px-1.5 text-caption font-medium text-ink">{children}</span>
)

/** The sample content; `compact` shows the first few entries only, as a thumbnail. */
export function SampleView({ outputKey, compact = false }) {
  const s = sampleOf(outputKey)
  if (!s) return null
  const n = compact ? 3 : Infinity
  const text = compact ? 'text-caption' : 'text-body'
  if (s.kind === 'text') return <div className={`flex flex-col gap-1 ${text} text-ink`}>{s.lines.slice(0, n).map((l) => <p key={l}>{l}</p>)}</div>
  if (s.kind === 'list' || s.kind === 'steps') {
    // Each entry on its own: the output's icon (or its number) as the bullet, the
    // title on one line, the detail under it (user, 2026-12-03: "so merged together").
    const steps = s.kind === 'steps'
    const L = steps ? 'ol' : 'ul'
    const Icon = outputIcon(outputKey)
    return (
      <div className="flex flex-col gap-2">
        <L className={`flex flex-col ${compact ? 'gap-1.5' : 'gap-3'} text-ink`}>
          {s.items.slice(0, n).map((x, i) => (
            <li key={x.title} className="flex items-start gap-2">
              {steps
                ? <span aria-hidden="true" className={`${text} w-4 shrink-0 font-semibold tabular-nums text-primary`}>{i + 1}</span>
                : <Icon size={compact ? 14 : 16} strokeWidth={1.5} aria-hidden="true" className="mt-1 shrink-0 text-primary" />}
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={`${text} font-semibold text-heading`}>{x.title}{x.tag && !compact && <Tag>{x.tag}</Tag>}</span>
                {x.text && <span className="text-caption font-normal text-ink-soft">{x.text}</span>}
              </span>
            </li>
          ))}
        </L>
        {s.note && !compact && <p className="text-caption text-ink-soft">{s.note}</p>}
      </div>
    )
  }
  if (s.kind === 'table') {
    return (
      <div className="flex flex-col gap-2">
        <table className={`w-full border-collapse ${text} text-ink`}>
          <thead><tr>{s.columns.map((c) => <th key={c} scope="col" className="border-b border-line py-1 pr-2 text-left font-semibold">{c}</th>)}</tr></thead>
          <tbody>{s.rows.slice(0, n).map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i} className="border-b border-line py-1 pr-2 align-top">{c}</td>)}</tr>)}</tbody>
        </table>
        {s.note && !compact && <p className="text-caption text-ink-soft">{s.note}</p>}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-1.5">
        {s.cells.slice(0, compact ? 4 : Infinity).map((c) => (
          <div key={c.title} className={`rounded-sm border border-line bg-page ${compact ? 'p-1' : 'p-2'}`}>
            <p className={`${text} font-semibold text-ink`}>{c.title}</p>
            <ul className={`${text} text-ink`}>{c.items.slice(0, compact ? 1 : Infinity).map((i) => <li key={i}>{i}</li>)}</ul>
          </div>
        ))}
      </div>
      {s.note && !compact && <p className="text-caption text-ink-soft">{s.note}</p>}
    </div>
  )
}

/** "See an example": the full sample in a dialog, clearly marked. */
export function ExampleDialog({ outputKey, onClose }) {
  const o = outputOf(outputKey)
  if (!o) return null
  return (
    <Dialog open pzId="path.example" onClose={onClose} title={`Example: ${o.name}`}
      description={`A sample from ${SAMPLE_PROJECT.name}, a made-up project. Your own output is built from your project.`}
      close={<Button pzId="path.example.close" variant="tertiary" size="icon" icon={X} aria-label="Close the example" title="Close" onClick={onClose} />}>
      <p className="rounded-sm border border-park-accent bg-provisional-tint px-3 py-2 text-caption font-semibold text-ink">Sample content. {SAMPLE_PROJECT.text}</p>
      <SampleView outputKey={outputKey} />
      <dl className="grid gap-2 text-caption text-ink-soft pg-sm:grid-cols-[auto_1fr]">
        <dt className="font-semibold">What it is</dt><dd>{o.description}</dd>
        <dt className="font-semibold">Good for</dt><dd>{o.goodFor}</dd>
      </dl>
    </Dialog>
  )
}

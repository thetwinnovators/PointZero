// src/pointzero/views/client/BusinessSummary.jsx — "What you have so far" in
// Business Understanding. Collapsible, and the choice is remembered in this
// browser (user, 2026-12-02). The three counts sit in the header, so they stay
// in view when it is closed; the details below are three columns, with the
// empty Canvas blocks as chips so they read at a glance.

import { useState } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import Button from '../../design/components/Button.jsx'

const OPEN_KEY = 'pz_business_summary_open'
const readOpen = () => { try { return localStorage.getItem(OPEN_KEY) !== '0' } catch { return true } }
const writeOpen = (v) => { try { localStorage.setItem(OPEN_KEY, v ? '1' : '0') } catch { /* private window: not remembered */ } }

/**
 * Each empty item offers its fix (user, 2026-12-08: no dead ends):
 * `onBlock(key)` starts a card in that Canvas block, `onAdd(section)` returns
 * the handler that starts adding to operations or stakeholders (or null),
 * `onSteps()` opens Operations, where a step's bottleneck is marked.
 */
export default function BusinessSummary({ sum, onBlock = null, onAdd = () => null, onSteps = null }) {
  const [open, setOpen] = useState(readOpen)
  const toggle = () => setOpen((o) => { writeOpen(!o); return !o })
  const counts = [['Cards', sum.cards], ['Steps', sum.steps], ['People', sum.stakeholders]]

  return (
    <section aria-labelledby="bsum-h" data-pz-id="business.summary" className="rounded-md bg-page shadow-card">
      <h3 id="bsum-h" className="text-h3 text-heading">
        <button
          type="button"
          data-pz-id="business.summary.toggle"
          aria-expanded={open}
          aria-controls="bsum-body"
          onClick={toggle}
          className="flex w-full flex-wrap items-center gap-x-6 gap-y-3 rounded-md px-6 py-4 text-left transition-colors duration-150 ease-out-soft hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <span className="flex flex-col gap-0.5">
            <span>What you have so far</span>
            <span className="text-caption font-normal text-ink-soft">
              Counted by PointZero from the entries you accepted.{sum.pending > 0 ? ` ${sum.pending} ${sum.pending === 1 ? 'draft waits' : 'drafts wait'} for review and ${sum.pending === 1 ? 'is' : 'are'} not counted.` : ''}
            </span>
          </span>
          <span className="ml-auto flex items-center gap-5">
            <span className="flex items-center gap-2">
              {counts.map(([k, v]) => (
                <span key={k} className="flex items-baseline gap-1.5 rounded-pill bg-subtle px-3 py-1">
                  <span className="font-data text-body font-semibold text-ink">{v}</span>
                  <span className="text-caption font-normal text-ink-soft">{k}</span>
                </span>
              ))}
            </span>
            <ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" className={`shrink-0 text-ink transition-transform duration-200 ease-out-soft ${open ? 'rotate-180' : ''}`} />
            <span className="sr-only">{open ? 'Hide details' : 'Show details'}</span>
          </span>
        </button>
      </h3>

      {open && (
        <div id="bsum-body" className="grid gap-6 border-t border-line px-6 py-5 md:grid-cols-3">
          <Column title="Canvas blocks with nothing yet" n={sum.emptyBlocks.length}>
            {sum.emptyBlocks.length ? (
              <ul className="flex flex-wrap gap-1.5">
                {sum.emptyBlocks.map((b) => (
                  <li key={b.key ?? b.label}>
                    {onBlock ? (
                      <button type="button" data-pz-id="business.summary.block" data-pz-entity-id={b.key} onClick={() => onBlock(b.key)}
                        aria-label={`Add a card to ${b.label}`} title={`Add a card to ${b.label}`}
                        className="inline-flex items-center gap-1 rounded-pill border border-line px-2.5 py-0.5 text-caption font-normal text-primary transition-colors duration-150 hover:border-primary hover:bg-primary-tint">
                        <Plus size={14} strokeWidth={1.5} aria-hidden="true" />{b.label}
                      </button>
                    ) : <span className="rounded-pill border border-line px-2.5 py-0.5 text-caption font-normal text-ink-soft">{b.label}</span>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-body text-ink">None: every block has a card.</p>}
          </Column>
          <Column title="Who you have not heard from" n={sum.notHeard.length}>
            {sum.notHeard.length
              ? <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-ink">{sum.notHeard.map((p) => <li key={p.id}>{p.text}</li>)}</ul>
              : sum.stakeholders ? <p className="text-body text-ink">You have heard from everyone listed.</p> : (
                <Empty text="No stakeholders yet." start={onAdd('stakeholders')} label="Add a stakeholder" entity="stakeholders" />
              )}
          </Column>
          <Column title="Likely bottlenecks" n={sum.bottlenecks.length}>
            {sum.bottlenecks.length
              ? <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-ink">{sum.bottlenecks.map((p) => <li key={p.id}>{p.text}: {p.bottleneck}</li>)}</ul>
              : sum.steps ? (
                <div className="flex flex-col items-start gap-1">
                  <p className="text-body text-ink">None marked. Edit a step to mark one.</p>
                  {onSteps && <Button pzId="business.summary.steps" variant="tertiary" size="sm" onClick={onSteps}>Go to Operations</Button>}
                </div>
              ) : <Empty text="No steps yet." start={onAdd('operations')} label="Add a step" entity="operations" />}
          </Column>
        </div>
      )}
    </section>
  )
}

/** An empty column: the words, and the button that starts filling it. */
function Empty({ text, start, label, entity }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <p className="text-body text-ink">{text}</p>
      {start && <Button pzId="business.summary.add" data-pz-entity-id={entity} variant="tertiary" size="sm" icon={Plus} onClick={start}>{label}</Button>}
    </div>
  )
}

function Column({ title, n, children }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="flex items-center gap-2 text-body font-semibold text-ink">
        {title}
        <span className="rounded-pill bg-subtle px-2 font-data text-caption font-normal text-ink-soft">{n}</span>
      </h4>
      {children}
    </div>
  )
}

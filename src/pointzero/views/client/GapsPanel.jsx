// src/pointzero/views/client/GapsPanel.jsx — the gaps and conflicts PointZero
// finds in the intent map, laid out to review (user, 2026-12-08): a summary
// line, the gaps as rows that each open the intent on the map, the conflicts
// you marked, and the untested note on its own.

import { useState } from 'react'
import { AlertTriangle, ArrowRight, FlaskConical, Network, Plus, Zap } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Card, EmptyState } from '../../design/components/Misc.jsx'

const KIND_LABEL = { business: 'Business', user: 'User', ui: 'Screen or step' }
const FIRST = 6

function ShowLink() {
  return (
    <span className="inline-flex flex-shrink-0 items-center gap-1 text-caption font-semibold text-primary group-hover:underline">
      Show on map <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
    </span>
  )
}

function Stat({ label, value, tone }) {
  return (
    <div className="flex items-baseline gap-2">
      <dd className={`font-data text-h3 ${tone ?? 'text-heading'}`}>{value}</dd>
      <dt className="text-caption font-normal text-ink-soft">{label}</dt>
    </div>
  )
}

/**
 * `renderConflict(entry)` draws a conflict's own card (status, copy, delete).
 * `onOpen(id)` opens an intent's dialog, where you mark a conflict or add a
 * check: the empty notes each offer it (user, 2026-12-08: no dead ends).
 * `onAddIntent()` starts the first intent when there is none.
 */
export default function GapsPanel({ map, onShow, renderConflict = null, onOpen = null, onAddIntent = null }) {
  const [all, setAll] = useState(false)
  const gaps = map.gaps.filter((g) => g.severity === 'gap')
  const shown = all ? gaps : gaps.slice(0, FIRST)
  const textOf = new Map([...map.business, ...map.user, ...map.ui].map((e) => [e.id, e.kind === 'ui' ? `${e.screen}: ${e.text}` : e.text]))
  const { intents, untested, conflicts } = map.counts
  const hasGaps = gaps.length > 0
  const hasConflicts = map.conflicts.length > 0
  // No empty room (user, 2026-12-08: "so much wasted space"): a section with
  // nothing in it is one line under the heading; the others are stacked, each
  // the full width, so a tall conflict card leaves no hole beside the gaps.
  const empty = [
    !hasGaps && intents > 0 && 'No gaps: every intent is linked.',
  ].filter(Boolean)
  const firstIntent = [...map.business, ...map.user, ...map.ui][0] ?? null
  const firstUntested = map.gaps.find((g) => g.severity === 'untested') ?? null

  return (
    <Card as="aside" radius="md" aria-label="Gaps and conflicts" data-pz-id="users.gaps" className="flex flex-col">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 px-6 pb-4 pt-5">
        <div className="flex flex-col gap-1">
          <h3 className="text-h3 text-heading">Gaps and conflicts</h3>
          <p className="text-caption font-normal text-ink-soft">Found by PointZero from the links between accepted intents. Conflicts are the ones you marked.</p>
          {empty.map((t) => <p key={t} className="text-body text-ink">{t}</p>)}
          {/* No intents: nothing to link, so the step is the first intent (user, 2026-12-09: no dead ends). */}
          {!intents && onAddIntent && (
            <EmptyState icon={Network} title="No gaps to show yet"
              action={<Button pzId="users.gaps.add-intent" variant="secondary" size="sm" icon={Plus} onClick={() => onAddIntent()}>Add an intent</Button>}>
              Gaps are the links missing between intents. Add intents to see them.
            </EmptyState>
          )}
          {!hasConflicts && intents > 0 && (
            <EmptyState icon={Zap} title="No conflicts marked"
              action={onOpen && firstIntent && (
                <Button pzId="users.gaps.first-intent" data-pz-entity-id={firstIntent.id} variant="secondary" size="sm" iconRight={ArrowRight} onClick={() => onOpen(firstIntent.id)}>Open the first intent</Button>
              )}>
              Open an intent and use Mark a conflict when two pull against each other.
            </EmptyState>
          )}
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-1">
          <Stat label="intents" value={intents} />
          <Stat label={gaps.length === 1 ? 'gap' : 'gaps'} value={gaps.length} tone={gaps.length ? 'text-park-accent' : undefined} />
          <Stat label={conflicts === 1 ? 'conflict' : 'conflicts'} value={conflicts} />
        </dl>
      </div>

      {(hasGaps || hasConflicts) && (
      <div className="flex flex-col gap-px border-t border-line bg-line">
        {hasGaps && (
        <section aria-labelledby="users-gaps-h" className="flex flex-col gap-3 bg-page px-6 py-5">
          <h4 id="users-gaps-h" className="text-body font-semibold text-heading">Gaps to review</h4>
          {gaps.length ? (
            <>
              <ul className="grid gap-2 pg-lg:grid-cols-2">
                {shown.map((g) => (
                  <li key={g.id}>
                    <button type="button" data-pz-id="users.gap" data-pz-entity-id={g.intentId} onClick={() => onShow(g.intentId)}
                      className="group flex w-full items-start gap-3 rounded-sm border border-line bg-page px-4 py-3 text-left transition-colors hover:border-primary hover:bg-primary-tint focus-visible:border-primary">
                      <AlertTriangle size={16} strokeWidth={1.75} className="mt-0.5 flex-shrink-0 text-park-accent" aria-hidden="true" />
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="text-body font-semibold text-heading">{g.text}</span>
                        <span className="text-caption font-normal text-ink"><span className="text-ink-soft">{KIND_LABEL[g.kind] ?? 'Intent'}: </span>{g.about.length > 110 ? `${g.about.slice(0, 109)}…` : g.about}</span>
                      </span>
                      <ShowLink />
                    </button>
                  </li>
                ))}
              </ul>
              {gaps.length > FIRST && (
                <Button pzId="users.gaps.more" variant="inline" onClick={() => setAll((v) => !v)} className="self-start">
                  {all ? 'Show fewer' : `Show all ${gaps.length} gaps`}
                </Button>
              )}
            </>
          ) : null}
        </section>
        )}

        {hasConflicts && (
          <section aria-labelledby="users-conflicts-h" className="flex flex-1 flex-col gap-3 bg-page px-6 py-5">
            <h4 id="users-conflicts-h" className="text-body font-semibold text-heading">Conflicts you marked ({map.conflicts.length})</h4>
            {map.conflicts.length ? (
              <ul className="grid items-start gap-4 pg-md:grid-cols-2 pg-xl:grid-cols-3">
                {map.conflicts.map((c) => (
                  // The whole conflict card lives here, at the top, with its status,
                  // copy and delete; it used to sit under the map, out of sight
                  // (user, 2026-12-08: "this content feels hidden").
                  <li key={c.id} className="flex flex-col gap-2">
                    {renderConflict ? renderConflict(c) : (
                      <div className="flex items-start gap-3 rounded-sm border border-line px-4 py-3">
                        <Zap size={16} strokeWidth={1.75} className="mt-0.5 flex-shrink-0 text-park-accent" aria-hidden="true" />
                        <span className="text-caption font-normal text-ink">{textOf.get(c.a) ?? 'An intent'} pulls against {textOf.get(c.b) ?? 'an intent'}</span>
                      </div>
                    )}
                    <button type="button" data-pz-id="users.conflict" data-pz-entity-id={c.a} onClick={() => onShow(c.a)}
                      aria-label={`Show on map: ${textOf.get(c.a) ?? 'the first intent'}`}
                      className="group self-start rounded-sm px-1 py-0.5">
                      <ShowLink />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        )}
      </div>
      )}

      {/* Across the bottom, the full width, whatever the sides hold. */}
      {untested > 0 && (
        <section aria-label="Untested intents" data-pz-id="users.untested" className="flex items-start gap-3 rounded-b-md border-t border-line bg-tray px-6 py-4">
          <FlaskConical size={16} strokeWidth={1.75} className="mt-1 flex-shrink-0 text-primary" aria-hidden="true" />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-body text-ink"><span className="font-semibold text-heading">{untested} {untested === 1 ? 'intent has' : 'intents have'} nothing testing {untested === 1 ? 'it' : 'them'}.</span> Use Add to the register on an intent to write a check for it.</p>
            {onOpen && firstUntested && (
              <Button pzId="users.untested.open" data-pz-entity-id={firstUntested.intentId} variant="tertiary" size="sm" iconRight={ArrowRight} onClick={() => onOpen(firstUntested.intentId)}>Open the first untested intent</Button>
            )}
          </div>
        </section>
      )}
    </Card>
  )
}

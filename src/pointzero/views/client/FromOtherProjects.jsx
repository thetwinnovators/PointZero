// src/pointzero/views/client/FromOtherProjects.jsx — sources you checked in
// other projects, offered in Research sources for review (user, 2026-12-08;
// mockup approved: docs/pointzero/mockups/conflicts-and-reused-sources.html).
// Matched by keywords in code (core/reusedSources.js). They count for nothing
// until you accept one here; accepting copies it, and the copy never updates.

import { useEffect, useState } from 'react'
import { Check, ChevronRight, FolderOpen, Info, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Card } from '../../design/components/Misc.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { TextLink } from '../../design/components/TextLink.jsx'
import { loadItems } from '../../core/storage.js'
import { offeredSources, acceptedSources, acceptSource, dismissSource, removeReused, ageText } from '../../core/reusedSources.js'
import { sourceConflict } from '../../core/conflicts.js'
import { safeExternalUrl } from '../../ui/safeUrl.js'
import { showToast } from '../../ui/toastStore.js'
import ConflictCard, { ConflictPill } from './ConflictCard.jsx'

const day = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) }

function NeedsReview() {
  return <Chip className="shrink-0 font-semibold">Needs review</Chip>
}

function Quote({ text }) {
  return <blockquote className="m-0 max-w-[90ch] border-0 text-body italic text-ink">“{text}”</blockquote>
}

/** A public source by its name; otherwise the hypothesis it backed, as found. */
function Title({ r }) {
  const href = r.url ? safeExternalUrl(r.url) : null
  if (!r.title) return <span className="text-body font-semibold text-heading">{r.statement}</span>
  return href
    ? <TextLink pzId="validate.sources.reused.link" href={href} data-pz-entity-id={r.key}>{r.title}</TextLink>
    : <span className="text-body font-semibold text-heading">{r.title}</span>
}

/** `item` the project; `save(next)` stores it. */
export default function FromOtherProjects({ item, save }) {
  const [items, setItems] = useState(null)
  const [busy, setBusy] = useState(null)
  useEffect(() => {
    let live = true
    loadItems().then((list) => { if (live) setItems(list) }).catch(() => { if (live) setItems([]) })
    return () => { live = false }
  }, [])

  const offered = items ? offeredSources(item, items) : []
  const accepted = acceptedSources(item)
  if (!offered.length && !accepted.length) return null
  const clientWork = [...offered, ...accepted.map((a) => a.from ?? {})].some((r) => r.clientWork)

  async function accept(r) {
    setBusy(r.key)
    try {
      const { item: next, conflict } = acceptSource(item, r)
      await save(next)
      showToast(conflict
        ? { severity: 'warning', title: 'Accepted, with a conflict', body: `Its figure differs from ${r.differs?.file ?? r.differs?.label ?? 'a fact here'}. The conflict stays flagged until you resolve it.`, durationMs: 9000 }
        : { severity: 'success', title: 'Accepted here', body: 'A copy is kept in this project, labelled with where it came from. The original is not changed.', durationMs: 6000 })
    } finally { setBusy(null) }
  }
  async function dismiss(r) {
    setBusy(r.key)
    try {
      await save(dismissSource(item, r))
      showToast({ severity: 'info', title: 'Not offered here again', body: `It stays as it is in ${r.projectTitle}.`, durationMs: 5000 })
    } finally { setBusy(null) }
  }

  return (
    <Card as="section" radius="md" aria-labelledby="reused-h" data-pz-id="validate.sources.reused" className="px-6 py-5 transition-shadow duration-200 ease-out-soft has-[summary:hover]:shadow-raised">
      {/* Collapsed until you open it (user, 2026-12-09: "collapse this"); the count and
          Needs review stay on the closed line, so nothing waiting is hidden. */}
      <details className="group">
        <summary data-pz-id="validate.sources.reused.toggle" className="group/sum flex cursor-pointer list-none items-center gap-2 rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
          <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-primary transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" />
          <h3 id="reused-h" className="flex flex-wrap items-center gap-3 text-h3 text-heading transition-colors duration-150 group-hover/sum:text-primary">
            From your other projects ({offered.length + accepted.length}){offered.length > 0 && <NeedsReview />}
          </h3>
        </summary>
        <div className="flex flex-col gap-4 pt-4">
        <p className="max-w-[120ch] text-caption font-normal text-ink-soft">Matched on keywords and tags. They count for nothing until you accept one here. Accepting one copies it into this project; it never changes the original, and the original never updates the copy.</p>

      {offered.length > 0 && (
        // Tiled cards, as the hypotheses and questions are (user, 2026-12-09).
        <ul className="grid items-start gap-4 pg-md:grid-cols-2 pg-xl:grid-cols-3">
          {offered.map((r) => (
            <Card as="li" radius="card" interactive key={r.key} data-pz-id="validate.sources.reused.offer" data-pz-entity-id={r.key} className="flex flex-col gap-3 border border-line p-4 motion-reduce:transform-none">
              <div className="flex flex-wrap items-center gap-2"><NeedsReview />{r.differs && <ConflictPill />}</div>
              <Title r={r} />
              {(r.title || r.quote !== r.statement) && <Quote text={r.quote} />}
              <p className="text-caption font-normal text-ink-soft">
                {r.statusLabel} in {r.projectTitle}{day(r.checkedAt) ? ` on ${day(r.checkedAt)}` : ''}.{r.public ? ' Public source.' : ' From that project’s own work.'}{ageText(r.ageMonths) ? ` ${ageText(r.ageMonths)}.` : ''} Shares: {r.shared.slice(0, 5).join(', ')}.
              </p>
              {r.differs && (
                <p className="flex items-start gap-2 rounded-xs bg-drop-tint px-3 py-2 text-body text-ink">
                  <Info size={16} strokeWidth={1.75} className="mt-1 shrink-0 text-drop-accent" aria-hidden="true" />
                  <span>Differs from this project’s {r.differs.file ? `“${r.differs.file}”` : r.differs.label.toLowerCase()} ({r.differs.value}). Accepting it keeps the conflict flagged until you resolve it.</span>
                </p>
              )}
              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                <Button pzId="validate.sources.reused.accept" data-pz-entity-id={r.key} size="sm" variant="primary" icon={Check} disabled={busy === r.key} onClick={() => accept(r)}>Accept here</Button>
                <Button pzId="validate.sources.reused.dismiss" data-pz-entity-id={r.key} size="sm" variant="secondary" icon={X} disabled={busy === r.key} onClick={() => dismiss(r)}>Not relevant here</Button>
                <Button pzId="validate.sources.reused.open" data-pz-entity-id={r.key} size="sm" variant="tertiary" icon={FolderOpen} to={`/sprints/${r.projectId}?phase=validate&part=register`}>Open it in its project</Button>
              </div>
            </Card>
          ))}
        </ul>
      )}

      {accepted.length > 0 && (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <h4 className="text-body font-semibold text-heading">Accepted here ({accepted.length})</h4>
          <ul className="grid items-start gap-4 pg-md:grid-cols-2 pg-xl:grid-cols-3">
            {accepted.map((r) => {
              const clash = sourceConflict(item, r.key)
              return (
                <Card as="li" radius="card" key={r.key} data-pz-id="validate.sources.reused.accepted" data-pz-entity-id={r.key} className="flex flex-col gap-3 border border-line p-4">
                  {clash && <div><ConflictPill /></div>}
                  <Title r={r} />
                  {(r.title || r.quote !== r.statement) && <Quote text={r.quote} />}
                  <p className="text-caption font-normal text-ink-soft">
                    From {r.from?.projectTitle ?? 'another project'}, accepted by you on {day(r.at) ?? 'an earlier date'}. A copy: it does not update.{ageText(r.ageMonths) ? ` ${ageText(r.ageMonths)}.` : ''}
                  </p>
                  {clash && <ConflictCard item={item} conflict={clash} save={save} />}
                  <div className="mt-auto pt-1">
                    <Button pzId="validate.sources.reused.remove" data-pz-entity-id={r.key} size="sm" variant="tertiary" icon={X}
                      onClick={async () => { await save(removeReused(item, r.key)); showToast({ severity: 'info', title: 'Removed from this project', body: 'It may be offered again while it matches.', durationMs: 5000 }) }}>Remove from this project</Button>
                  </div>
                </Card>
              )
            })}
          </ul>
        </div>
      )}

      {clientWork && (
        <p className="flex items-start gap-2 text-body text-ink" data-pz-id="validate.sources.reused.terms">
          <Info size={16} strokeWidth={1.75} className="mt-1 shrink-0 text-ink-soft" aria-hidden="true" />
          <span>Client work: check your engagement terms before reusing anything learned for another client.</span>
        </p>
      )}
        </div>
      </details>
    </Card>
  )
}

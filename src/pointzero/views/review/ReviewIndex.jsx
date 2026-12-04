// src/pointzero/views/review/ReviewIndex.jsx — /review: every sprint with
// something waiting for you (unattended update §2.5, UA-9's in-app badge
// leads here). Each opens that project's review queue.

import { projectTitle } from '../../core/clientDiscovery.js'
import { Skeleton } from '../../design/components/Misc.jsx'
import { TechFrame, DataChip } from '../../design/components/Frame.jsx'
import { useEffect, useState } from 'react'
import { ClipboardList, BadgeCheck } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { PendingReview } from '../../design/components/Badge.jsx'
import { loadItems } from '../../core/storage.js'
import { queue, GROUPS, signedOff } from '../../core/review.js'
import { projectName } from '../../core/projectName.js'

export default function ReviewIndex() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => { loadItems().then(setItems).catch((e) => setError(String(e?.message ?? e))) }, [])
  const rows = (items ?? []).map((it) => ({ it, q: queue(it) })).filter((r) => r.q.length)
  const signed = (items ?? []).filter((it) => signedOff(it))
  return (
    <TechFrame>
    <div className="mx-auto flex max-w-[880px] flex-col gap-5 px-6 py-10">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2 text-h1 text-ink"><ClipboardList size={24} strokeWidth={1.5} aria-hidden="true" />Review</h1>
        <p className="text-body text-ink">What Agent .0 did or assumed that needs you before it is final.</p>
      </div>
      {error && <p className="text-body text-ink" role="alert">{error}</p>}
      {!items && !error && (
        <div className="flex flex-col gap-2" role="status" aria-label="Loading the review queue">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-md" />)}
        </div>
      )}
      {items && !rows.length && <p className="text-body text-ink">Nothing is waiting for you.</p>}
      <ul className={rows.length ? 'flex flex-col rounded-md border border-line bg-page px-4 shadow-card' : 'hidden'}>
        {rows.map(({ it, q }) => (
          <li key={it.id} className="flex flex-wrap items-center gap-3 border-b border-line py-3 transition-colors duration-150 last:border-0">
            <span className="flex min-w-[14rem] flex-1 flex-col">
              <span className="text-body font-medium text-ink">{projectTitle({ ...it, title: projectName(it) })}</span>
              <span className="text-caption font-normal text-ink">{GROUPS.map((g) => [g.label, q.filter((x) => x.group === g.id).length]).filter(([, n]) => n).map(([l, n]) => `${l}: ${n}`).join(' · ')}</span>
            </span>
            <DataChip label="project">{it.id.replace(/^vf_/, '').slice(0, 8)}</DataChip>
            <PendingReview label={`${q.length} to review`} />
            <Button pzId="review.index.open" data-pz-entity-id={it.id} variant="secondary" size="sm" to={`/sprints/${it.id}?view=review`}>Review</Button>
          </li>
        ))}
      </ul>
      {signed.length > 0 && (
        <p className="flex items-center gap-1.5 text-caption font-normal text-ink"><BadgeCheck size={14} strokeWidth={1.5} aria-hidden="true" />Signed off: {signed.map((it) => projectTitle(it)).join(', ')}.</p>
      )}
    </div>
    </TechFrame>
  )
}

// src/pointzero/views/review/ReviewIndex.jsx — /review: every sprint with
// something waiting for you (unattended update §2.5, UA-9's in-app badge
// leads here). Each opens that project's review queue. Scout's suggested
// ideas wait here too, for you to approve or dismiss (user, 2026-12-04).

import { projectTitle } from '../../core/clientDiscovery.js'
import { Skeleton } from '../../design/components/Misc.jsx'
import { TechFrame, DataChip } from '../../design/components/Frame.jsx'
import { useEffect, useState } from 'react'
import { ClipboardList, BadgeCheck } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { PendingReview } from '../../design/components/Badge.jsx'
import { loadItems, saveItem, deleteItem } from '../../core/storage.js'
import { showToast } from '../../ui/toastStore.js'
import Suggested from '../ideas/Suggested.jsx'
import { queue, GROUPS, signedOff } from '../../core/review.js'
import { projectName } from '../../core/projectName.js'

export default function ReviewIndex() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [deferred, setDeferred] = useState(() => new Set())
  const refresh = () => loadItems().then(setItems).catch((e) => setError(String(e?.message ?? e)))
  useEffect(() => { refresh() }, [])
  const proposals = (items ?? []).filter((i) => i.status === 'proposed' && !deferred.has(i.id))

  async function act(fn, ok, fail) {
    setBusy(true)
    try { await fn(); showToast(ok); await refresh() } catch (e) { showToast({ severity: 'error', title: fail, body: e?.message ?? String(e) }) } finally { setBusy(false) }
  }
  const approve = (item, edits) => act(
    () => saveItem({ ...item, ...edits, status: 'draft', updatedAt: new Date().toISOString() }),
    { severity: 'success', title: 'Added to your projects', body: edits?.title ?? item.title, durationMs: 4000 }, 'Could not add it')
  const dismiss = (item) => act(() => deleteItem(item.id), { severity: 'info', title: 'Suggestion dismissed', body: item.title, durationMs: 3000 }, 'Could not dismiss it')
  const rows = (items ?? []).filter((it) => it.status !== 'proposed').map((it) => ({ it, q: queue(it) })).filter((r) => r.q.length)
  const signed = (items ?? []).filter((it) => signedOff(it))
  return (
    <TechFrame>
    <div className="mx-auto flex max-w-[1280px] flex-col gap-6 px-6 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2 text-h1 text-heading"><ClipboardList size={24} strokeWidth={1.5} aria-hidden="true" />Review</h1>
        <p className="text-body text-ink">What Agent .0 did or assumed that needs you before it is final.</p>
      </div>
      {error && <p className="text-body text-ink" role="alert">{error}</p>}
      {!items && !error && (
        <div className="flex flex-col gap-2" role="status" aria-label="Loading the review queue">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-md" />)}
        </div>
      )}
      {items && !rows.length && !proposals.length && <p className="text-body text-ink">Nothing is waiting for you.</p>}
      <ul className={rows.length ? 'flex flex-col rounded-md border border-line bg-page px-4 shadow-card' : 'hidden'}>
        {rows.map(({ it, q }) => (
          <li key={it.id} className="flex flex-wrap items-center gap-3 border-b border-line py-3 transition-colors duration-150 last:border-0">
            <span className="flex min-w-[14rem] flex-1 flex-col">
              <span className="text-body font-medium text-ink">{projectTitle({ ...it, title: projectName(it) })}</span>
              <span className="text-caption font-normal text-ink-soft">{GROUPS.map((g) => [g.label, q.filter((x) => x.group === g.id).length]).filter(([, n]) => n).map(([l, n]) => `${l}: ${n}`).join(' · ')}</span>
            </span>
            <DataChip label="project">{it.id.replace(/^vf_/, '').slice(0, 8)}</DataChip>
            <PendingReview label={`${q.length} to review`} />
            <Button pzId="review.index.open" data-pz-entity-id={it.id} variant="secondary" size="sm" to={`/sprints/${it.id}?view=review`}>Review</Button>
          </li>
        ))}
      </ul>
      <Suggested proposals={proposals} busy={busy} onApprove={approve} onReject={dismiss} onDefer={(it) => setDeferred((d) => new Set(d).add(it.id))} />
      {signed.length > 0 && (
        <p className="flex items-center gap-1.5 text-caption font-normal text-ink-soft"><BadgeCheck size={14} strokeWidth={1.5} aria-hidden="true" />Signed off: {signed.map((it) => projectTitle(it)).join(', ')}.</p>
      )}
    </div>
    </TechFrame>
  )
}

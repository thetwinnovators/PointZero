// src/pointzero/views/review/ReviewView.jsx — the review queue for one sprint
// (unattended update §2.5 to §2.7). The only way an item leaves "pending
// review".
//
// Left: the items, grouped (RV-1). Right: the item — what Copilot did or
// assumed, why, the alternatives, its sources, what depends on it, Show me
// (RV-2) — and what you can do: Approve, Edit, Reject and redo, Replace with
// my own, Ask Copilot to fix, Skip for now (RV-3). Keys: J and K move, A
// approves, E edits, R rejects. Every decision is logged with before and
// after (RV-10). Sign-off appears once nothing is pending (RV-7). Below, the
// activity of every Do it for me session on this sprint (UA-11).

import { useLayoutEffect, useMemo, useState } from 'react'
import { PointIcon } from '../../design/components/Logo.jsx'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ClipboardList, CheckCircle2, CheckCheck, Pencil, RotateCcw, Replace, SkipForward, Crosshair, History, BadgeCheck, ChevronLeft, ChevronRight } from 'lucide-react'
import { EmptyState } from '../../design/components/Misc.jsx'
import Button from '../../design/components/Button.jsx'
import { TextArea } from '../../design/components/Field.jsx'
import { PendingReview, Chip } from '../../design/components/Badge.jsx'
import { Section } from '../sprint/parts.jsx'
import { GROUPS, queue, decide, downstreamOf, impactText, targetLabel, resolveRerun, canSignOff, signOff, signedOff } from '../../core/review.js'
import { reviewAssumption } from '../../core/assumptions.js'
import { acceptDraft, discardDraft } from '../../core/hypotheses.js'
import { acceptEntry, discardEntry } from '../../core/discovery.js'
import { STAGE_KEYS, STAGE_LABELS } from '../../core/stageMeta.js'
import { protectedFields } from '../../core/protect.js'
import { askCopilot } from '../../core/copilot/host.js'
import { showMe } from '../copilot/guideStore.js'
import { continueDecision } from '../copilot/doitStore.js'
import { auditCopilot } from '../../core/api.js'
import { showToast } from '../../ui/toastStore.js'
import { approvable, approveAll, pageOf, pagesOf } from '../../core/reviewRepository.js'
import { holdsFileNotes } from '../../core/claudeView.js'

const FIELDS = ['problemStatement', 'followUpQuestions', 'problemDiscovery']
const STATE_WORD = { pending: 'Pending review', skipped: 'Skipped for now', stale: 'Stale: re-run recommended' }
const typing = (t) => t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable)

function Detail({ s, r, onDone, page, onSelect, onFirst = null }) {
  const [mode, setMode] = useState(null)          // 'edit' | 'replace'
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  if (!r) {
    return (
      <EmptyState icon={ClipboardList} title="Nothing selected"
        action={onFirst && <Button pzId="review.item.first" variant="secondary" size="sm" iconRight={ArrowRight} onClick={onFirst}>Open the first item</Button>}>
        Choose an item in the list to see what was done, why, and what you can do about it.
      </EmptyState>
    )
  }

  const isField = FIELDS.includes(r.target)
  const isStage = STAGE_KEYS.includes(r.target)
  const isHypothesis = r.kind === 'hypothesis'
  const isDiscovery = r.kind === 'discovery' && !!r.section
  const editable = r.source === 'assumption' || isField || isHypothesis || isDiscovery || r.kind === 'attachment-summary' || r.kind === 'provisional'
  const current = isField ? String(s.item[r.target] ?? '') : String(r.text ?? '')
  const log = (outcome, before, after) => auditCopilot({ sprintId: s.item.id, action: 'review', outcome, args: { id: r.id, target: r.target, before: before?.slice?.(0, 400) ?? null, after: after?.slice?.(0, 400) ?? null }, detail: r.title })

  async function run(action, payload = {}) {
    setBusy(true)
    try {
      const base = s.latest.current
      if (r.source === 'assumption') {
        if (action === 'approve' || action === 'edit') {
          await s.save(reviewAssumption(base, r.id, { text: action === 'edit' ? payload.text : undefined }))
          log(action === 'edit' ? 'edited' : 'approved', r.text, payload.text ?? r.text)
        }
        onDone(); return
      }
      // A drafted hypothesis (CD-20): the decision is applied to the register too.
      if (isHypothesis && action !== 'skip') {
        const next = action === 'reject' ? discardDraft(base, r.entity) : acceptDraft(base, r.entity, { text: action === 'edit' ? payload.text : null })
        await s.save(next)
        log({ approve: 'approved', edit: 'edited', reject: 'rejected' }[action] ?? action, r.text, payload.text ?? null)
        onDone(); return
      }
      // A drafted Canvas card, step, stakeholder, intent or conflict (D3): applied to its section too.
      if (isDiscovery && action !== 'skip') {
        const next = action === 'reject' ? discardEntry(base, r.section, r.entity) : acceptEntry(base, r.section, r.entity, { text: action === 'edit' ? payload.text : null })
        await s.save(next)
        log({ approve: 'approved', edit: 'edited', reject: 'rejected' }[action] ?? action, r.text, payload.text ?? null)
        onDone(); return
      }
      let next = base
      if ((action === 'edit' || action === 'replace') && isField) next = { ...next, [r.target]: payload.text, updatedAt: new Date().toISOString() }
      const res = decide(next, r.id, action, { text: payload.text ?? null })
      await s.save(res.item)
      log({ approve: 'approved', edit: 'edited', replace: 'replaced', reject: 'rejected', skip: 'skipped' }[action], isField ? current : r.text, payload.text ?? null)
      if (res.stale.length) showToast({ severity: 'info', title: 'Marked stale', body: `${res.stale.map(targetLabel).join(', ')}: re-run recommended.`, durationMs: 7000 })
      if (action === 'approve' && r.kind === 'decision') await continueDecision(s.latest.current, r)
      onDone()
    } finally { setBusy(false) }
  }

  /** Reject and redo (RV-3, RV-4): stages re-run from the target on; fields are rewritten in Problem definition. */
  async function rejectAndRedo() {
    await run('reject')
    if (isStage) {
      // Later stages you wrote or edited are never re-run (user, 2026-12-09): they stay as they are.
      const all = [r.target, ...downstreamOf(r.target).filter((k) => STAGE_KEYS.includes(k))]
      const kept = protectedFields(s.latest.current, all)
      const stages = all.filter((k) => !kept.includes(k))
      const n = (ks) => ks.map((k) => STAGE_LABELS[k]).join(', ')
      if (!stages.length) { showToast({ severity: 'info', title: 'Kept as it is', body: `${n(kept)}: your writing or edits, so nothing was re-run.`, durationMs: 7000 }); return }
      await s.run({ only: stages })
      await s.save(resolveRerun(s.latest.current, stages))
      showToast({ severity: 'success', title: 'Re-run', body: `${n(stages)}${kept.length ? `. Kept ${n(kept)}: your writing or edits.` : ''}`, durationMs: 7000 })
    } else if (isField) showMe(r.anchor, { entity: r.entity })
  }

  return (
    // data-pz-files: .0's notes on a file quote the file, so the simulated
    // Claude never takes text from them in an anonymized client project (PresenceLayer).
    <div className="flex flex-col gap-3" data-pz-files={holdsFileNotes(r) ? '' : undefined}>
      {page && page.items.length > 1 && (() => {
        const i = page.items.findIndex((x) => x.id === r.id)
        return (
          <div className="flex flex-wrap items-center gap-2 text-caption text-ink-soft">
            <span data-pz-id="review.page.position">{page.label}: {i + 1} of {page.items.length}</span>
            <Button pzId="review.page.previous" variant="tertiary" size="sm" icon={ChevronLeft} disabled={i <= 0} onClick={() => onSelect(page.items[i - 1].id)}>Previous</Button>
            <Button pzId="review.page.next" variant="tertiary" size="sm" icon={ChevronRight} disabled={i >= page.items.length - 1} onClick={() => onSelect(page.items[i + 1].id)}>Next</Button>
          </div>
        )
      })()}
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex-1 text-h3 text-heading">{r.title}</h3>
        <PendingReview label={STATE_WORD[r.state] ?? 'Pending review'} />
      </div>
      <dl className="flex flex-col gap-1.5 text-body text-ink">
        {r.what && <div><dt className="text-caption">What .0 did or assumed</dt><dd>{r.what}</dd></div>}
        {r.why && <div><dt className="text-caption">Why</dt><dd>{r.why}</dd></div>}
        {r.alternatives && <div><dt className="text-caption">Alternatives</dt><dd>{r.alternatives}</dd></div>}
        {(r.sources ?? []).length > 0 && <div><dt className="text-caption">Sources</dt><dd>{r.sources.map((x) => `${x.name}${x.date ? ` (${x.date})` : ''}`).join('; ')}</dd></div>}
        {r.quote && <div><dt className="text-caption">Marked as incorrect</dt><dd><blockquote className="rounded-sm bg-subtle px-3 py-2">{r.quote}</blockquote>{r.correction && <p>Correction: {r.correction}</p>}</dd></div>}
        {r.target && <div><dt className="text-caption">What depends on it</dt><dd>{impactText(r.target)}</dd></div>}
      </dl>
      {(r.text || isField) && !mode && (
        <div className="max-h-64 overflow-y-auto rounded-md bg-subtle px-3 py-2 text-body text-ink">
          <p className="whitespace-pre-wrap">{isField ? current || '(empty)' : r.text}</p>
        </div>
      )}
      {(r.history ?? []).filter((h) => h.before != null && h.after != null && h.before !== h.after).slice(-1).map((h, i) => (
        <div key={i} className="grid gap-2 text-caption font-normal text-ink-soft pg-md:grid-cols-2">
          <div><p className="text-caption">Before</p><p className="whitespace-pre-wrap rounded-md border border-line px-2 py-1 bg-page">{h.before}</p></div>
          <div><p className="text-caption">After</p><p className="whitespace-pre-wrap rounded-md border border-copilot px-2 py-1">{h.after}</p></div>
        </div>
      ))}
      {mode && (
        <div className="flex flex-col gap-2">
          <TextArea pzId="review.item.text" label={mode === 'edit' ? 'Edit' : 'Your own version'} rows={8} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex gap-2">
            <Button pzId="review.item.save" variant="primary" size="inner" disabled={busy || !text.trim()} onClick={() => run(mode, { text: text.trim() })}>Save</Button>
            <Button pzId="review.item.cancel" variant="tertiary" size="inner" onClick={() => setMode(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {!mode && (
        <div className="flex flex-wrap gap-2">
          <Button pzId="review.item.approve" variant="primary" size="inner" icon={CheckCircle2} disabled={busy} onClick={() => run('approve')}>{r.kind === 'decision' ? 'Approve and continue' : 'Approve'}</Button>
          {editable && <Button pzId="review.item.edit" variant="secondary" size="inner" icon={Pencil} disabled={busy} onClick={() => { setText(isField ? current : r.text ?? ''); setMode('edit') }}>Edit</Button>}
          {r.source !== 'assumption' && <Button pzId="review.item.reject" variant="secondary" size="inner" icon={RotateCcw} disabled={busy} onClick={rejectAndRedo}>{isStage ? 'Reject and re-run' : isHypothesis ? 'Reject' : 'Reject and redo'}</Button>}
          {isField && <Button pzId="review.item.replace" variant="tertiary" size="inner" icon={Replace} disabled={busy} onClick={() => { setText(''); setMode('replace') }}>Replace with my own</Button>}
          {(isField || isStage) && <Button pzId="review.item.fix" variant="agent" size="sm" icon={PointIcon} disabled={busy} onClick={() => askCopilot(`/fix ${r.id}`)}>Ask .0 to fix</Button>}
          {r.source !== 'assumption' && r.state !== 'skipped' && <Button pzId="review.item.skip" variant="tertiary" size="sm" icon={SkipForward} disabled={busy} onClick={() => run('skip')}>Skip for now</Button>}
          {r.anchor && <Button pzId="review.item.show-me" variant="tertiary" size="sm" icon={Crosshair} onClick={() => showMe(r.anchor, { entity: r.entity })}>Show me</Button>}
        </div>
      )}
    </div>
  )
}

function Activity({ item }) {
  const sessions = [...(item.copilotSessions ?? [])].reverse()
  if (!sessions.length) return null
  return (
    <Section title="Activity" icon={History} description="Every Do it for me session on this project: what it did, what it assumed, what it queued, and its errors.">
      {sessions.map((x) => (
        <details key={x.id} className="border-b border-line py-1.5 last:border-0">
          <summary data-pz-id="review.activity.session" data-pz-entity-id={x.id} className="cursor-pointer text-body text-ink">
            {/* A run that started unattended keeps its pre-authorization when you continue it, watched. */}
            {x.preAuthorization ? (x.mode === 'unattended' ? 'Unattended run' : 'Unattended run, continued watched') : x.mode === 'dry' ? 'Walk-through' : 'Watched run'} ·{String(x.startedAt ?? x.createdAt).slice(0, 16).replace('T', ' ')} · {x.state}
            {x.preAuthorization ? ` · model ${x.preAuthorization.model}` : ''}
          </summary>
          <ol className="mt-1 flex flex-col gap-0.5 pl-4 text-caption font-normal text-ink-soft">
            {(x.log ?? []).map((l, i) => <li key={i}><span className="tabular-nums">{String(l.at).slice(11, 19)}</span> {l.event}{l.step ? `: ${l.step}` : ''}{l.message ? ` (${l.message})` : ''}{l.by ? `, by ${l.by === 'user' ? 'you' : l.by}` : ''}</li>)}
          </ol>
        </details>
      ))}
    </Section>
  )
}

export default function ReviewView({ s }) {
  const { item } = s
  const [params, setParams] = useSearchParams()
  const q = useMemo(() => queue(item), [item])
  const ordered = useMemo(() => GROUPS.flatMap((g) => q.filter((r) => r.group === g.id)), [q])
  const selectedId = params.get('item')
  const r = ordered.find((x) => x.id === selectedId) ?? ordered[0] ?? null
  const select = (id) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('item', id); return n }, { replace: true })
  const back = () => setParams((cur) => { const n = new URLSearchParams(cur); n.delete('view'); n.delete('item'); return n })
  const signed = signedOff(item)
  const many = approvable(q)
  const [approving, setApproving] = useState(false)
  // Approve all (user, 2026-12-09): every draft and provisional choice at once; decisions and errors stay one by one.
  async function approveEverything() {
    setApproving(true)
    try {
      const base = s.latest.current
      const rs = approvable(queue(base))
      await s.save({ ...approveAll(base, rs), updatedAt: new Date().toISOString() })
      auditCopilot({ sprintId: item.id, action: 'review', outcome: 'approved-all', args: { count: rs.length } })
      const left = queue(s.latest.current).length
      showToast({ severity: 'success', title: `Approved ${rs.length} ${rs.length === 1 ? 'item' : 'items'}`, body: left ? `${left} still ${left === 1 ? 'needs' : 'need'} you one by one: decisions, errors and stale stages.` : 'Nothing else is waiting.', durationMs: 7000 })
    } finally { setApproving(false) }
  }

  // Layout effect: the keys are heard from the moment the list is on screen,
  // and always against the item shown (a passive effect left a gap on slow machines).
  useLayoutEffect(() => {
    const onKey = (e) => {
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey || !ordered.length) return
      const i = Math.max(0, ordered.findIndex((x) => x.id === r?.id))
      const k = e.key.toLowerCase()
      if (k === 'j') select(ordered[Math.min(ordered.length - 1, i + 1)].id)
      else if (k === 'k') select(ordered[Math.max(0, i - 1)].id)
      else if (k === 'a') document.querySelector('[data-pz-id="review.item.approve"]')?.click()
      else if (k === 'e') document.querySelector('[data-pz-id="review.item.edit"]')?.click()
      else if (k === 'r') document.querySelector('[data-pz-id="review.item.reject"]')?.click()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="flex flex-col gap-5">
      <Section title="Review" icon={ClipboardList} description={q.length ? `${q.length} ${q.length === 1 ? 'item needs' : 'items need'} you. Until they are reviewed the verdict is Provisional, and exports say “Contains unreviewed content”. Keys: J and K move, A approves, E edits, R rejects.` : undefined}>
        {signed && <p className="flex items-center gap-1.5 text-body text-ink"><BadgeCheck size={16} strokeWidth={1.5} className="text-build" aria-hidden="true" />{signed}.</p>}
        {!signed && canSignOff(item) && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-body text-ink">Everything is reviewed.</span>
            <Button pzId="review.signoff" variant="primary" size="inner" icon={BadgeCheck} onClick={async () => { await s.save(signOff(s.latest.current)); auditCopilot({ sprintId: item.id, action: 'review', outcome: 'signed-off' }) }}>Sign off the review</Button>
          </div>
        )}
        {many.length > 1 && (
          <div className="flex flex-wrap items-center gap-3">
            <Button pzId="review.approve-all" variant="secondary" size="inner" icon={CheckCheck} disabled={approving} onClick={approveEverything}>Approve all {many.length}</Button>
            <span className="text-caption font-normal text-ink-soft">{many.length === q.length ? 'Every item here is a draft or a provisional choice.' : 'Drafts and provisional choices. Decisions, errors and stale stages stay for you one by one.'}</span>
          </div>
        )}
        {/* Nothing waiting: back to the work (user, 2026-12-09: no dead ends). */}
        {q.length === 0 && (signed || !canSignOff(item)) && (
          <EmptyState icon={CheckCircle2} title="Nothing to review"
            action={<Button pzId="review.back" variant="secondary" size="sm" icon={ArrowLeft} onClick={back}>Back to the project</Button>}>
            Nothing .0 did or assumed on this project is waiting for you. Items appear here when it drafts, assumes or chooses something for you.
          </EmptyState>
        )}
        {q.length > 0 && (
          <div className="grid gap-4 pg-md:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
            <nav aria-label="Items to review" className="flex flex-col gap-3">
              {GROUPS.map((g) => {
                const items = q.filter((x) => x.group === g.id)
                if (!items.length) return null
                return (
                  <div key={g.id} className="flex flex-col gap-1">
                    <h3 className="text-caption text-ink-soft">{g.label} ({items.length})</h3>
                    <ul className="flex flex-col">
                      {/* One row per page; a page with several items shows how many (user, 2026-12-09). */}
                      {pagesOf(items).map((pg) => {
                        const x = pg.items[0]
                        const on = pg.items.some((y) => y.id === r?.id)
                        const one = pg.items.length === 1
                        return (
                          <li key={pg.key}>
                            <button type="button" data-pz-id="review.item.select" data-pz-entity-id={one ? x.id : pg.key} aria-current={on ? 'true' : undefined} onClick={() => select(on ? r.id : x.id)}
                              className={`flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-body text-ink ${on ? 'bg-primary-tint font-medium' : 'hover:bg-subtle'}`}>
                              <span className="min-w-0 flex-1" data-pz-files={one && holdsFileNotes(x) ? '' : undefined}>
                                {one ? x.title : pg.label}
                                {one && x.state !== 'pending' && <span className="block text-caption font-normal">{STATE_WORD[x.state]}</span>}
                              </span>
                              {!one && <span data-pz-id="review.page.count" className="inline-flex shrink-0" aria-label={`${pg.items.length} items`}><Chip className="font-semibold">{pg.items.length}</Chip></span>}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )
              })}
            </nav>
            <div className="rounded-md border border-line p-3 bg-page"><Detail key={r?.id ?? 'none'} s={s} r={r} onDone={() => {}} onSelect={select} onFirst={ordered[0] ? () => select(ordered[0].id) : null}
              page={r ? pagesOf(q.filter((x) => x.group === r.group)).find((pg) => pg.key === pageOf(r).key) : null} /></div>
          </div>
        )}
      </Section>
      <Activity item={item} />
    </div>
  )
}

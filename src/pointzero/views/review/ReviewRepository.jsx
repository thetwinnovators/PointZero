// src/pointzero/views/review/ReviewRepository.jsx — the one Review modal
// (user, 2026-12-04: "combine all of the review items into one review
// repository modal"; "add spacing between each card"). Everything waiting for
// you, in every project: what Agent .0 did or assumed, Claude's proposals, and
// Agent .0's suggested ideas. Approve or Dismiss right here; Open goes to the
// project's own Review for edits, sources and Show me. Opened from Review in
// the top bar (all projects) or a project's header (that project).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, X, ArrowUpRight, FolderOpen, Crosshair, CheckCheck } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { loadItems, saveItem, deleteItem } from '../../core/storage.js'
import { auditCopilot } from '../../core/api.js'
import { projectTitle } from '../../core/clientDiscovery.js'
import { projectName } from '../../core/projectName.js'
import { collect, countBy, inline, applyAgent, SOURCES } from '../../core/reviewRepository.js'
import { decide as decideClaude, onProposals } from '../../core/claudeReview.js'
import { recordTeam } from '../../core/teamActivity.js'
import { colourOf, initials } from '../../core/team.js'
import { showToast } from '../../ui/toastStore.js'
import ClaudeMark from '../../ui/ClaudeMark.jsx'
import Suggested from '../ideas/Suggested.jsx'
import { useReviewHub, closeReview, reviewHost } from './reviewHubStore.js'
import { showMe, locate, reducedMotion } from '../copilot/guideStore.js'
import { PHASE_LABELS } from '../../core/sprintFlow.js'

const time = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')
const titleOf = (it) => projectTitle({ ...it, title: projectName(it) })
const wait = (ms) => new Promise((res) => setTimeout(res, ms))

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/**
 * The element a Claude proposal is about, found by the text it saved. Any
 * element in the page counts; the innermost match wins. Text saved with the
 * question's number in front ("04Ideal state:") is tried without it too.
 */
function findByText(text) {
  const t = norm(String(text ?? '').replace(/\u2026$/, ''))
  const tries = [...new Set([t, t.replace(/^\d+\s*/, '')])].map((s) => s.slice(0, 32)).filter((s) => s.length > 1)
  if (!tries.length) return null
  const all = [...document.querySelectorAll('main *')].filter((n) => !n.closest('[data-pz-guide]'))
  for (const s of tries) {
    const hits = all.filter((n) => norm(n.textContent).startsWith(s))
    const inner = hits.find((n) => !hits.some((m) => m !== n && n.contains(m)))
    if (inner) return inner
  }
  return null
}

/**
 * Point at it with the app's Show me spotlight when its anchor finds exactly
 * this element; otherwise bring its card into view and outline it until the
 * next click (user, 2026-12-04: "make the show me functional").
 */
function pointAt(el, label) {
  const host = el.closest('[data-pz-id]')
  const id = host?.getAttribute('data-pz-id')
  const entity = host?.getAttribute('data-pz-entity-id') ?? null
  if (host && locate(id, entity) === host && host.getBoundingClientRect().height < window.innerHeight * 0.8) {
    showMe(id, { entity, label })
    return
  }
  const box = el.closest('li, fieldset, .rounded-md.border, section') ?? el
  box.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' })
  box.style.outline = '3px solid var(--color-claude)'
  box.style.outlineOffset = '4px'
  const clear = () => { box.style.outline = ''; box.style.outlineOffset = ''; document.removeEventListener('pointerdown', clear, true) }
  setTimeout(() => document.addEventListener('pointerdown', clear, true), 0)
  setTimeout(clear, 8000)
}

/** Who it came from: Agent .0's mark, or the teammate's avatar with the Claude mark. */
function Source({ e }) {
  if (e.source === 'agent') {
    return <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-pill border border-copilot bg-copilot-tint text-copilot"><PointIcon size={16} /></span>
  }
  const c = colourOf({ colour: e.p.colour })
  return (
    <span aria-hidden="true" className="relative inline-flex shrink-0">
      <span className={`inline-flex h-8 w-8 items-center justify-center overflow-hidden rounded-pill border-2 bg-page text-caption font-semibold text-heading ${c.border}`}>
        {e.p.photo ? <img src={e.p.photo} alt="" className="h-full w-full object-cover" /> : initials(e.p.who)}
      </span>
      <span className="absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-pill border border-line bg-page"><ClaudeMark size={12} /></span>
    </span>
  )
}

function Card({ e, project, busy, onDecide, onOpen, onShow }) {
  const canApprove = inline(e, 'approve')
  const canDismiss = inline(e, 'dismiss')
  return (
    // Streamlined (user, 2026-12-06): one white card, smaller type; the project
    // sits in the meta line instead of a line of its own.
    <li data-pz-id="review.hub.item" data-pz-entity-id={e.key} className="flex flex-col gap-2.5 rounded-xs bg-page px-4 py-3 shadow-card">
      <div className="flex items-start gap-3">
        <Source e={e} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex flex-wrap items-center gap-1.5 text-caption font-semibold text-heading">
            <span>{e.title}</span>
            <span className="rounded-pill bg-subtle px-2 text-caption font-normal text-ink-soft">{e.label}</span>
          </p>
          <p className="flex flex-wrap items-center gap-1 text-caption font-normal text-ink-soft">
            {e.source === 'agent' ? <span>Agent .0</span> : <>{e.p.who}<ClaudeMark size={12} label="Claude" /><span>via Claude</span></>}
            {e.at && <> · <time dateTime={e.at}>{time(e.at)}</time></>}{e.where ? ` · ${e.where}` : ''}
            {/* Which project it belongs to, on every card (user, 2026-12-04). */}
            <> · <FolderOpen size={12} strokeWidth={1.5} aria-hidden="true" /><span className="sr-only">Project: </span>{project}</>
          </p>
        </div>
      </div>
      {e.detail && <p className="text-caption font-normal text-ink">{e.detail}</p>}
      {e.text && (
        <p className="flex items-start gap-2 whitespace-pre-wrap rounded-xs bg-tray px-3 py-2 text-caption font-normal text-ink">
          {e.source === 'claude' && <ClaudeMark size={14} className="mt-0.5" />}{e.text}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {/* Show me: the project, at the place this is about (user, 2026-12-04). */}
        {(e.source === 'claude' || e.r.anchor) && (
          <Button pzId="review.hub.item.show-me" variant="tertiary" size="sm" icon={Crosshair} onClick={() => onShow(e)}
            className="!text-copilot hover:!bg-copilot-tint active:!bg-copilot-soft">{/* Magenta (user, 2026-12-04). */}Show me</Button>
        )}
        {e.source === 'agent' && (
          <Button pzId="review.hub.item.open" variant="tertiary" size="sm" icon={ArrowUpRight} onClick={() => onOpen(e)}>
            {canApprove ? 'Open' : 'Open to decide'}
          </Button>
        )}
        {canDismiss && <Button pzId="review.hub.dismiss" variant="secondary" size="sm" icon={X} disabled={busy} onClick={() => onDecide(e, 'dismiss')}>Dismiss</Button>}
        {canApprove && <Button pzId="review.hub.approve" variant="primary" size="sm" icon={Check} disabled={busy} onClick={() => onDecide(e, 'approve')}>Approve</Button>}
      </div>
    </li>
  )
}

export default function ReviewRepository() {
  const hub = useReviewHub()
  const navigate = useNavigate()
  const [items, setItems] = useState(null)
  const [busy, setBusy] = useState(false)
  const [source, setSource] = useState('all')
  const [project, setProject] = useState('all')
  const [tick, setTick] = useState(0)
  const [later, setLater] = useState(() => new Set())

  // The open project's live copy wins over storage.
  const refresh = useCallback(() => loadItems().then((list) => {
    const h = reviewHost()
    setItems(h ? list.map((it) => (it.id === h.projectId ? h.latest() ?? it : it)) : list)
  }).catch(() => setItems([])), [])
  useEffect(() => { if (hub.open) refresh() }, [hub.open, refresh])
  useEffect(() => onProposals(() => setTick((n) => n + 1)), [])
  // Opening from a project shows that project; from the top bar, all of them.
  const [shownFor, setShownFor] = useState(null)
  if (hub.open && shownFor !== hub) { setShownFor(hub); setProject(hub.projectId ?? 'all'); setSource('all') }

  const entries = useMemo(() => collect(items ?? []), [items, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  const inProject = project === 'all' ? entries : entries.filter((e) => e.projectId === project)
  const shown = source === 'all' ? inProject : inProject.filter((e) => e.source === source)
  const ideas = (items ?? []).filter((i) => i.status === 'proposed' && !later.has(i.id))
  const showIdeas = project === 'all' && source !== 'claude' && ideas.length > 0
  const byProject = useMemo(() => {
    const m = new Map()
    for (const e of shown) m.set(e.projectId, [...(m.get(e.projectId) ?? []), e])
    return [...m.entries()]
  }, [shown])
  const byId = (id) => (items ?? []).find((it) => it.id === id)

  /**
   * One decision, saved and logged; no toast. `bases` carries each project's
   * newest copy through Approve all, so a second decision on the same
   * project builds on the first. Returns a summary for the toast, or null.
   */
  async function decide(e, action, bases = new Map()) {
    if (e.source === 'claude') {
      const d = decideClaude(e.projectId, e.p.id, action === 'approve' ? 'approved' : 'dismissed')
      if (!d) return null
      const verb = action === 'approve' ? 'Approved' : 'Dismissed'
      recordTeam(e.projectId, { actor: 'you', title: `${verb} Claude's ${e.label.toLowerCase()}`, body: `${d.summary}, from ${d.who}'s account. Simulated: the project text is unchanged.`, where: d.where })
      return { title: `${verb} Claude's ${e.label.toLowerCase()}`, body: d.summary }
    }
    const h = reviewHost()
    const live = h?.projectId === e.projectId
    const base = bases.get(e.projectId) ?? (live ? h.latest() : byId(e.projectId))
    if (!base) return null
    const next = applyAgent(base, e.r, action)
    await (live ? h.save(next) : saveItem(next))
    bases.set(e.projectId, next)
    auditCopilot({ sprintId: e.projectId, action: 'review', outcome: action === 'approve' ? 'approved' : 'rejected', args: { id: e.r.id, target: e.r.target ?? null }, detail: e.r.title })
    return { title: action === 'approve' ? 'Approved' : 'Dismissed', body: e.title }
  }

  async function onDecide(e, action) {
    setBusy(true)
    try {
      const done = await decide(e, action)
      if (done) showToast({ severity: 'success', ...done, durationMs: 3000 })
      await refresh()
    } catch (err) {
      showToast({ severity: 'error', title: 'Could not save the decision', body: err?.message ?? String(err) })
    } finally { setBusy(false) }
  }
  // Approve all (user, 2026-12-06): every item on screen that can be approved here.
  const approvable = shown.filter((e) => inline(e, 'approve'))
  async function approveAll() {
    setBusy(true)
    const bases = new Map()
    let n = 0
    try {
      for (const e of approvable) if (await decide(e, 'approve', bases)) n++
      showToast({ severity: 'success', title: `Approved ${n} ${n === 1 ? 'item' : 'items'}`, durationMs: 3000 })
    } catch (err) {
      showToast({ severity: 'error', title: `Approved ${n}; the rest could not be saved`, body: err?.message ?? String(err) })
    } finally { setBusy(false); await refresh() }
  }

  function onOpen(e) {
    closeReview()
    navigate(`/sprints/${e.projectId}?view=review&item=${encodeURIComponent(e.r.id)}`)
  }
  async function onShow(e) {
    closeReview()
    // Older proposals kept only the phase's name.
    const phase = e.source === 'claude' ? e.p.phase ?? Object.keys(PHASE_LABELS).find((k) => PHASE_LABELS[k] === e.p.where) ?? null : null
    navigate(`/sprints/${e.projectId}${phase ? `?phase=${phase}` : ''}`)
    await wait(500)
    if (e.source === 'agent') { showMe(e.r.anchor, { entity: e.r.entity }); return }
    const label = `${e.label} from Claude via ${e.p.who}`
    if (e.p.anchor && locate(e.p.anchor, e.p.entity)) { showMe(e.p.anchor, { entity: e.p.entity, label }); return }
    // Wait for the project to draw, then find the card by its text.
    let el = null
    for (let i = 0; i < 12 && !(el = findByText(e.p.target)); i++) await wait(250)
    if (el) { pointAt(el, label); return }
    // Nothing to match: point at the stage Claude was working in.
    if (phase) showMe('sprint.stepper.phase', { entity: phase, label: `Claude was working in ${PHASE_LABELS[phase] ?? 'this stage'}` })
    showToast({ severity: 'info', title: 'Exact card not found', body: `${e.title}. The card may have changed since Claude proposed this, so Show me points at its stage.`, durationMs: 5000 })
  }
  async function idea(fn, ok) {
    setBusy(true)
    try { await fn(); showToast(ok); await refresh() } catch (err) { showToast({ severity: 'error', title: 'Could not save it', body: err?.message ?? String(err) }) } finally { setBusy(false) }
  }

  const total = entries.length + ideas.length
  return (
    // On the pages' background, with Close in a footer bar (user, 2026-12-06).
    <Dialog open={hub.open} onClose={closeReview} pzId="review.hub" width="max-w-[760px]" title="Review" surface="bg-canvas" height="h-[80vh]"
      close={<Button pzId="review.hub.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={closeReview} />}
      footer={(
        <>
          {approvable.length > 0 && (
            <Button pzId="review.hub.approve-all" variant="primary" size="sm" icon={CheckCheck} disabled={busy} className="mr-auto" onClick={approveAll}>
              Approve all ({approvable.length})
            </Button>
          )}
          <Button pzId="review.hub.done" variant="secondary" size="sm" onClick={closeReview}>Close</Button>
        </>
      )}>
      <p className="text-caption font-normal text-ink">Everything that needs you before it is final: what Agent .0 did or assumed, and what Claude proposed. Nothing Claude proposes changes a project until you approve it.</p>

      <div className="flex flex-wrap items-end gap-4">
        <div role="group" aria-label="From" className="flex rounded-md border border-line bg-page">
          {SOURCES.map((s) => (
            <button key={s.id} type="button" data-pz-id="review.hub.filter" data-pz-entity-id={s.id} aria-pressed={source === s.id} onClick={() => setSource(s.id)}
              className={`inline-flex h-9 items-center gap-1.5 px-3 text-caption font-semibold first:rounded-l-md last:rounded-r-md ${source === s.id ? 'bg-primary-tint text-primary' : 'text-ink hover:bg-subtle'}`}>
              {s.id === 'claude' && <ClaudeMark size={14} />}{s.label} ({s.id === 'agent' ? countBy(inProject, 'agent') + (project === 'all' ? ideas.length : 0) : countBy(inProject, s.id) + (s.id === 'all' && project === 'all' ? ideas.length : 0)})
            </button>
          ))}
        </div>
      </div>

      {items === null && <p className="text-body text-ink" role="status">Loading…</p>}
      {items !== null && !shown.length && !showIdeas && (
        <p className="text-body text-ink">{total ? 'Nothing here for this filter.' : 'Nothing is waiting for you.'}</p>
      )}

      {byProject.map(([pid, list]) => (
        <section key={pid} aria-label={byId(pid) ? titleOf(byId(pid)) : pid} className="flex flex-col gap-2.5">
          <h3 className="text-body font-semibold text-heading">{byId(pid) ? titleOf(byId(pid)) : pid} <span className="font-normal text-ink-soft">({list.length})</span></h3>
          {/* Cards with space between them (user, 2026-12-04). */}
          <ul className="flex flex-col gap-2.5">
            {list.map((e) => <Card key={e.key} e={e} project={byId(pid) ? titleOf(byId(pid)) : pid} busy={busy} onDecide={onDecide} onOpen={onOpen} onShow={onShow} />)}
          </ul>
        </section>
      ))}

      {showIdeas && (
        <Suggested proposals={ideas} busy={busy}
          onApprove={(it, edits) => idea(() => saveItem({ ...it, ...edits, status: 'draft', updatedAt: new Date().toISOString() }), { severity: 'success', title: 'Added to your projects', body: edits?.title ?? it.title, durationMs: 4000 })}
          onReject={(it) => idea(() => deleteItem(it.id), { severity: 'info', title: 'Suggestion dismissed', body: it.title, durationMs: 3000 })}
          onDefer={(it) => setLater((d) => new Set(d).add(it.id))} />
      )}
    </Dialog>
  )
}

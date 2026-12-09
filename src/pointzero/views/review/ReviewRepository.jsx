// src/pointzero/views/review/ReviewRepository.jsx — the one Review modal
// (user, 2026-12-04: "combine all of the review items into one review
// repository modal"; "add spacing between each card"). Everything waiting for
// you, in every project: what Agent .0 did or assumed, Claude's proposals, and
// Agent .0's suggested ideas. Approve or Dismiss right here; Open goes to the
// project's own Review for edits, sources and Show me. Opened from Review in
// the top bar (all projects) or a project's header (that project).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, X, ArrowUpRight, FolderOpen, Crosshair, CheckCheck, SearchX, Search } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Segmented, Card as LibCard, EmptyState } from '../../design/components/Misc.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { SectionNav } from '../../design/components/SectionNav.jsx'
import { TextField } from '../../design/components/Field.jsx'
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
import ChatMessage from '../../ui/Markdown.jsx'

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
    <LibCard as="li" radius="xs" data-pz-id="review.hub.item" data-pz-entity-id={e.key} className="flex flex-col gap-2.5 px-4 py-3">
      <div className="flex items-start gap-3">
        <Source e={e} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex flex-wrap items-center gap-1.5 text-caption font-semibold text-heading">
            <span>{e.title}</span>
            <Chip>{e.label}</Chip>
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
        // Formatted, as Agent .0's replies are (user, 2026-12-09: the notes showed raw ** marks).
        <div className="flex items-start gap-2 rounded-xs bg-tray px-3 py-2">
          {e.source === 'claude' && <ClaudeMark size={14} className="mt-1" />}
          <div className="min-w-0 flex-1"><ChatMessage content={e.text} /></div>
        </div>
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
    </LibCard>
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
  const [query, setQuery] = useState('')

  // The open project's live copy wins over storage.
  const refresh = useCallback(() => loadItems().then((list) => {
    const h = reviewHost()
    setItems(h ? list.map((it) => (it.id === h.projectId ? h.latest() ?? it : it)) : list)
  }).catch(() => setItems([])), [])
  useEffect(() => { if (hub.open) refresh() }, [hub.open, refresh])
  useEffect(() => onProposals(() => setTick((n) => n + 1)), [])
  // Opening from a project shows that project; from the top bar, all of them.
  const [shownFor, setShownFor] = useState(null)
  if (hub.open && shownFor !== hub) { setShownFor(hub); setProject(hub.projectId ?? 'all'); setSource('all'); setQuery('') }

  const byId = (id) => (items ?? []).find((it) => it.id === id)
  const entries = useMemo(() => collect(items ?? []), [items, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  const inProject = project === 'all' ? entries : entries.filter((e) => e.projectId === project)
  const bySource = source === 'all' ? inProject : inProject.filter((e) => e.source === source)
  // Search (user, 2026-12-09: like the Info registry): every typed word is in its text, kind or project.
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const hit = (...parts) => { const t = parts.filter(Boolean).join(' ').toLowerCase(); return words.every((w) => t.includes(w)) }
  const shown = words.length ? bySource.filter((e) => hit(e.title, e.detail, e.text, e.label, e.where, e.p?.who, byId(e.projectId) && titleOf(byId(e.projectId)))) : bySource
  const ideas = (items ?? []).filter((i) => i.status === 'proposed' && !later.has(i.id) && (!words.length || hit(i.title, i.problemStatement, 'suggested idea')))
  const showIdeas = project === 'all' && source !== 'claude' && ideas.length > 0
  const byProject = useMemo(() => {
    const m = new Map()
    for (const e of shown) m.set(e.projectId, [...(m.get(e.projectId) ?? []), e])
    return [...m.entries()]
  }, [shown])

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
  // The title counts what this window is showing (user, 2026-12-09: it said 2 over a list of 1): opened from a project, that project's items.
  const inScope = inProject.length + (project === 'all' ? ideas.length : 0)
  const slug = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const nameOf = (pid) => (byId(pid) ? titleOf(byId(pid)) : pid)
  // Within a project, one group per kind (Assumption, Proposal...), in the order they first appear.
  const kinds = (list) => { const m = new Map(); for (const e of list) m.set(e.label, [...(m.get(e.label) ?? []), e]); return [...m.entries()] }
  // Beside the list, as in the Info registry (user, 2026-12-09): each project, and its kinds while you are in it.
  const navItems = [
    ...byProject.map(([pid, list]) => {
      const ks = kinds(list)
      return { id: `review-p-${slug(pid)}`, label: nameOf(pid), count: list.length,
        children: ks.length > 1 ? ks.map(([k, l]) => ({ id: `review-p-${slug(pid)}-${slug(k)}`, label: k, count: l.length })) : [] }
    }),
    ...(showIdeas ? [{ id: 'review-ideas', label: 'Suggested ideas', count: ideas.length }] : []),
  ]
  const searching = words.length > 0
  const toolbar = total > 0 ? (
    <div className="flex flex-col gap-3">
      <TextField pzId="review.hub.search" aria-label="Search what is waiting for review" type="search" icon={Search}
        value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search, for example: price or persona" />
      <div className="flex flex-wrap items-center gap-3">
        {/* ClaudeMark takes the icon's size and hides itself from screen readers, as before. */}
        <Segmented pzId="review.hub.filter" label="From" value={source} onChange={setSource}
          options={SOURCES.map((s) => ({
            value: s.id,
            icon: s.id === 'claude' ? ClaudeMark : undefined,
            label: `${s.label} (${s.id === 'agent' ? countBy(inProject, 'agent') + (project === 'all' ? ideas.length : 0) : countBy(inProject, s.id) + (s.id === 'all' && project === 'all' ? ideas.length : 0)})`,
          }))} />
        {searching && <p className="text-caption font-normal text-ink-soft" role="status">{shown.length + (showIdeas ? ideas.length : 0)} of {total} match</p>}
      </div>
    </div>
  ) : null
  return (
    // The Info registry's layout (user, 2026-12-09): the count in the title, the
    // search and filter fixed under it, the sections beside the list, Close in a footer bar.
    <Dialog open={hub.open} onClose={closeReview} pzId="review.hub" width="max-w-[960px]" surface="bg-canvas" height="h-[80vh]"
      title={items === null ? 'Review' : `Review (${inScope})`}
      description="Everything that needs you before it is final: what Agent .0 did or assumed, and what Claude proposed. Nothing Claude proposes changes a project until you approve it."
      toolbar={toolbar}
      side={navItems.length > 1 ? <SectionNav pzId="review.hub.nav" linkPzId="review.hub.nav.link" label="Review sections" items={navItems} /> : null}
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
      {items === null && <p className="text-body text-ink" role="status">Loading…</p>}
      {/* Never a dead end (user, 2026-12-09): a filter that hides everything offers to show it all. */}
      {items !== null && !shown.length && !showIdeas && (searching ? (
        <EmptyState icon={SearchX} title="Nothing matches"
          action={<Button pzId="review.hub.search.clear" variant="secondary" size="sm" onClick={() => setQuery('')}>Clear the search</Button>}>
          Nothing waiting for review has every word you typed. Try fewer words.
        </EmptyState>
      ) : total ? (
        <EmptyState icon={SearchX} title="Nothing here for this filter"
          action={<Button pzId="review.hub.show-all" variant="secondary" size="sm" onClick={() => { setSource('all'); setProject('all') }}>Show everything waiting</Button>}>
          {total} {total === 1 ? 'item waits' : 'items wait'} for you in other projects or from another source.
        </EmptyState>
      ) : (
        <EmptyState icon={CheckCheck} title="Nothing is waiting for you"
          action={<Button pzId="review.hub.empty.close" variant="secondary" size="sm" onClick={closeReview}>Back to your work</Button>}>
          What Agent .0 drafts or assumes, and what Claude proposes, waits here for you to approve. Nothing is waiting now.
        </EmptyState>
      ))}

      <div className="flex flex-col gap-8">
        {byProject.map(([pid, list]) => {
          const id = `review-p-${slug(pid)}`
          const ks = kinds(list)
          return (
            <section key={pid} id={id} aria-labelledby={`${id}-h`} className="flex scroll-mt-4 flex-col gap-3">
              <h3 id={`${id}-h`} tabIndex={-1} className="text-body font-semibold text-heading outline-none">{nameOf(pid)} <span className="font-normal text-ink-soft">({list.length})</span></h3>
              {ks.map(([k, l]) => (
                <div key={k} id={ks.length > 1 ? `${id}-${slug(k)}` : undefined} className="flex scroll-mt-4 flex-col gap-2.5">
                  {ks.length > 1 && <h4 id={`${id}-${slug(k)}-h`} tabIndex={-1} className="text-caption font-semibold text-ink-soft outline-none">{k} ({l.length})</h4>}
                  {/* Cards with space between them (user, 2026-12-04). */}
                  <ul className="flex flex-col gap-2.5">
                    {l.map((e) => <Card key={e.key} e={e} project={nameOf(pid)} busy={busy} onDecide={onDecide} onOpen={onOpen} onShow={onShow} />)}
                  </ul>
                </div>
              ))}
            </section>
          )
        })}

        {showIdeas && (
          <section id="review-ideas" aria-label="Suggested ideas" className="scroll-mt-4">
            <Suggested proposals={ideas} busy={busy}
              onApprove={(it, edits) => idea(() => saveItem({ ...it, ...edits, status: 'draft', updatedAt: new Date().toISOString() }), { severity: 'success', title: 'Added to your projects', body: edits?.title ?? it.title, durationMs: 4000 })}
              onReject={(it) => idea(() => deleteItem(it.id), { severity: 'info', title: 'Suggestion dismissed', body: it.title, durationMs: 3000 })}
              onDefer={(it) => setLater((d) => new Set(d).add(it.id))} />
          </section>
        )}
      </div>
    </Dialog>
  )
}

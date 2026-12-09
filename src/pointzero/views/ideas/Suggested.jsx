// src/pointzero/views/ideas/Suggested.jsx — Scout's proposals, awaiting approval.
//
// Not in the list until approved; Dismiss removes a proposal entirely; Later
// hides it for this visit. A proposal can be edited (in its details) before
// it is approved.

import { useState } from 'react'
import { Check, Pencil, X, Clock } from 'lucide-react'
import { PointIcon } from '../../design/components/Logo.jsx'
import Button from '../../design/components/Button.jsx'
import { TextField, TextArea } from '../../design/components/Field.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { AiPill } from '../../design/components/Origin.jsx'
import { Tag } from '../../design/components/Tag.jsx'
import { splitProposal, joinProposal } from '../../core/proposals.js'

/** "[topic] Followed topic: Agentic UI (query: Agentic UI)" → "Agentic UI"; "[search] Searched "x" (2×)" → "Searched: x". */
function interestsOf(summary) {
  const list = Array.isArray(summary) ? summary : summary ? String(summary).split(' · ') : []
  return list.map((raw) => {
    const t = String(raw).replace(/^\[[a-z]+\]\s*/i, '')
    const topic = t.match(/^Followed topic:\s*(.+?)(?:\s*\(query:.*\))?$/i)
    if (topic) return topic[1].trim()
    const search = t.match(/^Searched\s+"(.+?)"/i)
    if (search) return `Searched: ${search[1]}`
    return t.trim()
  }).filter(Boolean)
}

// The card's type hierarchy (user, 2026-12-04): the title at h3 in the
// heading colour; each section label a small semibold capital "eyebrow", so it
// reads as a label and not as text; the content at body size and weight.
const LABEL = 'text-caption font-semibold uppercase tracking-[0.06em] text-primary'

function Part({ label, text }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className={LABEL}>{label}</dt>
      <dd className="text-ink">{text || '—'}</dd>
    </div>
  )
}

const TAGS = (
  <div className="flex flex-wrap items-center gap-2">
    <AiPill detail="Drafted by Agent .0 from your interests. The problem and why now are its own words, with no source behind them." />
    <span className="rounded-sm border border-line bg-subtle px-1.5 text-caption text-ink-soft">Hypothesis</span>
  </div>
)

// Each Scout idea is a white sticky note (user, 2026-12-04): paper with a soft
// shadow and no outline, the title and the problem only, and three actions.
// See details opens the whole idea in a dialog, where it can also be edited
// or put off until later.
function Proposal({ item, busy, onApprove, onReject, onDefer }) {
  const parts = splitProposal(item.problemStatement)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [f, setF] = useState({ title: item.title ?? '', ...parts })
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  const interests = interestsOf(item.evidenceSummary).slice(0, 5)   // the top five (user, 2026-12-07)
  const edited = f.title !== item.title || f.problem !== parts.problem || f.target !== parts.target || f.wedge !== parts.wedge
  const approve = () => { setOpen(false); onApprove(item, edited ? { title: f.title.trim(), problemStatement: joinProposal(f) } : undefined) }
  const dismiss = () => { setOpen(false); onReject(item) }
  const approveLabel = edited ? 'Approve with edits' : 'Approve'

  return (
    <article
      className="flex h-full min-h-[240px] w-full flex-col gap-3 rounded-sm bg-page p-5 shadow-raised transition-[box-shadow,transform,translate] duration-200 ease-out-soft hover:-translate-y-0.5 hover:shadow-pop"
      data-pz-entity="proposal" data-pz-entity-id={item.id}
    >
      {TAGS}
      <h3 className="text-h3 text-heading">{f.title}</h3>
      <p className="line-clamp-4 text-body text-ink" title={f.problem || undefined}>{f.problem || '—'}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
        <Button pzId="ideas.suggested.approve" data-pz-entity-id={item.id} variant="secondary" size="sm" icon={Check} disabled={busy} onClick={approve}>{approveLabel}</Button>
        <Button pzId="ideas.suggested.dismiss" data-pz-entity-id={item.id} variant="tertiary" size="sm" icon={X} onClick={dismiss} disabled={busy}>Dismiss</Button>
        <Button pzId="ideas.suggested.details" data-pz-entity-id={item.id} variant="tertiary" size="sm" onClick={() => setOpen(true)} className="ml-auto">See details</Button>
      </div>

      <Dialog
        open={open}
        title={f.title || 'Suggested idea'}
        pzId="ideas.suggested.details-dialog"
        width="max-w-[640px]"
        onClose={() => { setOpen(false); setEditing(false) }}
        close={<Button pzId="ideas.suggested.details-close" data-pz-entity-id={item.id} variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={() => { setOpen(false); setEditing(false) }} />}
      >
        {TAGS}
        {editing ? (
          <div className="flex flex-col gap-3">
            <TextField pzId="ideas.suggested.edit-title" label="Title" value={f.title} onChange={set('title')} />
            <TextArea pzId="ideas.suggested.edit-problem" label="Problem" rows={3} value={f.problem} onChange={set('problem')} />
            <TextField pzId="ideas.suggested.edit-target" label="Who it affects" value={f.target} onChange={set('target')} />
            <TextArea pzId="ideas.suggested.edit-wedge" label="Proposed solution" rows={3} value={f.wedge} onChange={set('wedge')} />
          </div>
        ) : (
          <dl className="flex flex-col gap-4 text-body">
            <Part label="Problem" text={f.problem} />
            <Part label="Who it affects" text={f.target} />
            <Part label="Proposed solution" text={f.wedge} />
            {item.shortSummary && <Part label="Why now" text={item.shortSummary} />}
          </dl>
        )}
        {interests.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className={LABEL}>Inspired by your interests</p>
            <ul className="flex flex-wrap gap-1.5">
              {interests.map((t, i) => (
                <li key={i} className="flex max-w-full" title={t}><Tag className="max-w-full overflow-hidden"><span className="truncate">{t}</span></Tag></li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Button pzId="ideas.suggested.approve" data-pz-entity-id={item.id} variant="primary" size="sm" icon={Check} disabled={busy} onClick={approve}>{approveLabel}</Button>
          <Button pzId="ideas.suggested.edit" data-pz-entity-id={item.id} variant="tertiary" size="sm" icon={Pencil} onClick={() => setEditing((v) => !v)} disabled={busy}>
            {editing ? 'Done editing' : 'Edit'}
          </Button>
          <Button pzId="ideas.suggested.later" data-pz-entity-id={item.id} variant="tertiary" size="sm" icon={Clock} onClick={() => { setOpen(false); onDefer(item) }} disabled={busy}>Later</Button>
          <Button pzId="ideas.suggested.dismiss" data-pz-entity-id={item.id} variant="tertiary" size="sm" icon={X} onClick={dismiss} disabled={busy} className="ml-auto">Dismiss</Button>
        </div>
      </Dialog>
    </article>
  )
}

export default function Suggested({ proposals, busy, onApprove, onReject, onDefer, heading = 'Suggested by Agent .0' }) {
  if (!proposals.length) return null
  return (
    <section aria-labelledby="suggested-heading" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="suggested-heading" className="flex items-center gap-2 text-h3 text-heading">
          {/* Agent .0, not "Scout" (user, 2026-12-04). */}
          <PointIcon size={18} className="text-primary" />
          {heading} ({proposals.length})
        </h2>
        <p className="text-body text-ink">Ideas Agent .0 drafted from your interests, not from evidence: each is a hypothesis until real people confirm it. None is in your list or scored until you approve it; Dismiss removes it.</p>
      </div>
      <ul className="grid gap-5 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
        {proposals.map((p) => (
          <li key={p.id} className="flex"><Proposal item={p} busy={busy} onApprove={onApprove} onReject={onReject} onDefer={onDefer} /></li>
        ))}
      </ul>
    </section>
  )
}

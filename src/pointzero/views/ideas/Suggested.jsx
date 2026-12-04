// src/pointzero/views/ideas/Suggested.jsx — Scout's proposals, awaiting approval.
//
// Not in the list until approved; Dismiss removes a proposal entirely; Later
// hides it for this visit. A proposal can be edited before it is approved.

import { useState } from 'react'
import { Telescope, Check, Pencil, X, Clock } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextField, TextArea } from '../../design/components/Field.jsx'
import { Card } from '../../design/components/Misc.jsx'
import { AiPill } from '../../design/components/Origin.jsx'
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
const LABEL = 'text-caption font-semibold uppercase tracking-[0.06em] text-ink'

function Part({ label, text, lines }) {
  const clamp = lines === 2 ? 'line-clamp-2' : 'line-clamp-3'
  return (
    <div className="flex flex-col gap-1">
      <dt className={LABEL}>{label}</dt>
      <dd className={`${clamp} text-ink`} title={text || undefined}>{text || '—'}</dd>
    </div>
  )
}

function Proposal({ item, busy, onApprove, onReject, onDefer }) {
  const parts = splitProposal(item.problemStatement)
  const [editing, setEditing] = useState(false)
  const [f, setF] = useState({ title: item.title ?? '', ...parts })
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  const interests = interestsOf(item.evidenceSummary)
  const edited = f.title !== item.title || f.problem !== parts.problem || f.target !== parts.target || f.wedge !== parts.wedge

  return (
    <Card as="article" interactive className="flex h-full w-full flex-col gap-3 p-4" data-pz-entity="proposal" data-pz-entity-id={item.id}>
      {editing ? (
        <div className="flex flex-col gap-3">
          <TextField pzId="ideas.suggested.edit-title" label="Title" value={f.title} onChange={set('title')} />
          <TextArea pzId="ideas.suggested.edit-problem" label="Problem" rows={3} value={f.problem} onChange={set('problem')} />
          <TextField pzId="ideas.suggested.edit-target" label="Who it affects" value={f.target} onChange={set('target')} />
          <TextArea pzId="ideas.suggested.edit-wedge" label="Proposed solution" rows={2} value={f.wedge} onChange={set('wedge')} />
        </div>
      ) : (
        <>
          {/* Scout's ideas are the model's guesses from your interests, not
              findings (user, 2026-12-04): the AI pill and a Hypothesis tag. */}
          <div className="flex flex-wrap items-center gap-2">
            <AiPill detail="Drafted by Agent .0 from your interests. The problem and why now are its own words, with no source behind them." />
            <span className="rounded-sm border border-line bg-subtle px-1.5 text-caption text-ink">Hypothesis</span>
          </div>
          <h3 className="text-h3 text-heading">{f.title}</h3>
          {/* Streamlined for three columns (user, 2026-12-04): each part as a
              short labelled block, long text clamped; the title attribute keeps
              the whole text on hover. */}
          <dl className="flex flex-col gap-4 text-body">
            <Part label="Problem" text={f.problem} lines={3} />
            <Part label="Who it affects" text={f.target} lines={2} />
            <Part label="Proposed solution" text={f.wedge} lines={3} />
            {item.shortSummary && <Part label="Why now" text={item.shortSummary} lines={2} />}
          </dl>
          {interests.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className={LABEL}>Inspired by your interests</p>
              <ul className="flex flex-wrap gap-1.5">
                {interests.map((t, i) => (
                  <li key={i} className="inline-flex h-6 max-w-full items-center truncate rounded-pill bg-subtle px-2 text-caption text-ink" title={t}>{t}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-line pt-3">
        <Button
          pzId="ideas.suggested.approve" data-pz-entity-id={item.id} variant="secondary" size="sm" icon={Check} disabled={busy}
          onClick={() => onApprove(item, edited ? { title: f.title.trim(), problemStatement: joinProposal(f) } : undefined)}
        >
          {edited ? 'Approve with edits' : 'Approve'}
        </Button>
        <Button pzId="ideas.suggested.edit" data-pz-entity-id={item.id} variant="tertiary" size="sm" icon={Pencil} onClick={() => setEditing((v) => !v)} disabled={busy}>
          {editing ? 'Done editing' : 'Edit'}
        </Button>
        <Button pzId="ideas.suggested.later" data-pz-entity-id={item.id} variant="tertiary" size="sm" icon={Clock} onClick={() => onDefer(item)} disabled={busy}>Later</Button>
        <Button pzId="ideas.suggested.dismiss" data-pz-entity-id={item.id} variant="tertiary" size="sm" icon={X} onClick={() => onReject(item)} disabled={busy} className="ml-auto">Dismiss</Button>
      </div>
    </Card>
  )
}

export default function Suggested({ proposals, busy, onApprove, onReject, onDefer }) {
  if (!proposals.length) return null
  return (
    <section aria-labelledby="suggested-heading" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="suggested-heading" className="flex items-center gap-2 text-h3 text-ink">
          <Telescope size={18} strokeWidth={1.5} className="text-primary" aria-hidden="true" />
          Suggested by Scout ({proposals.length})
        </h2>
        <p className="text-body text-ink">Ideas Agent .0 drafted from your interests, not from evidence: each is a hypothesis until real people confirm it. None is in your list or scored until you approve it; Dismiss removes it.</p>
      </div>
      <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {proposals.map((p) => (
          <li key={p.id} className="flex"><Proposal item={p} busy={busy} onApprove={onApprove} onReject={onReject} onDefer={onDefer} /></li>
        ))}
      </ul>
    </section>
  )
}

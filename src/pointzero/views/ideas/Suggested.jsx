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

function Proposal({ item, busy, onApprove, onReject, onDefer }) {
  const parts = splitProposal(item.problemStatement)
  const [editing, setEditing] = useState(false)
  const [f, setF] = useState({ title: item.title ?? '', ...parts })
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  const edited = f.title !== item.title || f.problem !== parts.problem || f.target !== parts.target || f.wedge !== parts.wedge

  return (
    <Card as="article" interactive className="flex flex-col gap-3 p-4" data-pz-entity="proposal" data-pz-entity-id={item.id}>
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
          <h3 className="text-h3 text-ink">{f.title}</h3>
          <dl className="grid gap-2 text-body sm:grid-cols-[200px_1fr]">
            <dt className="text-caption text-ink">Problem</dt><dd className="whitespace-pre-wrap text-ink">{f.problem || '—'}</dd>
            <dt className="text-caption text-ink">Who it affects</dt><dd className="text-ink">{f.target || '—'}</dd>
            <dt className="text-caption text-ink">Proposed solution</dt><dd className="text-ink">{f.wedge || '—'}</dd>
            {item.shortSummary && (<><dt className="text-caption text-ink">Why now</dt><dd className="text-ink">{item.shortSummary}</dd></>)}
            {item.evidenceSummary && (
              <><dt className="text-caption text-ink">Inspired by your interests</dt>
                <dd className="text-ink">{Array.isArray(item.evidenceSummary) ? item.evidenceSummary.join(' · ') : String(item.evidenceSummary)}</dd></>
            )}
          </dl>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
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
      {proposals.map((p) => (
        <Proposal key={p.id} item={p} busy={busy} onApprove={onApprove} onReject={onReject} onDefer={onDefer} />
      ))}
    </section>
  )
}

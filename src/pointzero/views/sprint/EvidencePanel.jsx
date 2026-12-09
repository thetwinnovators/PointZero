// src/pointzero/views/sprint/EvidencePanel.jsx — one pillar's evidence
// (research update §3.7): sources with Confirm / Reject, "open source",
// snippet preview, a filter for stale or undated, a written reason for an old
// source that still holds, and the person's own discovery evidence (FR-6).
// Only these buttons promote a draft; nothing confirms on the person's behalf.

import { useFocusOnOpen } from '../../ui/arrival.js'
import { useState } from 'react'
import { Check, X, Undo2, Plus, User, FileSearch, Ban, SearchX } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextField, TextArea, SelectField } from '../../design/components/Field.jsx'
import { RadioGroup } from '../../design/components/RadioGroup.jsx'
import { Segmented, EmptyState } from '../../design/components/Misc.jsx'
import { SourceChip } from './parts.jsx'
import { classifyFreshness, evidenceQualifies, DEFAULT_FRESHNESS } from '../../core/freshness.js'
import {
  confirmEvidence, unconfirmEvidence, rejectEvidence, restoreEvidence, setAgeReason, addDiscoveryEvidence, DISCOVERY_KINDS,
} from '../../core/evidenceOps.js'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'drafts', label: 'To review' },
  { id: 'counted', label: 'Counted' },
  { id: 'old', label: 'Stale or undated' },
  { id: 'rejected', label: 'Rejected' },
]

const KIND_LABEL = { interview: 'Interview', survey: 'Survey', waitlist: 'Waitlist sign-ups', 'pre-sale': 'Pre-sale', note: 'Note' }

function AgeReason({ s, pillar, e }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState(e.evergreen ? 'evergreen' : 'override')
  const [reason, setReason] = useState(e.evergreen?.reason ?? e.override?.reason ?? '')
  const current = e.evergreen ?? e.override
  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-caption font-normal text-ink-soft">
        {current
          ? <span>Counted anyway ({e.evergreen ? 'evergreen' : 'override'}): “{current.reason}”</span>
          : <span>Not counted: too old or undated.</span>}
        <Button pzId="decide.evidence.age-reason" data-pz-entity-id={e.id} variant="tertiary" size="sm" onClick={() => setOpen(true)}>
          {current ? 'Change reason' : 'It still holds…'}
        </Button>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2 rounded-md border border-line bg-subtle p-3">
      <RadioGroup pzId="decide.evidence.age-kind" legend="Why it still holds" hideLegend inline value={kind} onChange={setKind} options={[
        { value: 'evergreen', label: 'Timeless (for example a law or standard)' },
        { value: 'override', label: 'My judgement' },
      ]} />
      <TextField pzId="decide.evidence.age-text" label="Reason (required; stored with the source)" value={reason} onChange={(ev) => setReason(ev.target.value)} />
      <div className="flex gap-2">
        <Button
          pzId="decide.evidence.age-save" variant="secondary" size="sm" disabled={!reason.trim()}
          onClick={async () => {
            const other = kind === 'evergreen' ? 'override' : 'evergreen'
            let r = setAgeReason(s.latest.current, pillar, e.id, other, '')
            r = setAgeReason(r.item, pillar, e.id, kind, reason)
            await s.apply(r); setOpen(false)
          }}
        >Save reason</Button>
        {current && <Button pzId="decide.evidence.age-clear" variant="tertiary" size="sm" onClick={async () => { let r = setAgeReason(s.latest.current, pillar, e.id, 'evergreen', ''); r = setAgeReason(r.item, pillar, e.id, 'override', ''); await s.apply(r); setOpen(false) }}>Remove reason</Button>}
        <Button pzId="decide.evidence.age-cancel" variant="tertiary" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </div>
  )
}

function EvidenceItem({ s, pillar, e, now, th }) {
  const isMine = e.source === 'user_discovery'
  const confirmed = e.source === 'web' && e.confirmedAt
  const rejected = !!e.rejectedAt
  const counts = evidenceQualifies(e, now, th)
  const fresh = classifyFreshness(e.publishedDate, now, th)
  const act = (fn) => () => s.apply(fn(s.latest.current, pillar, e.id))

  let status
  if (rejected) status = { icon: Ban, text: isMine ? 'Removed' : 'Rejected' }
  else if (isMine) status = { icon: User, text: `Your discovery: ${KIND_LABEL[e.kind] ?? 'Note'}${e.date ? `, ${e.date}` : ''}` }
  else if (confirmed) status = { icon: Check, text: counts ? 'Confirmed, counts toward BUILD' : 'Confirmed, not counted' }
  else status = { icon: FileSearch, text: 'Draft from web research: not counted until you confirm it' }
  const Icon = status.icon

  return (
    <li className={`flex flex-col gap-2 rounded-md border p-3 ${confirmed && counts ? 'border-build-accent' : 'border-line'} ${rejected ? 'bg-subtle' : 'bg-page'}`} data-pz-entity="evidence" data-pz-entity-id={e.id}>
      <p className="flex items-center gap-1.5 text-caption text-ink-soft"><Icon size={14} strokeWidth={1.5} aria-hidden="true" />{status.text}</p>
      <p className={`text-body text-ink ${rejected ? 'line-through' : ''}`}>{e.claim}</p>
      {e.detail && <p className="text-caption font-normal text-ink-soft">{e.detail}</p>}
      {!isMine && (e.url || e.publishedDate) && <SourceChip evidence={e} now={now} thresholds={th} />}
      {e.title && <p className="text-caption font-normal text-ink-soft">{e.title}</p>}
      {e.snippet && (
        <details>
          <summary data-pz-id="decide.evidence.snippet" data-pz-entity-id={e.id} className="cursor-pointer text-caption text-primary">What the source says (the text the model read)</summary>
          <blockquote className="mt-1 rounded-sm bg-subtle px-3 py-2 text-caption font-normal text-ink-soft">{e.snippet}</blockquote>
        </details>
      )}
      {confirmed && !counts && !rejected && (fresh === 'stale' || fresh === 'undated') && <AgeReason s={s} pillar={pillar} e={e} />}
      <div className="flex flex-wrap gap-1">
        {!rejected && !isMine && !confirmed && e.url && (
          <Button pzId="decide.evidence.confirm" data-pz-entity-id={e.id} variant="secondary" size="sm" icon={Check} onClick={act(confirmEvidence)}>Confirm source</Button>
        )}
        {!rejected && confirmed && <Button pzId="decide.evidence.unconfirm" data-pz-entity-id={e.id} variant="tertiary" size="sm" icon={Undo2} onClick={act(unconfirmEvidence)}>Undo confirm</Button>}
        {!rejected && <Button pzId="decide.evidence.reject" data-pz-entity-id={e.id} variant="tertiary" size="sm" icon={X} onClick={act(rejectEvidence)}>{isMine ? 'Remove' : 'Reject'}</Button>}
        {rejected && <Button pzId="decide.evidence.restore" data-pz-entity-id={e.id} variant="tertiary" size="sm" icon={Undo2} onClick={act(restoreEvidence)}>Restore</Button>}
      </div>
    </li>
  )
}

// The panel holds whether it is open, so an empty pillar can offer the same Add button.
function AddDiscovery({ s, pillar, setOpen }) {
  const [f, setF] = useState({ kind: 'interview', claim: '', date: '', detail: '' })
  return <DiscoveryForm s={s} pillar={pillar} f={f} setF={setF} setOpen={setOpen} />
}

/** The open form; focus lands in it (usability test, 2026-12-03). */
function DiscoveryForm({ s, pillar, f, setF, setOpen }) {
  const opened = useFocusOnOpen()
  return (
    <form
      ref={opened}
      className="grid grid-cols-1 gap-3 rounded-md bg-tray p-4 md:grid-cols-2"
      onSubmit={async (ev) => { ev.preventDefault(); if (!f.claim.trim()) return; await s.apply(addDiscoveryEvidence(s.latest.current, pillar, f)); setF({ kind: 'interview', claim: '', date: '', detail: '' }); setOpen(false) }}
    >
      <p className="text-caption font-normal text-ink-soft md:col-span-2">Evidence you gathered yourself counts toward BUILD. Record what you actually found.</p>
      <SelectField pzId="decide.evidence.add-kind" label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}
        options={DISCOVERY_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
      <TextField pzId="decide.evidence.add-date" label="When" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <TextArea pzId="decide.evidence.add-claim" label="What you found" required rows={3} value={f.claim} onChange={(e) => setF({ ...f, claim: e.target.value })} placeholder="Example: 14 of 20 gym owners we interviewed track lapsed members by hand." />
      <TextArea pzId="decide.evidence.add-detail" label="Details (optional)" rows={3} value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} />
      <div className="flex gap-2 md:col-span-2">
        <Button pzId="decide.evidence.add-save" type="submit" variant="secondary" size="sm" disabled={!f.claim.trim()}>Add evidence</Button>
        <Button pzId="decide.evidence.add-cancel" variant="tertiary" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  )
}

export default function EvidencePanel({ s, pillar, now = new Date() }) {
  const [filter, setFilter] = useState('all')
  const [adding, setAdding] = useState(false)
  const addButton = <Button pzId="decide.evidence.add" variant="secondary" size="sm" icon={Plus} onClick={() => setAdding(true)}>Add your own evidence</Button>
  const item = s.item
  const th = item.researchSettings ?? DEFAULT_FRESHNESS
  const all = Array.isArray(item.stage5?.pillars?.[pillar]?.evidence) ? item.stage5.pillars[pillar].evidence.filter(Boolean) : []
  const shown = all.filter((e) => {
    if (filter === 'rejected') return !!e.rejectedAt
    if (e.rejectedAt) return false
    if (filter === 'drafts') return e.source !== 'user_discovery' && !(e.source === 'web' && e.confirmedAt)
    if (filter === 'counted') return evidenceQualifies(e, now, th)
    if (filter === 'old') return e.source !== 'user_discovery' && ['stale', 'undated'].includes(classifyFreshness(e.publishedDate, now, th))
    return true
  })
  return (
    <div className="flex flex-col gap-3">
      {/* A block wrapper, so the column does not stretch the track to full width. */}
      <div>
        <Segmented pzId="decide.evidence.filter" label={`Show ${pillar} evidence`} value={filter} onChange={setFilter}
          options={FILTERS.map((f) => ({ value: f.id, label: f.label }))} />
      </div>
      {/* Never a dead end (user, 2026-12-09): a filter that hides everything offers all; an empty pillar, your own evidence. */}
      {shown.length > 0 ? <ul className="flex flex-col gap-2">{shown.map((e) => <EvidenceItem key={e.id ?? e.claim} s={s} pillar={pillar} e={e} now={now} th={th} />)}</ul>
        : all.length ? (
          <EmptyState icon={SearchX} title="Nothing matches this filter"
            action={<Button pzId="decide.evidence.show-all" variant="secondary" size="sm" onClick={() => setFilter('all')}>Show all evidence</Button>}>
            {all.length} {all.length === 1 ? 'piece of evidence is' : 'pieces of evidence are'} on this pillar under another filter.
          </EmptyState>
        ) : !adding && (
          <EmptyState icon={FileSearch} title="No evidence on this pillar yet" action={addButton}>
            Web research adds sources here. Add what you found yourself, such as interviews or figures; it counts toward BUILD.
          </EmptyState>
        )}
      {adding ? <AddDiscovery s={s} pillar={pillar} setOpen={setAdding} /> : all.length > 0 && <div>{addButton}</div>}
    </div>
  )
}

// src/pointzero/views/sprint/EvidencePanel.jsx — one pillar's evidence
// (research update §3.7): sources with Confirm / Reject, "open source",
// snippet preview, a filter for stale or undated, a written reason for an old
// source that still holds, and the person's own discovery evidence (FR-6).
// Only these buttons promote a draft; nothing confirms on the person's behalf.
// Checked evidence moves a pillar's score (user, 2026-12-10, mockup
// decide-evidence-moves-score.html): each item that can count has a Counted
// tick and says who checked it; the form records the source, the date, which
// way it points and who checked it, and says what it will do to the score.

import { useFocusOnOpen } from '../../ui/arrival.js'
import { useEffect, useState } from 'react'
import { Check, X, Undo2, Plus, User, FileSearch, Ban, SearchX, FileText, Link2 } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { TextField, TextArea, SelectField, Checkbox } from '../../design/components/Field.jsx'
import { RadioGroup } from '../../design/components/RadioGroup.jsx'
import { Segmented, EmptyState } from '../../design/components/Misc.jsx'
import { SourceChip } from './parts.jsx'
import { classifyFreshness, evidenceQualifies, DEFAULT_FRESHNESS } from '../../core/freshness.js'
import {
  confirmEvidence, unconfirmEvidence, rejectEvidence, restoreEvidence, setAgeReason, addDiscoveryEvidence, DISCOVERY_KINDS,
  checkEvidence, uncheckEvidence,
} from '../../core/evidenceOps.js'
import { KIND_LABEL, isChecked, directionOf, whyNoLift, previewLift, strengthOf } from '../../core/evidenceLift.js'
import { OWNER } from '../../core/team.js'
import { useTeam } from '../team/presence.js'
import { listAttachments } from '../../core/api.js'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'drafts', label: 'To review' },
  { id: 'counted', label: 'Counted' },
  { id: 'old', label: 'Stale or undated' },
  { id: 'rejected', label: 'Rejected' },
]

const day = (iso) => String(iso ?? '').slice(0, 10)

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

function EvidenceItem({ s, pillar, e, now, th, again }) {
  const isMine = e.source === 'user_discovery'
  const confirmed = e.source === 'web' && e.confirmedAt
  const rejected = !!e.rejectedAt
  const counts = evidenceQualifies(e, now, th)
  const fresh = classifyFreshness(e.publishedDate, now, th)
  const act = (fn) => () => s.apply(fn(s.latest.current, pillar, e.id))
  // Evidence that can count has a Counted tick: your own, and confirmed sources.
  const countable = !rejected && (isMine || confirmed)

  let status
  if (rejected) status = { icon: Ban, text: isMine ? 'Removed' : 'Rejected' }
  else if (isMine) status = { icon: User, text: `Your evidence: ${KIND_LABEL[e.kind] ?? 'Note'}${e.date ? `, ${e.date}` : ''}` }
  else if (confirmed) status = { icon: Check, text: counts ? 'Confirmed, counts toward BUILD' : 'Confirmed, not counted' }
  else status = { icon: FileSearch, text: 'Draft from web research: not counted until you confirm it' }
  const Icon = status.icon

  return (
    <li className={`flex flex-col gap-2 rounded-md border p-3 ${confirmed && counts ? 'border-build-accent' : 'border-line'} ${rejected ? 'bg-subtle' : 'bg-page'}`} data-pz-id="decide.evidence.row" data-pz-entity="evidence" data-pz-entity-id={e.id}>
      <p className="flex items-center gap-1.5 text-caption text-ink-soft"><Icon size={14} strokeWidth={1.5} aria-hidden="true" />{status.text}</p>
      <p className={`text-body text-ink ${rejected ? 'line-through' : ''}`}>{e.claim}</p>
      {e.detail && <p className="text-caption font-normal text-ink-soft">{e.detail}</p>}
      {isMine && (e.sourceFile || e.url || directionOf(e) === 'weakens') && (
        <p className="flex flex-wrap items-center gap-2 text-caption font-normal text-ink-soft">
          {directionOf(e) === 'weakens' && <Chip tone="drop">Weakens this pillar</Chip>}
          {e.sourceFile && <span className="inline-flex items-center gap-1"><FileText size={14} strokeWidth={1.5} aria-hidden="true" />{e.sourceFile}</span>}
          {/* A link only for http(s): anything else is shown as text, never made clickable. */}
          {e.url && (/^https?:\/\//i.test(e.url)
            ? <a data-pz-id="decide.evidence.source-link" data-pz-entity-id={e.id} href={e.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline"><Link2 size={14} strokeWidth={1.5} aria-hidden="true" />{e.url}</a>
            : <span className="inline-flex items-center gap-1"><Link2 size={14} strokeWidth={1.5} aria-hidden="true" />{e.url}</span>)}
        </p>
      )}
      {countable && <Counted s={s} pillar={pillar} e={e} now={now} th={th} again={again} />}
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

/**
 * The Counted tick, who checked the item, and why it does not move the score
 * when it does not, with the action that fixes it (never a dead end).
 */
function Counted({ s, pillar, e, now, th, again }) {
  const excluded = !!e.excludedAt
  const why = whyNoLift(e, now, th)
  const unchecked = why && !isChecked(e)
  const toggle = () => s.apply((excluded ? checkEvidence : uncheckEvidence)(s.latest.current, pillar, e.id, new Date(), OWNER))
  return (
    <div className="flex flex-col gap-1.5 border-t border-line pt-2">
      <Checkbox pzId="decide.evidence.count" data-pz-entity-id={e.id} size="sm" checked={!excluded} onChange={toggle}
        label={excluded ? 'Not counted' : 'Counted'}
        description={excluded
          ? `Unticked${e.excludedAt?.by?.name ? ` by ${e.excludedAt.by.name}` : ''}${e.excludedAt?.at ? ` on ${day(e.excludedAt.at)}` : ''}. It stays here but does not count or move the score.`
          : isChecked(e) ? `Checked by ${e.checkedBy.name}${e.checkedBy.at ? ` on ${day(e.checkedBy.at)}` : ''}` : null} />
      {!excluded && why && (
        <div className="flex flex-wrap items-center gap-2 text-caption font-normal text-ink-soft">
          <span>{why}</span>
          {unchecked
            ? <Button pzId="decide.evidence.check-me" data-pz-entity-id={e.id} variant="tertiary" size="sm" icon={Check} onClick={() => s.apply(checkEvidence(s.latest.current, pillar, e.id, new Date(), OWNER))}>I have checked it</Button>
            : e.source === 'user_discovery' && <Button pzId="decide.evidence.readd" data-pz-entity-id={e.id} variant="tertiary" size="sm" icon={Plus} onClick={() => again(e)}>Record it again with a source and date</Button>}
        </div>
      )}
    </div>
  )
}

const BLANK = { kind: 'interview', claim: '', date: '', detail: '', source: '', url: '', direction: 'supports', by: OWNER.id }

/** The project's files, for "Source" (from the files page; none without the server). */
function useFiles(id) {
  const [files, setFiles] = useState([])
  useEffect(() => {
    let live = true
    listAttachments(id).then((r) => { if (live) setFiles((r?.attachments ?? []).map((a) => a?.name).filter(Boolean)) }).catch(() => {})
    return () => { live = false }
  }, [id])
  return files
}

/** The open form; focus lands in it (usability test, 2026-12-03). */
function DiscoveryForm({ s, pillar, start, setOpen }) {
  const opened = useFocusOnOpen()
  const [f, setF] = useState(() => ({ ...BLANK, ...start }))
  const files = useFiles(s.item.id)
  const [team] = useTeam(s.item.id)
  const people = [OWNER, ...(Array.isArray(team) ? team : [])]
  const by = people.find((p) => p.id === f.by) ?? null
  const draft = {
    source: 'user_discovery', kind: f.kind, claim: f.claim, date: f.date || null, direction: f.direction,
    sourceFile: f.source && f.source !== '__link' ? f.source : null, url: f.source === '__link' ? f.url.trim() || null : null,
    checkedBy: by ? { name: by.name } : null,
  }
  const th = s.item.researchSettings ?? DEFAULT_FRESHNESS
  const p = previewLift(s.item.stage5?.pillars?.[pillar], draft, new Date(), th)
  let effect
  if (!strengthOf(draft)) effect = 'A note is kept as context; it does not move the score.'
  else if (!p.counts) effect = whyNoLift(draft, new Date(), th) ?? 'It will not move the score.'
  else if (p.mixed) effect = `${pillar} would have evidence both ways, so it keeps .0's score and asks you to review it.`
  else if (p.after !== p.before) effect = `It ${f.direction === 'weakens' ? 'lowers' : 'lifts'} ${pillar} from ${p.before} to ${p.after}.`
  else effect = `${pillar} stays at ${p.before}: ${f.direction === 'weakens' ? 'it is already at or below' : 'it is already at or above'} what this evidence sets.`
  const linkBad = f.source === '__link' && f.url.trim() !== '' && !/^https?:\/\/\S+$/i.test(f.url.trim())
  const save = async (ev) => {
    ev.preventDefault()
    if (!f.claim.trim() || linkBad) return
    await s.apply(addDiscoveryEvidence(s.latest.current, pillar, {
      kind: f.kind, claim: f.claim, date: f.date || null, detail: f.detail, direction: f.direction,
      sourceFile: draft.sourceFile, url: draft.url,
    }, new Date(), by))
    setOpen(false)
  }
  return (
    <form ref={opened} className="grid grid-cols-1 gap-3 rounded-md bg-tray p-4 pg-md:grid-cols-2" onSubmit={save}>
      <p className="text-caption font-normal text-ink-soft pg-md:col-span-2">Evidence a person has checked, with a source and a recent date, can move this pillar's score. Record the result you found.</p>
      <SelectField pzId="decide.evidence.add-kind" label="Kind of evidence" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}
        options={DISCOVERY_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
      <TextField pzId="decide.evidence.add-date" label="Date of the evidence" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <div className="pg-md:col-span-2"><TextArea pzId="decide.evidence.add-claim" label="What it shows, with the figure" hint="Write the result, not the activity." required rows={3} value={f.claim} onChange={(e) => setF({ ...f, claim: e.target.value })} placeholder="Example: on-time delivery rose from 80% to 87% in a six-week trial." /></div>
      <SelectField pzId="decide.evidence.add-source" label="Source" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}
        options={[{ value: '', label: 'Choose a project file or a link' }, ...files.map((n) => ({ value: n, label: n })), { value: '__link', label: 'A link' }]} />
      <SelectField pzId="decide.evidence.add-by" label="Checked by" value={f.by} onChange={(e) => setF({ ...f, by: e.target.value })}
        options={people.map((m) => ({ value: m.id, label: m.id === OWNER.id ? `${m.name} (you)` : m.name }))} />
      {f.source === '__link' && <div className="pg-md:col-span-2"><TextField pzId="decide.evidence.add-link" label="Link" type="url" error={linkBad ? 'The link must start with http:// or https://' : undefined} value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" /></div>}
      <div className="pg-md:col-span-2">
        <RadioGroup pzId="decide.evidence.add-direction" legend="Direction" inline value={f.direction} onChange={(v) => setF({ ...f, direction: v })} options={[
          { value: 'supports', label: 'Supports this pillar' },
          { value: 'weakens', label: 'Weakens this pillar' },
        ]} />
      </div>
      <div className="pg-md:col-span-2"><TextArea pzId="decide.evidence.add-detail" label="Notes (optional)" rows={2} value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} /></div>
      <p className="text-caption font-normal text-ink pg-md:col-span-2" role="status" aria-live="polite" data-pz-id="decide.evidence.add-effect">Saved with the checker's name and the time. {effect}</p>
      <div className="flex gap-2 pg-md:col-span-2">
        <Button pzId="decide.evidence.add-save" type="submit" variant="secondary" size="sm" disabled={!f.claim.trim() || linkBad}>Save evidence</Button>
        <Button pzId="decide.evidence.add-cancel" variant="tertiary" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  )
}

export default function EvidencePanel({ s, pillar, now = new Date() }) {
  const [filter, setFilter] = useState('all')
  // false, or what the form opens with ({} for a blank one).
  const [adding, setAdding] = useState(false)
  const again = (e) => setAdding({ kind: e.kind ?? 'interview', claim: e.claim ?? '', detail: e.detail ?? '', date: e.date ?? '', direction: directionOf(e) })
  const addButton = <Button pzId="decide.evidence.add" variant="secondary" size="sm" icon={Plus} onClick={() => setAdding({})}>Add evidence</Button>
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
      {shown.length > 0 ? <ul className="flex flex-col gap-2">{shown.map((e) => <EvidenceItem key={e.id ?? e.claim} s={s} pillar={pillar} e={e} now={now} th={th} again={again} />)}</ul>
        : all.length ? (
          <EmptyState icon={SearchX} title="Nothing matches this filter"
            action={<Button pzId="decide.evidence.show-all" variant="secondary" size="sm" onClick={() => setFilter('all')}>Show all evidence</Button>}>
            {all.length} {all.length === 1 ? 'piece of evidence is' : 'pieces of evidence are'} on this pillar under another filter.
          </EmptyState>
        ) : !adding && (
          <EmptyState icon={FileSearch} title="No evidence on this pillar yet" action={addButton}>
            Web research adds sources here. Add what you found yourself, such as interviews, trial results or an approved budget; checked evidence counts toward Build and can move this pillar's score.
          </EmptyState>
        )}
      {adding ? <DiscoveryForm key={JSON.stringify(adding)} s={s} pillar={pillar} start={adding} setOpen={setAdding} /> : all.length > 0 && <div>{addButton}</div>}
    </div>
  )
}

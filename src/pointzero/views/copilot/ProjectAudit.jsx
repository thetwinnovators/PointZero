// src/pointzero/views/copilot/ProjectAudit.jsx — the Project audit tab in the
// Agent .0 window (user, 2026-12-04): a timeline of the open project, by day,
// newest first. Who did it (Agent .0, you, PointZero), when, where, and which
// events were decisions or validations. Comments are added here and kept in
// the append-only audit log on this computer.

import { useEffect, useMemo, useState } from 'react'
import { Bot, User, Cpu, MessageSquare, Check, Flag, MessageSquarePlus } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextArea } from '../../design/components/Field.jsx'
import { auditCopilot, listCopilotAudit } from '../../core/api.js'
import { projectAudit, filterAudit, byDay, AUDIT_FILTERS, ACTORS } from '../../core/projectAudit.js'

const ICON = { agent: Bot, you: User, system: Cpu }
const KIND_TAG = { decision: 'Decision', validation: 'Validated' }

const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
function dayLabel(day) {
  const today = new Date()
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const y = new Date(today); y.setDate(today.getDate() - 1)
  const d = new Date(`${day}T12:00:00`)
  const label = d.toLocaleDateString([], { day: '2-digit', month: 'short', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) })
  return day === key(today) ? `${label} · today` : day === key(y) ? `${label} · yesterday` : label
}

function Event({ e }) {
  const Icon = e.kind === 'comment' ? MessageSquare : e.kind === 'validation' ? Check : e.kind === 'decision' ? Flag : ICON[e.actor]
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0" data-pz-entity="audit-event" data-pz-entity-id={e.id}>
      <span aria-hidden="true" className={`z-[1] mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-pill border bg-page ${e.actor === 'agent' ? 'border-copilot text-copilot' : 'border-line text-primary'}`}>
        <Icon size={13} strokeWidth={1.5} />
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-1.5 text-body font-semibold text-heading">
          <span>{e.title}</span>
          {e.actor === 'agent' && <span className="rounded-pill border border-copilot bg-copilot-tint px-2 text-caption font-semibold text-ink">Agent .0</span>}
          {KIND_TAG[e.kind] && <span className="rounded-pill border border-line bg-subtle px-2 text-caption font-normal text-ink-soft">{KIND_TAG[e.kind]}</span>}
        </p>
        {e.body && <p className={`break-words text-body text-ink ${e.kind === 'comment' ? 'whitespace-pre-wrap' : ''}`}>{e.body}</p>}
        <p className="text-caption font-normal text-ink-soft">
          {ACTORS[e.actor]} · <time dateTime={e.at}>{time(e.at)}</time>{e.where ? ` · ${e.where}` : ''}
        </p>
      </div>
    </li>
  )
}

export default function ProjectAudit({ host }) {
  const item = host?.kind === 'sprint' || host?.kind === 'client' ? host.latest?.() : null
  const id = item?.id ?? null
  const [log, setLog] = useState([])
  const [offline, setOffline] = useState(false)
  const [filter, setFilter] = useState('all')
  const [comment, setComment] = useState('')
  const [saving, setSaving] = useState(false)

  const [tick, setTick] = useState(0)
  const updatedAt = item?.updatedAt
  useEffect(() => {
    if (!id) return undefined
    let live = true
    listCopilotAudit(id, 500)
      .then((r) => { if (live) { setLog(r?.entries ?? []); setOffline(false) } })
      .catch(() => { if (live) setOffline(true) })
    return () => { live = false }
  }, [id, updatedAt, tick])

  const events = useMemo(() => projectAudit(item, log), [item, log])
  const shown = filterAudit(events, filter)

  if (!item) return <p className="text-body text-ink">Open a project to see its audit: what Agent .0, you and PointZero did, and who decided or validated what, and when.</p>

  const add = async () => {
    const text = comment.trim()
    if (!text) return
    setSaving(true)
    const r = await auditCopilot({ sprintId: id, action: 'comment', outcome: 'commented', detail: text, args: { where: host?.phase ?? '' } })
    setSaving(false)
    if (r) { setComment(''); setTick((n) => n + 1) } else setOffline(true)
  }

  return (
    <div className="flex flex-col gap-4" data-pz-id="audit.panel">
      <div className="flex flex-col gap-2">
        <TextArea pzId="audit.comment" label="Add a comment" rows={2} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)}
          hint="Saved in this project's audit with the time. Comments cannot be edited or deleted." />
        <Button pzId="audit.comment-add" variant="secondary" size="sm" icon={MessageSquarePlus} className="self-start" onClick={add} disabled={!comment.trim() || saving} loading={saving}>Add comment</Button>
      </div>

      <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
        {AUDIT_FILTERS.map((f) => (
          <button key={f.id} type="button" data-pz-id="audit.filter" data-pz-entity-id={f.id} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
            className={`h-8 rounded-sm border px-2.5 text-caption ${filter === f.id ? 'border-heading bg-heading font-semibold text-page' : 'border-line bg-page text-ink hover:border-primary'}`}>
            {f.label}
          </button>
        ))}
      </div>

      {offline && <p role="note" className="rounded-md border border-park-accent bg-provisional-tint px-3 py-2 text-caption font-normal text-ink-soft">Agent .0&apos;s log and comments could not be loaded, so only what the project itself records is shown.</p>}

      {shown.length === 0
        ? <p className="text-body text-ink">{filter === 'comments' ? 'No comments yet.' : 'Nothing recorded for this filter yet.'}</p>
        : byDay(shown).map((g) => (
          <section key={g.day} aria-label={dayLabel(g.day)} className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 text-body font-semibold text-heading">
              <span aria-hidden="true" className="h-2 w-2 rounded-pill bg-primary" />{dayLabel(g.day)}
              <span className="rounded-pill bg-subtle px-2 text-caption font-normal text-ink-soft">{g.events.length}</span>
            </h3>
            <ol className="relative flex flex-col pl-0.5 before:absolute before:bottom-3 before:left-[12px] before:top-3 before:w-px before:bg-line">
              {g.events.map((e) => <Event key={e.id} e={e} />)}
            </ol>
          </section>
        ))}
    </div>
  )
}

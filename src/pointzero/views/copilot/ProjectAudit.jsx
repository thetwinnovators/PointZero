// src/pointzero/views/copilot/ProjectAudit.jsx — the Project audit tab in the
// .0 window (user, 2026-12-04): a timeline of the open project, by day,
// newest first. Who did it (.0, you, PointZero), when, where, and which
// events were decisions or validations. Past comments still show; the box to
// add one was removed (user, 2026-12-04).

import { startCommentMode } from '../comments/commentStore.js'
import { useEffect, useMemo, useState, useSyncExternalStore, useCallback } from 'react'
import { Bot, User, Cpu, MessageSquare, MessageSquarePlus, Check, Flag, FolderOpen, RefreshCw, History } from 'lucide-react'
import { EmptyState } from '../../design/components/Misc.jsx'
import Button from '../../design/components/Button.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { ChoiceChips } from '../../design/components/Tag.jsx'
import { projectTitle } from '../../core/clientDiscovery.js'
import { projectName } from '../../core/projectName.js'
import { listCopilotAudit } from '../../core/api.js'
import { loadTeamActivity, onTeamActivity } from '../../core/teamActivity.js'
import { colourOf, initials } from '../../core/team.js'
import ClaudeMark from '../../ui/ClaudeMark.jsx'
import { projectAudit, filterAudit, byDay, AUDIT_FILTERS, ACTORS } from '../../core/projectAudit.js'
import AgentChanges from './AgentChanges.jsx'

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
  const c = e.actor === 'team' ? colourOf({ colour: e.colour }) : null
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0" data-pz-entity="audit-event" data-pz-entity-id={e.id}>
      {c ? (
        // A teammate: their avatar, ringed in their cursor colour.
        <span aria-hidden="true" className={`z-[1] mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-pill border-2 bg-page text-caption font-semibold leading-none text-heading ${c.border}`}>
          {e.photo ? <img src={e.photo} alt="" className="h-full w-full object-cover" /> : initials(e.who).slice(0, 1)}
        </span>
      ) : (
        <span aria-hidden="true" className={`z-[1] mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-pill border bg-page ${e.actor === 'agent' ? 'border-copilot text-copilot' : 'border-line text-primary'}`}>
          <Icon size={13} strokeWidth={1.5} />
        </span>
      )}
      <div className="flex min-w-0 flex-col gap-0.5">
        {/* 13 px through the audit list, tags without an outline (user, 2026-12-08). */}
        <p className="flex flex-wrap items-center gap-1.5 text-chip font-semibold text-heading">
          <span>{e.title}</span>
          {e.actor === 'agent' && <Chip tone="agent" className="text-chip!">.0</Chip>}
          {KIND_TAG[e.kind] && <Chip className="text-chip!">{KIND_TAG[e.kind]}</Chip>}
        </p>
        {e.body && <p className={`break-words text-chip font-normal text-ink/80 ${e.kind === 'comment' ? 'whitespace-pre-wrap' : ''}`}>{e.body}</p>}
        {e.tool && <p className="text-chip font-normal text-ink-soft">MCP tool: <code className="font-data">{e.tool}</code></p>}
        <p className="mt-0.5 flex flex-wrap items-center gap-1 text-chip font-normal text-ink-soft">
          {e.actor === 'team' ? e.who : ACTORS[e.actor]}
          {/* Claude, through this person's account (core/claudeConnector.js). */}
          {e.via === 'claude' && <><ClaudeMark size={14} label="Claude" /><span>via Claude</span></>} · <time dateTime={e.at}>{time(e.at)}</time>{e.where ? ` · ${e.where}` : ''}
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
  const [attempt, setAttempt] = useState(0)   // Try again reads the log once more
  const updatedAt = item?.updatedAt
  useEffect(() => {
    if (!id) return undefined
    let live = true
    listCopilotAudit(id, 500)
      .then((r) => { if (live) { setLog(r?.entries ?? []); setOffline(false) } })
      .catch(() => { if (live) setOffline(true) })
    return () => { live = false }
  }, [id, updatedAt, attempt])

  // The simulated team's activity, live (core/teamActivity.js).
  const getTeam = useCallback(() => loadTeamActivity(id), [id])
  const subTeam = useCallback((fn) => onTeamActivity((pid) => { if (pid === id) fn() }), [id])
  const team = useSyncExternalStore(subTeam, getTeam, getTeam)
  const events = useMemo(() => [...projectAudit(item, log), ...team].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)), [item, log, team])
  const shown = filterAudit(events, filter)

  if (!item) {
    return (
      <EmptyState icon={History} title="No project open"
        action={<Button pzId="audit.open-projects" variant="secondary" size="sm" icon={FolderOpen} to="/ideas">Open Projects</Button>}>
        Open a project to see its audit: what .0, you and PointZero did, and who decided or validated what, and when.
      </EmptyState>
    )
  }

  return (
    <div className="flex flex-col gap-4" data-pz-id="audit.panel">
      {/* Which project this audit is for (user, 2026-12-04). */}
      <p className="flex items-start gap-1.5 text-caption font-semibold text-heading">
        <FolderOpen size={16} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
        <span><span className="sr-only">Project: </span>{projectTitle({ ...item, title: projectName(item) })}</span>
      </p>
      <AgentChanges projectId={id} />
      <ChoiceChips pzId="audit.filter" label="Show" size="sm" value={filter} onChange={setFilter}
        options={AUDIT_FILTERS.map((f) => ({ value: f.id, label: f.label }))} />

      {offline && (
        <div role="note" className="flex flex-col items-start gap-2 rounded-md border border-park-accent bg-provisional-tint px-3 py-2">
          <p className="text-caption font-normal text-ink-soft">.0&apos;s log and comments could not be loaded, so only what the project itself records is shown.</p>
          <Button pzId="audit.retry" variant="secondary" size="sm" icon={RefreshCw} onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
        </div>
      )}

      {shown.length === 0
        ? (
          // Never a dead end (user, 2026-12-09): a filter offers all events; an empty log, a fresh read.
          filter === 'comments' ? (
            <EmptyState icon={MessageSquare} title="No comments yet"
              action={<Button pzId="audit.comment" variant="secondary" size="sm" icon={MessageSquarePlus} onClick={startCommentMode}>Add a comment</Button>}>
              Every comment, reply and resolve on this project is listed here. Press C, or Add a comment, then select what it is about.
            </EmptyState>
          ) : filter !== 'all' ? (
            <EmptyState icon={History} title="Nothing of this kind yet"
              action={<Button pzId="audit.show-all" variant="secondary" size="sm" onClick={() => setFilter('all')}>Show all events</Button>}>
              Nothing recorded on this project matches this filter. All shows every event, newest first.
            </EmptyState>
          ) : (
            <EmptyState icon={History} title="Nothing recorded yet"
              action={<Button pzId="audit.check-again" variant="secondary" size="sm" icon={RefreshCw} onClick={() => setAttempt((n) => n + 1)}>Check again</Button>}>
              What .0, you and PointZero do on this project is logged here as it happens. Check again after your next change.
            </EmptyState>
          )
        )
        : byDay(shown).map((g) => (
          <section key={g.day} aria-label={dayLabel(g.day)} className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 text-caption font-semibold text-heading">
              <span aria-hidden="true" className="h-2 w-2 rounded-pill bg-primary" />{dayLabel(g.day)}
              <Chip className="text-chip!">{g.events.length}</Chip>
            </h3>
            <ol className="relative flex flex-col pl-0.5 before:absolute before:bottom-3 before:left-[12px] before:top-3 before:w-px before:bg-line">
              {g.events.map((e) => <Event key={e.id} e={e} />)}
            </ol>
          </section>
        ))}
    </div>
  )
}

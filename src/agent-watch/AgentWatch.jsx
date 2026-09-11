// src/agent-watch/AgentWatch.jsx
//
// What FlowAgent is actually doing, and how much of it is real.
//
// Every number on this page comes from /os/*, which computes it from stored
// records at request time. There is no seed data, no placeholder agent and no
// optimistic status. That is the whole requirement (§25.1), and it has a
// consequence worth stating plainly: most of this page currently reports that
// most agents are not built. That is the honest reading, and showing it is more
// useful than a board of green lights that means nothing.
//
// The design rule throughout: absence and failure must not render identically.
// "No approvals pending" and "could not reach the daemon" are different facts
// and get different treatment everywhere they can occur.

import { useEffect, useState, useCallback } from 'react'
import {
  Activity, AlertTriangle, Bot, CheckCircle2, ChevronRight, CircleDashed,
  Clock, GitBranch, Hammer, Loader2, RefreshCw, ShieldCheck, Sparkles, XCircle,
} from 'lucide-react'
import {
  getOsStatus, getOsAgents, getOsAgent, getOsTools, getOsTasks, getOsTask,
  getOsEvents, getOsApprovals, getOsLearning,
  refreshOsTools, resolveApproval, advanceOsTask, retryOsTask, cancelOsTask,
} from '../lib/daemon/osApi.js'
import AgentBot, { AgentProgress, AgentAvatar } from './AgentBot.jsx'
import './agentBot.css'

/** How much history the feed holds. One constant so the request, the render
 *  and the label can never disagree about it — a list that asks for 100,
 *  renders 30 and calls itself "the most recent" is three different claims. */
export const ACTIVITY_LIMIT = 100

const TABS = [
  { id: 'status',    label: 'System Status', icon: Activity },
  { id: 'work',      label: 'Active Work',   icon: GitBranch },
  { id: 'agents',    label: 'Agents',        icon: Bot },
  { id: 'tools',     label: 'Tools',         icon: Hammer },
  { id: 'activity',  label: 'Activity',      icon: Clock },
  { id: 'approvals', label: 'Approvals',     icon: ShieldCheck },
  { id: 'learning',  label: 'Learning',      icon: Sparkles },
]

const MATURITY_TONE = {
  validated:  { color: '#34d399', bg: 'rgba(52,211,153,0.12)',  border: 'rgba(52,211,153,0.35)' },
  active:     { color: '#38bdf8', bg: 'rgba(56,189,248,0.12)',  border: 'rgba(56,189,248,0.35)' },
  restricted: { color: '#fbbf24', bg: 'rgba(251,191,36,0.12)',  border: 'rgba(251,191,36,0.35)' },
  prototype:  { color: '#a78bfa', bg: 'rgba(167,139,250,0.12)', border: 'rgba(167,139,250,0.35)' },
  planned:    { color: '#9ca3af', bg: 'rgba(156,163,175,0.10)', border: 'rgba(156,163,175,0.28)' },
  deprecated: { color: '#6b7280', bg: 'rgba(107,114,128,0.10)', border: 'rgba(107,114,128,0.25)' },
}

const STATUS_TONE = {
  working:              { color: '#38bdf8', label: 'Working' },
  available:            { color: '#9ca3af', label: 'Idle' },
  waiting_for_approval: { color: '#fbbf24', label: 'Waiting for you' },
  blocked:              { color: '#fb923c', label: 'Blocked' },
  error:                { color: '#fb7185', label: 'Error' },
  disabled:             { color: '#6b7280', label: 'Disabled' },
}

const TOOL_TONE = {
  connected:          { color: '#34d399', label: 'Connected' },
  available:          { color: '#7dd3fc', label: 'Available' },
  requires_permission:{ color: '#fbbf24', label: 'Needs permission' },
  not_configured:     { color: '#9ca3af', label: 'Not configured' },
  unavailable:        { color: '#6b7280', label: 'Unavailable' },
  error:              { color: '#fb7185', label: 'Error' },
}

const TASK_TONE = {
  running:              '#38bdf8',
  planning:             '#a78bfa',
  queued:               '#9ca3af',
  waiting_for_approval: '#fbbf24',
  blocked:              '#fb923c',
  failed:               '#fb7185',
  completed:            '#34d399',
  cancelled:            '#6b7280',
}

const ago = (iso) => {
  if (!iso) return null
  const ms = Date.now() - Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24)
  return d > 0 ? `${d}d ago` : h > 0 ? `${h}h ago` : m > 0 ? `${m}m ago` : 'just now'
}

// ── Shared pieces ────────────────────────────────────────────────────────────

function Panel({ title, children, right }) {
  return (
    <section className="rounded-xl border p-4" style={{ borderColor: 'var(--color-bg-glass-strong)', background: 'rgba(255,255,255,0.02)' }}>
      {(title || right) && (
        <header className="flex items-center justify-between mb-3">
          <h3 className="text-[13px] font-semibold text-white/75">{title}</h3>
          {right}
        </header>
      )}
      {children}
    </section>
  )
}

function Stat({ label, value, tone, hint }) {
  return (
    <div className="rounded-lg border px-3 py-2.5" style={{ borderColor: 'var(--color-bg-glass-strong)', background: 'rgba(255,255,255,0.015)' }}>
      <div className="text-[19px] font-semibold leading-none" style={{ color: tone ?? 'var(--color-text-primary)' }}>{value}</div>
      <div className="text-[10.5px] mt-1.5 text-white/45">{label}</div>
      {hint && <div className="text-[10px] mt-0.5 text-white/30">{hint}</div>}
    </div>
  )
}

function Chip({ tone, children, title }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-[2px] text-[10px] font-medium border"
      style={{ color: tone.color, background: tone.bg ?? 'transparent', borderColor: tone.border ?? 'transparent' }}
      title={title}
    >
      {children}
    </span>
  )
}

/** Absence, said plainly. Distinct from the error state on purpose. */
function Empty({ children }) {
  return <p className="text-[12px] text-white/35 py-6 text-center">{children}</p>
}

/** A failure to reach the daemon is a statement about the connection, never
 *  about the system's contents. It must never be mistaken for "nothing here". */
function Unreachable({ error, onRetry }) {
  return (
    <div className="rounded-xl border p-4 flex items-start gap-3" style={{ borderColor: 'rgba(245,158,11,0.35)', background: 'rgba(245,158,11,0.08)' }}>
      <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" style={{ color: '#f59e0b' }} />
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-white/85">Cannot reach the FlowAgent daemon</div>
        <div className="text-[11.5px] text-white/55 mt-1">
          {error} — this is not the same as &ldquo;nothing is running&rdquo;; the runtime has not been asked.
        </div>
        {onRetry && (
          <button onClick={onRetry} className="mt-2.5 text-[11px] px-2.5 py-1 rounded border text-white/70 hover:text-white hover:bg-white/5 transition-colors" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
            Try again
          </button>
        )}
      </div>
    </div>
  )
}

// ── Tabs ─────────────────────────────────────────────────────────────────────

/** A rate, or an honest blank. Null means "nothing to divide by" and must not
 *  render as 0% — "no data" and "everything failed" are opposite facts. */
function RateLine({ label, rate }) {
  if (!rate) return null
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span className="text-[11px] text-white/50">{label}</span>
      <span className="text-[11px] tabular-nums" style={{ color: rate.value == null ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.75)' }}>
        {rate.label}
      </span>
    </div>
  )
}

const duration = (ms) => {
  if (ms == null) return '—'
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  if (ms < 3600_000) return `${Math.round(ms / 60_000)}m`
  return `${Math.round(ms / 3600_000)}h`
}

function SystemStatus({ data }) {
  const { agents, tasks, approvals, tools, recentErrors, recentLearning, nextAction, metrics, health } = data
  const planned = agents.byMaturity?.planned ?? 0

  return (
    <div className="space-y-4">
      {/* The single most useful line on the page: what to do now. */}
      <Panel title="Next">
        <p className="text-[13px] text-white/80">{nextAction?.action ?? 'Nothing is waiting.'}</p>
        {health && <p className="text-[11.5px] text-white/45 mt-1.5">{health}</p>}
      </Panel>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <Stat label="Registered agents" value={agents.total} hint={`${agents.implemented} built`} />
        <Stat label="Running" value={tasks.running} tone={tasks.running ? TASK_TONE.running : undefined} />
        <Stat label="Awaiting you" value={approvals.pending} tone={approvals.pending ? '#fbbf24' : undefined} />
        <Stat label="Blocked" value={tasks.blocked} tone={tasks.blocked ? TASK_TONE.blocked : undefined} />
        <Stat label="Queued" value={tasks.queued} />
        <Stat label="Failed" value={tasks.failed} tone={tasks.failed ? TASK_TONE.failed : undefined} />
        <Stat label="Completed" value={tasks.completed} tone={tasks.completed ? TASK_TONE.completed : undefined} />
        <Stat label="Tools connected" value={`${tools.connected}/${tools.total}`} hint={tools.errored ? `${tools.errored} erroring` : undefined} />
      </div>

      {/* Stated rather than buried. A board showing eight planned agents needs
          to say why, or it reads as eight broken ones. */}
      {planned > 0 && (
        <Panel>
          <div className="flex items-start gap-2.5">
            <CircleDashed size={15} className="mt-0.5 flex-shrink-0 text-white/40" />
            <p className="text-[11.5px] text-white/55 leading-relaxed">
              <strong className="text-white/75">{planned} of {agents.total} agents are declared but not built.</strong>{' '}
              Their capabilities still live inside the existing modules rather than behind the agent
              contract, so the runtime will not route work to them. They are listed as
              planned rather than hidden, so the shape of the system and the distance still to go
              are both visible.
            </p>
          </div>
        </Panel>
      )}

      {metrics && (
        <div className="grid md:grid-cols-2 gap-4">
          <Panel title="How the work is going">
            <RateLine label="Settled work that completed" rate={metrics.tasks.completionRate} />
            <div className="flex items-center justify-between gap-3 py-1">
              <span className="text-[11px] text-white/50">Typical task duration</span>
              <span className="text-[11px] tabular-nums text-white/75">{duration(metrics.tasks.medianDurationMs)}</span>
            </div>
            <div className="flex items-center justify-between gap-3 py-1">
              <span className="text-[11px] text-white/50">Tasks retried</span>
              <span className="text-[11px] tabular-nums text-white/75">{metrics.tasks.retriedCount}</span>
            </div>
            <RateLine label="Approvals declined" rate={metrics.approvals.denialRate} />
            <div className="flex items-center justify-between gap-3 py-1">
              <span className="text-[11px] text-white/50">Typical time to answer</span>
              <span className="text-[11px] tabular-nums text-white/75">{duration(metrics.approvals.medianResponseMs)}</span>
            </div>
            {metrics.approvals.oldestPendingAgeMs != null && (
              <div className="flex items-center justify-between gap-3 py-1">
                <span className="text-[11px]" style={{ color: '#fbbf24' }}>Longest unanswered</span>
                <span className="text-[11px] tabular-nums" style={{ color: '#fbbf24' }}>{duration(metrics.approvals.oldestPendingAgeMs)}</span>
              </div>
            )}
          </Panel>

          <Panel title="Per agent">
            {metrics.agents.filter((a) => a.runs > 0).length === 0
              ? <Empty>No agent has run yet.</Empty>
              : metrics.agents.filter((a) => a.runs > 0).map((a) => (
                  <div key={a.agentId} className="py-1.5 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11.5px] text-white/75">{a.agentId}</span>
                      <span className="text-[11px] tabular-nums" style={{ color: a.successRate.value == null ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.75)' }}>
                        {a.successRate.label}
                      </span>
                    </div>
                    <div className="text-[10px] text-white/35">
                      {a.runs} run(s)
                      {a.blocked > 0 && ` · ${a.blocked} blocked by a tool, not counted against it`}
                      {a.medianDurationMs != null && ` · typically ${duration(a.medianDurationMs)}`}
                    </div>
                  </div>
                ))}
          </Panel>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        <Panel title="Recent errors">
          {recentErrors?.length
            ? recentErrors.map((e) => (
                <div key={e.id} className="py-1.5 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                  <div className="text-[11.5px] text-white/75">{e.title}</div>
                  <div className="text-[10.5px] text-white/40">{e.summary ?? e.type} · {ago(e.createdAt)}</div>
                </div>
              ))
            : <Empty>No errors recorded.</Empty>}
        </Panel>
        <Panel title="Recent learning">
          {recentLearning?.length
            ? recentLearning.map((e) => (
                <div key={e.id} className="py-1.5 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                  <div className="text-[11.5px] text-white/75">{e.title}</div>
                  <div className="text-[10.5px] text-white/40">{e.type} · {ago(e.createdAt)}</div>
                </div>
              ))
            : <Empty>Nothing learned yet.</Empty>}
        </Panel>
      </div>
    </div>
  )
}

function ActiveWork({ tasks, agents, onOpen, onAction, busyId }) {
  const groups = [
    ['Waiting for approval', tasks.filter((t) => t.status === 'waiting_for_approval')],
    ['Running',              tasks.filter((t) => t.status === 'running' || t.status === 'planning')],
    ['Blocked',              tasks.filter((t) => t.status === 'blocked')],
    ['Failed',               tasks.filter((t) => t.status === 'failed')],
    ['Queued',               tasks.filter((t) => t.status === 'queued')],
    ['Recently completed',   tasks.filter((t) => t.status === 'completed').slice(0, 10)],
  ].filter(([, list]) => list.length > 0)

  if (!groups.length) return <Empty>No work has been submitted yet.</Empty>

  return (
    <div className="space-y-4">
      {groups.map(([label, list]) => (
        <Panel key={label} title={`${label} · ${list.length}`}>
          <div className="space-y-2">
            {list.map((t) => (
              <div key={t.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                <div className="flex items-start justify-between gap-3">
                  {/* Who is on it, at a glance, before the title. */}
                  <AgentAvatar actorId={t.assignedAgentId} agents={agents} size={26} />
                  <button onClick={() => onOpen(t.id)} className="text-left min-w-0 flex-1 group">
                    <div className="text-[13px] font-medium text-white/85 group-hover:text-white transition-colors flex items-center gap-1.5">
                      {t.title}
                      <ChevronRight size={13} className="text-white/30 group-hover:text-white/60" />
                    </div>
                    <div className="text-[11px] text-white/45 mt-0.5">{t.objective}</div>
                  </button>
                  <span className="text-[10px] font-medium flex-shrink-0" style={{ color: TASK_TONE[t.status] }}>
                    {t.status.replace(/_/g, ' ')}
                  </span>
                </div>

                {t.statusMessage && (
                  <p className="text-[11px] mt-2 leading-relaxed" style={{ color: t.status === 'blocked' || t.status === 'failed' ? '#fca5a5' : 'rgba(255,255,255,0.5)' }}>
                    {t.statusMessage}
                  </p>
                )}

                <div className="flex items-center gap-3 mt-2 text-[10px] text-white/35">
                  {t.assignedAgentId && <span>agent: {t.assignedAgentId}</span>}
                  {t.attempts > 0 && <span>attempt {t.attempts}</span>}
                  {t.childTaskIds?.length > 0 && <span>{t.childTaskIds.length} child task(s)</span>}
                  <span>{ago(t.updatedAt)}</span>
                </div>

                <div className="flex gap-1.5 mt-2.5">
                  {(t.status === 'queued' || t.status === 'running' || t.status === 'planning') && (
                    <ActionButton busy={busyId === t.id} onClick={() => onAction('advance', t.id)}>Advance</ActionButton>
                  )}
                  {t.status === 'failed' && (
                    <ActionButton busy={busyId === t.id} onClick={() => onAction('retry', t.id)}>Retry</ActionButton>
                  )}
                  {!['completed', 'cancelled'].includes(t.status) && (
                    <ActionButton busy={busyId === t.id} onClick={() => onAction('cancel', t.id)}>Cancel</ActionButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      ))}
    </div>
  )
}

function ActionButton({ children, onClick, busy }) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="text-[10.5px] px-2 py-1 rounded border text-white/60 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-40"
      style={{ borderColor: 'var(--color-bg-glass-strong)' }}
    >
      {busy ? <Loader2 size={11} className="animate-spin" /> : children}
    </button>
  )
}

function Agents({ agents, maturityMeaning, onOpen }) {
  return (
    <div className="grid md:grid-cols-2 gap-3">
      {agents.map((a) => {
        const mt = MATURITY_TONE[a.maturity] ?? MATURITY_TONE.planned
        const st = STATUS_TONE[a.status] ?? STATUS_TONE.available
        const connected = a.tools?.filter((t) => t.access === 'connected').length ?? 0
        return (
          <button
            key={a.id}
            onClick={() => onOpen(a.id)}
            className="rounded-xl border p-4 text-left w-full transition-colors hover:bg-white/[0.035]"
            style={{ borderColor: 'var(--color-bg-glass-strong)', background: 'rgba(255,255,255,0.02)' }}
          >
            <div className="flex items-start gap-3.5">
              {/* The bar sits above the bot, so a working agent reads
                  top-to-bottom as "this much done → by this one". */}
              <div className="flex flex-col items-center flex-shrink-0" style={{ width: 64 }}>
                <div className="w-full h-[22px] flex items-end">
                  <AgentProgress agent={a} />
                </div>
                <AgentBot agent={a} size={56} />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-white/90">{a.name}</div>
                    <div className="text-[10.5px] text-white/40 capitalize">{a.category} agent</div>
                  </div>
                  <Chip tone={mt} title={maturityMeaning?.[a.maturity]}>{a.maturity}</Chip>
                </div>

                <p className="text-[11.5px] text-white/55 mt-1.5 leading-relaxed">{a.description}</p>

                <div className="flex items-center gap-1.5 mt-2">
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: st.color }} />
                  <span className="text-[11px]" style={{ color: st.color }}>{st.label}</span>
                  {a.currentTaskTitle && <span className="text-[11px] text-white/45 truncate">— {a.currentTaskTitle}</span>}
                </div>
              </div>
            </div>

            {/* The distinction that keeps the page honest. */}
            {!a.hasImplementation && (
              <p className="text-[10.5px] text-white/40 mt-2 leading-relaxed border-l-2 pl-2" style={{ borderColor: 'rgba(156,163,175,0.35)' }}>
                {a.statusMessage ?? 'Declared in the architecture; no implementation is registered, so no work is routed here.'}
              </p>
            )}

            {a.lastError && (
              <p className="text-[10.5px] mt-2 leading-relaxed" style={{ color: '#fca5a5' }}>{a.lastError}</p>
            )}

            <div className="grid grid-cols-2 gap-x-4 gap-y-1 mt-3 text-[10px] text-white/40">
              <span>Authority: {a.requiredPermissionLevel.replace(/_/g, ' ')}</span>
              <span>Tools: {connected} connected / {a.tools?.length ?? 0}</span>
              <span>Completed: {a.completedTaskCount}</span>
              <span>Last active: {ago(a.lastActivityAt) ?? 'never'}</span>
            </div>

            {a.writableScopes?.length === 0 && (
              <p className="text-[10px] text-white/35 mt-2">Writes nothing — read and recommend only.</p>
            )}
          </button>
        )
      })}
    </div>
  )
}

/**
 * §26 Agent Detail.
 *
 * What the card cannot fit: authority in full, the tools with their real
 * status, and the actual history of runs and audit records. Scopes are shown as
 * two explicit lists because "what may this thing change" is the question a
 * user most needs answered about an agent, and burying it behind a
 * permission-level word answers it only for someone who already knows the
 * vocabulary.
 */
function AgentDetail({ detail, onClose }) {
  if (!detail) return null
  const mt = MATURITY_TONE[detail.maturity] ?? MATURITY_TONE.planned
  const st = STATUS_TONE[detail.status] ?? STATUS_TONE.available

  return (
    <div className="fixed inset-0 z-[9000] flex justify-end" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div
        className="w-full max-w-2xl h-full overflow-y-auto border-l p-5"
        style={{ borderColor: 'var(--color-bg-glass-strong)', background: 'var(--color-bg-base, #0a0c14)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <AgentBot agent={detail} size={52} />
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold text-white/90">{detail.name}</h2>
              <p className="text-[11px] text-white/45 capitalize">{detail.category} agent</p>
              <div className="flex items-center gap-2 mt-1.5">
                <Chip tone={mt}>{detail.maturity}</Chip>
                <span className="text-[11px]" style={{ color: st.color }}>{st.label}</span>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="text-white/40 hover:text-white p-1"><XCircle size={18} /></button>
        </div>

        <p className="text-[12px] text-white/60 mb-4">{detail.description}</p>

        {!detail.hasImplementation && (
          <p className="text-[11.5px] text-white/50 mb-4 p-2.5 rounded border" style={{ borderColor: 'rgba(156,163,175,0.3)' }}>
            {detail.statusMessage ?? 'Declared in the architecture; no implementation is registered, so no work is routed here.'}
          </p>
        )}

        <div className="space-y-4">
          <Panel title="Authority">
            <div className="text-[11.5px] text-white/60 mb-2">
              Permission level: <strong className="text-white/85">{detail.requiredPermissionLevel.replace(/_/g, ' ')}</strong>
            </div>
            <div className="grid md:grid-cols-2 gap-3">
              <div>
                <div className="text-[10px] text-white/35 mb-1">Can read</div>
                {detail.readableScopes?.length
                  ? detail.readableScopes.map((x) => <div key={x} className="text-[11px] text-white/65">· {x}</div>)
                  : <div className="text-[11px] text-white/35">nothing declared</div>}
              </div>
              <div>
                <div className="text-[10px] text-white/35 mb-1">Can write</div>
                {detail.writableScopes?.length
                  ? detail.writableScopes.map((x) => <div key={x} className="text-[11px] text-white/65">· {x}</div>)
                  : <div className="text-[11px]" style={{ color: '#34d399' }}>nothing — it cannot change anything</div>}
              </div>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-[10px] text-white/40">
              <span>child tasks: {detail.canCreateChildTasks ? 'yes' : 'no'}</span>
              <span>memory candidates: {detail.canCreateMemoryCandidates ? 'yes' : 'no'}</span>
              <span>can ask for approval: {detail.canRequestApproval ? 'yes' : 'no'}</span>
              <span>background: {detail.supportsBackgroundExecution ? 'yes' : 'no'}</span>
            </div>
          </Panel>

          {detail.capabilities?.length > 0 && (
            <Panel title="Capabilities">
              {detail.capabilities.map((c) => <div key={c} className="text-[11.5px] text-white/65">· {c}</div>)}
            </Panel>
          )}

          <Panel title="Tools">
            {detail.tools?.length
              ? detail.tools.map((t) => (
                  <div key={t.toolId} className="flex items-start justify-between gap-3 py-1.5 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                    <div className="min-w-0">
                      <div className="text-[11.5px] text-white/75">{t.label}</div>
                      <div className="text-[10px] text-white/35">{t.actions.join(', ') || 'no actions'}</div>
                      {t.error && <div className="text-[10px]" style={{ color: '#fca5a5' }}>{t.error}</div>}
                    </div>
                    <span className="text-[10px] flex-shrink-0" style={{ color: (TOOL_TONE[t.access] ?? TOOL_TONE.unavailable).color }}>
                      {(TOOL_TONE[t.access] ?? TOOL_TONE.unavailable).label}
                    </span>
                  </div>
                ))
              : <Empty>No tools are available to this agent.</Empty>}
          </Panel>

          <Panel title="Recent runs">
            {detail.recentRuns?.length
              ? detail.recentRuns.map((r) => (
                  <div key={r.id} className="py-1.5 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11.5px] text-white/75 truncate">{r.outputSummary ?? r.inputSummary ?? r.id}</span>
                      <span className="text-[10px] flex-shrink-0" style={{
                        color: r.status === 'completed' ? '#34d399'
                          : r.status === 'failed' ? '#fb7185'
                          : r.status === 'blocked' ? '#fb923c' : '#9ca3af',
                      }}>{r.status}</span>
                    </div>
                    {r.error && <div className="text-[10px]" style={{ color: '#fca5a5' }}>{r.error}</div>}
                    <div className="text-[10px] text-white/30">
                      {ago(r.startedAt)}{r.toolsUsed?.length > 0 && ` · ${r.toolsUsed.join(', ')}`}
                    </div>
                  </div>
                ))
              : <Empty>This agent has not run yet.</Empty>}
          </Panel>

          {detail.audit?.length > 0 && (
            <Panel title="Audit">
              {detail.audit.map((a) => (
                <div key={a.id} className="py-1.5 border-b last:border-0 text-[10.5px]" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                  <span className="text-white/70">{a.action}</span>
                  <span className="text-white/35"> · {a.result} · {ago(a.at)}</span>
                  {a.error && <div style={{ color: '#fca5a5' }}>{a.error}</div>}
                </div>
              ))}
            </Panel>
          )}
        </div>
      </div>
    </div>
  )
}

function Tools({ tools, onRefresh, refreshing }) {
  return (
    <Panel
      title={`${tools.length} tools`}
      right={
        <button onClick={onRefresh} disabled={refreshing} className="text-[11px] px-2 py-1 rounded border text-white/60 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-40 inline-flex items-center gap-1.5" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
          <RefreshCw size={11} className={refreshing ? 'animate-spin' : ''} /> Check now
        </button>
      }
    >
      <div className="space-y-2">
        {tools.map((t) => {
          const tone = TOOL_TONE[t.status] ?? TOOL_TONE.unavailable
          return (
            <div key={t.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-white/85">{t.name}</div>
                  <div className="text-[11px] text-white/45 mt-0.5">{t.description}</div>
                </div>
                <span className="text-[10px] font-medium flex-shrink-0" style={{ color: tone.color }}>{tone.label}</span>
              </div>
              {t.lastError && <p className="text-[10.5px] mt-1.5" style={{ color: t.status === 'unavailable' ? 'rgba(255,255,255,0.4)' : '#fca5a5' }}>{t.lastError}</p>}
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[10px] text-white/35">
                <span>Actions: {t.supportedActions.join(', ') || 'none'}</span>
                <span>Agents: {t.agentsWithAccess.length ? t.agentsWithAccess.join(', ') : 'none'}</span>
                {t.requiresUserApprovalFor?.length > 0 && (
                  <span style={{ color: '#fbbf24' }}>Needs approval: {t.requiresUserApprovalFor.join(', ')}</span>
                )}
                {t.lastCheckedAt && <span>Checked {ago(t.lastCheckedAt)}</span>}
              </div>
            </div>
          )
        })}
      </div>
    </Panel>
  )
}

function ActivityFeed({ events, agents }) {
  if (!events.length) return <Empty>No activity recorded yet.</Empty>
  // "70 most recent" reads as though 70 were a slice of something larger. When
  // the feed is showing everything there is, it should say so.
  const capped = events.length >= ACTIVITY_LIMIT
  return (
    <Panel title={capped ? `Most recent ${ACTIVITY_LIMIT}` : `${events.length} event${events.length === 1 ? '' : 's'}`}>
      <div className="space-y-0">
        {events.map((e) => (
          <div key={e.id} className="flex items-start gap-3 py-2 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
            <span className="text-[10px] text-white/30 w-14 flex-shrink-0 pt-0.5 tabular-nums">
              {new Date(e.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
            <AgentAvatar actorId={e.actorId} agents={agents} size={22} />
            <div className="min-w-0 flex-1">
              <div className="text-[12px] text-white/80">{e.title}</div>
              {e.summary && <div className="text-[11px] text-white/45 mt-0.5">{e.summary}</div>}
              <div className="text-[10px] text-white/30 mt-0.5">{e.type} · {e.actorId}</div>
            </div>
          </div>
        ))}
      </div>
    </Panel>
  )
}

function Approvals({ approvals, onDecide, busyId }) {
  const pending = approvals.filter((a) => a.status === 'pending')
  const resolved = approvals.filter((a) => a.status !== 'pending')

  return (
    <div className="space-y-4">
      <Panel title={`Pending · ${pending.length}`}>
        {pending.length === 0
          ? <Empty>Nothing is waiting on you.</Empty>
          : pending.map((a) => (
              <div key={a.id} className="rounded-lg border p-3 mb-2 last:mb-0" style={{ borderColor: 'rgba(251,191,36,0.3)', background: 'rgba(251,191,36,0.05)' }}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-white/90">{a.title}</div>
                    <div className="text-[11.5px] text-white/55 mt-0.5">{a.description}</div>
                  </div>
                  <span className="text-[10px] font-medium flex-shrink-0" style={{ color: a.riskLevel === 'critical' || a.riskLevel === 'high' ? '#fb7185' : '#fbbf24' }}>
                    {a.riskLevel} risk
                  </span>
                </div>

                {/* An approval prompt that cannot say why it is being shown
                    trains the user to click yes. */}
                <p className="text-[11px] text-white/50 mt-2 border-l-2 pl-2" style={{ borderColor: 'rgba(251,191,36,0.4)' }}>
                  {a.reasonRequired}
                </p>

                {a.risks?.length > 0 && (
                  <ul className="mt-2 space-y-0.5">
                    {a.risks.map((r, i) => (
                      <li key={i} className="text-[10.5px] text-white/45">· {r}</li>
                    ))}
                  </ul>
                )}

                <details className="mt-2">
                  <summary className="text-[10.5px] text-white/40 cursor-pointer hover:text-white/70">What exactly will happen</summary>
                  <pre className="text-[10px] text-white/50 mt-1.5 overflow-x-auto p-2 rounded" style={{ background: 'rgba(0,0,0,0.25)' }}>
                    {JSON.stringify(a.proposedAction, null, 2)}
                  </pre>
                </details>

                <div className="flex gap-2 mt-3">
                  <button
                    onClick={() => onDecide(a.id, 'approved')}
                    disabled={busyId === a.id}
                    className="text-[11px] px-3 py-1.5 rounded border font-medium transition-colors disabled:opacity-40"
                    style={{ borderColor: 'rgba(52,211,153,0.4)', color: '#34d399', background: 'rgba(52,211,153,0.08)' }}
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => onDecide(a.id, 'denied')}
                    disabled={busyId === a.id}
                    className="text-[11px] px-3 py-1.5 rounded border font-medium transition-colors disabled:opacity-40"
                    style={{ borderColor: 'var(--color-bg-glass-strong)', color: 'rgba(255,255,255,0.6)' }}
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
      </Panel>

      {resolved.length > 0 && (
        <Panel title="Answered">
          {resolved.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-3 py-1.5 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
              <span className="text-[11.5px] text-white/65 truncate">{a.title}</span>
              <span className="text-[10px] flex-shrink-0" style={{ color: a.status === 'approved' ? '#34d399' : '#9ca3af' }}>
                {a.status} · {ago(a.resolvedAt)}
              </span>
            </div>
          ))}
        </Panel>
      )}
    </div>
  )
}

function Learning({ learning, agents }) {
  const { events = [], memoryCandidates = [], lessons = [], outcomes = [], evidence = [] } = learning ?? {}
  const pending = memoryCandidates.filter((m) => m.lifecycle === 'candidate')
  const approved = memoryCandidates.filter((m) => m.lifecycle === 'approved')

  const nothing = !events.length && !memoryCandidates.length && !lessons.length && !outcomes.length && !evidence.length
  if (nothing) {
    return (
      <Panel>
        <Empty>
          Nothing has been learned yet. This fills in as work runs — evidence gathered,
          outcomes recorded, and lessons drawn from them.
        </Empty>
      </Panel>
    )
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <Stat label="Evidence records" value={evidence.length} />
        <Stat label="Outcomes recorded" value={outcomes.length} />
        <Stat label="Lessons" value={lessons.length} />
        <Stat label="Awaiting your approval" value={pending.length} tone={pending.length ? '#fbbf24' : undefined} />
      </div>

      {lessons.length > 0 && (
        <Panel title="Lessons">
          {lessons.map((l) => (
            <div key={l.id} className="py-2 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
              <div className="text-[12px] text-white/80">{l.statement}</div>
              <div className="text-[10.5px] text-white/40 mt-0.5">
                {/* One outcome is an anecdote, and the page says so rather than
                    rendering a single result as a rule. */}
                {l.supportingOutcomeCount === 1
                  ? 'from a single outcome — not yet a pattern'
                  : `from ${l.supportingOutcomeCount} outcomes`}
                {' · '}{l.status}
              </div>
            </div>
          ))}
        </Panel>
      )}

      {pending.length > 0 && (
        <Panel title="Proposed, not saved">
          {pending.map((m) => (
            <div key={m.id} className="py-2 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
              <div className="text-[12px] text-white/80">{m.statement}</div>
              <div className="text-[10.5px] text-white/40 mt-0.5">{m.type} · {m.reason}</div>
            </div>
          ))}
        </Panel>
      )}

      {approved.length > 0 && (
        <Panel title="Saved">
          {approved.map((m) => (
            <div key={m.id} className="flex items-start gap-2 py-1.5 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
              <CheckCircle2 size={12} className="mt-0.5 flex-shrink-0" style={{ color: '#34d399' }} />
              <div className="min-w-0">
                <div className="text-[11.5px] text-white/75">{m.statement}</div>
                <div className="text-[10px] text-white/35">approved by {m.approvedBy} · {ago(m.approvedAt)}</div>
              </div>
            </div>
          ))}
        </Panel>
      )}

      {events.length > 0 && (
        <Panel title={events.length >= ACTIVITY_LIMIT
          ? `Learning events · most recent ${ACTIVITY_LIMIT}`
          : `Learning events · ${events.length}`}>
          {events.slice(0, ACTIVITY_LIMIT).map((e) => (
            <div key={e.id} className="flex items-start gap-2.5 py-1.5 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
              <AgentAvatar actorId={e.actorId} agents={agents} size={20} />
              <div className="min-w-0">
                <div className="text-[11.5px] text-white/70">{e.title}</div>
                <div className="text-[10px] text-white/35">{e.type} · {ago(e.createdAt)}</div>
              </div>
            </div>
          ))}
        </Panel>
      )}
    </div>
  )
}

// ── Task detail ──────────────────────────────────────────────────────────────

function TaskDetail({ detail, agents, onClose }) {
  const { task, plan, runs, events, audit, approvals } = detail
  if (!task) return null

  return (
    <div className="fixed inset-0 z-[9000] flex justify-end" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div
        className="w-full max-w-2xl h-full overflow-y-auto border-l p-5"
        style={{ borderColor: 'var(--color-bg-glass-strong)', background: 'var(--color-bg-base, #0a0c14)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold text-white/90">{task.title}</h2>
            <p className="text-[12px] text-white/50 mt-0.5">{task.objective}</p>
          </div>
          <button onClick={onClose} className="text-white/40 hover:text-white p-1"><XCircle size={18} /></button>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10.5px] text-white/45 mb-4">
          <span style={{ color: TASK_TONE[task.status] }}>{task.status.replace(/_/g, ' ')}</span>
          <span>priority {task.priority}</span>
          <span>requested by {task.requestedBy}</span>
          {task.assignedAgentId && <span>agent {task.assignedAgentId}</span>}
          {task.attempts > 0 && <span>attempt {task.attempts}</span>}
        </div>

        {task.statusMessage && (
          <p className="text-[12px] mb-4 p-2.5 rounded border" style={{ borderColor: 'var(--color-bg-glass-strong)', color: 'rgba(255,255,255,0.65)' }}>
            {task.statusMessage}
          </p>
        )}

        <div className="space-y-4">
          {plan && (
            <Panel title="Plan">
              <p className="text-[11.5px] text-white/50 mb-2">{plan.expectedOutcome}</p>
              {plan.constraints?.length > 0 && (
                <ul className="mb-3 space-y-0.5">
                  {plan.constraints.map((c, i) => <li key={i} className="text-[10.5px] text-white/40">· {c}</li>)}
                </ul>
              )}
              <div className="space-y-1.5">
                {plan.steps.map((s) => (
                  <div key={s.id} className="flex items-start gap-2">
                    <span className="text-[10px] text-white/30 w-4 flex-shrink-0 pt-0.5">{s.order}.</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] text-white/75">{s.objective}</div>
                      <div className="text-[10px] text-white/35">
                        {s.status}
                        {s.assignedAgentId && ` · ${s.assignedAgentId}`}
                        {s.requiredToolIds?.length > 0 && ` · ${s.requiredToolIds.join(', ')}`}
                      </div>
                      {s.resultSummary && <div className="text-[10.5px] text-white/50 mt-0.5">{s.resultSummary}</div>}
                    </div>
                  </div>
                ))}
              </div>
              {plan.revisions?.length > 0 && (
                <div className="mt-3 pt-2 border-t" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                  <div className="text-[10px] text-white/35 mb-1">Revisions</div>
                  {plan.revisions.map((r, i) => (
                    <div key={i} className="text-[10.5px] text-white/45">{r.reason} · {ago(r.at)}</div>
                  ))}
                </div>
              )}
            </Panel>
          )}

          {approvals?.length > 0 && (
            <Panel title="Approvals">
              {approvals.map((a) => (
                <div key={a.id} className="py-1.5 text-[11.5px] text-white/70">
                  {a.title} — <span style={{ color: a.status === 'approved' ? '#34d399' : a.status === 'pending' ? '#fbbf24' : '#9ca3af' }}>{a.status}</span>
                </div>
              ))}
            </Panel>
          )}

          {runs?.length > 0 && (
            <Panel title="Agent runs">
              {runs.map((r) => (
                <div key={r.id} className="py-1.5 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                  <div className="text-[11.5px] text-white/75">{r.agentId} — {r.status}</div>
                  {r.outputSummary && <div className="text-[10.5px] text-white/45">{r.outputSummary}</div>}
                  {r.error && <div className="text-[10.5px]" style={{ color: '#fca5a5' }}>{r.error}</div>}
                  <div className="text-[10px] text-white/30">
                    {ago(r.startedAt)}{r.toolsUsed?.length > 0 && ` · tools: ${r.toolsUsed.join(', ')}`}
                  </div>
                </div>
              ))}
            </Panel>
          )}

          <Panel title="Timeline">
            {events?.length
              ? events.map((e) => (
                  <div key={e.id} className="flex items-start gap-2.5 py-1.5 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                    <span className="text-[10px] text-white/30 w-12 flex-shrink-0 pt-0.5 tabular-nums">
                      {new Date(e.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <AgentAvatar actorId={e.actorId} agents={agents} size={20} />
                    <div className="min-w-0">
                      <div className="text-[11.5px] text-white/75">{e.title}</div>
                      {e.summary && <div className="text-[10.5px] text-white/45">{e.summary}</div>}
                    </div>
                  </div>
                ))
              : <Empty>No events.</Empty>}
          </Panel>

          {audit?.length > 0 && (
            <Panel title="Audit">
              {audit.map((a) => (
                <div key={a.id} className="py-1.5 border-b last:border-0 text-[10.5px]" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                  <span className="text-white/70">{a.action}</span>
                  <span className="text-white/35"> · {a.result}</span>
                  {a.permissionChecked && <span className="text-white/35"> · checked {a.permissionChecked}</span>}
                  {a.error && <div style={{ color: '#fca5a5' }}>{a.error}</div>}
                </div>
              ))}
            </Panel>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function AgentWatch() {
  const [tab, setTab] = useState('status')
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [refreshingTools, setRefreshingTools] = useState(false)
  const [openTask, setOpenTask] = useState(null)
  const [openAgent, setOpenAgent] = useState(null)

  const load = useCallback(async () => {
    try {
      const [status, agents, tools, tasks, events, approvals, learning] = await Promise.all([
        getOsStatus(), getOsAgents(), getOsTools(), getOsTasks(),
        getOsEvents(ACTIVITY_LIMIT), getOsApprovals(), getOsLearning(),
      ])
      setData({ status, agents, tools, tasks, events, approvals, learning })
      setError(null)
    } catch (e) {
      // Never blanked out — a failed fetch says nothing about what the runtime
      // contains, and replacing the page with zeros would claim otherwise.
      setError(e?.message ?? String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const t = setInterval(load, 15_000)
    return () => clearInterval(t)
  }, [load])

  const act = async (kind, id) => {
    setBusyId(id)
    try {
      if (kind === 'advance') await advanceOsTask(id)
      if (kind === 'retry') await retryOsTask(id)
      if (kind === 'cancel') await cancelOsTask(id, 'cancelled from Agent Watch')
      await load()
    } catch (e) {
      setError(e?.message ?? String(e))
    } finally {
      setBusyId(null)
    }
  }

  const decide = async (id, decision) => {
    setBusyId(id)
    try {
      await resolveApproval(id, decision)
      await load()
    } catch (e) {
      setError(e?.message ?? String(e))
    } finally {
      setBusyId(null)
    }
  }

  const checkTools = async () => {
    setRefreshingTools(true)
    try { await refreshOsTools(); await load() }
    catch (e) { setError(e?.message ?? String(e)) }
    finally { setRefreshingTools(false) }
  }

  const openDetail = async (id) => {
    try { setOpenTask(await getOsTask(id)) }
    catch (e) { setError(e?.message ?? String(e)) }
  }

  const openAgentDetail = async (id) => {
    try { setOpenAgent(await getOsAgent(id)) }
    catch (e) { setError(e?.message ?? String(e)) }
  }

  return (
    <div className="p-6 space-y-5">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
            <Bot size={20} className="text-[color:var(--color-topic)]" /> Agent Watch
          </h1>
          <p className="text-sm text-[color:var(--color-text-secondary)] mt-1 max-w-2xl">
            What FlowAgent is doing, waiting on, and learning. Every figure is read from the
            runtime — nothing here is placeholder data.
          </p>
        </div>
        <button
          onClick={load}
          className="text-[11px] px-2.5 py-1.5 rounded border text-white/60 hover:text-white hover:bg-white/5 transition-colors inline-flex items-center gap-1.5"
          style={{ borderColor: 'var(--color-bg-glass-strong)' }}
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </header>

      {error && <Unreachable error={error} onRetry={load} />}

      {loading && !data && (
        <div className="flex items-center gap-2 text-[12px] text-white/40 py-10 justify-center">
          <Loader2 size={14} className="animate-spin" /> Asking the runtime…
        </div>
      )}

      {data && (
        <>
          <nav className="flex gap-1 border-b overflow-x-auto" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
            {TABS.map(({ id, label, icon: Icon }) => {
              const count =
                id === 'approvals' ? data.approvals.filter((a) => a.status === 'pending').length
                : id === 'work' ? data.tasks.filter((t) => !['completed', 'cancelled'].includes(t.status)).length
                : 0
              return (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className="px-3 py-2 text-[12px] font-medium transition-colors border-b-2 -mb-px whitespace-nowrap inline-flex items-center gap-1.5"
                  style={{
                    color: tab === id ? 'var(--color-text-primary)' : 'rgba(255,255,255,0.45)',
                    borderColor: tab === id ? 'var(--color-topic)' : 'transparent',
                  }}
                >
                  <Icon size={13} /> {label}
                  {count > 0 && (
                    <span className="text-[9.5px] px-1.5 rounded-full" style={{ background: 'rgba(251,191,36,0.18)', color: '#fbbf24' }}>
                      {count}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>

          {tab === 'status'    && <SystemStatus data={data.status} />}
          {tab === 'work'      && <ActiveWork tasks={data.tasks} agents={data.agents} onOpen={openDetail} onAction={act} busyId={busyId} />}
          {tab === 'agents'    && <Agents agents={data.agents} maturityMeaning={data.status.maturityMeaning} onOpen={openAgentDetail} />}
          {tab === 'tools'     && <Tools tools={data.tools} onRefresh={checkTools} refreshing={refreshingTools} />}
          {tab === 'activity'  && <ActivityFeed events={data.events} agents={data.agents} />}
          {tab === 'approvals' && <Approvals approvals={data.approvals} onDecide={decide} busyId={busyId} />}
          {tab === 'learning'  && <Learning learning={data.learning} agents={data.agents} />}
        </>
      )}

      {openTask && <TaskDetail detail={openTask} agents={data?.agents} onClose={() => setOpenTask(null)} />}
      {openAgent && <AgentDetail detail={openAgent} onClose={() => setOpenAgent(null)} />}
    </div>
  )
}

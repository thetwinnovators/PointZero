import { useState, useEffect } from 'react'
import {
  Server, Activity, Database, Play, Square, RotateCcw,
  PauseCircle, PlayCircle, Terminal, AlertCircle, Loader2, Bell,
} from 'lucide-react'
import { useDaemonStatus } from '../hooks/useDaemonStatus.js'

// ── Helpers ────────────────────────────────────────────────────────────────────

function fmtUptime(sec) {
  if (!sec) return '—'
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function StatusPill({ state }) {
  const map = {
    offline:  { cls: 'text-white/40 border-white/15 bg-white/[0.04]',            dot: 'bg-white/20',                     label: 'Offline'    },
    starting: { cls: 'text-amber-300 border-amber-400/40 bg-amber-500/10',        dot: 'bg-amber-400 animate-pulse',      label: 'Starting…'  },
    online:   { cls: 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10',  dot: 'bg-emerald-400',                  label: 'Online'     },
    degraded: { cls: 'text-amber-300 border-amber-400/40 bg-amber-500/10',        dot: 'bg-amber-400',                    label: 'Degraded'   },
    paused:   { cls: 'text-sky-300 border-sky-400/40 bg-sky-500/10',              dot: 'bg-sky-400',                      label: 'Paused'     },
    stopping: { cls: 'text-orange-300 border-orange-400/40 bg-orange-500/10',     dot: 'bg-orange-400 animate-pulse',     label: 'Stopping…'  },
    error:    { cls: 'text-rose-300 border-rose-400/40 bg-rose-500/10',           dot: 'bg-rose-400',                     label: 'Error'      },
  }
  const s = map[state] ?? map.offline
  return (
    <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium px-2.5 py-1 rounded-full border ${s.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${s.dot}`} />
      {s.label}
    </span>
  )
}

function SubsystemCard({ Icon, label, status, detail }) {
  const dotColor =
    status === 'online' || status === 'running' ? 'bg-emerald-400' :
    status === 'paused'   ? 'bg-sky-400'    :
    status === 'degraded' ? 'bg-amber-400'  :
    status             ? 'bg-white/25'   : 'bg-white/10'

  return (
    <div className="rounded-xl p-4 flex flex-col gap-2 border border-white/[0.08]" style={{ background: 'rgba(255,255,255,0.03)' }}>
      <div className="flex items-center gap-2">
        <Icon size={14} className="text-white/35 flex-shrink-0" />
        <span className="text-[12px] text-white/55 font-medium">{label}</span>
        <div className="ml-auto flex items-center gap-1.5">
          {status && <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />}
          <span className="text-[11px] text-white/40 capitalize">{status ?? '—'}</span>
        </div>
      </div>
      {detail && <p className="text-[11px] text-white/25 leading-relaxed">{detail}</p>}
    </div>
  )
}

function ConfirmInline({ message, onConfirm, onCancel }) {
  return (
    <span className="text-[12px] text-amber-300/80 flex items-center gap-2">
      {message}
      <button onClick={onConfirm} className="text-rose-400/80 hover:text-rose-400 underline">Confirm</button>
      <button onClick={onCancel}  className="text-white/40 hover:text-white/60">Cancel</button>
    </span>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function SystemPanel() {
  const { state, health, lastError, start, stop, restart, pause, resume, getLogs } = useDaemonStatus()

  const [logsOpen,        setLogsOpen       ] = useState(false)
  const [logLines,        setLogLines       ] = useState([])
  const [confirmStop,     setConfirmStop    ] = useState(false)
  const [confirmRestart,  setConfirmRestart ] = useState(false)
  const [busy,            setBusy           ] = useState(null)

  const isUp      = state === 'online' || state === 'degraded' || state === 'paused'
  const isPaused  = state === 'paused' || health?.execution?.paused === true
  const activeRuns = health?.execution?.activeRuns ?? 0

  // Load logs when drawer opens
  useEffect(() => {
    if (!logsOpen) return
    getLogs().then((r) => setLogLines(Array.isArray(r?.logs) ? r.logs : r ?? [])).catch(() => {})
  }, [logsOpen, getLogs])

  async function doAction(fn, key) {
    setBusy(key)
    try { await fn() } finally { setBusy(null) }
  }

  async function handleStop() {
    if (activeRuns > 0 && !confirmStop) { setConfirmStop(true); return }
    setConfirmStop(false)
    await doAction(stop, 'stop')
  }

  async function handleRestart() {
    if (activeRuns > 0 && !confirmRestart) { setConfirmRestart(true); return }
    setConfirmRestart(false)
    await doAction(restart, 'restart')
  }

  return (
    <div className="p-6 flex flex-col gap-6 max-w-3xl">
      {/* Header */}
      <div>
        <div className="flex items-center gap-3 flex-wrap">
          <Server size={18} className="text-violet-400/70" />
          <h1 className="text-xl font-semibold tracking-tight">System</h1>
          <StatusPill state={state} />
        </div>
        <p className="text-[12px] text-white/35 mt-1.5 leading-relaxed">
          FlowMap daemon — manages scheduled tasks, operator tools, and background processing.
        </p>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Uptime',      value: health ? fmtUptime(health.uptimeSec) : '—'              },
          { label: 'Version',     value: health?.version ?? '—'                                   },
          { label: 'Active jobs', value: String(health?.execution?.activeRuns ?? 0)               },
          { label: 'Queue depth', value: String(health?.scheduler?.queueDepth ?? 0)               },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-xl p-3 border border-white/[0.07]" style={{ background: 'rgba(255,255,255,0.025)' }}>
            <p className="text-[10px] text-white/30 uppercase tracking-wide">{label}</p>
            <p className="text-[18px] font-semibold text-white/80 mt-0.5 tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      {/* Subsystem cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <SubsystemCard
          Icon={Activity}
          label="Scheduler"
          status={health?.scheduler?.status ?? (isUp ? 'unknown' : null)}
          detail={health ? `${health.scheduler?.queueDepth ?? 0} jobs queued` : undefined}
        />
        <SubsystemCard
          Icon={PlayCircle}
          label="Execution"
          status={health?.execution?.paused ? 'paused' : (health?.execution?.status ?? (isUp ? 'unknown' : null))}
          detail={health ? `${health.execution?.activeRuns ?? 0} active runs` : undefined}
        />
        <SubsystemCard
          Icon={Database}
          label="Database"
          status={health?.database?.status ?? (isUp ? 'unknown' : null)}
          detail={health?.database?.engine ?? undefined}
        />
        <SubsystemCard
          Icon={Bell}
          label="Notifications"
          status={health?.notifications?.status ?? (isUp ? 'unknown' : null)}
          detail={health?.notifications
            ? [
                health.notifications.telegram && 'Telegram',
                health.notifications.email    && 'Email',
                health.notifications.inApp    && 'In-app',
              ].filter(Boolean).join(' · ') || 'No channels active'
            : undefined}
        />
      </div>

      {/* Error banner */}
      {(state === 'error' || lastError) && (
        <div className="flex items-start gap-2 px-1 text-[12px] text-rose-300/60">
          <AlertCircle size={13} className="flex-shrink-0 mt-0.5" />
          <span className="leading-relaxed">{lastError ?? 'Daemon encountered an error.'}</span>
        </div>
      )}

      {/* Transitional status */}
      {(state === 'starting' || state === 'stopping') && (
        <div className="flex items-center gap-2 text-[12px] text-amber-300/70">
          <Loader2 size={13} className="animate-spin" />
          {state === 'starting' ? 'Starting daemon — polling health…' : 'Stopping daemon…'}
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-wrap gap-3 items-center">
        {/* Start */}
        {!isUp && state !== 'starting' && state !== 'stopping' && (
          <button
            onClick={() => doAction(start, 'start')}
            disabled={busy === 'start'}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] font-medium transition-all disabled:opacity-50"
            style={{ background: 'rgba(139,92,246,0.18)', border: '1px solid rgba(139,92,246,0.35)', color: 'rgba(196,181,253,0.9)' }}
          >
            {busy === 'start' ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
            Start daemon
          </button>
        )}

        {/* Stop */}
        {(isUp || state === 'starting') && state !== 'stopping' && (
          confirmStop ? (
            <ConfirmInline
              message={`${activeRuns} active run${activeRuns !== 1 ? 's' : ''}. Stop anyway?`}
              onConfirm={() => { setConfirmStop(false); doAction(stop, 'stop') }}
              onCancel={() => setConfirmStop(false)}
            />
          ) : (
            <button
              onClick={handleStop}
              disabled={busy === 'stop'}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] font-medium transition-all disabled:opacity-50 border border-white/[0.10] text-white/55 hover:text-white/80 hover:bg-white/[0.06]"
            >
              {busy === 'stop' ? <Loader2 size={13} className="animate-spin" /> : <Square size={13} />}
              Stop
            </button>
          )
        )}

        {/* Restart */}
        {isUp && state !== 'stopping' && (
          confirmRestart ? (
            <ConfirmInline
              message={`${activeRuns} active run${activeRuns !== 1 ? 's' : ''}. Restart anyway?`}
              onConfirm={() => { setConfirmRestart(false); doAction(restart, 'restart') }}
              onCancel={() => setConfirmRestart(false)}
            />
          ) : (
            <button
              onClick={handleRestart}
              disabled={busy === 'restart'}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] font-medium transition-all disabled:opacity-50 border border-white/[0.10] text-white/55 hover:text-white/80 hover:bg-white/[0.06]"
            >
              {busy === 'restart' ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
              Restart
            </button>
          )
        )}

        {/* Pause / Resume */}
        {isUp && (
          <button
            onClick={() => isPaused ? doAction(resume, 'resume') : doAction(pause, 'pause')}
            disabled={busy === 'pause' || busy === 'resume'}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] font-medium transition-all disabled:opacity-50 border border-white/[0.10] text-white/55 hover:text-white/80 hover:bg-white/[0.06]"
          >
            {(busy === 'pause' || busy === 'resume')
              ? <Loader2 size={13} className="animate-spin" />
              : isPaused ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
            {isPaused ? 'Resume' : 'Pause'} scheduler
          </button>
        )}

        {/* View logs */}
        <button
          onClick={() => setLogsOpen((v) => !v)}
          className="flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] font-medium transition-all border border-white/[0.08] text-white/35 hover:text-white/60 hover:bg-white/[0.05]"
        >
          <Terminal size={13} />
          {logsOpen ? 'Hide logs' : 'View logs'}
        </button>
      </div>

      {/* Logs drawer */}
      {logsOpen && (
        <div className="rounded-xl border border-white/[0.08] overflow-hidden" style={{ background: 'rgba(0,0,0,0.45)' }}>
          <div className="px-3 py-2 border-b border-white/[0.07] flex items-center gap-2">
            <Terminal size={11} className="text-white/25" />
            <span className="text-[10px] text-white/25 uppercase tracking-wide">Launcher logs</span>
          </div>
          <div className="p-3 max-h-72 overflow-y-auto font-mono text-[10px] text-green-400/60 leading-5 space-y-px">
            {logLines.length === 0 ? (
              <p className="text-white/20 italic">No logs yet.</p>
            ) : (
              logLines.map((line, i) => <div key={i}>{line}</div>)
            )}
          </div>
        </div>
      )}
    </div>
  )
}

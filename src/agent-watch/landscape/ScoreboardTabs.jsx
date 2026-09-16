// src/agent-watch/landscape/ScoreboardTabs.jsx
//
// Two views of the same counts, and the same warning on both.
//
// ── The numbers here invite a reading they do not support ────────────────────
//
// "Most completed tasks" looks like a productivity ranking and is not one. Flow
// Watch settles a task every thirty minutes because that is its job; Venture
// Flow settles one when a real opportunity turns up. Sorted by completions the
// metronome beats the work, every day, forever. The counts are true and the
// league table they suggest is false, so the ranking says what it counts —
// out loud, above the table, not in a tooltip.
//
// ── Blocked is not the opposite of completed ─────────────────────────────────
//
// Flow Research refusing to invent an answer is the system working correctly;
// this session's own commits made it refuse more. Drawing blocked as the red
// half of a two-colour bar would mark that as failure and quietly argue for the
// behaviour being removed. So blocked sits beside completed in its own colour,
// labelled "stopped and waiting", with failures counted separately — those are
// the ones that actually went wrong.
//
// ── An unbuilt agent has no record, which is not a record of zero ────────────
//
// Six of the eleven are prototypes and one is a blueprint with no
// implementation at all. A zero beside a name reads as "tried and achieved
// nothing". Those rows are separated out and say why.

import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { AgentAvatar } from '../AgentBot.jsx'
import { getOsScoreboard } from '../../lib/daemon/osApi.js'

export function useScoreboard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let alive = true
    getOsScoreboard()
      .then((d) => { if (alive) { setData(d); setError(null) } })
      .catch((e) => { if (alive) setError(e?.message ?? String(e)) })
    return () => { alive = false }
  }, [])
  return { data, error }
}

const Bar = ({ value, max, colour }) => (
  <span
    className="inline-block h-[6px] rounded-full align-middle"
    style={{
      width: max > 0 ? `${Math.max(2, (value / max) * 100)}%` : '2px',
      background: colour,
    }}
  />
)

function Shell({ data, error, title, note, children }) {
  if (error) {
    return <p className="text-[11.5px]" style={{ color: '#fca5a5' }}>Cannot reach the runtime — {error}.</p>
  }
  if (!data) {
    return (
      <p className="text-[11px] text-white/30 py-4 flex items-center gap-2">
        <Loader2 size={13} className="animate-spin" /> Reading the record…
      </p>
    )
  }
  return (
    <div>
      <h3 className="text-[10px] uppercase tracking-wide text-white/35 mb-1">{title}</h3>
      <p className="text-[10px] text-white/40 mb-3 leading-snug">{note}</p>
      {children}
    </div>
  )
}

/** Built agents first; the rest are shown apart, because absence is not zero. */
function split(agents) {
  return {
    built: agents.filter((a) => a.implemented),
    unbuilt: agents.filter((a) => !a.implemented),
  }
}

const Unbuilt = ({ rows }) => (rows.length === 0 ? null : (
  <section className="mt-4">
    <h4 className="text-[10px] uppercase tracking-wide text-white/25 mb-1">Not built</h4>
    <p className="text-[9.5px] text-white/30 mb-1.5">
      Declared in the architecture with no implementation registered, so no work is routed to them.
      They have no record rather than a record of zero.
    </p>
    <div className="flex flex-wrap gap-1.5">
      {rows.map((a) => (
        <span key={a.agentId} className="text-[10px] text-white/40 px-1.5 py-0.5 rounded border"
          style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
          {a.name}
        </span>
      ))}
    </div>
  </section>
))

// ── Complete vs Block ────────────────────────────────────────────────────────

export function OutcomesTab() {
  const { data, error } = useScoreboard()
  const rows = useMemo(() => {
    if (!data) return null
    const { built, unbuilt } = split(data.agents)
    return {
      built: [...built].sort((a, b) => (b.completedAll + b.blockedNow) - (a.completedAll + a.blockedNow)),
      unbuilt,
    }
  }, [data])

  return (
    <Shell
      data={rows}
      error={error}
      title="Completed against blocked"
      note={'Blocked means stopped and waiting, not failed — an agent refusing to answer from '
        + 'evidence it does not have is working correctly. Failures are counted separately; those '
        + 'are the ones that went wrong.'}
    >
      {rows && (() => {
        const max = Math.max(1, ...rows.built.map((a) => Math.max(a.completedAll, a.blockedNow)))
        return (
          <>
            {rows.built.map((a) => (
              <div key={a.agentId} className="py-2 border-b last:border-0"
                style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                <div className="flex items-center gap-2 mb-1">
                  <AgentAvatar actorId={a.agentId} agents={null} size={24} />
                  <span className="text-[11px] text-white/75 flex-1 min-w-0 truncate">{a.name}</span>
                  {a.failedAll > 0 && (
                    <span className="text-[9.5px]" style={{ color: '#fca5a5' }}>{a.failedAll} failed</span>
                  )}
                </div>
                <div className="pl-8 space-y-[3px]">
                  <div className="flex items-center gap-2">
                    <span className="text-[9.5px] text-white/45 w-16">completed</span>
                    <span className="flex-1 min-w-0"><Bar value={a.completedAll} max={max} colour="#34d399" /></span>
                    <span className="text-[10px] text-white/70 w-6 text-right tabular-nums">{a.completedAll}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[9.5px] text-white/45 w-16">blocked now</span>
                    <span className="flex-1 min-w-0"><Bar value={a.blockedNow} max={max} colour="#fb923c" /></span>
                    <span className="text-[10px] text-white/70 w-6 text-right tabular-nums">{a.blockedNow}</span>
                  </div>
                </div>
              </div>
            ))}
            <Unbuilt rows={rows.unbuilt} />
          </>
        )
      })()}
    </Shell>
  )
}

// ── Productivity ─────────────────────────────────────────────────────────────

const WINDOWS = [
  { key: 'completedToday', label: 'Today' },
  { key: 'completedWeek', label: 'Last 7 days' },
  { key: 'completedAll', label: 'All time' },
]

export function ProductivityTab() {
  const { data, error } = useScoreboard()
  const [win, setWin] = useState('completedToday')

  const rows = useMemo(() => {
    if (!data) return null
    const { built, unbuilt } = split(data.agents)
    return { built: [...built].sort((a, b) => b[win] - a[win]), unbuilt }
  }, [data, win])

  return (
    <Shell
      data={rows}
      error={error}
      title="Agents by tasks completed"
      note={'This counts settled tasks, which is not the same as work done. Flow Watch settles one '
        + 'every half hour by design and Venture Flow settles one when a real opportunity appears, so '
        + 'the top of this list is the most frequent agent rather than the most useful one. Days are '
        + 'UTC, counted from when a task finished.'}
    >
      <div className="flex gap-1.5 mb-2">
        {WINDOWS.map((w) => (
          <button
            key={w.key}
            onClick={() => setWin(w.key)}
            className="landscape-btn"
            aria-pressed={win === w.key}
            style={win === w.key
              ? { borderColor: 'rgba(45,212,191,0.45)', color: '#2dd4bf' }
              : undefined}
          >
            {w.label}
          </button>
        ))}
      </div>

      {rows && (() => {
        const max = Math.max(1, ...rows.built.map((a) => a[win]))
        const anything = rows.built.some((a) => a[win] > 0)
        return (
          <>
            {!anything && (
              <p className="text-[11px] text-white/40 py-3">
                No task finished in this window. Every built agent is at zero, which is a quiet
                period rather than a ranking.
              </p>
            )}
            {rows.built.map((a, i) => (
              <div key={a.agentId} className="flex items-center gap-2 py-1.5 border-b last:border-0"
                style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                {/* No medal for first place. The note above says why this is
                    not a leaderboard, and a trophy would argue the opposite
                    louder than the sentence can. */}
                <span className="text-[9.5px] text-white/25 w-4 text-right tabular-nums">{i + 1}</span>
                <AgentAvatar actorId={a.agentId} agents={null} size={26} />
                <span className="text-[11px] text-white/75 w-28 truncate">{a.name}</span>
                <span className="flex-1 min-w-0"><Bar value={a[win]} max={max} colour="#2dd4bf" /></span>
                <span className="text-[11px] text-white/80 w-7 text-right tabular-nums">{a[win]}</span>
              </div>
            ))}
            <Unbuilt rows={rows.unbuilt} />
          </>
        )
      })()}
    </Shell>
  )
}

// src/agent-watch/landscape/HistoryView.jsx
//
// Everything that has happened, by day.
//
// ── A quiet day and an unwatched day are not the same day ────────────────────
//
// This is the whole reason the calendar is not just counts in squares. A square
// reading "0" says the system was idle; for any date before the record begins
// it actually means nothing was being recorded yet. Once both are a number in a
// grid they are indistinguishable, and a reader would draw a conclusion about
// the product from a fact about the database.
//
// So days outside the recorded range are drawn as unrecorded — no count, a
// different treatment, and the range stated in words underneath. The server
// sends `coverage` alongside the counts precisely so this page can tell them
// apart rather than inferring.
//
// ── Who did it is part of what happened ──────────────────────────────────────
//
// Every row carries its actor. An audit that says a task was cancelled without
// saying whether a person or a scheduler did it answers half the question, and
// it is the half that matters when something went wrong.

import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import Modal from './Modal.jsx'
import { AgentAvatar } from '../AgentBot.jsx'
import { byId } from './layout.js'
import { getOsHistory } from '../../lib/daemon/osApi.js'

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** UTC days, matching how the server groups them. Stated rather than assumed:
 *  a mismatch would show a square reading 12 beside a list holding 9. */
function monthGrid(year, month) {
  const first = new Date(Date.UTC(year, month, 1))
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  // Monday-first, which is how a working week reads.
  const lead = (first.getUTCDay() + 6) % 7
  const cells = []
  for (let i = 0; i < lead; i++) cells.push(null)
  for (let d = 1; d <= days; d++) {
    cells.push(new Date(Date.UTC(year, month, d)).toISOString().slice(0, 10))
  }
  return cells
}

const MONTH_LABEL = (y, m) =>
  new Date(Date.UTC(y, m, 1)).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** Busier days are darker. Scaled against the busiest day in view rather than a
 *  fixed ceiling, so a quiet month is still readable instead of uniformly pale. */
function shadeFor(count, busiest) {
  if (!count) return 'rgba(255,255,255,0.03)'
  const share = busiest > 0 ? count / busiest : 0
  return `rgba(45,212,191,${0.12 + share * 0.5})`
}

export default function HistoryView({ onClose, onOpenTask, agents, now }) {
  const today = (now ? new Date(now) : new Date())
  const [year, setYear] = useState(today.getUTCFullYear())
  const [month, setMonth] = useState(today.getUTCMonth())
  const [selected, setSelected] = useState(today.toISOString().slice(0, 10))
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    const params = new URLSearchParams({ day: selected })
    getOsHistory(params.toString())
      .then((d) => { if (alive) { setData(d); setError(null) } })
      .catch((e) => { if (alive) setError(String(e?.message ?? e)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [selected])

  const counts = useMemo(() => {
    const m = new Map()
    for (const d of data?.days ?? []) m.set(d.date, d)
    return m
  }, [data])

  const cells = useMemo(() => monthGrid(year, month), [year, month])
  const busiest = useMemo(
    () => Math.max(0, ...cells.filter(Boolean).map((d) => counts.get(d)?.count ?? 0)),
    [cells, counts],
  )

  const firstDay = data?.coverage?.firstRecordedAt?.slice(0, 10) ?? null
  const lastDay = data?.coverage?.lastRecordedAt?.slice(0, 10) ?? null
  const recorded = (date) => Boolean(firstDay && lastDay && date >= firstDay && date <= lastDay)

  const step = (by) => {
    const next = new Date(Date.UTC(year, month + by, 1))
    setYear(next.getUTCFullYear())
    setMonth(next.getUTCMonth())
  }

  return (
    <Modal label="History" onClose={onClose}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-[15px] font-semibold text-white/90">History</h2>
          <p className="text-[11.5px] text-white/45 mt-0.5">
            Every recorded action, by day. Times are UTC.
          </p>
        </div>
        <button onClick={onClose} className="text-white/40 hover:text-white p-1" aria-label="Close">×</button>
      </div>

      {error && (
        <p className="text-[11.5px] mb-3" style={{ color: '#fca5a5' }}>
          Cannot reach the runtime — {error}.
        </p>
      )}

      {/* ── The calendar ── */}
      <div className="flex items-center justify-between mb-2">
        <button onClick={() => step(-1)} className="landscape-btn" aria-label="Previous month">
          <ChevronLeft size={12} />
        </button>
        <span className="text-[12px] text-white/70">{MONTH_LABEL(year, month)}</span>
        <button onClick={() => step(1)} className="landscape-btn" aria-label="Next month">
          <ChevronRight size={12} />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 mb-1">
        {DAY_NAMES.map((d) => (
          <div key={d} className="text-[9px] text-white/30 text-center">{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((date, i) => {
          if (!date) return <div key={`pad-${i}`} />
          const entry = counts.get(date)
          const count = entry?.count ?? 0
          const inRecord = recorded(date)
          return (
            <button
              key={date}
              onClick={() => setSelected(date)}
              title={inRecord
                ? `${count} action${count === 1 ? '' : 's'} on ${date}`
                : `${date} — outside the recorded range. Not a quiet day; nothing was being recorded.`}
              className="rounded text-left px-1.5 py-1 transition-colors"
              style={{
                background: inRecord ? shadeFor(count, busiest) : 'transparent',
                // Unrecorded days are dashed and empty. A zero here would say
                // the system was idle, which is a claim about the product made
                // out of a fact about the database.
                border: date === selected
                  ? '1px solid rgba(255,255,255,0.75)'
                  : inRecord ? '1px solid rgba(255,255,255,0.06)'
                    : '1px dashed rgba(255,255,255,0.10)',
                opacity: inRecord ? 1 : 0.45,
              }}
            >
              <div className="text-[10px] text-white/70 leading-none">{Number(date.slice(8, 10))}</div>
              <div className="text-[9px] leading-none mt-1" style={{ color: 'rgba(255,255,255,0.55)' }}>
                {inRecord ? (count || '—') : ''}
              </div>
            </button>
          )
        })}
      </div>

      <p className="text-[9.5px] text-white/35 mt-2">
        {firstDay
          ? `Recorded from ${firstDay} to ${lastDay}. Dashed days fall outside that — nothing was being `
            + 'recorded then, which is not the same as nothing happening.'
          : 'Nothing has been recorded yet.'}
      </p>

      {/* ── The audit for the chosen day ── */}
      <section className="mt-4">
        {/* The day's real total, not the number of rows sent. A list of 500
            drawn under a square reading 920 is the same untruth as an empty
            one, told more quietly. */}
        <h3 className="text-[10px] uppercase tracking-wide text-white/35 mb-1.5">
          {selected} · {loading ? 'loading' : `${data?.dayTotal ?? 0} action(s)`}
        </h3>

        {!loading && data?.dayTruncated && (
          <p className="text-[9.5px] text-white/35 mb-1.5">
            Showing the most recent {data.events.length} of {data.dayTotal}. The rest of this day is
            recorded but not on screen.
          </p>
        )}

        {loading ? (
          <p className="text-[11px] text-white/30 py-4 flex items-center gap-2">
            <Loader2 size={13} className="animate-spin" /> Reading the record…
          </p>
        ) : !recorded(selected) ? (
          <p className="text-[11.5px] text-white/40 py-4">
            This day is outside the recorded range. Nothing was being recorded — no conclusion about how
            busy the system was can be drawn from it.
          </p>
        ) : !data?.events?.length ? (
          <p className="text-[11.5px] text-white/40 py-4">
            Nothing was recorded on this day, and this day IS inside the recorded range — so the system
            genuinely did nothing.
          </p>
        ) : (
          <div>
            {data.events.map((e) => (
              <button
                key={e.id}
                onClick={() => { if (e.taskId) { onOpenTask?.(e.taskId); onClose?.() } }}
                className="w-full text-left py-1.5 px-1 rounded hover:bg-white/[0.04] transition-colors border-b flex items-start gap-2.5"
                style={{ borderColor: 'var(--color-bg-glass-strong)' }}
              >
                <AgentAvatar actorId={e.actorId} agents={agents} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[11.5px] text-white/80 leading-snug">{e.title}</span>
                  {e.summary && (
                    <span className="block text-[10px] text-white/40 leading-snug landscape-clamp-2 mt-0.5">
                      {e.summary}
                    </span>
                  )}
                  <span className="block text-[9.5px] text-white/30 mt-0.5">
                    {/* Who did it, said plainly. An audit that omits the actor
                        answers half the question, and it is the half that
                        matters when something went wrong. */}
                    {byId[e.actorId]?.workspace ?? e.actorId}
                    {' · '}{e.type.replace(/_/g, ' ')}
                    {' · '}{e.createdAt.slice(11, 19)} UTC
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </Modal>
  )
}

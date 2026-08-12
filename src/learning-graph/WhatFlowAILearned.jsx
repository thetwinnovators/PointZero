// src/learning-graph/WhatFlowAILearned.jsx
//
// The panel that turns a diagram into evidence of learning.
//
// The graph can only ever show what FlowAgent believes now. This shows what
// changed, when, on what basis — and, importantly, says plainly when nothing
// happened. A feed that manufactures significance on a quiet day teaches the
// user to stop reading it.

import { useCallback, useEffect, useState } from 'react'
import {
  Sparkles, AlertTriangle, RefreshCw, ChevronRight, Check, X, Eye,
  Clock, TrendingUp, GitMerge,
} from 'lucide-react'
import { learningGraphApi, EVENT_STYLE, relativeTime } from './api.js'
import IngestStatus from './IngestStatus.jsx'
import { showToast } from '../notifications/toastStore.js'

const WINDOWS = [
  { id: 'today', label: 'Today',     query: { days: 1 } },
  { id: 'week',  label: '7 days',    query: { days: 7 } },
  { id: 'month', label: '30 days',   query: { days: 30 } },
  { id: 'visit', label: 'Since last visit', query: { sinceLastVisit: 'true' } },
]

function EventRow({ ev, onFocus, onAcknowledge, busy }) {
  const style = EVENT_STYLE[ev.type] ?? { label: ev.type.replace(/_/g, ' '), color: '#9ca3af' }
  return (
    <div
      className="rounded-lg px-3 py-2"
      style={{
        background: ev.readAt ? 'rgba(255,255,255,0.015)' : 'rgba(255,255,255,0.03)',
        border: `1px solid ${ev.readAt ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.09)'}`,
      }}
    >
      <div className="flex items-start gap-2">
        <span
          className="text-[9px] font-semibold px-1.5 py-0.5 rounded flex-shrink-0 mt-0.5"
          style={{ background: `${style.color}1f`, color: style.color }}
        >
          {style.label}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[12px] text-white/85 leading-snug">{ev.title}</p>
          <p className="text-[11px] text-white/45 leading-relaxed mt-0.5">{ev.summary}</p>
          {/* Why FlowAgent drew this conclusion — never just the conclusion. */}
          {ev.explanation && (
            <p className="text-[10.5px] text-white/30 leading-relaxed mt-1">{ev.explanation}</p>
          )}
          <div className="flex items-center gap-3 mt-1.5">
            <span className="text-[10px] text-white/30">{relativeTime(ev.createdAt)}</span>
            <span className="text-[10px] text-white/25">{ev.sourceType.replace(/_/g, ' ')}</span>
            <span className="text-[10px] text-white/25">confidence {Math.round(ev.confidence * 100)}%</span>
            {ev.nodeIds.length > 0 && (
              <button
                onClick={() => onFocus?.(ev.nodeIds[0])}
                className="text-[10px] text-sky-300/60 hover:text-sky-200 inline-flex items-center gap-0.5"
              >
                <Eye size={9} aria-hidden="true" /> View in graph
              </button>
            )}
            {!ev.acknowledgedAt && (
              <button
                onClick={() => onAcknowledge?.(ev.id)}
                disabled={busy}
                className="text-[10px] text-white/30 hover:text-white/70 disabled:opacity-40"
              >
                Mark as read
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function WhatFlowAILearned({ onFocusNode, compact = false }) {
  const [windowId, setWindowId] = useState('today')
  const [brief, setBrief] = useState(null)
  const [state, setState] = useState('loading')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dups, setDups] = useState([])
  // Collapsed by default. A busy day puts a hundred rows in here, and the
  // counts above already say what happened — the detail is for when you go
  // looking for it, not something to scroll past every visit.
  const [openGroups, setOpenGroups] = useState(() => new Set())

  const toggleGroup = useCallback((label) => {
    setOpenGroups((prev) => {
      const next = new Set(prev)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  }, [])

  const load = useCallback(() => {
    const w = WINDOWS.find((x) => x.id === windowId) ?? WINDOWS[0]
    setState('loading')
    Promise.all([
      learningGraphApi.getBrief(w.query),
      learningGraphApi.getDuplicates().catch(() => ({ duplicates: [] })),
    ])
      .then(([b, d]) => { setBrief(b); setDups(d.duplicates ?? []); setState('ok') })
      .catch((e) => { setError(e?.message ?? String(e)); setState('error') })
  }, [windowId])

  useEffect(() => { load() }, [load])

  // Stamp the visit only after the feed has been shown, so "since last visit"
  // means "since you actually saw it".
  useEffect(() => {
    if (state !== 'ok') return
    const t = setTimeout(() => { learningGraphApi.markVisited().catch(() => {}) }, 4_000)
    return () => clearTimeout(t)
  }, [state])

  async function act(fn, title) {
    setBusy(true)
    try { await fn(); showToast({ severity: 'success', title, durationMs: 3_000 }); load() }
    catch (e) { showToast({ severity: 'warning', title: 'Action failed', body: e?.message ?? String(e) }) }
    finally { setBusy(false) }
  }

  if (state === 'error') {
    return (
      <div className="rounded-lg px-3 py-2.5 flex items-center gap-2"
           style={{ background: 'rgba(251,113,133,0.06)', border: '1px solid rgba(251,113,133,0.22)' }}>
        <AlertTriangle size={12} className="text-rose-300/70 flex-shrink-0" aria-hidden="true" />
        <span className="text-[11.5px] text-white/65">
          Can’t read the learning graph — {error}. Showing nothing is not the same as having learned nothing.
        </span>
        <button onClick={load} className="ml-auto text-[11px] text-rose-200/70 hover:text-rose-100 inline-flex items-center gap-1">
          <RefreshCw size={10} aria-hidden="true" /> Retry
        </button>
      </div>
    )
  }

  const c = brief?.counts

  return (
    <div className="rounded-xl overflow-hidden"
         style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)' }}>
      <div className="flex items-center gap-2 px-4 py-2.5"
           style={{ background: 'rgba(52,211,153,0.07)', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
        <Sparkles size={13} className="text-emerald-300/80" aria-hidden="true" />
        <span className="text-[12px] font-semibold text-emerald-200/90">What FlowAI Learned</span>
        <div className="ml-auto flex items-center gap-1">
          {WINDOWS.map((w) => (
            <button
              key={w.id}
              onClick={() => setWindowId(w.id)}
              className="text-[10.5px] px-2 py-0.5 rounded transition-colors"
              style={windowId === w.id
                ? { background: 'rgba(52,211,153,0.18)', color: '#6ee7b7' }
                : { color: 'rgba(255,255,255,0.35)' }}
            >
              {w.label}
            </button>
          ))}
          <button onClick={load} disabled={busy} title="Refresh"
                  className="p-1 rounded text-white/35 hover:text-white/70 disabled:opacity-40">
            <RefreshCw size={11} className={state === 'loading' ? 'animate-spin' : ''} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="px-4 py-3 space-y-3">
        {/* Above everything: whether the loop that fills this panel is even
            running. Without it, "nothing new today" is ambiguous. */}
        <div className="pb-2" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <IngestStatus />
        </div>

        {state === 'loading' && <p className="text-[12px] text-white/30 py-4 text-center">Reading the graph…</p>}

        {state === 'ok' && brief && (
          <>
            <p className="text-[13px] text-white/85 leading-relaxed">{brief.headline}</p>

            <div className="flex flex-wrap gap-1.5">
              {[
                ['new nodes', c.newNodes, '#34d399'],
                ['new links', c.newRelationships, '#38bdf8'],
                ['strengthened', c.strengthened, '#6ee7b7'],
                ['weakened', c.weakened, '#9ca3af'],
                ['contradicted', c.contradicted, '#fb7185'],
                ['need review', c.needsReview, '#fbbf24'],
              ].filter(([, n]) => n > 0).map(([label, n, color]) => (
                <span key={label} className="text-[10.5px] px-2 py-0.5 rounded-full"
                      style={{ background: `${color}1a`, color }}>
                  {n} {label}
                </span>
              ))}
            </div>

            {/* Duplicates are proposed, never merged silently. */}
            {dups.length > 0 && (
              <div className="rounded-lg px-3 py-2"
                   style={{ background: 'rgba(167,139,250,0.07)', border: '1px solid rgba(167,139,250,0.22)' }}>
                <div className="flex items-center gap-1.5 mb-1">
                  <GitMerge size={11} className="text-violet-300/80" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-violet-300/80">
                    Possible duplicate{dups.length === 1 ? '' : 's'}
                  </span>
                </div>
                {dups.slice(0, 2).map((d) => (
                  <div key={d.pairKey} className="flex items-center gap-2 mt-1">
                    <span className="text-[11.5px] text-white/70 flex-1 min-w-0 truncate">
                      “{d.a.label}” and “{d.b.label}” ({Math.round(d.similarity * 100)}% alike)
                    </span>
                    <button onClick={() => act(() => learningGraphApi.merge(d.a.id, d.b.id), 'Merged')}
                            disabled={busy}
                            className="text-[10.5px] px-2 py-0.5 rounded text-violet-200/80 hover:bg-violet-500/10 disabled:opacity-40">
                      Merge
                    </button>
                    <button onClick={() => act(() => learningGraphApi.keepSeparate(d.a.id, d.b.id), 'Kept separate')}
                            disabled={busy}
                            className="text-[10.5px] px-2 py-0.5 rounded text-white/45 hover:bg-white/[0.06] disabled:opacity-40">
                      Keep separate
                    </button>
                  </div>
                ))}
              </div>
            )}

            {brief.groups.length === 0 ? (
              <p className="text-[11.5px] text-white/30">
                No graph activity in this window. That is the honest answer, not an empty panel.
              </p>
            ) : (
              brief.groups.slice(0, compact ? 2 : 6).map((g) => {
                const open = openGroups.has(g.label)
                return (
                  <div key={g.label}>
                    <button
                      type="button"
                      onClick={() => toggleGroup(g.label)}
                      aria-expanded={open}
                      className="flex items-center gap-1.5 mb-1.5 w-full text-left group"
                    >
                      <ChevronRight
                        size={10}
                        className="text-white/25 group-hover:text-white/50 transition-transform"
                        style={{ transform: open ? 'rotate(90deg)' : 'none' }}
                        aria-hidden="true"
                      />
                      <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-white/30 group-hover:text-white/50">
                        {g.label} ({g.events.length})
                      </span>
                    </button>
                    {open && (
                      <div className="space-y-1.5">
                        {g.events.slice(0, compact ? 2 : 5).map((ev) => (
                          <EventRow
                            key={ev.id}
                            ev={ev}
                            busy={busy}
                            onFocus={onFocusNode}
                            onAcknowledge={(id) => act(() => learningGraphApi.acknowledge(id), 'Marked as read')}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )
              })
            )}

            {brief.risingTopics?.length > 0 && (
              <div>
                <div className="flex items-center gap-1.5 mb-1.5">
                  <TrendingUp size={10} className="text-white/25" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-white/30">
                    Gathering evidence
                  </span>
                </div>
                {brief.risingTopics.map((t) => (
                  <button key={t.nodeId} onClick={() => onFocusNode?.(t.nodeId)}
                          className="block w-full text-left text-[11.5px] text-white/60 hover:text-white/90 py-0.5">
                    {t.label} <span className="text-white/30">— {t.evidenceCount} new observation(s)</span>
                  </button>
                ))}
              </div>
            )}

            {brief.goingStale?.length > 0 && (
              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <Clock size={10} className="text-white/25" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-white/30">
                    Going quiet
                  </span>
                </div>
                {brief.goingStale.map((s) => (
                  <p key={s.nodeId} className="text-[11.5px] text-white/45">
                    {s.label} <span className="text-white/25">— nothing new in {s.daysQuiet} days</span>
                  </p>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

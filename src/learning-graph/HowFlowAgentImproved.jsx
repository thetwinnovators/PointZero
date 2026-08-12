// src/learning-graph/HowFlowAgentImproved.jsx
//
// "How FlowAgent improved" — replaces a panel whose only function was a link.
//
// The question it answers is the one the user actually has: is this thing
// getting better, and how do I know? So every line is a measured delta over a
// real window, each with the number behind it. When nothing improved it says
// so — a panel that manufactures progress on a quiet day is worse than an
// empty one, because it teaches you to stop believing the numbers.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Sparkles, TrendingUp, RefreshCw, AlertTriangle, ArrowRight,
  BookOpen, Brain, Telescope, Link2,
} from 'lucide-react'
import { learningGraphApi } from './api.js'
import { flowMemoryApi } from '../flow-memory/api.js'

const DAY_MS = 86_400_000

/** Timestamps are spelled differently across the local stores; take whichever
 *  is present rather than silently reporting zero. */
const TIME_FIELDS = ['createdAt', 'created_at', 'addedAt', 'savedAt', 'at', 'ts', 'timestamp', 'updatedAt', 'date']
function timeOf(item) {
  if (!item || typeof item !== 'object') return NaN
  for (const f of TIME_FIELDS) {
    const v = item[f]
    if (v == null) continue
    const t = typeof v === 'number' ? v : Date.parse(v)
    if (Number.isFinite(t)) return t
  }
  return NaN
}

/** How many entries in a record/array landed inside the window. Returns null
 *  when nothing carries a usable timestamp, so "unknown" never reads as "zero". */
function countSince(collection, sinceMs) {
  const items = Array.isArray(collection) ? collection : Object.values(collection ?? {})
  if (!items.length) return 0
  let dated = 0, hits = 0
  for (const it of items) {
    const t = timeOf(it) || timeOf(it?.item)
    if (!Number.isFinite(t)) continue
    dated++
    if (t >= sinceMs) hits++
  }
  return dated === 0 ? null : hits
}

function Metric({ icon: Icon, label, value, detail, tone = 'rgba(255,255,255,0.55)' }) {
  return (
    <div className="flex items-start gap-2.5 py-1.5">
      <Icon size={12} className="flex-shrink-0 mt-0.5" style={{ color: tone }} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <span className="text-[12px] text-white/75">{label}</span>
        {detail && <span className="text-[11px] text-white/35 block leading-relaxed">{detail}</span>}
      </div>
      <span className="text-[13px] font-semibold flex-shrink-0" style={{ color: tone }}>{value}</span>
    </div>
  )
}

export default function HowFlowAgentImproved({ saves, follows, userTopics, searches, documents, memoryEntries }) {
  const [windowHours, setWindowHours] = useState(24)
  const [remote, setRemote] = useState(null)
  const [remoteState, setRemoteState] = useState('loading')
  const [remoteError, setRemoteError] = useState('')

  const sinceMs = Date.now() - windowHours * 3_600_000

  const load = useCallback(() => {
    setRemoteState('loading')
    Promise.allSettled([
      learningGraphApi.getBrief({ days: Math.max(1, Math.round(windowHours / 24)) }),
      learningGraphApi.getStats(),
      flowMemoryApi.getStats(),
    ]).then(([brief, gstats, mstats]) => {
      const anyOk = [brief, gstats, mstats].some((r) => r.status === 'fulfilled')
      if (!anyOk) {
        setRemoteError(brief.reason?.message ?? 'daemon unavailable')
        setRemoteState('error')
        return
      }
      setRemote({
        brief: brief.status === 'fulfilled' ? brief.value : null,
        graph: gstats.status === 'fulfilled' ? gstats.value : null,
        memory: mstats.status === 'fulfilled' ? mstats.value : null,
      })
      setRemoteState('ok')
    })
  }, [windowHours])

  useEffect(() => { load() }, [load])

  // Local deltas always work, daemon or not — the panel is never empty.
  const local = useMemo(() => ({
    documents: countSince(documents, sinceMs),
    saves:     countSince(saves, sinceMs),
    topics:    countSince(userTopics, sinceMs),
    searches:  countSince(searches, sinceMs),
    memory:    countSince(memoryEntries, sinceMs),
    totals: {
      documents: Object.keys(documents ?? {}).length,
      topics:    Object.keys(userTopics ?? {}).length + Object.keys(follows ?? {}).length,
      saves:     Object.keys(saves ?? {}).length,
    },
  }), [documents, saves, userTopics, searches, memoryEntries, follows, sinceMs])

  const b = remote?.brief
  const rows = []

  // Each row carries its own singular/plural phrasing. De-pluralising a label
  // mechanically produces "1 New connection discovered"; writing both forms is
  // duller to author and correct to read.
  const row = (icon, n, one, many, tone, detail) =>
    ({ icon, value: n, label: n === 1 ? one : many, phrase: n === 1 ? one.toLowerCase() : many.toLowerCase(), tone, detail })

  if (b?.counts) {
    if (b.counts.newNodes)         rows.push(row(Sparkles, b.counts.newNodes, 'New thing FlowAgent knows about', 'New things FlowAgent knows about', '#34d399'))
    if (b.counts.newRelationships) rows.push(row(Link2, b.counts.newRelationships, 'New connection discovered', 'New connections discovered', '#38bdf8'))
    if (b.counts.strengthened)     rows.push(row(TrendingUp, b.counts.strengthened, 'Belief that gained evidence', 'Beliefs that gained evidence', '#6ee7b7'))
    if (b.counts.contradicted)     rows.push(row(AlertTriangle, b.counts.contradicted, 'Belief contradicted by new evidence', 'Beliefs contradicted by new evidence', '#fb7185', 'Being wrong in a way you can see is an improvement.'))
  }
  if (remote?.memory?.active)     rows.push(row(Brain, remote.memory.active, 'Approved memory in use', 'Approved memories in use', '#a78bfa'))
  if (local.documents)            rows.push(row(BookOpen, local.documents, 'Document added', 'Documents added', '#7dd3fc'))
  if (local.topics)               rows.push(row(Telescope, local.topics, 'Topic started', 'Topics started', '#fbbf24'))
  if (local.saves)                rows.push(row(BookOpen, local.saves, 'Item saved', 'Items saved', '#7dd3fc'))

  const improved = rows.length > 0
  const needsReview = (b?.counts?.needsReview ?? 0) + (remote?.memory?.pendingSuggestions ?? 0)

  const headline = (() => {
    if (remoteState === 'loading' && !rows.length) return 'Measuring…'
    if (b?.headline && b.headline !== 'Nothing new today. The graph is unchanged.') return b.headline
    if (!improved) {
      return `Nothing measurably changed in the last ${windowHours} hours. FlowAgent knows what it knew yesterday.`
    }
    const lead = rows[0]
    return `${lead.value} ${lead.label.toLowerCase()} in the last ${windowHours} hours.`
  })()

  return (
    <div className="glass-panel p-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[13px] font-semibold inline-flex items-center gap-1.5">
          <TrendingUp size={13} className="text-emerald-300/70" aria-hidden="true" />
          How FlowAgent improved
        </h2>
        <div className="flex items-center gap-1">
          {[24, 168].map((h) => (
            <button
              key={h}
              onClick={() => setWindowHours(h)}
              className="text-[10px] px-1.5 py-0.5 rounded transition-colors"
              style={windowHours === h
                ? { background: 'rgba(52,211,153,0.18)', color: '#6ee7b7' }
                : { color: 'rgba(255,255,255,0.3)' }}
            >
              {h === 24 ? '24h' : '7d'}
            </button>
          ))}
          <button onClick={load} title="Recheck" className="p-1 rounded text-white/30 hover:text-white/70">
            <RefreshCw size={10} className={remoteState === 'loading' ? 'animate-spin' : ''} aria-hidden="true" />
          </button>
        </div>
      </div>

      <p className="text-[12.5px] text-white/75 leading-relaxed mb-3">{headline}</p>

      {rows.length > 0 && (
        <div className="divide-y" style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
          {rows.slice(0, 6).map((r) => <Metric key={r.label} {...r} />)}
        </div>
      )}

      {!improved && remoteState === 'ok' && (
        <p className="text-[11.5px] text-white/35 leading-relaxed">
          It currently holds {local.totals.documents} document{local.totals.documents === 1 ? '' : 's'},
          {' '}{local.totals.topics} topic{local.totals.topics === 1 ? '' : 's'} and
          {' '}{local.totals.saves} saved item{local.totals.saves === 1 ? '' : 's'}.
          Improvement shows up here when something is added, connected, corroborated or contradicted.
        </p>
      )}

      {/* The daemon holds the learning record; without it this panel can only
          see the local half, and it says so rather than under-reporting. */}
      {remoteState === 'error' && (
        <div className="mt-2 rounded-lg px-3 py-2 flex items-start gap-2"
             style={{ background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.2)' }}>
          <AlertTriangle size={11} className="text-amber-300/70 flex-shrink-0 mt-0.5" aria-hidden="true" />
          <span className="text-[11px] text-white/55 leading-relaxed">
            Showing local activity only — the learning record is on the daemon and it is not reachable
            ({remoteError}). Anything FlowAgent learned is missing from this count, not absent.
          </span>
        </div>
      )}

      {needsReview > 0 && (
        <Link
          to="/memory?tab=flowai&mtab=pending"
          className="mt-3 flex items-center gap-1.5 text-[11.5px] text-amber-200/80 hover:text-amber-100 transition-colors"
        >
          {needsReview} item{needsReview === 1 ? '' : 's'} waiting for your decision
          <ArrowRight size={11} aria-hidden="true" />
        </Link>
      )}

      {remote?.graph?.nodes > 0 && (
        <Link
          to="/flow"
          className="mt-2 flex items-center gap-1.5 text-[11px] text-white/30 hover:text-white/60 transition-colors"
        >
          {remote.graph.nodes} nodes · {remote.graph.edges} connections in the learning graph
          <ArrowRight size={10} aria-hidden="true" />
        </Link>
      )}
    </div>
  )
}

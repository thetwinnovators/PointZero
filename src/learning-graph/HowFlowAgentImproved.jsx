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

/** Most recent entries, newest first, for naming what actually changed. */
function recent(collection, sinceMs, limit = 3) {
  const items = Array.isArray(collection) ? collection : Object.values(collection ?? {})
  return items
    .map((it) => ({ it: it?.item ?? it, t: timeOf(it) || timeOf(it?.item) }))
    .filter((x) => Number.isFinite(x.t) && x.t >= sinceMs)
    .sort((a, b) => b.t - a.t)
    .slice(0, limit)
    .map((x) => x.it)
}

const nameOf = (o) =>
  o?.title ?? o?.name ?? o?.label ?? o?.query ?? o?.content?.slice?.(0, 60) ?? null

/** Trim at a word boundary — "the practice of designin…" reads like a bug. */
const clip = (s, n = 52) => {
  if (!s || s.length <= n) return s
  const cut = s.slice(0, n)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > n * 0.6 ? cut.slice(0, lastSpace) : cut).trim()}…`
}

/**
 * One capability statement: what FlowAgent can do now that it could not, and
 * why. A count on its own ("1 document added") describes what the USER did —
 * the improvement is what became possible as a result.
 */
function Gain({ icon: Icon, tone, can, because }) {
  return (
    <div className="flex items-start gap-2.5 py-2">
      <Icon size={12} className="flex-shrink-0 mt-[3px]" style={{ color: tone }} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-[12px] text-white/80 leading-snug">{can}</p>
        <p className="text-[10.5px] text-white/35 leading-relaxed mt-0.5">{because}</p>
      </div>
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

  // Each entry is a capability, not a count: what FlowAgent can do now, and
  // what made it true. Named wherever the data allows, because "a document was
  // added" describes what YOU did — the improvement is what became possible.
  const newDocs   = recent(documents, sinceMs)
  const newTopics = recent(userTopics, sinceMs)
  const newSaves  = recent(saves, sinceMs)
  const plural = (n, s, p) => (n === 1 ? s : p)

  if (b?.counts?.newNodes) rows.push({
    icon: Sparkles, tone: '#34d399',
    can: `Recognises ${b.counts.newNodes} ${plural(b.counts.newNodes, 'subject', 'subjects')} it had never seen before`,
    because: 'They entered the learning graph, so they can now be connected to what you already have.',
  })
  if (b?.counts?.newRelationships) rows.push({
    icon: Link2, tone: '#38bdf8',
    can: `Can explain ${b.counts.newRelationships} new ${plural(b.counts.newRelationships, 'connection', 'connections')} between things you care about`,
    because: 'Each carries the evidence that justified it, so the reasoning is checkable rather than taken on trust.',
  })
  if (b?.counts?.strengthened) rows.push({
    icon: TrendingUp, tone: '#6ee7b7',
    can: `Is surer about ${b.counts.strengthened} ${plural(b.counts.strengthened, 'thing', 'things')} it already suspected`,
    because: 'Independent sources agreed, moving those links out of guesswork and into what gets surfaced.',
  })
  if (b?.counts?.contradicted) rows.push({
    icon: AlertTriangle, tone: '#fb7185',
    can: `Stopped believing ${b.counts.contradicted} ${plural(b.counts.contradicted, 'thing', 'things')} newer evidence disagrees with`,
    because: 'Being wrong where you can see it is the improvement — those links are flagged instead of quietly shaping answers.',
  })
  if (remote?.memory?.active) rows.push({
    icon: Brain, tone: '#a78bfa',
    can: `Carries ${remote.memory.active} approved ${plural(remote.memory.active, 'memory', 'memories')} into every new session`,
    because: 'You approved them, so it no longer has to be told those things again.',
  })
  if (newDocs.length) {
    const named = newDocs.map(nameOf).filter(Boolean).map((t) => `\u201C${clip(t)}\u201D`)
    rows.push({
      icon: BookOpen, tone: '#7dd3fc',
      can: named.length
        ? `Can answer from ${named[0]}${named.length > 1 ? ` and ${named.length - 1} more` : ''}`
        : `Can answer from ${newDocs.length} more of your own ${plural(newDocs.length, 'document', 'documents')}`,
      because: `Searchable alongside your other ${Math.max(0, local.totals.documents - newDocs.length)} documents, not just the open web.`,
    })
  }
  if (newTopics.length) {
    const named = newTopics.map(nameOf).filter(Boolean).map((t) => `\u201C${clip(t, 30)}\u201D`)
    rows.push({
      icon: Telescope, tone: '#fbbf24',
      can: named.length ? `Now watches ${named.join(', ')}` : `Now watches ${newTopics.length} more ${plural(newTopics.length, 'subject', 'subjects')}`,
      because: 'New material on these surfaces without you going looking for it.',
    })
  }
  if (newSaves.length && !newDocs.length) rows.push({
    icon: BookOpen, tone: '#7dd3fc',
    can: `Learned what you count as worth keeping, ${newSaves.length} more ${plural(newSaves.length, 'time', 'times')}`,
    because: 'Saved items feed the ranking, so results like these move up next time you search.',
  })

  const improved = rows.length > 0
  const needsReview = (b?.counts?.needsReview ?? 0) + (remote?.memory?.pendingSuggestions ?? 0)

  const headline = (() => {
    if (remoteState === 'loading' && !rows.length) return 'Measuring…'
    const when = windowHours <= 24 ? 'yesterday' : `${Math.round(windowHours / 24)} days ago`
    if (!improved) {
      return `FlowAgent can do exactly what it could ${when}. Nothing was added, connected or corrected.`
    }
    // Frames the list without repeating its first item — the specifics belong
    // in the rows, where each one carries its own reason.
    return `${rows.length} thing${rows.length === 1 ? '' : 's'} it can do now that it couldn’t ${when}:`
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
          {rows.slice(0, 6).map((r) => <Gain key={r.can} {...r} />)}
        </div>
      )}

      {!improved && remoteState === 'ok' && (
        <p className="text-[11.5px] text-white/35 leading-relaxed">
          It still answers from {local.totals.documents} document{local.totals.documents === 1 ? '' : 's'} and
          watches {local.totals.topics} topic{local.totals.topics === 1 ? '' : 's'} — a capable position, just not
          a changed one. This fills in when it gains material, finds a connection, gets corroborated, or is corrected.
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

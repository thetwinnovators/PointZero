// src/views/VentureFlow.jsx
import { useState, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Telescope, Plus, RefreshCw, ChevronRight, Clock, Trash2 } from 'lucide-react'
import { loadItems, saveItem, deleteItem, createItem } from '../venture-flow/ventureFlowStorage.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'

// ── helpers ────────────────────────────────────────────────────────────────────

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

const STATUS_BADGE = {
  draft:    { label: 'Draft',    bg: 'rgba(148,163,184,0.12)', color: '#94a3b8', border: 'rgba(148,163,184,0.2)'  },
  running:  { label: 'Running',  bg: 'rgba(99,102,241,0.12)',  color: '#a5b4fc', border: 'rgba(99,102,241,0.25)' },
  complete: { label: 'Complete', bg: 'rgba(13,148,136,0.12)',  color: '#2dd4bf', border: 'rgba(45,212,191,0.2)'  },
  failed:   { label: 'Failed',   bg: 'rgba(239,68,68,0.12)',   color: '#f87171', border: 'rgba(239,68,68,0.2)'   },
}

function StatusBadge({ status }) {
  const s = STATUS_BADGE[status] ?? STATUS_BADGE.draft
  return (
    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
      style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}` }}>
      {s.label}
    </span>
  )
}

// ── VentureCard ────────────────────────────────────────────────────────────────

function VentureCard({ item, onOpen, onDelete }) {
  return (
    <div
      onClick={() => onOpen(item)}
      className="glass-panel p-5 flex flex-col gap-3 cursor-pointer transition-shadow hover:[box-shadow:0_8px_40px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)] group"
      style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="font-semibold text-[14px] text-white/90 leading-snug flex-1 min-w-0 truncate">
          {item.title}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <StatusBadge status={item.status} />
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(item.id) }}
            className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-white/[0.06]"
            style={{ color: 'rgba(255,255,255,0.3)' }}
            title="Delete"
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>

      {item.conceptTitle && (
        <div className="text-[11px] font-medium text-teal-400/70">{item.conceptTitle}</div>
      )}

      {item.shortSummary && (
        <p className="text-[12px] text-white/40 line-clamp-2 leading-relaxed">{item.shortSummary}</p>
      )}

      {item.status === 'running' && item.runLogs?.length > 0 && (
        <p className="text-[11px] text-indigo-400/70 italic flex items-center gap-1.5">
          <RefreshCw size={9} className="animate-spin" />
          {item.runLogs[item.runLogs.length - 1]}
        </p>
      )}

      {item.status === 'failed' && item.error && (
        <p className="text-[11px] text-red-400/70 truncate">{item.error}</p>
      )}

      <div className="flex items-center justify-between pt-2 border-t border-white/[0.05]">
        <div className="flex items-center gap-1 text-[10px] text-white/20">
          <Clock size={9} /> {timeAgo(item.createdAt)}
        </div>
        <ChevronRight size={12} className="text-white/20 group-hover:text-white/45 transition-colors" />
      </div>
    </div>
  )
}

// ── Main view ──────────────────────────────────────────────────────────────────

export default function VentureFlow() {
  const navigate = useNavigate()

  const [items,       setItems      ] = useState(() =>
    loadItems().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  )
  const [title,       setTitle      ] = useState('')
  const [problem,     setProblem    ] = useState('')
  const [running,     setRunning    ] = useState(false)
  const [progressMsg, setProgressMsg] = useState('')
  const abortRef = useRef(null)

  const refresh = useCallback(() => {
    setItems(loadItems().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)))
  }, [])

  async function handleRun(e) {
    e.preventDefault()
    if (!title.trim() || !problem.trim() || running) return

    const ctrl = new AbortController()
    abortRef.current = ctrl
    setRunning(true)

    const item = createItem(title.trim(), problem.trim())
    saveItem(item)
    setTitle('')
    setProblem('')
    refresh()

    try {
      await runVentureFlow(
        item,
        (msg) => { setProgressMsg(msg); refresh() },
        ctrl.signal,
      )
    } catch { /* errors already persisted on item */ }
    finally {
      setRunning(false)
      abortRef.current = null
      setProgressMsg('')
      refresh()
    }
  }

  function handleSaveDraft(e) {
    e.preventDefault()
    if (!title.trim()) return
    saveItem(createItem(title.trim(), problem.trim()))
    setTitle('')
    setProblem('')
    refresh()
  }

  function handleDelete(id) {
    deleteItem(id)
    refresh()
  }

  return (
    <div className="px-6 py-6 max-w-3xl mx-auto">

      {/* Page header */}
      <div className="mb-8">
        <div className="flex items-center gap-2 mb-1">
          <Telescope size={18} className="text-white/35" />
          <h1 className="text-xl font-semibold">Venture Flow</h1>
        </div>
        <p className="text-[13px] text-white/30 leading-relaxed">
          Describe the problem, friction, workflow breakdown, unmet need, or opportunity you want
          Flow AI to explore. It will return a full venture analysis and app concept.
        </p>
      </div>

      {/* Input form */}
      <form
        onSubmit={handleRun}
        className="glass-panel p-5 mb-8 space-y-4"
        style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}
      >
        <h2 className="text-[14px] font-semibold text-white/80">Enter your problem statement</h2>

        <div>
          <label className="block text-[10px] font-semibold text-white/30 uppercase tracking-wider mb-1.5">
            Problem Title
          </label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Flight search is too fragmented for budget travellers"
            className="glass-input w-full text-sm"
            disabled={running}
          />
        </div>

        <div>
          <label className="block text-[10px] font-semibold text-white/30 uppercase tracking-wider mb-1.5">
            Problem Statement
          </label>
          <textarea
            value={problem}
            onChange={(e) => setProblem(e.target.value)}
            placeholder="Describe the problem in detail — who faces it, how often, what they currently do, what's broken or missing, and the real cost of the gap…"
            rows={5}
            className="glass-input w-full text-sm resize-none"
            disabled={running}
          />
        </div>

        {running && progressMsg && (
          <p className="text-[12px] text-indigo-400/80 flex items-center gap-2">
            <RefreshCw size={11} className="animate-spin flex-shrink-0" />
            {progressMsg}
          </p>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={!title.trim() || !problem.trim() || running}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[13px] font-semibold disabled:opacity-40 transition-opacity"
            style={{
              background: 'rgba(13,148,136,0.18)',
              border:     '1px solid rgba(45,212,191,0.3)',
              color:      '#2dd4bf',
            }}
          >
            {running
              ? <><RefreshCw size={12} className="animate-spin" /> Running…</>
              : <><Plus size={12} /> Run Venture Flow</>
            }
          </button>

          {running ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="px-3 py-2 rounded-lg text-[13px] text-white/35 hover:text-white/65 transition-colors"
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={!title.trim() || running}
              className="px-3 py-2 rounded-lg text-[13px] text-white/35 hover:text-white/65 transition-colors disabled:opacity-40"
            >
              Save draft
            </button>
          )}
        </div>
      </form>

      {/* Cards */}
      {items.length === 0 ? (
        <div className="py-16 text-center">
          <Telescope size={32} className="mx-auto mb-3 text-white/10" />
          <p className="text-[13px] text-white/25">No venture analyses yet.</p>
          <p className="text-[12px] text-white/15 mt-1">
            Enter a problem above and click "Run Venture Flow" to get started.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((item) => (
            <VentureCard
              key={item.id}
              item={item}
              onOpen={(it) => navigate(`/venture-flow/${it.id}`)}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}
    </div>
  )
}

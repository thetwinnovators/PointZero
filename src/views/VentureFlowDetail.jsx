// src/views/VentureFlowDetail.jsx
import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Download, RefreshCw, Clock, Telescope } from 'lucide-react'
import { loadItems, saveItem } from '../venture-flow/ventureFlowStorage.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'
import MarkdownView from '../components/content/MarkdownView.jsx'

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

export default function VentureFlowDetail() {
  const { id }       = useParams()
  const navigate     = useNavigate()
  const [item, setItem]           = useState(null)
  const [running, setRunning]     = useState(false)
  const [progressMsg, setProgressMsg] = useState('')
  const abortRef = useRef(null)

  // Abort any in-flight run when the component unmounts (e.g. user navigates away)
  useEffect(() => {
    return () => { abortRef.current?.abort() }
  }, [])

  useEffect(() => {
    const found = loadItems().find((x) => x.id === id)
    if (!found) { navigate('/venture-flow', { replace: true }); return }
    setItem(found)
  }, [id, navigate])

  function reload() {
    const found = loadItems().find((x) => x.id === id)
    if (found) setItem({ ...found })
  }

  async function handleRerun() {
    if (running || !item) return
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setRunning(true)

    const reset = {
      ...item,
      status:        'draft',
      markdownOutput: null,
      shortSummary:  null,
      conceptTitle:  null,
      assumptions:   [],
      error:         null,
      runLogs:       [],
    }
    saveItem(reset)
    setItem(reset)

    try {
      await runVentureFlow(
        reset,
        (msg) => { setProgressMsg(msg); reload() },
        ctrl.signal,
      )
    } catch { /* error persisted by runner */ }
    finally {
      setRunning(false)
      setProgressMsg('')
      abortRef.current = null
      reload()
    }
  }

  function handleExport() {
    if (!item?.markdownOutput) return
    const blob = new Blob([item.markdownOutput], { type: 'text/markdown' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    a.download = `${item.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-venture-flow.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!item) return null

  const badge = STATUS_BADGE[item.status] ?? STATUS_BADGE.draft

  return (
    <div className="px-6 py-6 max-w-3xl mx-auto">

      {/* Back + header */}
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => navigate('/venture-flow')}
          className="p-1.5 rounded-lg hover:bg-white/[0.06] transition-colors flex-shrink-0"
          style={{ color: 'rgba(255,255,255,0.4)' }}
          title="Back"
        >
          <ArrowLeft size={16} />
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-[16px] font-semibold truncate">{item.title}</h1>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
              style={{ background: badge.bg, color: badge.color, border: `1px solid ${badge.border}` }}>
              {badge.label}
            </span>
          </div>
          <div className="flex items-center gap-1 text-[10px] text-white/20 mt-0.5">
            <Clock size={9} /> {timeAgo(item.createdAt)}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {item.markdownOutput && (
            <button
              onClick={handleExport}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors hover:bg-white/[0.06]"
              style={{ color: 'rgba(255,255,255,0.45)', border: '1px solid rgba(255,255,255,0.08)' }}
            >
              <Download size={12} /> Export
            </button>
          )}
          <button
            onClick={handleRerun}
            disabled={running}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-40 transition-opacity"
            style={{
              background: 'rgba(13,148,136,0.15)',
              border:     '1px solid rgba(45,212,191,0.25)',
              color:      '#2dd4bf',
            }}
          >
            <RefreshCw size={12} className={running ? 'animate-spin' : ''} />
            {running ? 'Running…' : 'Rerun'}
          </button>
        </div>
      </div>

      {/* Problem statement */}
      <div className="glass-panel p-5 mb-5" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}>
        <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-2">
          Problem Statement
        </div>
        <p className="text-[13px] text-white/60 leading-relaxed whitespace-pre-wrap">
          {item.problemStatement}
        </p>
      </div>

      {/* Assumptions (shown when complete) */}
      {item.assumptions?.length > 0 && (
        <div className="glass-panel p-5 mb-5" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-2">
            Assumptions Flow AI Made
          </div>
          <ul className="space-y-1">
            {item.assumptions.map((a, i) => (
              <li key={i} className="text-[12px] text-white/50 flex gap-2">
                <span className="text-white/20 flex-shrink-0">·</span>{a}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Running state */}
      {item.status === 'running' && (
        <div className="glass-panel p-5 mb-5 flex items-center gap-3"
          style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}>
          <RefreshCw size={14} className="animate-spin text-indigo-400 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[13px] text-white/65">Flow AI is analysing your problem…</div>
            {progressMsg && (
              <div className="text-[11px] text-indigo-400/70 mt-0.5">{progressMsg}</div>
            )}
          </div>
          <button
            onClick={() => abortRef.current?.abort()}
            className="text-[12px] text-white/25 hover:text-white/55 transition-colors flex-shrink-0"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Failed state */}
      {item.status === 'failed' && (
        <div className="glass-panel p-5 mb-5"
          style={{ borderColor: 'rgba(239,68,68,0.2)', boxShadow: 'inset 0 1px 0 rgba(239,68,68,0.08)' }}>
          <div className="text-[12px] text-red-400/80">
            {item.error ?? 'Analysis failed. Click Rerun to try again.'}
          </div>
        </div>
      )}

      {/* Markdown output */}
      {item.markdownOutput && (
        <div className="glass-panel p-6" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}>
          <MarkdownView markdown={item.markdownOutput} />
        </div>
      )}

      {/* Draft with no output */}
      {item.status === 'draft' && !item.markdownOutput && (
        <div className="py-14 text-center">
          <Telescope size={28} className="mx-auto mb-3 text-white/10" />
          <p className="text-[13px] text-white/25">This is a saved draft.</p>
          <p className="text-[12px] text-white/15 mt-1">Click Rerun to generate the full venture analysis.</p>
        </div>
      )}
    </div>
  )
}

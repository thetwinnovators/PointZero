// src/views/VentureFlowDetail.jsx
import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Download, RefreshCw, Clock, Telescope, Clipboard, Check, Sparkles, Pencil, FileText } from 'lucide-react'
import { loadItems, saveItem } from '../venture-flow/ventureFlowStorage.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'
import ChatMessage from '../components/chat/ChatMessage.jsx'
import { useStore } from '../store/useStore.js'
import { PROCESSING_VERSION } from '../lib/document/normalizeMarkdown.js'

// ── Score helpers ──────────────────────────────────────────────────────────────

function scoreColor(n) {
  if (n >= 75) return 'var(--color-success)'   // teal   — strong
  if (n >= 60) return '#a78bfa'   // violet — promising
  if (n >= 45) return 'var(--color-warning)'   // amber  — needs work
  return 'var(--color-danger)'                // red    — early stage
}

const WEDGE_LABELS = {
  TRUCKING:         '🚛 Trucking',
  LAW:              '⚖️ Law',
  REAL_ESTATE:      '🏠 Real Estate',
  PERSONAL_FINANCE: '💰 Personal Finance',
  CONSUMER_FINANCE: '💰 Consumer Finance',
  FINTECH:          '💳 Fintech',
  HEALTHCARE:       '🏥 Healthcare',
  EDUCATION:        '📚 Education',
  ECOMMERCE:        '🛒 E-Commerce',
  HOSPITALITY:      '🏨 Hospitality',
}

function wedgeLabel(wedge) {
  if (!wedge) return null
  if (WEDGE_LABELS[wedge]) return WEDGE_LABELS[wedge]
  return wedge.split('_').map((w) => w.charAt(0) + w.slice(1).toLowerCase()).join(' ')
}

function scoreLabel(n) {
  if (n >= 75) return 'Strong concept'
  if (n >= 60) return 'Promising — needs sharpening'
  if (n >= 45) return 'Early stage — key gaps remain'
  return 'Needs significant rethinking'
}

function ScoreRing({ score }) {
  const r    = 28
  const circ = 2 * Math.PI * r
  const fill = circ * (score / 100)
  const col  = scoreColor(score)

  return (
    <svg width="72" height="72" viewBox="0 0 72 72" style={{ flexShrink: 0 }}>
      {/* track */}
      <circle cx="36" cy="36" r={r} fill="none" stroke="var(--color-bg-glass-strong)" strokeWidth="5" />
      {/* fill */}
      <circle
        cx="36" cy="36" r={r}
        fill="none"
        stroke={col}
        strokeWidth="5"
        strokeDasharray={`${fill} ${circ - fill}`}
        strokeLinecap="round"
        transform="rotate(-90 36 36)"
        style={{ opacity: 0.9, transition: 'stroke-dasharray 0.6s ease' }}
      />
      {/* number */}
      <text x="36" y="41" textAnchor="middle" fill={col}
        fontSize="17" fontWeight="700" fontFamily="var(--font-sans)">
        {score}
      </text>
    </svg>
  )
}

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

const STATUS_BADGE = {
  draft:    { label: 'Draft',    bg: 'rgba(148,163,184,0.12)', color: '#94a3b8', border: 'rgba(148,163,184,0.2)'  },
  running:  { label: 'Running',  bg: 'rgba(99,102,241,0.12)',  color: 'var(--color-info)', border: 'rgba(99,102,241,0.25)' },
  complete: { label: 'Complete', bg: 'rgba(13,148,136,0.12)',  color: 'var(--color-success)', border: 'rgba(45,212,191,0.2)'  },
  failed:   { label: 'Failed',   bg: 'rgba(239,68,68,0.12)',   color: 'var(--color-danger)', border: 'rgba(239,68,68,0.2)'   },
}

export default function VentureFlowDetail() {
  const { id }       = useParams()
  const navigate     = useNavigate()
  const { createConversation } = useStore()
  const addDocument  = useStore((s) => s.addDocument)
  const [item, setItem]             = useState(null)
  const [running, setRunning]       = useState(false)
  const [progressMsg, setProgressMsg] = useState('')
  const [copied, setCopied]         = useState(false)
  const [saved,  setSaved]          = useState(false)
  const [editingProblem, setEditingProblem] = useState(false)
  const [editedProblem,  setEditedProblem]  = useState('')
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

  // baseItem allows callers to pass an updated item directly (e.g. after an
  // in-place problem-statement edit) without depending on React state having
  // flushed before the async call begins.
  async function handleRerun(baseItem) {
    const base = baseItem ?? item
    if (running || !base) return
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setRunning(true)

    const reset = {
      ...base,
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

  function startEditProblem() {
    setEditedProblem(item.problemStatement ?? '')
    setEditingProblem(true)
  }

  function cancelEditProblem() {
    setEditingProblem(false)
    setEditedProblem('')
  }

  // andRerun = true: persist edited text then immediately re-run the analysis.
  async function saveProblem(andRerun = false) {
    const trimmed = editedProblem.trim()
    if (!trimmed || !item) return
    const updated = { ...item, problemStatement: trimmed }
    saveItem(updated)
    setItem(updated)
    setEditingProblem(false)
    if (andRerun) await handleRerun(updated)
  }

  async function handleCopy() {
    if (!item?.markdownOutput) return
    try {
      await navigator.clipboard.writeText(item.markdownOutput)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard unavailable */ }
  }

  async function handleSaveToDocuments() {
    if (!item?.markdownOutput) return
    addDocument({
      title:             (item.conceptTitle || item.title).slice(0, 80),
      plainText:         item.markdownOutput,
      sourceType:        'venture-flow',
      normalizedMarkdown: item.markdownOutput,
      processingStatus:  'processed',
      processingVersion: PROCESSING_VERSION,
    })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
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

  function handleEnhance() {
    if (!item?.markdownOutput) return
    const conceptName = item.conceptTitle || item.title
    const prompt = [
      `I just completed a VentureFlow analysis on a concept called "${conceptName}". Give me your critical perspective in exactly these three sections — no exceptions:\n\n## What this analysis got right\n2–3 sentences on the strongest points.\n\n## What it missed or underestimated\nAt least 3 bullet points covering blind spots, unexamined risks, or assumptions that need more scrutiny.\n\n## The one thing to validate first\nOne specific, actionable validation step — not generic advice.`,
      `---\n\nHere is the full analysis:\n\n${item.markdownOutput}`,
    ].join('\n\n')
    const conv = createConversation()
    navigate(`/chat/${conv.id}`, { state: { autoSend: prompt } })
  }

  if (!item) return null

  const badge = STATUS_BADGE[item.status] ?? STATUS_BADGE.draft

  return (
    <div className="px-6 py-6 max-w-3xl mx-auto">

      {/* Back + header */}
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => navigate('/venture-flow', { state: { tab: 'ideas' } })}
          className="p-1.5 rounded-lg hover:bg-white/[0.06] transition-colors flex-shrink-0"
          style={{ color: 'rgba(255,255,255,0.4)' }}
          title="Back"
        >
          <ArrowLeft size={16} />
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <h1 className="text-[16px] font-semibold truncate">{item.title}</h1>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
              style={{ background: badge.bg, color: badge.color, border: `1px solid ${badge.border}` }}>
              {badge.label}
            </span>
            {item.wedge && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded flex-shrink-0"
                style={{ background: 'rgba(99,102,241,0.1)', color: 'var(--color-info)', border: '1px solid rgba(99,102,241,0.2)' }}>
                {wedgeLabel(item.wedge)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 text-[10px] text-white/20 mt-0.5">
            <Clock size={9} /> {timeAgo(item.createdAt)}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {item.markdownOutput && (
            <>
              <button
                onClick={handleCopy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors hover:bg-white/[0.06]"
                style={{ color: copied ? 'var(--color-success)' : 'rgba(255,255,255,0.45)', border: `1px solid ${copied ? 'rgba(45,212,191,0.3)' : 'var(--color-border-subtle)'}` }}
                title="Copy to clipboard"
              >
                {copied ? <Check size={12} /> : <Clipboard size={12} />}
                {copied ? 'Copied!' : 'Copy'}
              </button>
              <button
                onClick={handleExport}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors hover:bg-white/[0.06]"
                style={{ color: 'rgba(255,255,255,0.45)', border: '1px solid var(--color-border-subtle)' }}
              >
                <Download size={12} /> Export
              </button>
              <button
                onClick={handleSaveToDocuments}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors hover:bg-white/[0.06]"
                style={{ color: saved ? 'var(--color-success)' : 'rgba(255,255,255,0.45)', border: `1px solid ${saved ? 'rgba(45,212,191,0.3)' : 'var(--color-border-subtle)'}` }}
                title="Save a copy to My Documents"
              >
                {saved ? <Check size={12} /> : <FileText size={12} />}
                {saved ? 'Saved!' : 'Save to Docs'}
              </button>
              <button
                onClick={handleEnhance}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors hover:bg-white/[0.06]"
                style={{
                  background: 'rgba(99,102,241,0.12)',
                  border:     '1px solid rgba(99,102,241,0.25)',
                  color:      'var(--color-info)',
                }}
                title="Send to Ask Flow.AI for critical review"
              >
                <Sparkles size={12} /> Enhance
              </button>
            </>
          )}
          <button
            onClick={handleRerun}
            disabled={running}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-40 transition-opacity"
            style={{
              background: 'rgba(13,148,136,0.15)',
              border:     '1px solid rgba(45,212,191,0.25)',
              color:      'var(--color-success)',
            }}
          >
            <RefreshCw size={12} className={running ? 'animate-spin' : ''} />
            {running ? 'Running…' : 'Rerun'}
          </button>
        </div>
      </div>

      {/* Problem statement */}
      <div className="glass-panel p-5 mb-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
        <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-2 flex items-center justify-between">
          <span>Problem Statement</span>
          {!editingProblem && !running && (
            <button
              onClick={startEditProblem}
              aria-label="Edit problem statement"
              className="p-1 rounded hover:bg-white/[0.06] transition-colors"
              style={{ color: 'rgba(255,255,255,0.25)' }}
              title="Edit problem statement"
            >
              <Pencil size={11} />
            </button>
          )}
        </div>
        {editingProblem ? (
          <>
            <textarea
              value={editedProblem}
              onChange={(e) => setEditedProblem(e.target.value)}
              className="w-full text-[13px] text-white/80 leading-relaxed bg-white/[0.03] border border-white/[0.08] rounded-lg px-3 py-2 resize-y outline-none focus:border-white/20 focus:ring-1 focus:ring-white/20 mb-3"
              rows={5}
              autoFocus
            />
            <div className="flex items-center gap-2">
              <button
                onClick={() => saveProblem(false)}
                disabled={!editedProblem.trim()}
                className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-teal-500/15 border border-teal-500/30 text-teal-300 hover:bg-teal-500/25 disabled:opacity-40 transition-colors"
              >
                Save
              </button>
              <button
                onClick={() => saveProblem(true)}
                disabled={!editedProblem.trim() || running}
                className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 hover:bg-indigo-500/25 disabled:opacity-40 transition-colors"
              >
                Save &amp; Re-run
              </button>
              <button
                onClick={cancelEditProblem}
                className="px-3 py-1.5 rounded-lg text-[12px] font-medium text-white/30 hover:text-white/60 transition-colors"
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          <p className="text-[13px] text-white/60 leading-relaxed whitespace-pre-wrap">{item.problemStatement}</p>
        )}
      </div>

      {/* Idea Score */}
      {item.ideaScore != null && (
        <div className="glass-panel p-5 mb-5 flex items-center gap-5"
          style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
          <ScoreRing score={item.ideaScore} />
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-1">
              Idea Score
            </div>
            <div className="text-[22px] font-bold leading-none mb-1" style={{ color: scoreColor(item.ideaScore) }}>
              {item.ideaScore}<span className="text-[13px] font-normal text-white/25 ml-1">/ 100</span>
            </div>
            <div className="text-[12px]" style={{ color: scoreColor(item.ideaScore), opacity: 0.75 }}>
              {scoreLabel(item.ideaScore)}
            </div>
          </div>
        </div>
      )}

      {/* Assumptions (shown when complete) */}
      {item.assumptions?.length > 0 && (
        <div className="glass-panel p-5 mb-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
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
          style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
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

      {/* Markdown output — light-mode reading panel, same style as Ask Flow.AI chat */}
      {item.markdownOutput && (
        <div className="rounded-xl p-6 bg-white"
          style={{ boxShadow: '0 1px 3px rgba(0,0,0,0.08), inset 0 1px 0 rgba(255,255,255,0.9)' }}>
          <ChatMessage content={item.markdownOutput} />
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

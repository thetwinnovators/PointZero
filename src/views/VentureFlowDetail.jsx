// src/views/VentureFlowDetail.jsx
import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, RefreshCw, Clock, Telescope, Clipboard, Check, Sparkles, Pencil,
  FileText, Download, LayoutDashboard, MapPin, Lightbulb, SlidersHorizontal, Gauge,
} from 'lucide-react'
import { loadItems, saveItem } from '../venture-flow/ventureFlowStorage.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'
import { openEnhanceChat } from '../venture-flow/sprintChatBridge.js'
import { showToast } from '../notifications/toastStore.js'
import ChatMessage from '../components/chat/ChatMessage.jsx'
import TabBar from '../components/ui/TabBar.jsx'
import Scorecard from './components/Scorecard.jsx'
import ScoreAudit from './components/ScoreAudit.jsx'
import PainSolutionMap from './components/PainSolutionMap.jsx'
import FeasibilityTable from './components/FeasibilityTable.jsx'

// ── Score helpers ──────────────────────────────────────────────────────────────

function scoreColor(n) {
  if (n >= 75) return 'var(--color-success)'   // teal   — strong
  if (n >= 60) return '#a78bfa'                // violet — promising
  if (n >= 45) return 'var(--color-warning)'   // amber  — needs work
  return 'var(--color-danger)'                 // red    — early stage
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

// Inline ScoreRing — Scorecard.jsx keeps its own copy; both are tiny so we
// duplicate rather than share an export.
function ScoreRing({ score, size = 72 }) {
  const r    = size * 0.39
  const circ = 2 * Math.PI * r
  const fill = circ * (score / 100)
  const col  = scoreColor(score)
  const cx   = size / 2
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }}>
      <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--color-bg-glass-strong)" strokeWidth="5" />
      <circle
        cx={cx} cy={cx} r={r}
        fill="none"
        stroke={col}
        strokeWidth="5"
        strokeDasharray={`${fill} ${circ - fill}`}
        strokeLinecap="round"
        transform={`rotate(-90 ${cx} ${cx})`}
        style={{ opacity: 0.9, transition: 'stroke-dasharray 0.6s ease' }}
      />
      <text x={cx} y={cx + 5} textAnchor="middle" fill={col}
        fontSize={size * 0.24} fontWeight="700" fontFamily="var(--font-sans)">
        {score}
      </text>
    </svg>
  )
}

function timeAgo(iso) {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

const STATUS_BADGE = {
  draft:    { label: 'Draft',    bg: 'rgba(148,163,184,0.12)', color: '#94a3b8',             border: 'rgba(148,163,184,0.2)'  },
  partial:  { label: 'Legacy',   bg: 'rgba(148,163,184,0.12)', color: '#94a3b8',             border: 'rgba(148,163,184,0.2)'  },
  running:  { label: 'Running',  bg: 'rgba(99,102,241,0.12)',  color: 'var(--color-info)',    border: 'rgba(99,102,241,0.25)' },
  complete: { label: 'Complete', bg: 'rgba(13,148,136,0.12)',  color: 'var(--color-success)', border: 'rgba(45,212,191,0.2)'  },
  failed:   { label: 'Failed',   bg: 'rgba(239,68,68,0.12)',   color: 'var(--color-danger)',  border: 'rgba(239,68,68,0.2)'   },
}

const TABS = [
  { id: 'overview',    label: 'Overview',    Icon: LayoutDashboard   },
  { id: 'pain',        label: 'Pain Map',    Icon: MapPin            },
  { id: 'solutions',   label: 'Solutions',   Icon: Lightbulb         },
  { id: 'feasibility', label: 'Feasibility', Icon: SlidersHorizontal },
  { id: 'scorecard',   label: 'Scorecard',   Icon: Gauge             },
  { id: 'report',      label: 'Report',      Icon: FileText          },
]

// Map a tab to the stage key whose failure card belongs in that slot.
const TAB_STAGE = {
  pain:        { key: 'stage2', n: 2, expected: 'A map of customer pain points (sticky notes).' },
  solutions:   { key: 'stage3', n: 3, expected: 'Solution concepts addressing the pain points.' },
  feasibility: { key: 'stage4', n: 4, expected: 'A weighted feasibility matrix.' },
  scorecard:   { key: 'stage5', n: 5, expected: 'A composite idea scorecard with pillar breakdown.' },
  report:      { key: 'stage6', n: 6, expected: 'A concept summary, 30-day plan, and assumptions.' },
}

// ── Per-stage failure card (§11) ────────────────────────────────────────────────

function StageFailureCard({ n, errorStatus, rawPreview, expected }) {
  return (
    <div className="rounded-xl p-5" style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.25)' }}>
      <div className="text-[11px] font-semibold text-amber-400/80 mb-2">Stage {n} incomplete</div>
      {expected && <div className="text-[12px] text-white/55 mb-1">Expected: {expected}</div>}
      <div className="text-[12px] text-white/50 mb-3">Parse status: {errorStatus}</div>
      {rawPreview && (
        <pre className="text-[10px] text-white/30 font-mono bg-white/[0.03] rounded p-2 overflow-x-auto">{rawPreview}</pre>
      )}
    </div>
  )
}

// ── Markdown summary builder (for the Report tab copy button) ────────────────────

function buildMarkdownSummary(item) {
  const lines = []
  const title = item.conceptTitle || item.title
  lines.push(`# ${title}`)
  if (item.compositeScore != null) lines.push(`\n**Composite Score:** ${item.compositeScore} / 100 — ${scoreLabel(item.compositeScore)}`)
  if (item.wedge) lines.push(`**Wedge:** ${wedgeLabel(item.wedge)}`)
  lines.push(`\n## Problem\n${item.problemStatement || ''}`)

  if (item.shortSummary) lines.push(`\n## Summary\n${item.shortSummary}`)

  // Stage 2 — pain points
  if (Array.isArray(item.stage2) && item.stage2.length) {
    lines.push('\n## Pain Points')
    for (const p of item.stage2) {
      const sev = p.severity ? ` _(${p.severity})_` : ''
      lines.push(`- **${p.title}**${sev}${p.description ? ` — ${p.description}` : ''}`)
    }
  }

  // Stage 3 — solutions
  if (Array.isArray(item.stage3) && item.stage3.length) {
    lines.push('\n## Solution Concepts')
    for (const s of item.stage3) {
      lines.push(`- **${s.title}**${s.pitch ? ` — ${s.pitch}` : ''}`)
      if (s.v1Scope) lines.push(`  - v1 scope: ${s.v1Scope}`)
    }
  }

  // Stage 4 — feasibility
  if (Array.isArray(item.stage4) && item.stage4.length) {
    lines.push('\n## Feasibility')
    for (const f of item.stage4) {
      const eff = f.userScore ?? f.modelScore
      lines.push(`- ${f.name}: ${eff}/10 (weight ${f.weightPct}%)`)
    }
  }

  // Stage 5 — scorecard pillars
  const s5 = item.stage5
  if (s5?.pillars) {
    lines.push('\n## Scorecard Pillars')
    for (const [name, val] of Object.entries(s5.pillars)) {
      lines.push(`- ${name}: ${val?.score ?? '—'}/100`)
    }
    if (Array.isArray(s5.drivers) && s5.drivers.length) {
      lines.push('\n### What\'s driving the score')
      for (const d of s5.drivers) lines.push(`- ${d}`)
    }
    if (Array.isArray(s5.detractors) && s5.detractors.length) {
      lines.push('\n### What\'s pulling it down')
      for (const d of s5.detractors) lines.push(`- ${d}`)
    }
  }

  // Stage 6 — next 30 days + assumptions
  const s6 = item.stage6
  if (Array.isArray(s6?.next30Days) && s6.next30Days.length) {
    lines.push('\n## Recommended Next 30 Days')
    s6.next30Days.forEach((step, i) => lines.push(`${i + 1}. ${step}`))
  }
  const assumptions = Array.isArray(s6?.assumptions) ? s6.assumptions : (item.assumptions || [])
  if (assumptions.length) {
    lines.push('\n## Assumptions')
    for (const a of assumptions) lines.push(`- ${a}`)
  }

  return lines.join('\n')
}

// ── Main component ────────────────────────────────────────────────────────────

export default function VentureFlowDetail() {
  const { id }   = useParams()
  const navigate = useNavigate()

  const [item, setItem]               = useState(null)
  const [tab, setTab]                 = useState('overview')
  const [running, setRunning]         = useState(false)
  const [progressMsg, setProgressMsg] = useState('')
  const [copied, setCopied]           = useState(false)
  const [editingProblem, setEditingProblem] = useState(false)
  const [editedProblem,  setEditedProblem]  = useState('')
  const [exporting, setExporting]     = useState(false)
  const [pdfUrl, setPdfUrl]           = useState(null)
  const abortRef = useRef(null)

  // Abort any in-flight run when the component unmounts (e.g. navigate away)
  useEffect(() => {
    return () => { abortRef.current?.abort() }
  }, [])

  useEffect(() => {
    let cancelled = false
    loadItems()
      .then((items) => {
        if (cancelled) return
        const found = items.find((x) => x.id === id)
        if (!found) { navigate('/venture-flow', { replace: true }); return }
        setItem(found)
      })
      .catch(() => { if (!cancelled) navigate('/venture-flow', { replace: true }) })
    return () => { cancelled = true }
  }, [id, navigate])

  function reload() {
    loadItems()
      .then((items) => {
        const found = items.find((x) => x.id === id)
        if (found) setItem({ ...found })
      })
      .catch(() => {})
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
    setTab('overview')

    const reset = {
      ...base,
      status:        'draft',
      shortSummary:  null,
      conceptTitle:  null,
      compositeScore: null,
      assumptions:   [],
      stage1:        undefined,
      stage2:        undefined,
      stage3:        undefined,
      stage4:        undefined,
      stage5:        undefined,
      stage6:        undefined,
      stageErrors:   undefined,
      stageRaw:      undefined,
      error:         null,
      runLogs:       [],
    }
    await saveItem(reset)
    setItem(reset)

    try {
      await runVentureFlow(reset, (msg) => { setProgressMsg(msg); reload() }, ctrl.signal)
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

  // FeasibilityTable onChange — persist the edited stage4 factors.
  async function handleFactorsChange(updatedFactors) {
    if (!item) return
    const updated = { ...item, stage4: updatedFactors, updatedAt: new Date().toISOString() }
    setItem(updated)
    saveItem(updated)
  }

  async function handleCopySummary() {
    if (!item) return
    try {
      await navigator.clipboard.writeText(buildMarkdownSummary(item))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard unavailable */ }
  }

  async function handleExportPDF() {
    if (!item || exporting) return
    setExporting(true)
    setPdfUrl(null)
    try {
      const res = await fetch('/api/daemon-proxy/vf/export-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vfItemId:   item.id,
          reportType: 'sprint',
          baseUrl:    window.location.origin,
        }),
      })
      if (!res.ok) {
        // Endpoint not implemented yet (404) or daemon error (502).
        if (res.status === 404 || res.status === 502) {
          showToast({ severity: 'info', title: 'PDF export not yet available', body: 'The export service is still being wired up. Use Copy markdown summary for now.' })
        } else {
          showToast({ severity: 'error', title: 'Export failed', body: `The PDF export returned HTTP ${res.status}.` })
        }
        return
      }
      const data = await res.json()
      if (data?.pdfUrl) {
        setPdfUrl(data.pdfUrl)
        showToast({ severity: 'success', title: 'PDF ready', body: 'Your sprint report PDF is ready to download.' })
      } else {
        showToast({ severity: 'error', title: 'Export failed', body: 'No PDF URL returned from the export service.' })
      }
    } catch {
      showToast({ severity: 'info', title: 'PDF export not yet available', body: 'Could not reach the export service. Use Copy markdown summary for now.' })
    } finally {
      setExporting(false)
    }
  }

  if (!item) return null

  const badge       = STATUS_BADGE[item.status] ?? STATUS_BADGE.draft
  const stageErrors = item.stageErrors ?? {}
  const stageRaw    = item.stageRaw ?? {}
  const s6          = item.stage6
  const s6Assumptions = Array.isArray(s6?.assumptions) && s6.assumptions.length
    ? s6.assumptions
    : (item.assumptions || [])

  // Helper: should this tab slot show a failure card instead of its content?
  function stageFailedFor(tabId) {
    const meta = TAB_STAGE[tabId]
    if (!meta) return null
    const status = stageErrors[meta.key]
    if (status == null) return null  // null = success, undefined = not run (legacy)
    return meta
  }

  return (
    <div className="px-6 py-6 max-w-3xl mx-auto pb-24">

      {/* ── Hero ── */}
      <div className="flex items-start gap-3 mb-5">
        <button
          onClick={() => navigate('/venture-flow', { state: { tab: 'ideas' } })}
          className="p-1.5 rounded-lg hover:bg-white/[0.06] transition-colors flex-shrink-0 mt-0.5"
          style={{ color: 'rgba(255,255,255,0.4)' }}
          title="Back"
        >
          <ArrowLeft size={16} />
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <h1 className="text-[17px] font-semibold truncate">{item.conceptTitle || item.title}</h1>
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
          {item.conceptTitle && item.conceptTitle !== item.title && (
            <div className="text-[12px] text-white/35 mt-0.5 truncate">{item.title}</div>
          )}
          <div className="flex items-center gap-1 text-[10px] text-white/20 mt-1">
            <Clock size={9} /> Run {timeAgo(item.updatedAt || item.createdAt)}
          </div>
          {item.shortSummary && (
            <p className="text-[12px] text-white/45 leading-relaxed mt-2 line-clamp-2">{item.shortSummary}</p>
          )}
        </div>

        {item.compositeScore != null && (
          <div className="flex flex-col items-center flex-shrink-0">
            <ScoreRing score={item.compositeScore} size={64} />
          </div>
        )}

        <button
          onClick={() => handleRerun()}
          disabled={running}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-40 transition-opacity flex-shrink-0 mt-0.5"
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

      {/* ── Tab strip ── */}
      <TabBar tabs={TABS} value={tab} onChange={setTab} className="mb-6" />

      {/* ── Tab content ── */}

      {/* Overview */}
      {tab === 'overview' && (
        <div className="space-y-5">
          {/* Legacy banner */}
          {item.legacy && (
            <div className="rounded-xl p-4" style={{ background: 'rgba(99,102,241,0.07)', border: '1px solid rgba(99,102,241,0.2)' }}>
              <div className="text-[12px] text-indigo-300/80 mb-1 font-medium">Legacy sprint — re-run for full report</div>
              <div className="text-[11px] text-white/40">This sprint was run before the Innovation Sprint update. Click Rerun to regenerate all 6 stages.</div>
              {item.legacy?.markdownOutput && (
                <div className="mt-3 rounded-xl p-4 bg-white">
                  <ChatMessage content={item.legacy.markdownOutput} />
                </div>
              )}
            </div>
          )}

          {/* Stage 1 parse failure — surfaced in Overview since Stage 1 has no tab of its own */}
          {stageErrors.stage1 != null && (
            <StageFailureCard
              n={1}
              errorStatus={stageErrors.stage1}
              rawPreview={stageRaw.stage1}
              expected="A deconstructed problem statement with root causes and target persona."
            />
          )}

          {/* Problem statement (editable) */}
          <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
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

          {/* Composite score detail */}
          {item.compositeScore != null && (
            <div className="glass-panel p-5 flex items-center gap-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <ScoreRing score={item.compositeScore} size={72} />
              <div className="flex-1 min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-1">Composite Score</div>
                <div className="text-[22px] font-bold leading-none mb-1" style={{ color: scoreColor(item.compositeScore) }}>
                  {item.compositeScore}<span className="text-[13px] font-normal text-white/25 ml-1">/ 100</span>
                </div>
                <div className="text-[12px]" style={{ color: scoreColor(item.compositeScore), opacity: 0.75 }}>
                  {scoreLabel(item.compositeScore)}
                </div>
              </div>
            </div>
          )}

          {/* Running state */}
          {item.status === 'running' && (
            <div className="glass-panel p-5 flex items-center gap-3" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <RefreshCw size={14} className="animate-spin text-indigo-400 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-[13px] text-white/65">Flow AI is running the Innovation Sprint…</div>
                {progressMsg && <div className="text-[11px] text-indigo-400/70 mt-0.5">{progressMsg}</div>}
                {!progressMsg && item.runLogs?.length > 0 && (
                  <div className="text-[11px] text-indigo-400/70 mt-0.5">{item.runLogs[item.runLogs.length - 1]}</div>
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
            <div className="glass-panel p-5" style={{ borderColor: 'rgba(239,68,68,0.2)', boxShadow: 'inset 0 1px 0 rgba(239,68,68,0.08)' }}>
              <div className="text-[12px] text-red-400/80">{item.error ?? 'Analysis failed. Click Rerun to try again.'}</div>
            </div>
          )}

          {/* Draft with no output */}
          {item.status === 'draft' && (
            <div className="py-14 text-center">
              <Telescope size={28} className="mx-auto mb-3 text-white/10" />
              <p className="text-[13px] text-white/25">This is a saved draft.</p>
              <p className="text-[12px] text-white/15 mt-1">Click Rerun to generate the full Innovation Sprint.</p>
            </div>
          )}
        </div>
      )}

      {/* Pain Map — pain points only */}
      {tab === 'pain' && (
        stageFailedFor('pain')
          ? <StageFailureCard n={2} errorStatus={stageErrors.stage2} rawPreview={stageRaw.stage2} expected={TAB_STAGE.pain.expected} />
          : <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <PainSolutionMap stage2={item.stage2} stage3={null} />
            </div>
      )}

      {/* Solutions — full pain + solution map */}
      {tab === 'solutions' && (
        stageFailedFor('solutions')
          ? <StageFailureCard n={3} errorStatus={stageErrors.stage3} rawPreview={stageRaw.stage3} expected={TAB_STAGE.solutions.expected} />
          : <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <PainSolutionMap stage2={item.stage2} stage3={item.stage3} />
            </div>
      )}

      {/* Feasibility */}
      {tab === 'feasibility' && (
        stageFailedFor('feasibility')
          ? <StageFailureCard n={4} errorStatus={stageErrors.stage4} rawPreview={stageRaw.stage4} expected={TAB_STAGE.feasibility.expected} />
          : <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <FeasibilityTable factors={item.stage4} onChange={handleFactorsChange} />
            </div>
      )}

      {/* Scorecard */}
      {tab === 'scorecard' && (
        stageFailedFor('scorecard')
          ? <StageFailureCard n={5} errorStatus={stageErrors.stage5} rawPreview={stageRaw.stage5} expected={TAB_STAGE.scorecard.expected} />
          : (item.stage5
              ? (
                <div className="space-y-6">
                  <Scorecard scorecard={item.stage5} />
                  <ScoreAudit scoreAudit={item.stage5?.scoreAudit} />
                </div>
              )
              : <div className="text-[13px] text-white/40 text-center py-10">No scorecard yet. Click Rerun to generate one.</div>
            )
      )}

      {/* Report */}
      {tab === 'report' && (
        stageFailedFor('report')
          ? <StageFailureCard n={6} errorStatus={stageErrors.stage6} rawPreview={stageRaw.stage6} expected={TAB_STAGE.report.expected} />
          : (
            <div className="space-y-5">
              {/* Recommended Next 30 Days */}
              {Array.isArray(s6?.next30Days) && s6.next30Days.length > 0 ? (
                <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-3">Recommended Next 30 Days</div>
                  <ol className="list-decimal pl-5 space-y-2">
                    {s6.next30Days.map((step, i) => (
                      <li key={i} className="text-[13px] text-white/65 leading-relaxed">{step}</li>
                    ))}
                  </ol>
                </div>
              ) : (
                <div className="text-[13px] text-white/40 text-center py-10">No report generated yet. Click Rerun to generate one.</div>
              )}

              {/* Assumptions */}
              {s6Assumptions.length > 0 && (
                <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-2">Assumptions Flow AI Made</div>
                  <ul className="space-y-1">
                    {s6Assumptions.map((a, i) => (
                      <li key={i} className="text-[12px] text-white/50 flex gap-2">
                        <span className="text-white/20 flex-shrink-0">·</span>{a}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Copy markdown summary */}
              <button
                onClick={handleCopySummary}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[12px] font-medium transition-colors hover:bg-white/[0.06]"
                style={{ color: copied ? 'var(--color-success)' : 'rgba(255,255,255,0.55)', border: `1px solid ${copied ? 'rgba(45,212,191,0.3)' : 'var(--color-border-subtle)'}` }}
              >
                {copied ? <Check size={12} /> : <Clipboard size={12} />}
                {copied ? 'Copied!' : 'Copy markdown summary'}
              </button>
            </div>
          )
      )}

      {/* ── Sticky bottom-right action bar ── */}
      {item.status === 'complete' && (
        <div className="fixed bottom-6 right-6 flex items-center gap-2 z-50">
          {pdfUrl && (
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12px] font-semibold shadow-lg"
              style={{ background: 'rgba(13,148,136,0.9)', color: '#fff', border: '1px solid rgba(45,212,191,0.5)' }}
            >
              <Download size={13} /> Download PDF
            </a>
          )}
          <button
            onClick={() => openEnhanceChat(item)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12px] font-semibold shadow-lg transition-transform hover:-translate-y-[1px]"
            style={{
              background: 'linear-gradient(135deg, rgba(20,184,166,0.95) 0%, rgba(99,102,241,0.95) 100%)',
              color: '#fff',
              border: '1px solid rgba(255,255,255,0.18)',
            }}
            title="Continue this sprint in the corner chat"
          >
            <Sparkles size={13} /> Enhance
          </button>
          <button
            onClick={handleExportPDF}
            disabled={exporting}
            className="glass-panel-strong flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12px] font-semibold shadow-lg disabled:opacity-50 transition-opacity"
            style={{
              color: 'rgba(255,255,255,0.85)',
              border: '1px solid rgba(255,255,255,0.18)',
            }}
            title="Export this sprint as a PDF"
          >
            {exporting ? <RefreshCw size={13} className="animate-spin" /> : <Download size={13} />}
            {exporting ? 'Exporting…' : 'Export PDF'}
          </button>
        </div>
      )}
    </div>
  )
}

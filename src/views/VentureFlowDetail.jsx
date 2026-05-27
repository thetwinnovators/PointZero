// src/views/VentureFlowDetail.jsx
import { useState, useEffect, useRef, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  RefreshCw, Clock, Telescope, Clipboard, Check, Sparkles, Pencil,
  FileText, Download, LayoutDashboard, MapPin, Lightbulb, SlidersHorizontal, Gauge, Zap,
  Users, FileCode2, BookOpen,
} from 'lucide-react'
import Breadcrumb from '../components/ui/Breadcrumb.jsx'
import { loadItems, saveItem } from '../venture-flow/ventureFlowStorage.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'
import { buildEnhancePayload, buildVirtualUserTestingPayload, buildGeneratePRDPayload, buildGenerateTechSpecPayload } from '../venture-flow/sprintChatBridge.js'
import { streamChat } from '../lib/llm/ollama.js'
import { showToast } from '../notifications/toastStore.js'
import ChatMessage from '../components/chat/ChatMessage.jsx'
import TabBar from '../components/ui/TabBar.jsx'
import Scorecard from './components/Scorecard.jsx'
import ScoreAudit from './components/ScoreAudit.jsx'
import PainSolutionMap from './components/PainSolutionMap.jsx'
import FeasibilityTable from './components/FeasibilityTable.jsx'
import ScoreRing, { scoreColor } from './components/ScoreRing.jsx'
import { wedgeLabel, timeAgo, STATUS_BADGE } from '../venture-flow/ventureFlowShared.js'
import { debounce } from '../lib/util/debounce.js'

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

function StageFailureCard({ n, errorStatus, rawPreview, expected, missing }) {
  return (
    <div className="rounded-xl p-5" style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.25)' }}>
      <div className="text-[11px] font-semibold text-amber-400/80 mb-2">Stage {n} incomplete</div>
      {missing ? (
        <div className="text-[12px] text-white/55 mb-3">
          Stage {n} didn't produce output on the last run. Click <strong>Rerun</strong> to try again.
          If this keeps happening, the model may be too small for this prompt — try a 7B+ model in{' '}
          <span className="text-indigo-400/80">Settings → System</span>.
        </div>
      ) : (
        <>
          {expected && <div className="text-[12px] text-white/55 mb-1">Expected: {expected}</div>}
          <div className="text-[12px] text-white/50 mb-3">Parse status: {errorStatus}</div>
        </>
      )}
      {rawPreview && (
        <pre className="text-[10px] text-white/30 font-mono bg-white/[0.03] rounded p-2 overflow-x-auto">{rawPreview}</pre>
      )}
    </div>
  )
}

function scoreLabel(n) {
  if (n >= 75) return 'Strong concept'
  if (n >= 60) return 'Promising — needs sharpening'
  if (n >= 45) return 'Early stage — key gaps remain'
  return 'Needs significant rethinking'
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
  const [generatingField, setGeneratingField] = useState(null)
  const generateAbortRef = useRef(null)

  // Abort any in-flight run or generation when the component unmounts
  useEffect(() => {
    return () => { abortRef.current?.abort(); generateAbortRef.current?.abort() }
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

    // C1: Don't wipe prior stage data before the new run finishes.
    // Keep existing stage cards visible (subtly faded by the 'running' state) until
    // each stage is overwritten in place. If the run fails partway, the user still
    // has the previous complete data for the stages not yet rerun.
    const reset = {
      ...base,
      status:    'running',
      runLogs:   ['Starting analysis…'],
      updatedAt: new Date().toISOString(),
      error:     null,
      legacy:    undefined,   // clear any legacy field that migrateV1ToV2 may have added
    }
    await saveItem(reset)
    setItem(reset)

    let succeeded = false
    try {
      await runVentureFlow(reset, (msg) => { setProgressMsg(msg); reload() }, ctrl.signal)
      succeeded = true
    } catch (err) {
      // Runner persists the error to the item in storage; also surface it here
      // so the user gets feedback even if they're not watching the overview tab.
      const isAbort = err?.name === 'AbortError'
      if (!isAbort) {
        const msg = err?.message ?? 'Analysis failed'
        showToast(msg, 'error')
      }
    } finally {
      setRunning(false)
      setProgressMsg('')
      abortRef.current = null
      reload()
      if (succeeded) showToast('Innovation Sprint complete!', 'success')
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
    await saveItem(updated)   // S3: must complete before handleRerun reads storage
    setItem(updated)
    setEditingProblem(false)
    if (andRerun) await handleRerun(updated)
  }

  // FeasibilityTable onChange — debounced so rapid edits produce one write.
  // S3: fire-and-forget was firing one PUT per click; 250ms debounce collapses bursts.
  const debouncedSaveFactors = useMemo(
    () => debounce((updated) => { saveItem(updated) }, 250),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  )

  function handleFactorsChange(updatedFactors) {
    if (!item) return
    const updated = { ...item, stage4: updatedFactors, updatedAt: new Date().toISOString() }
    setItem(updated)
    debouncedSaveFactors(updated)
  }

  // ── AI Concept notes (editable, auto-saved) ───────────────────────────────
  const [aiConcept, setAiConcept] = useState('')
  useEffect(() => { if (item) setAiConcept(item.aiConcept ?? '') }, [item?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const debouncedSaveAiConcept = useMemo(() => debounce((u) => saveItem(u), 600), []) // eslint-disable-line react-hooks/exhaustive-deps
  function handleAiConceptChange(text) {
    if (!item) return
    setAiConcept(text)
    const updated = { ...item, aiConcept: text, updatedAt: new Date().toISOString() }
    setItem(updated)
    debouncedSaveAiConcept(updated)
  }

  // ── Generated report fields (Virtual User Testing / PRD / Tech Spec) ──────
  const [userTestingNotes, setUserTestingNotes] = useState('')
  const [prdNotes,         setPrdNotes]         = useState('')
  const [techSpecNotes,    setTechSpecNotes]    = useState('')

  useEffect(() => {
    if (!item) return
    setUserTestingNotes(item.userTestingNotes ?? '')
    setPrdNotes(item.prdNotes ?? '')
    setTechSpecNotes(item.techSpecNotes ?? '')
  }, [item?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const debouncedSaveReport = useMemo(() => debounce((u) => saveItem(u), 600), []) // eslint-disable-line react-hooks/exhaustive-deps

  function handleReportFieldChange(field, setter, text) {
    if (!item) return
    setter(text)
    const updated = { ...item, [field]: text, updatedAt: new Date().toISOString() }
    setItem(updated)
    debouncedSaveReport(updated)
  }

  // Stream an LLM response directly into a report textarea field.
  // fieldKey must match the key used in ventureFlowStorage (e.g. 'aiConcept').
  async function generateInto(fieldKey, setter, payload) {
    if (!item) return
    generateAbortRef.current?.abort()
    const ctrl = new AbortController()
    generateAbortRef.current = ctrl
    setGeneratingField(fieldKey)
    const baseItem = item  // snapshot — stable for the lifetime of this call

    setter('')
    setItem({ ...baseItem, [fieldKey]: '', updatedAt: new Date().toISOString() })

    const messages = [
      { role: 'system', content: payload.systemOverride },
      { role: 'user',   content: payload.message },
    ]

    let accumulated = ''
    try {
      for await (const chunk of streamChat(messages, { signal: ctrl.signal })) {
        if (ctrl.signal.aborted) break
        accumulated += chunk
        setter(accumulated)
      }
    } finally {
      setGeneratingField(null)
      generateAbortRef.current = null
      if (accumulated) {
        const saved = { ...baseItem, [fieldKey]: accumulated, updatedAt: new Date().toISOString() }
        setItem(saved)
        await saveItem(saved)
      }
    }
  }

  async function handleCopySummary() {
    if (!item) return
    const text = buildMarkdownSummary(item)
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // M5: clipboard blocked (Safari iOS, insecure origin, iframe, missing permission).
      // Surface the text in a selectable toast so the user can still copy manually.
      showToast({
        severity: 'info',
        title: 'Clipboard blocked',
        body: 'Your browser blocked auto-copy. Open the report tab and select the text manually, or use the Export PDF button.',
      })
    }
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

    const errStatus = stageErrors[meta.key]
    const stageVal  = item[meta.key]

    // Explicit failure recorded by the runner — definitely show the failure card.
    if (typeof errStatus === 'string' && errStatus.length) return meta

    // Item claims to be complete but the stage payload is missing.
    // This is the "storage dropped my data" or "rerun half-finished" case.
    // Show the failure card so the user sees something actionable instead
    // of "No X yet" — that empty-state should only appear for drafts.
    if (item.status === 'complete' && stageVal == null) {
      return { ...meta, missing: true }
    }

    return null
  }

  return (
    <div className="px-6 py-6 max-w-5xl mx-auto">

      {/* ── Breadcrumb ── */}
      <div className="mb-3">
        <Breadcrumb
          items={[
            { label: 'Venture Flow', to: '/venture-flow' },
            { label: item.conceptTitle || item.title, current: true },
          ]}
        />
      </div>

      {/* ── Hero ── */}
      <div className="flex items-start gap-3 mb-5">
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
            <p className="text-[12px] text-white/45 leading-relaxed mt-2">{item.shortSummary}</p>
          )}
        </div>

        {item.compositeScore != null && (
          <div className="flex flex-col items-center flex-shrink-0">
            <ScoreRing score={item.compositeScore} size={64} />
          </div>
        )}

        <div className="flex items-center gap-2 flex-shrink-0 mt-0.5">
          <button
            onClick={() => handleRerun()}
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

          {item.status === 'complete' && (
            <>
              {pdfUrl && (
                <a
                  href={pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium"
                  style={{ background: 'rgba(13,148,136,0.9)', color: '#fff', border: '1px solid rgba(45,212,191,0.5)' }}
                >
                  <Download size={12} /> Download PDF
                </a>
              )}
              <button
                onClick={handleExportPDF}
                disabled={exporting}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-40 transition-opacity"
                style={{ background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.75)', border: '1px solid rgba(255,255,255,0.15)' }}
                title="Export this sprint as a PDF"
              >
                {exporting ? <RefreshCw size={12} className="animate-spin" /> : <Download size={12} />}
                {exporting ? 'Exporting…' : 'Export PDF'}
              </button>
            </>
          )}
        </div>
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

          {/* ── 2-column: Problem Statement (left) + Composite Score (right) ── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">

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

          {/* Right column: Composite Score */}
          {item.compositeScore != null ? (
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
              <button
                onClick={() => setTab('scorecard')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold flex-shrink-0 transition-colors hover:bg-white/[0.06]"
                style={{ border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.45)' }}
              >
                <Gauge size={11} aria-hidden="true" /> See Scorecard
              </button>
            </div>
          ) : <div />}

          </div>{/* end 2-col grid */}

          {/* Running state */}
          {(item.status === 'running' || running) && (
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

          {/* Draft with no output — distinguish workflow-generated from user-saved */}
          {item.status === 'draft' && (
            item.source?.startsWith('workflow:') ? (
              // C3: workflow-generated idea landed here as a blank draft.
              // Show the source context so the user understands why it exists.
              <div className="rounded-xl p-5" style={{ background: 'rgba(99,102,241,0.07)', border: '1px solid rgba(99,102,241,0.2)' }}>
                <div className="flex items-center gap-2 mb-2">
                  <Zap size={13} className="text-indigo-400 flex-shrink-0" />
                  <div className="text-[12px] font-medium text-indigo-300/80">Generated by a workflow</div>
                </div>
                <div className="text-[11px] text-white/40 mb-3">
                  This opportunity brief was created automatically from your workflow output.
                  Click <strong className="text-white/60">Rerun</strong> to run the full 6-stage Innovation Sprint on it.
                </div>
                {item.problemStatement && (
                  <p className="text-[12px] text-white/50 leading-relaxed whitespace-pre-wrap border-t border-white/[0.06] pt-3 mt-1">
                    {item.problemStatement}
                  </p>
                )}
              </div>
            ) : (
              <div className="py-14 text-center">
                <Telescope size={28} className="mx-auto mb-3 text-white/10" />
                <p className="text-[13px] text-white/25">This is a saved draft.</p>
                <p className="text-[12px] text-white/15 mt-1">Click Rerun to generate the full Innovation Sprint.</p>
              </div>
            )
          )}
        </div>
      )}

      {/* Pain Map — pain points only */}
      {tab === 'pain' && (
        stageFailedFor('pain')
          ? <StageFailureCard n={2} errorStatus={stageErrors.stage2} rawPreview={stageRaw.stage2} expected={TAB_STAGE.pain.expected} missing={stageFailedFor('pain')?.missing} />
          : <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <PainSolutionMap stage2={item.stage2} stage3={null} />
            </div>
      )}

      {/* Solutions — full pain + solution map */}
      {tab === 'solutions' && (
        stageFailedFor('solutions')
          ? <StageFailureCard n={3} errorStatus={stageErrors.stage3} rawPreview={stageRaw.stage3} expected={TAB_STAGE.solutions.expected} missing={stageFailedFor('solutions')?.missing} />
          : <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <PainSolutionMap stage2={item.stage2} stage3={item.stage3} />
            </div>
      )}

      {/* Feasibility */}
      {tab === 'feasibility' && (
        stageFailedFor('feasibility')
          ? <StageFailureCard n={4} errorStatus={stageErrors.stage4} rawPreview={stageRaw.stage4} expected={TAB_STAGE.feasibility.expected} missing={stageFailedFor('feasibility')?.missing} />
          : <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <FeasibilityTable factors={item.stage4} onChange={handleFactorsChange} />
            </div>
      )}

      {/* Scorecard */}
      {tab === 'scorecard' && (
        stageFailedFor('scorecard')
          ? <StageFailureCard n={5} errorStatus={stageErrors.stage5} rawPreview={stageRaw.stage5} expected={TAB_STAGE.scorecard.expected} missing={stageFailedFor('scorecard')?.missing} />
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
          ? <StageFailureCard n={6} errorStatus={stageErrors.stage6} rawPreview={stageRaw.stage6} expected={TAB_STAGE.report.expected} missing={stageFailedFor('report')?.missing} />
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

              {/* AI Enhanced Concept — editable notes from FlowAI chat */}
              <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                <div className="flex items-center gap-2 mb-3">
                  <Sparkles size={11} className="text-indigo-400/60 flex-shrink-0" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">AI Enhanced Concept</span>
                  {generatingField === 'aiConcept' ? (
                    <div className="ml-auto flex items-center gap-2">
                      <RefreshCw size={11} className="animate-spin text-white/40" />
                      <span className="text-[10px] text-white/35">Generating…</span>
                      <button
                        onClick={() => generateAbortRef.current?.abort()}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold"
                        style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                      >
                        Stop
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => generateInto('aiConcept', setAiConcept, buildEnhancePayload(item))}
                      className="ml-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold shadow-md transition-transform hover:-translate-y-[1px]"
                      style={{
                        background: 'linear-gradient(135deg, rgba(20,184,166,0.9) 0%, rgba(99,102,241,0.9) 100%)',
                        color: '#fff',
                        border: '1px solid rgba(255,255,255,0.18)',
                      }}
                    >
                      <Sparkles size={12} aria-hidden="true" /> Enhance with Flow.AI
                    </button>
                  )}
                </div>
                <textarea
                  value={aiConcept}
                  onChange={(e) => handleAiConceptChange(e.target.value)}
                  placeholder="Click 'Enhance with Flow.AI' to generate an AI critique of this concept — it streams directly here and auto-saves…"
                  rows={aiConcept ? Math.max(6, aiConcept.split('\n').length + 1) : 4}
                  className="w-full bg-transparent text-[12px] text-white/65 leading-relaxed resize-none outline-none placeholder:text-white/20 focus:text-white/80 transition-colors"
                />
              </div>

              {/* Virtual User Testing */}
              <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                <div className="flex items-center gap-2 mb-3">
                  <Users size={11} className="text-indigo-400/60 flex-shrink-0" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Virtual User Testing</span>
                  {generatingField === 'userTestingNotes' ? (
                    <div className="ml-auto flex items-center gap-2">
                      <RefreshCw size={10} className="animate-spin text-indigo-300/60" />
                      <span className="text-[10px] text-white/35">Generating…</span>
                      <button
                        onClick={() => generateAbortRef.current?.abort()}
                        className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold"
                        style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                      >
                        Stop
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => generateInto('userTestingNotes', setUserTestingNotes, buildVirtualUserTestingPayload(item))}
                      className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold shadow-sm transition-transform hover:-translate-y-[1px]"
                      style={{ background: 'rgba(99,102,241,0.18)', border: '1px solid rgba(99,102,241,0.35)', color: 'rgba(165,180,252,0.95)' }}
                    >
                      <Users size={10} aria-hidden="true" /> Generate with Flow.AI
                    </button>
                  )}
                </div>
                <textarea
                  value={userTestingNotes}
                  onChange={(e) => handleReportFieldChange('userTestingNotes', setUserTestingNotes, e.target.value)}
                  placeholder="Click 'Generate with Flow.AI' to stream a virtual user testing session directly here — it auto-saves when complete…"
                  rows={userTestingNotes ? Math.max(6, userTestingNotes.split('\n').length + 1) : 4}
                  className="w-full bg-transparent text-[12px] text-white/65 leading-relaxed resize-none outline-none placeholder:text-white/20 focus:text-white/80 transition-colors"
                />
              </div>

              {/* Product Requirements Document */}
              <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                <div className="flex items-center gap-2 mb-3">
                  <BookOpen size={11} className="text-teal-400/60 flex-shrink-0" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Product Requirements Document</span>
                  {generatingField === 'prdNotes' ? (
                    <div className="ml-auto flex items-center gap-2">
                      <RefreshCw size={10} className="animate-spin text-teal-300/60" />
                      <span className="text-[10px] text-white/35">Generating…</span>
                      <button
                        onClick={() => generateAbortRef.current?.abort()}
                        className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold"
                        style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                      >
                        Stop
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => generateInto('prdNotes', setPrdNotes, buildGeneratePRDPayload(item))}
                      className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold shadow-sm transition-transform hover:-translate-y-[1px]"
                      style={{ background: 'rgba(20,184,166,0.15)', border: '1px solid rgba(20,184,166,0.35)', color: 'rgba(94,234,212,0.95)' }}
                    >
                      <BookOpen size={10} aria-hidden="true" /> Generate with Flow.AI
                    </button>
                  )}
                </div>
                <textarea
                  value={prdNotes}
                  onChange={(e) => handleReportFieldChange('prdNotes', setPrdNotes, e.target.value)}
                  placeholder="Click 'Generate with Flow.AI' to stream a structured PRD with personas, v1 features, and a launch checklist…"
                  rows={prdNotes ? Math.max(6, prdNotes.split('\n').length + 1) : 4}
                  className="w-full bg-transparent text-[12px] text-white/65 leading-relaxed resize-none outline-none placeholder:text-white/20 focus:text-white/80 transition-colors"
                />
              </div>

              {/* Technical Specification */}
              <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                <div className="flex items-center gap-2 mb-3">
                  <FileCode2 size={11} className="text-violet-400/60 flex-shrink-0" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Technical Specification</span>
                  {generatingField === 'techSpecNotes' ? (
                    <div className="ml-auto flex items-center gap-2">
                      <RefreshCw size={10} className="animate-spin text-violet-300/60" />
                      <span className="text-[10px] text-white/35">Generating…</span>
                      <button
                        onClick={() => generateAbortRef.current?.abort()}
                        className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold"
                        style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                      >
                        Stop
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => generateInto('techSpecNotes', setTechSpecNotes, buildGenerateTechSpecPayload(item))}
                      className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold shadow-sm transition-transform hover:-translate-y-[1px]"
                      style={{ background: 'rgba(139,92,246,0.15)', border: '1px solid rgba(139,92,246,0.35)', color: 'rgba(196,181,253,0.95)' }}
                    >
                      <FileCode2 size={10} aria-hidden="true" /> Generate with Flow.AI
                    </button>
                  )}
                </div>
                <textarea
                  value={techSpecNotes}
                  onChange={(e) => handleReportFieldChange('techSpecNotes', setTechSpecNotes, e.target.value)}
                  placeholder="Click 'Generate with Flow.AI' to stream stack recommendations, data models, API endpoints, and build phases…"
                  rows={techSpecNotes ? Math.max(6, techSpecNotes.split('\n').length + 1) : 4}
                  className="w-full bg-transparent text-[12px] text-white/65 leading-relaxed resize-none outline-none placeholder:text-white/20 focus:text-white/80 transition-colors"
                />
              </div>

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

    </div>
  )
}

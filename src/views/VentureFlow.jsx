// src/views/VentureFlow.jsx
import { useState, useCallback, useRef, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Telescope, Plus, RefreshCw, Trash2, PenLine, Search, Sparkles, FileText, ExternalLink, RotateCcw, Copy, HelpCircle, Layers } from 'lucide-react'
import { ContextMenu } from '../components/ui/ContextMenu.jsx'
import { useContextMenu } from '../hooks/useContextMenu.js'
import { loadItems, saveItem, deleteItem, createItem } from '../venture-flow/ventureFlowStorage.js'
import { showToast } from '../notifications/toastStore.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'
import DaemonStatusPill from '../components/DaemonStatusPill.jsx'
import ScoreRing, { scoreColor } from './components/ScoreRing.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Input, Textarea } from '../components/ui/Form.jsx'
import { wedgeLabel, timeAgo, STATUS_BADGE } from '../venture-flow/ventureFlowShared.js'
import { buildExplainPrompt } from '../lib/flowAI/buildExplainPrompt.js'
import { openChatWithMessage } from '../lib/chatPanelState.js'

// ── Pillar radial chart ────────────────────────────────────────────────────────

const PILLAR_ABBR = {
  Desirability:   'Des',
  Feasibility:    'Feas',
  Viability:      'Via',
  Defensibility:  'Def',
  Responsibility: 'Resp',
}

// ── Pillar colour scale (0–10) ─────────────────────────────────────────────────

function pillarColor(s10) {
  if (s10 >= 7.5) return 'var(--color-success)'
  if (s10 >= 5.5) return '#a78bfa'
  if (s10 >= 4)   return 'var(--color-warning)'
  return 'var(--color-danger)'
}

// ── Isometric cylinder bar chart ───────────────────────────────────────────────

const CYL_W  = 22   // cylinder face width
const CYL_RY = 6    // ellipse y-radius → 3-D depth
const CYL_G  = 10   // gap between cylinders
const CYL_MH = 52   // max body height (score = 10)
const CYL_B  = CYL_MH + CYL_RY + 4   // baseline y (62)

function PillarCylindersChart({ pillars }) {
  const entries = pillars ? Object.entries(pillars) : []
  if (entries.length === 0) return null

  const totalW = entries.length * (CYL_W + CYL_G) - CYL_G   // 150 for 5 pillars
  const svgH   = CYL_B + CYL_RY + 16                        // 84

  return (
    <div className="pt-2 border-t border-white/[0.05]">
      <div className="flex justify-center">
        <svg width={totalW} height={svgH} viewBox={`0 0 ${totalW} ${svgH}`}>
          {entries.map(([name, val], i) => {
            const score = typeof val?.score === 'number' ? val.score : 0
            const col   = pillarColor(score)
            const h     = Math.max(3, Math.round(CYL_MH * score / 10))
            const xOff  = i * (CYL_W + CYL_G)
            const cx    = xOff + CYL_W / 2
            const abbr  = PILLAR_ABBR[name] ?? name.slice(0, 4)

            return (
              <g key={name}>
                {/* Background track cylinder */}
                <rect x={xOff} y={CYL_B - CYL_MH} width={CYL_W} height={CYL_MH}
                  fill={col} fillOpacity={0.08} />
                <ellipse cx={cx} cy={CYL_B - CYL_MH} rx={CYL_W / 2} ry={CYL_RY}
                  fill={col} fillOpacity={0.10} />
                <ellipse cx={cx} cy={CYL_B} rx={CYL_W / 2} ry={CYL_RY}
                  fill={col} fillOpacity={0.08} />

                {/* Filled cylinder */}
                <rect x={xOff} y={CYL_B - h} width={CYL_W} height={h}
                  fill={col} fillOpacity={0.72} />
                <ellipse cx={cx} cy={CYL_B - h} rx={CYL_W / 2} ry={CYL_RY}
                  fill={col} fillOpacity={0.95} />

                {/* Score above top cap */}
                <text
                  x={cx} y={CYL_B - h - CYL_RY - 2}
                  textAnchor="middle" fontSize={8}
                  fill={col} fillOpacity={0.9} fontWeight="600" fontFamily="inherit"
                >
                  {score}
                </text>

                {/* Abbreviated label below base */}
                <text
                  x={cx} y={CYL_B + CYL_RY + 11}
                  textAnchor="middle" fontSize={8}
                  fill="rgba(255,255,255,0.4)" fontFamily="inherit"
                >
                  {abbr}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}

// ── Status badge ───────────────────────────────────────────────────────────────

function StatusBadge({ status }) {
  const s = STATUS_BADGE[status] ?? STATUS_BADGE.draft
  return (
    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
      style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}` }}>
      {s.label}
    </span>
  )
}

// ── SubmitCard ─────────────────────────────────────────────────────────────────

function SubmitCard({ onSubmit }) {
  return (
    <div
      onClick={onSubmit}
      className="glass-panel p-5 flex flex-col items-center justify-center gap-4 cursor-pointer transition-shadow hover:[box-shadow:0_8px_40px_rgba(99,102,241,0.18),inset_0_1px_0_var(--color-bg-glass-strong)] min-h-[160px]"
      style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)', border: '1px dashed rgba(99,102,241,0.25)' }}
    >
      <div
        className="w-12 h-12 rounded-xl flex items-center justify-center"
        style={{ background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.25)' }}
      >
        <Plus size={22} className="text-indigo-400" />
      </div>
      <div className="text-center">
        <div className="text-[15px] font-semibold text-white/75">Submit a Problem</div>
        <div className="text-[12px] text-white/35 mt-1 leading-relaxed max-w-[180px]">
          Describe a market gap — Flow AI returns a scored venture concept
        </div>
      </div>
    </div>
  )
}

function scoreLabel(n) {
  if (n >= 75) return 'Strong concept'
  if (n >= 60) return 'Promising'
  if (n >= 45) return 'Early stage'
  return 'Needs rethinking'
}

// ── IsometricDiscScore ────────────────────────────────────────────────────────

function IsometricDiscScore({ score, size = 80 }) {
  const s   = Math.max(0, Math.min(100, score ?? 0))
  const col = scoreColor(s)
  const cx    = size / 2
  const topY  = size * 0.425
  const rx    = size * 0.425
  const ry    = size * 0.155
  const depth = size * 0.09
  const startAng = -Math.PI / 2
  const endAng   = startAng + (s / 100) * 2 * Math.PI
  const sx = cx + rx * Math.cos(startAng)
  const sy = topY + ry * Math.sin(startAng)
  const ex = cx + rx * Math.cos(endAng)
  const ey = topY + ry * Math.sin(endAng)
  const largeArc = s > 50 ? 1 : 0
  let sectorPath = ''
  if (s >= 100) {
    sectorPath = `M ${cx - rx} ${topY} A ${rx} ${ry} 0 1 1 ${cx + rx} ${topY} A ${rx} ${ry} 0 1 1 ${cx - rx} ${topY} Z`
  } else if (s > 0) {
    sectorPath = `M ${cx} ${topY} L ${sx} ${sy} A ${rx} ${ry} 0 ${largeArc} 1 ${ex} ${ey} Z`
  }
  const rimPath = [
    `M ${cx + rx} ${topY}`,
    `A ${rx} ${ry} 0 0 1 ${cx - rx} ${topY}`,
    `L ${cx - rx} ${topY + depth}`,
    `A ${rx} ${ry} 0 0 0 ${cx + rx} ${topY + depth}`,
    'Z',
  ].join(' ')
  const fSize = Math.round(size * 0.22)
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }}>
      <path d={rimPath} fill={col} fillOpacity={0.18} />
      <path d={rimPath} fill="none" stroke={col} strokeOpacity={0.25} strokeWidth={0.75} />
      <ellipse cx={cx} cy={topY} rx={rx} ry={ry} fill="rgba(255,255,255,0.04)" />
      {sectorPath && <path d={sectorPath} fill={col} fillOpacity={0.70} />}
      <ellipse cx={cx} cy={topY} rx={rx} ry={ry} fill="none" stroke={col} strokeOpacity={0.45} strokeWidth={0.75} />
      <text x={cx} y={topY + fSize * 0.38} textAnchor="middle" dominantBaseline="auto"
        fontSize={fSize} fontWeight="700" fill="white" fillOpacity={0.92} fontFamily="inherit">{s}</text>
    </svg>
  )
}

// ── VentureCard ────────────────────────────────────────────────────────────────

function VentureCard({ item, onOpen, onDelete, onRetry }) {
  const hasPillars = item.stage5?.pillars && Object.keys(item.stage5.pillars).length > 0
  const vcMenu = useContextMenu()

  function buildVcItems() {
    const items = [
      { label: 'Open', icon: ExternalLink, onClick: () => onOpen?.(item) },
    ]
    if (item.status === 'failed' && onRetry) {
      items.push({ label: 'Retry analysis', icon: RotateCcw, onClick: () => onRetry?.(item) })
    }
    items.push({ divider: true })
    items.push({ label: 'Copy title', icon: Copy, onClick: () => navigator.clipboard.writeText(item.conceptTitle || item.title || '') })
    items.push({ divider: true })
    items.push({ label: 'Delete', icon: Trash2, danger: true, onClick: () => onDelete?.(item.id) })
    items.push({ divider: true })
    items.push({
      label: `Explain this venture`,
      icon: HelpCircle,
      onClick: () => openChatWithMessage(
        buildExplainPrompt({ kind: 'entity', target: { viewId: 'venture-flow', entity: { type: 'venture', id: item.id, label: item.conceptTitle || item.title } }, routeContext: null })
      ),
    })
    items.push({
      label: 'Explain Venture Flow',
      icon: Layers,
      onClick: () => openChatWithMessage(
        buildExplainPrompt({ kind: 'feature', target: { viewId: 'venture-flow', feature: { id: 'venture-flow' } }, routeContext: null })
      ),
    })
    return items
  }

  return (
    <div
      onClick={() => onOpen(item)}
      onContextMenu={(e) => vcMenu.open(e, buildVcItems())}
      className="glass-panel p-5 flex flex-col gap-3 cursor-pointer transition-shadow hover:[box-shadow:0_8px_40px_rgba(0,0,0,0.45),inset_0_1px_0_var(--color-bg-glass-strong)] group"
      style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}
      data-fm-entity="venture"
      data-fm-entity-id={item.id}
      data-fm-entity-label={item.conceptTitle || item.title}
    >
      {/* Title */}
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-[21px] text-white/90 leading-snug">
          {item.conceptTitle || item.title}
        </div>
      </div>

      {/* Status + delete */}
      <div className="flex items-center justify-between gap-2">
        <StatusBadge status={item.status} />
        <Button
          variant="ghost"
          size="sm"
          icon={Trash2}
          onClick={(e) => { e.stopPropagation(); onDelete(item.id) }}
          className="opacity-0 group-hover:opacity-100 transition-opacity"
          title="Delete"
        />
      </div>

      {(item.shortSummary || item.compositeScore != null) && (
        <div className="flex items-start gap-5">
          {item.compositeScore != null && (
            <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
              <span className="text-[9px] uppercase tracking-widest text-white/25 font-semibold">Idea Score</span>
              <IsometricDiscScore score={item.compositeScore} size={156} />
              <span className="text-[11px] font-semibold" style={{ color: scoreColor(item.compositeScore) }}>
                {scoreLabel(item.compositeScore)}
              </span>
            </div>
          )}
          {item.shortSummary && (
            <p className="flex-1 text-[12px] text-white/65 leading-relaxed pt-1">{item.shortSummary}</p>
          )}
        </div>
      )}

      {item.status === 'running' && item.runLogs?.length > 0 && (
        <p className="text-[11px] text-indigo-400/70 italic flex items-center gap-1.5">
          <RefreshCw size={9} className="animate-spin flex-shrink-0" />
          {item.runLogs[item.runLogs.length - 1]}
        </p>
      )}

      {item.status === 'failed' && item.error && (
        <div className="flex items-center gap-2">
          <p className="text-[11px] text-red-400/70 truncate flex-1">{item.error}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={(e) => { e.stopPropagation(); onRetry(item) }}
            className="flex-shrink-0"
            style={{ background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.25)', color: 'var(--color-info)' }}
          >
            Retry
          </Button>
        </div>
      )}

      <ContextMenu {...vcMenu} open={vcMenu.isOpen} onClose={vcMenu.close} />
    </div>
  )
}

// ── Main view ──────────────────────────────────────────────────────────────────

export default function VentureFlow() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') || 'ideas'
  function setTab(value) {
    setSearchParams({ tab: value }, { replace: true })
  }

  const [items,        setItems      ] = useState([])
  const [title,        setTitle      ] = useState('')
  const [problem,      setProblem    ] = useState('')
  const [deepResearch, setDeepResearch] = useState(false)
  const [running,      setRunning    ] = useState(false)
  const [progressMsg,  setProgressMsg] = useState('')
  const abortRef = useRef(null)

  const refresh = useCallback(async () => {
    const all = await loadItems()
    setItems(all.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)))
  }, [])

  // Initial load + zombie recovery
  useEffect(() => {
    let cancelled = false
    async function init() {
      const all = await loadItems()
      if (cancelled) return
      setItems(all.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)))

      const FIVE_MIN = 5 * 60 * 1000
      const zombies = all.filter(
        (it) => it.status === 'running' && Date.now() - new Date(it.updatedAt).getTime() > FIVE_MIN
      )
      if (zombies.length === 0) return
      await Promise.all(zombies.map((it) =>
        saveItem({
          ...it,
          status:    'failed',
          error:     'Run was interrupted (tab closed). Click Retry to start over.',
          updatedAt: new Date().toISOString(),
        })
      ))
      if (!cancelled) await refresh()
    }
    init()
    return () => { cancelled = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleRun(e) {
    e.preventDefault()
    if (!title.trim() || !problem.trim() || running) return

    const ctrl = new AbortController()
    abortRef.current = ctrl
    setRunning(true)

    const item = { ...createItem(title.trim(), problem.trim()), deepResearchEnabled: deepResearch }
    await saveItem(item)
    setTitle('')
    setProblem('')
    refresh()
    setTab('ideas')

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

  async function handleSaveDraft(e) {
    e.preventDefault()
    if (!title.trim()) return
    await saveItem({ ...createItem(title.trim(), problem.trim()), deepResearchEnabled: deepResearch })
    setTitle('')
    setProblem('')
    refresh()
    setTab('ideas')
  }

  async function handleDelete(id) {
    try {
      await deleteItem(id)
      refresh()
    } catch {
      showToast({ severity: 'error', title: 'Delete failed', body: 'Could not reach the daemon. Try again when it is online.' })
    }
  }

  async function handleRetry(item) {
    if (running) return
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setRunning(true)

    const resetItem = {
      ...item,
      status:    'running',
      error:     null,
      runLogs:   ['Retrying analysis…'],
      updatedAt: new Date().toISOString(),
    }
    await saveItem(resetItem)
    refresh()
    setTab('ideas')

    try {
      await runVentureFlow(
        resetItem,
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

  const TABS = [
    { id: 'ideas',  label: 'Venture Ideas', count: items.length },
    { id: 'submit', label: 'New Analysis' },
  ]

  return (
    <div className="flex flex-col min-h-full">

      {/* ── Page header ── */}
      <div className="px-6 pt-6 pb-3 flex-shrink-0">
        <div className="mb-2">
          <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
            <Telescope size={20} className="text-[color:var(--color-topic)] flex-shrink-0" aria-hidden="true" />
            Venture Flow
          </h1>
          <p className="text-sm text-[color:var(--color-text-secondary)] mt-1">
            Submit a market problem — Flow AI returns a full venture analysis with a 0–100 idea score.
          </p>
        </div>
      </div>

      {/* ── Tab bar — full-bleed ── */}
      <div className="flex gap-0 px-6 border-b border-[color:var(--color-border-subtle)] flex-shrink-0" data-fm-feature="venture-flow-stages">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`relative flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors ${
              tab === t.id
                ? 'text-white'
                : 'text-[color:var(--color-text-tertiary)] hover:text-white'
            }`}
          >
            {t.label}
            {t.count > 0 && (
              <span className="ml-0.5 text-[11px] text-[color:var(--color-text-tertiary)]">
                {t.count}
              </span>
            )}
            {tab === t.id && (
              <span
                className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                style={{ background: 'linear-gradient(90deg, #818cf8, #6366f1)' }}
              />
            )}
          </button>
        ))}
      </div>

      {/* ── Venture Ideas tab ── */}
      {tab === 'ideas' && (
        <div className="px-6 py-6 flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            <SubmitCard onSubmit={() => setTab('submit')} />
            {items.map((item) => (
              <VentureCard
                key={item.id}
                item={item}
                onOpen={(it) => navigate(`/venture-flow/${it.id}`)}
                onDelete={handleDelete}
                onRetry={handleRetry}
              />
            ))}
          </div>
        </div>
      )}

      {/* ── Submit / New Analysis tab: centered hero ── */}
      {tab === 'submit' && (
        <div
          className="flex-1 flex flex-col items-center px-6 pt-12 pb-10 overflow-auto"
          style={{ background: 'radial-gradient(ellipse 40% 25% at 50% 0%, rgba(99,102,241,0.12) 0%, transparent 70%)' }}
        >
          {/* Hero heading */}
          <div className="flex flex-col items-center gap-2 mb-10 text-center">
            <h2 className="text-4xl font-light tracking-tight">What problem are you solving?</h2>
            <p className="text-sm text-[color:var(--color-text-tertiary)] max-w-[440px]">
              Describe a market gap in detail. Flow AI runs a 6-stage analysis and returns
              a scored venture concept, pain map, and product brief.
            </p>
          </div>

          {/* Form */}
          <div className="w-full max-w-2xl">
            <form onSubmit={handleRun} className="space-y-4">
              <Input
                label="Problem Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Flight search is too fragmented for budget travellers"
                className="text-sm"
                disabled={running}
              />

              <Textarea
                label="Problem Statement"
                value={problem}
                onChange={(e) => setProblem(e.target.value)}
                placeholder="Describe the problem in detail — who faces it, how often, what they currently do, what's broken or missing, and the real cost of the gap…"
                rows={6}
                className="text-sm resize-none"
                disabled={running}
              />

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-[12px] text-white/40 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={deepResearch}
                    onChange={(e) => setDeepResearch(e.target.checked)}
                    className="accent-indigo-400"
                  />
                  Use Deep Research (slower, current web data)
                </label>

                <div className="flex items-center gap-2">
                  {running ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => abortRef.current?.abort()}
                    >
                      Cancel
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleSaveDraft}
                      disabled={!title.trim() || running}
                    >
                      Save draft
                    </Button>
                  )}
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    icon={running ? undefined : Plus}
                    loading={running}
                    disabled={!title.trim() || !problem.trim() || running}
                    style={{
                      background: 'rgba(99,102,241,0.18)',
                      border:     '1px solid rgba(99,102,241,0.3)',
                      color:      'var(--color-info)',
                    }}
                  >
                    {running ? 'Running…' : 'Run Venture Flow'}
                  </Button>
                </div>
              </div>

              {running && progressMsg && (
                <p className="text-[12px] text-indigo-400/80 flex items-center gap-2 pt-1">
                  <RefreshCw size={11} className="animate-spin flex-shrink-0" />
                  {progressMsg}
                </p>
              )}
            </form>
          </div>
        </div>
      )}

    </div>
  )
}

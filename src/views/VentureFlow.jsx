// src/views/VentureFlow.jsx
import { useState, useCallback, useRef, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Telescope, Plus, RefreshCw, ChevronRight, Clock, Trash2, PenLine, LayoutGrid, Search, Sparkles, FileText } from 'lucide-react'
import { loadItems, saveItem, deleteItem, createItem } from '../venture-flow/ventureFlowStorage.js'
import { showToast } from '../notifications/toastStore.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'
import DaemonStatusPill from '../components/DaemonStatusPill.jsx'
import HowItWorks from '../components/ui/HowItWorks.jsx'
import TabBar from '../components/ui/TabBar.jsx'
import PageHeader from '../components/ui/PageHeader.jsx'

// ── helpers ────────────────────────────────────────────────────────────────────

function scoreColor(n) {
  if (n >= 75) return 'var(--color-success)'
  if (n >= 60) return '#a78bfa'
  if (n >= 45) return 'var(--color-warning)'
  return 'var(--color-danger)'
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
  // Unknown — format "PERSONAL_FINANCE" → "Personal Finance"
  return wedge.split('_').map((w) => w.charAt(0) + w.slice(1).toLowerCase()).join(' ')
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
  partial:  { label: 'Legacy',   bg: 'rgba(148,163,184,0.12)', color: '#94a3b8', border: 'rgba(148,163,184,0.2)'  },
  running:  { label: 'Running',  bg: 'rgba(99,102,241,0.12)',  color: 'var(--color-info)', border: 'rgba(99,102,241,0.25)' },
  complete: { label: 'Complete', bg: 'rgba(13,148,136,0.12)',  color: 'var(--color-success)', border: 'rgba(45,212,191,0.2)'  },
  failed:   { label: 'Failed',   bg: 'rgba(239,68,68,0.12)',   color: 'var(--color-danger)', border: 'rgba(239,68,68,0.2)'   },
}

// Small composite score ring for the venture card (48px).
function MiniScoreRing({ score, size = 48 }) {
  const r    = size * 0.39
  const circ = 2 * Math.PI * r
  const fill = circ * (score / 100)
  const col  = scoreColor(score)
  const cx   = size / 2
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }}>
      <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--color-bg-glass-strong)" strokeWidth="4" />
      <circle
        cx={cx} cy={cx} r={r}
        fill="none"
        stroke={col}
        strokeWidth="4"
        strokeDasharray={`${fill} ${circ - fill}`}
        strokeLinecap="round"
        transform={`rotate(-90 ${cx} ${cx})`}
        style={{ opacity: 0.9 }}
      />
      <text x={cx} y={cx + 4} textAnchor="middle" fill={col}
        fontSize={size * 0.32} fontWeight="700" fontFamily="var(--font-sans)">
        {score}
      </text>
    </svg>
  )
}

// Five tiny pillar bars (0–100 each), color-coded by score. Reads stage5.pillars.
function PillarBars({ pillars }) {
  const entries = pillars ? Object.entries(pillars) : []
  if (entries.length === 0) return null
  return (
    <div className="flex items-end gap-1 h-8" title="Pillar scores">
      {entries.map(([name, val]) => {
        const score = typeof val?.score === 'number' ? val.score : 0
        const h = Math.max(3, Math.round((score / 100) * 32))
        return (
          <div
            key={name}
            className="w-1.5 rounded-full"
            style={{ height: h, background: scoreColor(score), opacity: 0.8 }}
            title={`${name}: ${score}/100`}
          />
        )
      })}
    </div>
  )
}

const TABS = [
  { id: 'submit', label: 'Submit a Problem', Icon: PenLine    },
  { id: 'ideas',  label: 'Venture Ideas',    Icon: LayoutGrid },
]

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

function VentureCard({ item, onOpen, onDelete, onRetry }) {
  return (
    <div
      onClick={() => onOpen(item)}
      className="glass-panel p-5 flex flex-col gap-3 cursor-pointer transition-shadow hover:[box-shadow:0_8px_40px_rgba(0,0,0,0.45),inset_0_1px_0_var(--color-bg-glass-strong)] group"
      style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}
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

      <div className="flex items-center gap-2 flex-wrap">
        {item.wedge && (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded"
            style={{ background: 'rgba(99,102,241,0.1)', color: 'var(--color-info)', border: '1px solid rgba(99,102,241,0.2)' }}>
            {wedgeLabel(item.wedge)}
          </span>
        )}
        {item.conceptTitle && (
          <div className="text-[11px] font-medium text-teal-400/70">{item.conceptTitle}</div>
        )}
      </div>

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
        <div className="flex items-center gap-2">
          <p className="text-[11px] text-red-400/70 truncate flex-1">{item.error}</p>
          <button
            onClick={(e) => { e.stopPropagation(); onRetry(item) }}
            className="flex-shrink-0 text-[10px] font-semibold px-2 py-1 rounded"
            style={{
              background: 'rgba(99,102,241,0.12)',
              border: '1px solid rgba(99,102,241,0.25)',
              color: 'var(--color-info)',
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Composite Score band — ring + mini pillar bars */}
      {item.compositeScore != null && (
        <div className="flex items-center gap-3.5 py-2.5 px-3 rounded-lg"
          style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)' }}>
          <MiniScoreRing score={item.compositeScore} />
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-1">
              Composite Score
            </div>
            <PillarBars pillars={item.stage5?.pillars} />
          </div>
          <span className="text-[11px] text-white/20 flex-shrink-0 tabular-nums">/100</span>
        </div>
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
  const location = useLocation()

  const [tab,         setTab        ] = useState(location.state?.tab ?? 'submit')
  const [items,       setItems      ] = useState([])
  const [title,       setTitle      ] = useState('')
  const [problem,     setProblem    ] = useState('')
  const [deepResearch, setDeepResearch] = useState(false)
  const [running,     setRunning    ] = useState(false)
  const [progressMsg, setProgressMsg] = useState('')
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
    // Switch to Ideas tab so the user sees the card running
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

    // Reset the item back to running state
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

  return (
    <div className="px-6 py-6 max-w-3xl mx-auto">

      {/* Page header */}
      <PageHeader
        icon={Telescope}
        title="Venture Flow"
        subtitle="Describe a problem or opportunity. Flow AI returns a full venture analysis, product concept, and idea score."
        actions={
          <HowItWorks
            pageKey="venture-flow"
            title="How Venture Flow works"
            oneLiner="Submit a market problem — Flow AI returns a 7-section venture analysis with a 0-100 Idea Score."
            steps={[
              { icon: PenLine,  title: 'You submit',      body: 'A problem title and 1–2 paragraphs of context.' },
              { icon: Search,   title: 'AI classifies',   body: 'FlowAgent maps the problem to a wedge category and researches existing solutions.' },
              { icon: Sparkles, title: 'AI synthesizes',  body: 'Drafts a product concept, GTM plan, and scores the idea 0–100.' },
              { icon: FileText, title: 'You review',      body: 'Open the card to read the full 7-section report and export to Markdown.' },
            ]}
            caveats={[
              'Output is directional, not investment-grade. Validate with real customer interviews before building.',
              'Idea Score is a heuristic — use it to rank and compare ideas, not as a final decision.',
            ]}
          />
        }
      />
      <DaemonStatusPill feature="Venture Flow" />

      {/* Tab bar */}
      <TabBar
        tabs={TABS.map((t) =>
          t.id === 'ideas' && items.length > 0 ? { ...t, badge: items.length } : t
        )}
        value={tab}
        onChange={setTab}
        className="mb-6"
      />

      {/* ── Submit a Problem tab ── */}
      {tab === 'submit' && (
        <>
        <form
          onSubmit={handleRun}
          className="glass-panel p-5 space-y-4"
          style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}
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

          <label className="flex items-center gap-2 text-[12px] text-white/40 cursor-pointer select-none">
            <input type="checkbox" checked={deepResearch} onChange={(e) => setDeepResearch(e.target.checked)} className="accent-indigo-400" />
            Use Deep Research (slower, current web data)
          </label>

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
                color:      'var(--color-success)',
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
        </>
      )}

      {/* ── Venture Ideas tab ── */}
      {tab === 'ideas' && (
        items.length === 0 ? (
          <div className="py-16 text-center">
            <Telescope size={32} className="mx-auto mb-3 text-white/10" />
            <p className="text-[13px] text-white/25">No venture analyses yet.</p>
            <p className="text-[12px] text-white/15 mt-1">
              Go to{' '}
              <button
                onClick={() => setTab('submit')}
                className="underline underline-offset-2 hover:text-white/35 transition-colors"
              >
                Submit a Problem
              </button>
              {' '}to get started.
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
                onRetry={handleRetry}
              />
            ))}
          </div>
        )
      )}
    </div>
  )
}

// src/views/VentureFlow.jsx
import { useState, useCallback, useRef, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Telescope, Plus, RefreshCw, ChevronRight, Clock, Trash2, PenLine, Search, Sparkles, FileText } from 'lucide-react'
import { loadItems, saveItem, deleteItem, createItem } from '../venture-flow/ventureFlowStorage.js'
import { showToast } from '../notifications/toastStore.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'
import DaemonStatusPill from '../components/DaemonStatusPill.jsx'
import HowItWorks from '../components/ui/HowItWorks.jsx'
import ScoreRing, { scoreColor } from './components/ScoreRing.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Input, Textarea } from '../components/ui/Form.jsx'
import { wedgeLabel, timeAgo, STATUS_BADGE } from '../venture-flow/ventureFlowShared.js'

// ── Pillar bars ────────────────────────────────────────────────────────────────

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
          <Button
            variant="ghost"
            size="sm"
            icon={Trash2}
            onClick={(e) => { e.stopPropagation(); onDelete(item.id) }}
            className="opacity-0 group-hover:opacity-100 transition-opacity"
            title="Delete"
          />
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
          <Button
            variant="secondary"
            size="sm"
            onClick={(e) => { e.stopPropagation(); onRetry(item) }}
            className="flex-shrink-0"
            style={{
              background: 'rgba(99,102,241,0.12)',
              border: '1px solid rgba(99,102,241,0.25)',
              color: 'var(--color-info)',
            }}
          >
            Retry
          </Button>
        </div>
      )}

      {item.compositeScore != null && (
        <div className="flex items-center gap-3.5 py-2.5 px-3 rounded-lg"
          style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)' }}>
          <ScoreRing score={item.compositeScore} size={48} fontScale={0.32} strokeWidth={4} />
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
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') || 'submit'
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
    { id: 'submit', label: 'Submit a Problem' },
    { id: 'ideas',  label: 'Venture Ideas', count: items.length },
  ]

  return (
    <div className="flex flex-col min-h-full">

      {/* ── Page header ── */}
      <div className="px-6 pt-6 pb-3 flex-shrink-0">
        <div className="flex items-start justify-between gap-4 mb-2">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
              <Telescope size={20} className="text-[color:var(--color-topic)] flex-shrink-0" aria-hidden="true" />
              Venture Flow
            </h1>
            <p className="text-sm text-[color:var(--color-text-secondary)] mt-1">
              Submit a market problem — Flow AI returns a full venture analysis with a 0–100 idea score.
            </p>
          </div>
          <HowItWorks
            pageKey="venture-flow"
            title="How Venture Flow works"
            oneLiner="Submit a market problem — Flow AI returns a 7-section venture analysis with a 0-100 Idea Score."
            steps={[
              { icon: PenLine,  title: 'You submit',      body: 'A problem title and 1–2 paragraphs of context.' },
              { icon: Search,   title: 'AI classifies',   body: 'FlowAgent maps the problem to a wedge category and researches existing solutions.' },
              { icon: Sparkles, title: 'AI synthesizes',  body: 'Drafts a product concept, GTM plan, and scores the idea 0–100.' },
              { icon: FileText, title: 'You review',      body: 'Open the card to read the full 6-tab report and export to Markdown.' },
            ]}
            caveats={[
              'Output is directional, not investment-grade. Validate with real customer interviews before building.',
              'Idea Score is a heuristic — use it to rank and compare ideas, not as a final decision.',
            ]}
          />
        </div>
        <DaemonStatusPill feature="Venture Flow" />
      </div>

      {/* ── Tab bar — full-bleed ── */}
      <div className="flex gap-0 px-6 border-b border-[color:var(--color-border-subtle)] flex-shrink-0">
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

      {/* ── Submit a Problem tab: centered hero ── */}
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

      {/* ── Venture Ideas tab ── */}
      {tab === 'ideas' && (
        items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center py-20 text-center">
            <Telescope size={32} className="mb-3 text-white/10" />
            <p className="text-[13px] text-white/25">No venture analyses yet.</p>
            <p className="text-[12px] text-white/15 mt-1">
              Go to{' '}
              <button
                onClick={() => setTab('submit')}
                className="underline underline-offset-2 text-white/30 hover:text-white/50 transition-colors"
              >
                Submit a Problem
              </button>
              {' '}to get started.
            </p>
          </div>
        ) : (
          <div className="px-6 py-6 max-w-3xl w-full mx-auto flex flex-col gap-4">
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

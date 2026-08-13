// src/flow-memory/MemoryCenterPanel.jsx
//
// The Memory Center, embedded in the Knowledge Base.
//
// Both are context FlowAI reads from; the difference is authorship. The rest of
// the Knowledge Base is what the human saved. This is what FlowAI asked to
// keep and the human approved — so every record here carries who saved it,
// under which permission, and on what evidence.
//
// Sub-tab state lives in `mtab` so it cannot collide with the Knowledge Base's
// own `tab` parameter.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Brain, Inbox, Sparkles, ShieldCheck, Archive, ScrollText, TrendingUp,
  Pause, Play, Trash2, RotateCcw, Download, AlertTriangle, RefreshCw, Plus, X, Clock,
} from 'lucide-react'
import TabBar from '../components/ui/TabBar.jsx'
import MemoryPermissionCard from './MemoryPermissionCard.jsx'
import GraphPendingCards from '../learning-graph/GraphPendingCards.jsx'
import Pagination from '../components/ui/Pagination.jsx'
import { usePaged } from '../hooks/usePaged.js'

// Page sizes by how much room a row needs and how much thought it asks for.
// A suggestion is a tall card carrying a decision; an audit line is one row.
const PAGE = { memories: 10, pending: 5, topics: 10, trends: 8, audit: 25 }
import { flowMemoryApi, CATEGORY_LABEL, CONFIDENCE_STYLE, STATUS_STYLE } from './api.js'
import { showToast } from '../notifications/toastStore.js'

const SUB_TABS = [
  { id: 'flow_trade',  label: 'Flow Trade',   Icon: Brain },
  { id: 'research',    label: 'Research',     Icon: Sparkles },
  { id: 'topics',      label: 'Topics',       Icon: TrendingUp },
  { id: 'trends',      label: 'Trends',       Icon: TrendingUp },
  { id: 'pending',     label: 'Pending review', Icon: Inbox },
  { id: 'permissions', label: 'Permissions',  Icon: ShieldCheck },
  { id: 'archived',    label: 'Archived',     Icon: Archive },
  { id: 'audit',       label: 'Activity log', Icon: ScrollText },
]

const relative = (iso) => {
  if (!iso) return '—'
  const ms = Date.now() - Date.parse(iso)
  if (!Number.isFinite(ms)) return '—'
  const m = Math.floor(ms / 60_000), h = Math.floor(m / 60), d = Math.floor(h / 24)
  if (d > 0) return `${d}d ago`
  if (h > 0) return `${h}h ago`
  if (m > 0) return `${m}m ago`
  return 'just now'
}

/** Three distinct states, never conflated: loading, unreachable, genuinely empty. */
function Resource({ state, error, empty, children, onRetry }) {
  if (state === 'loading') return <p className="text-[12px] text-white/30 py-8 text-center">Loading…</p>
  if (state === 'error') {
    return (
      <div className="rounded-lg px-4 py-3 my-4" style={{ background: 'rgba(251,113,133,0.07)', border: '1px solid rgba(251,113,133,0.25)' }}>
        <div className="flex items-center gap-2">
          <AlertTriangle size={13} className="text-rose-300/80 flex-shrink-0" aria-hidden="true" />
          <p className="text-[12px] text-white/70">
            Could not reach the daemon — {error}. Showing nothing is not the same as having nothing.
          </p>
          <button onClick={onRetry} className="ml-auto flex items-center gap-1 text-[11px] font-semibold text-rose-200/80 hover:text-rose-100">
            <RefreshCw size={11} aria-hidden="true" /> Retry
          </button>
        </div>
      </div>
    )
  }
  if (state === 'empty') return <p className="text-[12px] text-white/30 py-8 text-center">{empty}</p>
  return children
}

function useResource(loader, deps = []) {
  const [state, setState] = useState('loading')
  const [data, setData]   = useState(null)
  const [error, setError] = useState('')
  const reload = useCallback(() => {
    setState('loading')
    loader()
      .then((d) => { setData(d); setState('ok') })
      .catch((e) => { setError(e?.message ?? String(e)); setState('error') })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { reload() }, [reload])
  return { state, data, error, reload }
}

function ConfidenceChip({ level }) {
  const c = CONFIDENCE_STYLE[level] ?? CONFIDENCE_STYLE.experimental
  return (
    <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded" style={{ background: c.bg, color: c.color }}>
      {c.label}
    </span>
  )
}

function MemoryRow({ m, onAction, focused }) {
  const st = STATUS_STYLE[m.status] ?? STATUS_STYLE.active
  return (
    <div
      id={`mem-${m.id}`}
      className="rounded-lg px-4 py-3"
      style={{
        background: focused ? 'rgba(56,189,248,0.07)' : 'rgba(255,255,255,0.02)',
        border: `1px solid ${focused ? 'rgba(56,189,248,0.35)' : 'rgba(255,255,255,0.07)'}`,
      }}
    >
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[13px] font-semibold text-white/90">{m.title}</span>
            <ConfidenceChip level={m.confidence?.level} />
            <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded" style={{ background: 'rgba(255,255,255,0.06)', color: st.color }}>
              {st.label}
            </span>
          </div>
          <p className="text-[12px] text-white/60 leading-relaxed mt-1">{m.content}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[10.5px] text-white/35">
            <span>{CATEGORY_LABEL[m.category] ?? m.category}</span>
            <span>Saved {relative(m.createdAt)}</span>
            <span>
              {m.permission?.savedBy === 'category_autosave' ? 'Autosaved under your permission' :
               m.permission?.savedBy === 'manual_user_entry' ? 'Added by you' : 'FlowAI asked, you approved'}
            </span>
            {m.validation?.lastValidatedAt && <span>Validated {relative(m.validation.lastValidatedAt)}</span>}
            {m.lastUsedAt && <span>Last used {relative(m.lastUsedAt)}</span>}
          </div>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          {m.status === 'paused' ? (
            <button onClick={() => onAction('restore', m)} title="Resume" className="p-1.5 rounded hover:bg-white/[0.06] text-white/40 hover:text-white/80">
              <Play size={12} aria-hidden="true" />
            </button>
          ) : m.status !== 'archived' && (
            <button onClick={() => onAction('pause', m)} title="Pause — excluded from recommendations" className="p-1.5 rounded hover:bg-white/[0.06] text-white/40 hover:text-white/80">
              <Pause size={12} aria-hidden="true" />
            </button>
          )}
          {m.status === 'archived' ? (
            <button onClick={() => onAction('restore', m)} title="Restore" className="p-1.5 rounded hover:bg-white/[0.06] text-white/40 hover:text-white/80">
              <RotateCcw size={12} aria-hidden="true" />
            </button>
          ) : (
            <button onClick={() => onAction('archive', m)} title="Archive" className="p-1.5 rounded hover:bg-white/[0.06] text-white/40 hover:text-white/80">
              <Archive size={12} aria-hidden="true" />
            </button>
          )}
          <button onClick={() => onAction('remove', m)} title="Delete — never used again" className="p-1.5 rounded hover:bg-white/[0.06] text-white/40 hover:text-rose-300">
            <Trash2 size={12} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )
}

export default function MemoryCenterPanel() {
  const [params, setParams] = useSearchParams()
  const sub     = params.get('mtab') ?? 'flow_trade'
  const focusId = params.get('focus')
  const setSub  = (t) => setParams((p) => {
    const n = new URLSearchParams(p); n.set('mtab', t); return n
  }, { replace: true })

  const [busy, setBusy] = useState(false)
  const stats    = useResource(() => flowMemoryApi.getStats(), [])
  const settings = useResource(() => flowMemoryApi.getSettings().then((r) => r.settings), [])
  const cats     = useResource(() => flowMemoryApi.getCategories().then((r) => r.categories), [])

  const memories = useResource(
    () => flowMemoryApi.getMemories(
      sub === 'archived' ? { status: 'archived' } : { domain: sub, status: 'active,paused,needs_revalidation' },
    ).then((r) => r.memories),
    [sub],
  )
  const pending = useResource(() => flowMemoryApi.getSuggestions().then((r) => r.suggestions), [])
  // Lets the memory queue tell "genuinely empty" from "empty here, but the
  // graph has items above" — the empty state must not contradict the screen.
  const [graphPendingCount, setGraphPendingCount] = useState(0)

  const topics  = useResource(() => flowMemoryApi.getTopics().then((r) => r.topics), [])
  const trends  = useResource(() => flowMemoryApi.getTrends().then((r) => r.trends), [])
  const audit   = useResource(() => flowMemoryApi.getAudit({ limit: 200 }).then((r) => r.events), [])

  // Paged so these panels stay a readable task instead of an endless scroll.
  // Each clamps its own page when the list shrinks under an approve or reject.
  // Declared after every resource above — these read their data.
  const pagedMemories = usePaged(memories.data ?? [], PAGE.memories)
  const pagedPending  = usePaged(pending.data ?? [],  PAGE.pending)
  const pagedTopics   = usePaged(topics.data ?? [],   PAGE.topics)
  const pagedTrends   = usePaged(trends.data ?? [],   PAGE.trends)
  const pagedAudit    = usePaged(audit.data ?? [],    PAGE.audit)

  useEffect(() => {
    if (!focusId) return
    document.getElementById(`mem-${focusId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [focusId, memories.state])

  const refreshAll = () => { stats.reload(); memories.reload(); pending.reload(); audit.reload() }

  async function act(fn, successTitle) {
    setBusy(true)
    try { await fn(); showToast({ severity: 'success', title: successTitle, durationMs: 3_000 }); refreshAll() }
    catch (e) { showToast({ severity: 'warning', title: 'Action failed', body: e?.message ?? String(e) }) }
    finally { setBusy(false) }
  }

  const onMemoryAction = (action, m) => {
    const verbs = { pause: 'Paused', archive: 'Archived', restore: 'Restored', remove: 'Deleted' }
    if (action === 'remove' && !confirm(`Delete “${m.title}”?\n\nFlowAI will never use it again.`)) return
    act(() => flowMemoryApi[action](m.id), `${verbs[action]} — ${m.title}`)
  }

  const s = settings.data
  const autosavable = useMemo(() => (cats.data ?? []).filter((c) => c.autosavable), [cats.data])

  return (
    <div>
      {/* What separates this from the rest of the Knowledge Base */}
      <div
        className="rounded-lg px-4 py-3 mb-4 flex items-start gap-3"
        style={{ background: 'rgba(56,189,248,0.05)', border: '1px solid rgba(56,189,248,0.18)' }}
      >
        <Brain size={14} className="text-sky-300/70 flex-shrink-0 mt-0.5" aria-hidden="true" />
        <div className="flex-1">
          <p className="text-[12.5px] text-white/75 leading-relaxed">
            <span className="font-semibold text-white/90">FlowAI’s own memory.</span> The rest of the
            Knowledge Base is what you saved; this is what FlowAI asked to keep and you approved.
            Every record shows who saved it, under which permission, and on what evidence.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            onClick={() => act(() => flowMemoryApi.sweepRevalidation(), 'Revalidation sweep complete')}
            disabled={busy}
            title="Check saved memories for stale evidence"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-white/70 hover:bg-white/[0.06] disabled:opacity-40"
            style={{ border: '1px solid rgba(255,255,255,0.14)' }}
          >
            <RefreshCw size={11} aria-hidden="true" /> Check freshness
          </button>
          <button
            onClick={async () => {
              const dump = await flowMemoryApi.exportAll()
              const url = URL.createObjectURL(new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' }))
              const a = document.createElement('a')
              a.href = url; a.download = 'flowagent-memory-export.json'
              document.body.appendChild(a); a.click(); a.remove()
              setTimeout(() => URL.revokeObjectURL(url), 2000)
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-white/70 hover:bg-white/[0.06]"
            style={{ border: '1px solid rgba(255,255,255,0.14)' }}
          >
            <Download size={11} aria-hidden="true" /> Export
          </button>
        </div>
      </div>

      {stats.state === 'ok' && (
        <div className="flex flex-wrap gap-2 mb-4">
          {[
            ['Pending review', stats.data.pendingSuggestions, '#fbbf24'],
            ['Flow Trade', stats.data.flowTrade, '#38bdf8'],
            ['Research', stats.data.research, '#a78bfa'],
            ['Needs revalidation', stats.data.needsRevalidation, '#fb7185'],
            ['Topics', stats.data.topics, '#34d399'],
            ['Audit events', stats.data.auditEvents, '#9ca3af'],
          ].map(([label, n, color]) => (
            <div key={label} className="rounded-lg px-3 py-2" style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}>
              <div className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-white/30">{label}</div>
              <div className="text-[16px] font-bold mt-0.5" style={{ color }}>{n}</div>
            </div>
          ))}
        </div>
      )}

      <TabBar
        tabs={SUB_TABS.map((t) => ({
          ...t,
          count: t.id === 'pending' ? (stats.data?.pendingSuggestions || undefined) : undefined,
        }))}
        value={sub}
        onChange={setSub}
        className="mb-5 flex-wrap"
      />

      <div className="space-y-3">
        {(sub === 'flow_trade' || sub === 'research' || sub === 'archived') && (
          <Resource
            state={memories.state === 'ok' && memories.data.length === 0 ? 'empty' : memories.state}
            error={memories.error}
            onRetry={memories.reload}
            empty={
              sub === 'archived'
                ? 'Nothing archived.'
                : `No ${sub === 'flow_trade' ? 'Flow Trade' : 'research'} memories yet — FlowAI will ask before saving the first one.`
            }
          >
            {pagedMemories.slice.map((m) => (
              <MemoryRow key={m.id} m={m} onAction={onMemoryAction} focused={m.id === focusId} />
            ))}
            {pagedMemories.needsPaging && (
              <Pagination page={pagedMemories.page} pageCount={pagedMemories.pageCount} total={pagedMemories.total}
                          pageSize={PAGE.memories} onChange={pagedMemories.setPage} />
            )}
          </Resource>
        )}

        {sub === 'pending' && (
          <>
          {/* The graph holds its own queue. Both are "things FlowAgent wants to
              keep, pending your decision", so they belong on one screen —
              splitting them is how 35 items ended up counted here and listed
              nowhere. */}
          <GraphPendingCards onCountChange={setGraphPendingCount} />

          <Resource
            state={pending.state === 'ok' && pending.data.length === 0
              ? (graphPendingCount > 0 ? 'ok' : 'empty')
              : pending.state}
            error={pending.error}
            onRetry={pending.reload}
            empty="Nothing waiting on you. FlowAI files suggestions here instead of saving them."
          >
            {pagedPending.slice.map((sug) => (
              <MemoryPermissionCard
                key={sug.id}
                suggestion={sug}
                conflicts={[]}
                busy={busy}
                onSave={(edits) => act(() => flowMemoryApi.approve(sug.id, edits), `Saved — ${sug.title}`)}
                onReject={() => act(() => flowMemoryApi.reject(sug.id), 'Rejected — not saved')}
                onDefer={() => act(() => flowMemoryApi.defer(sug.id, 24), 'Deferred for a day')}
                onMuteCategory={(c) => act(() => flowMemoryApi.setMuted(c, true), `FlowAI will stop suggesting ${CATEGORY_LABEL[c] ?? c}`)}
                onEnableAutosave={(c) => act(
                  () => flowMemoryApi.setAutosave(c, true).then(() => flowMemoryApi.patchSettings({ mode: 'autosave_approved' })),
                  `Autosave on for ${CATEGORY_LABEL[c] ?? c} only`,
                )}
              />
            ))}
                    {pagedPending.needsPaging && (
            <Pagination page={pagedPending.page} pageCount={pagedPending.pageCount} total={pagedPending.total}
                        pageSize={PAGE.pending} onChange={pagedPending.setPage} />
          )}
          </Resource>
          </>
        )}

        {sub === 'topics' && (
          <Resource
            state={topics.state === 'ok' && topics.data.length === 0 ? 'empty' : topics.state}
            error={topics.error}
            onRetry={topics.reload}
            empty="No research topics yet."
          >
            {pagedTopics.slice.map((t) => (
              <div key={t.id} className="rounded-lg px-4 py-3 flex items-start gap-3" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13px] font-semibold text-white/90">{t.name}</span>
                    <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded" style={{ background: 'rgba(255,255,255,0.06)', color: '#a78bfa' }}>
                      {t.category}
                    </span>
                    {t.permissionStatus === 'autosaved' && <span className="text-[9.5px] text-white/35">added by autosave</span>}
                  </div>
                  {t.description && <p className="text-[12px] text-white/60 mt-1">{t.description}</p>}
                  <div className="flex gap-4 mt-1.5 text-[10.5px] text-white/35">
                    <span>{t.status}</span>
                    <span>{t.monitoringEnabled ? 'monitoring on' : 'monitoring off'}</span>
                    <span>added {relative(t.createdAt)}</span>
                  </div>
                </div>
                <button
                  onClick={() => act(() => flowMemoryApi.updateTopic(t.id, { monitoringEnabled: !t.monitoringEnabled }).then(topics.reload), 'Topic updated')}
                  className="text-[11px] px-2 py-1 rounded text-white/50 hover:text-white/80 hover:bg-white/[0.06]"
                >
                  {t.monitoringEnabled ? 'Pause' : 'Resume'}
                </button>
                <button
                  onClick={() => act(() => flowMemoryApi.deleteTopic(t.id).then(topics.reload), 'Topic removed')}
                  className="p-1.5 rounded text-white/40 hover:text-rose-300 hover:bg-white/[0.06]"
                  title="Remove topic"
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              </div>
            ))}
                    {pagedTopics.needsPaging && (
            <Pagination page={pagedTopics.page} pageCount={pagedTopics.pageCount} total={pagedTopics.total}
                        pageSize={PAGE.topics} onChange={pagedTopics.setPage} />
          )}
          </Resource>
        )}

        {sub === 'trends' && (
          <>
            {s && !s.trendSuggestionsEnabled && (
              <div className="rounded-lg px-4 py-2.5 text-[12px] text-white/55" style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}>
                Trend-based topic suggestions are switched off. Turn them back on under Permissions.
              </div>
            )}
            <Resource
              state={trends.state === 'ok' && trends.data.length === 0 ? 'empty' : trends.state}
              error={trends.error}
              onRetry={trends.reload}
              empty="No trends detected yet. FlowAI needs to see a subject recur before suggesting it."
            >
              {pagedTrends.slice.map((t) => (
                <div key={t.subject} className="rounded-lg px-4 py-3" style={{ background: 'rgba(52,211,153,0.05)', border: '1px solid rgba(52,211,153,0.22)' }}>
                  <div className="flex items-center gap-2">
                    <TrendingUp size={13} className="text-emerald-300/70" aria-hidden="true" />
                    <span className="text-[13px] font-semibold text-white/90">New topic detected: {t.subject}</span>
                    <span className="ml-auto text-[10px] text-white/40">confidence {Math.round(t.score * 100)}%</span>
                  </div>
                  <ul className="mt-2 space-y-0.5">
                    {t.reasons.map((r) => <li key={r} className="text-[11.5px] text-white/55">— {r}</li>)}
                  </ul>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button
                      onClick={() => act(
                        () => flowMemoryApi.createTopic({
                          name: t.subject, category: 'market', source: 'trend_detected',
                          status: 'active', monitoringEnabled: true, permissionStatus: 'user_approved',
                          confidenceScore: t.score,
                        }).then(() => { topics.reload(); trends.reload() }),
                        `Topic added — ${t.subject}`,
                      )}
                      disabled={busy}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold disabled:opacity-40"
                      style={{ background: 'rgba(52,211,153,0.15)', border: '1px solid rgba(52,211,153,0.35)', color: '#6ee7b7' }}
                    >
                      <Plus size={12} aria-hidden="true" /> Add Topic
                    </button>
                    <button
                      onClick={() => act(() => flowMemoryApi.declineTrend(t.subject).then(trends.reload), 'Won’t suggest that again')}
                      disabled={busy}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] text-white/55 hover:bg-white/[0.06] disabled:opacity-40"
                      style={{ border: '1px solid rgba(255,255,255,0.12)' }}
                    >
                      <X size={12} aria-hidden="true" /> Not Interested
                    </button>
                    <button
                      onClick={() => trends.reload()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] text-white/45 hover:bg-white/[0.06]"
                      style={{ border: '1px solid rgba(255,255,255,0.10)' }}
                    >
                      <Clock size={12} aria-hidden="true" /> Ask Me Again Later
                    </button>
                  </div>
                </div>
              ))}
                        {pagedTrends.needsPaging && (
              <Pagination page={pagedTrends.page} pageCount={pagedTrends.pageCount} total={pagedTrends.total}
                          pageSize={PAGE.trends} onChange={pagedTrends.setPage} />
            )}
            </Resource>
          </>
        )}

        {sub === 'permissions' && (
          <Resource state={settings.state} error={settings.error} onRetry={settings.reload}>
            {s && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.09em] text-white/35 mb-2">Memory mode</h3>
                  <div className="space-y-1.5">
                    {[
                      ['always_ask',        'Always ask before saving', 'Every suggestion waits for a decision. Autosave categories are ignored.'],
                      ['autosave_approved', 'Autosave approved categories only', 'Only the categories you tick below save without asking.'],
                      ['review_queue',      'Review everything in a pending queue', 'Nothing interrupts you; suggestions collect in Pending review.'],
                    ].map(([mode, label, help]) => (
                      <label key={mode} className="flex items-start gap-2.5 px-3 py-2 rounded-lg cursor-pointer" style={{ background: s.mode === mode ? 'rgba(56,189,248,0.07)' : 'rgba(255,255,255,0.02)', border: `1px solid ${s.mode === mode ? 'rgba(56,189,248,0.3)' : 'rgba(255,255,255,0.07)'}` }}>
                        <input
                          type="radio" name="memory-mode" checked={s.mode === mode}
                          onChange={() => act(() => flowMemoryApi.patchSettings({ mode }).then(settings.reload), 'Memory mode updated')}
                          className="mt-0.5"
                        />
                        <span>
                          <span className="text-[12.5px] font-medium text-white/85 block">{label}</span>
                          <span className="text-[11px] text-white/45">{help}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.09em] text-white/35 mb-1">Autosave by category</h3>
                  <p className="text-[11px] text-white/40 mb-2 leading-relaxed">
                    Each category is independent — switching one on never switches on another.
                    Interpretive categories are absent because they always need a human read.
                  </p>
                  <div className="space-y-1.5">
                    {autosavable.map((c) => (
                      <label key={c.category} className="flex items-center gap-2.5 px-3 py-2 rounded-lg cursor-pointer" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
                        <input
                          type="checkbox"
                          checked={s.autosave?.[c.category] === true}
                          onChange={(e) => act(
                            () => flowMemoryApi.setAutosave(c.category, e.target.checked).then(settings.reload),
                            `Autosave ${e.target.checked ? 'on' : 'off'} for ${CATEGORY_LABEL[c.category]}`,
                          )}
                        />
                        <span className="text-[12.5px] text-white/80">{CATEGORY_LABEL[c.category] ?? c.category}</span>
                        <span className="ml-auto text-[10.5px] text-white/30">{c.domain === 'flow_trade' ? 'Flow Trade' : 'Research'}</span>
                      </label>
                    ))}
                  </div>
                  <button
                    onClick={() => act(() => flowMemoryApi.disableAllAutosave().then(settings.reload), 'All autosave disabled')}
                    className="mt-2 text-[11.5px] text-white/45 hover:text-white/80 underline underline-offset-2"
                  >
                    Never autosave — always ask first
                  </button>
                </div>

                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.09em] text-white/35 mb-2">Notifications</h3>
                  <div className="space-y-1.5">
                    {[
                      ['autosaveConfirmations',   'Show autosave confirmations'],
                      ['revalidationNeeded',      'Notify when strategy memory needs revalidation'],
                      ['newTrendTopic',           'Notify when a new trend topic is detected'],
                      ['strategyUnderperforming', 'Notify when a saved strategy begins underperforming'],
                    ].map(([key, label]) => (
                      <label key={key} className="flex items-center gap-2.5 px-3 py-2 rounded-lg cursor-pointer" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
                        <input
                          type="checkbox"
                          checked={s.notifications?.[key] !== false}
                          onChange={(e) => act(() => flowMemoryApi.patchSettings({ notifications: { [key]: e.target.checked } }).then(settings.reload), 'Notifications updated')}
                        />
                        <span className="text-[12.5px] text-white/80">{label}</span>
                      </label>
                    ))}
                    <label className="flex items-center gap-2.5 px-3 py-2 rounded-lg cursor-pointer" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
                      <input
                        type="checkbox"
                        checked={s.trendSuggestionsEnabled !== false}
                        onChange={(e) => act(() => flowMemoryApi.patchSettings({ trendSuggestionsEnabled: e.target.checked }).then(settings.reload), 'Updated')}
                      />
                      <span className="text-[12.5px] text-white/80">Suggest new topics from my activity</span>
                    </label>
                  </div>
                </div>

                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.09em] text-rose-300/50 mb-2">Privacy controls</h3>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => confirm('Delete ALL Flow Trade memory?\n\nThe audit log keeps a record that this happened.') &&
                        act(() => flowMemoryApi.purge('flow_trade'), 'Flow Trade memory deleted')}
                      className="px-3 py-1.5 rounded-lg text-[12px] text-rose-200/80 hover:bg-rose-500/10"
                      style={{ border: '1px solid rgba(251,113,133,0.28)' }}
                    >
                      Delete all Flow Trade memory
                    </button>
                    <button
                      onClick={() => confirm('Delete ALL research memory and topics?') &&
                        act(() => flowMemoryApi.purge('research'), 'Research memory deleted')}
                      className="px-3 py-1.5 rounded-lg text-[12px] text-rose-200/80 hover:bg-rose-500/10"
                      style={{ border: '1px solid rgba(251,113,133,0.28)' }}
                    >
                      Delete all research memory
                    </button>
                    <button
                      onClick={() => act(() => flowMemoryApi.clearQueue().then(pending.reload), 'Pending queue cleared')}
                      className="px-3 py-1.5 rounded-lg text-[12px] text-white/60 hover:bg-white/[0.06]"
                      style={{ border: '1px solid rgba(255,255,255,0.12)' }}
                    >
                      Clear pending review queue
                    </button>
                  </div>
                </div>
              </div>
            )}
          </Resource>
        )}

        {sub === 'audit' && (
          <Resource
            state={audit.state === 'ok' && audit.data.length === 0 ? 'empty' : audit.state}
            error={audit.error}
            onRetry={audit.reload}
            empty="No memory activity yet."
          >
            <div className="rounded-lg overflow-hidden" style={{ border: '1px solid rgba(255,255,255,0.07)' }}>
              {pagedAudit.slice.map((e, i) => (
                <div key={e.id} className="flex items-start gap-3 px-4 py-2" style={{ background: i % 2 ? 'rgba(255,255,255,0.015)' : 'transparent' }}>
                  <span className="text-[10.5px] text-white/30 w-[92px] flex-shrink-0 pt-0.5">{relative(e.timestamp)}</span>
                  <span
                    className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded flex-shrink-0"
                    style={{
                      background: e.actor === 'user' ? 'rgba(52,211,153,0.12)' : 'rgba(56,189,248,0.12)',
                      color: e.actor === 'user' ? '#6ee7b7' : '#7dd3fc',
                    }}
                  >
                    {e.actor === 'user' ? 'You' : 'FlowAI'}
                  </span>
                  <span className="text-[11.5px] text-white/70 flex-1">
                    {e.action.replace(/_/g, ' ')}
                    {e.reason && <span className="text-white/40"> — {e.reason}</span>}
                  </span>
                </div>
              ))}
            </div>
                    {pagedAudit.needsPaging && (
            <Pagination page={pagedAudit.page} pageCount={pagedAudit.pageCount} total={pagedAudit.total}
                        pageSize={PAGE.audit} onChange={pagedAudit.setPage} />
          )}
          </Resource>
        )}
      </div>
    </div>
  )
}

// src/views/ContentDrafts.jsx
import { useState, useEffect, useRef } from 'react'
import { Copy, Star, Archive, Trash2, FileEdit, ExternalLink, Link, BookOpen, Sparkles, CheckCircle2, RefreshCw, BarChart3, AlertTriangle, Send } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { getDrafts, updateDraft, deleteDraft } from '../store/directContentDraftsStorage.js'
import { getLedger, recordPublish, deleteLedgerEntry, setEntryMetrics, hasMetrics, engagementScore, LEDGER_STORAGE_KEY } from '../lib/content/publishLedger.js'
import { checkBufferStatsAvailability, refreshMetrics } from '../lib/content/bufferMetrics.js'
import { summarizePerformance, MIN_MEASURED } from '../lib/content/performanceContext.js'
import { EmptyState } from '../components/ui/EmptyState.jsx'
import DraftDiff from '../components/ui/DraftDiff.jsx'
import { usePublishFocus, usePublishViewState } from '../context/RouteContextProvider.jsx'
import { useInViewCards } from '../hooks/useInViewCards.js'

const DRAFT_SEEDS = {
  All:       [
    { id: 'wf_linkedin_thought_leader', icon: ExternalLink, label: 'LinkedIn thought-leader post', hint: 'Drafts in your voice' },
    { id: 'wf_instagram_post_builder',  icon: Link,         label: 'Instagram post builder',       hint: 'Caption + hashtag set' },
    { id: 'wf_weekly_brand_engine',     icon: BookOpen,     label: 'Brand voice memo',             hint: 'Tone & style guide' },
  ],
  LinkedIn:  [
    { id: 'wf_linkedin_thought_leader', icon: ExternalLink, label: 'LinkedIn thought-leader post', hint: 'Drafts in your voice' },
    { id: 'wf_weekly_brand_engine',     icon: Sparkles,     label: 'Weekly brand engine',          hint: '5-slide narrative' },
  ],
  Instagram: [
    { id: 'wf_instagram_post_builder',  icon: Link,         label: 'Instagram post builder',       hint: 'Caption + hashtag set' },
    { id: 'wf_visual_post_generator',   icon: Sparkles,     label: 'Visual post generator',        hint: '30s hook + outline' },
  ],
  Blog:      [
    { id: 'wf_notes_to_content_queue',  icon: BookOpen,     label: 'Notes to content queue',       hint: 'H2/H3 + key claims' },
    { id: 'wf_weekly_brand_engine',     icon: BookOpen,     label: 'Brand voice memo',             hint: 'Tone & style guide' },
  ],
  X:         [],
  Replies:   [],
  Starred:   [],
}

const PLATFORM_BADGE = {
  linkedin:  { label: 'LinkedIn',  color: 'bg-blue-500/15 text-blue-400 border border-blue-500/25' },
  instagram: { label: 'Instagram', color: 'bg-pink-500/15 text-pink-400 border border-pink-500/25' },
  x:         { label: 'X / Twitter', color: 'bg-sky-500/15 text-sky-400 border border-sky-500/25' },
  blog:      { label: 'Blog',      color: 'bg-violet-500/15 text-violet-400 border border-violet-500/25' },
  reply:     { label: 'Reply',     color: 'bg-amber-500/15 text-amber-400 border border-amber-500/25' },
}

const FILTERS = ['All', 'LinkedIn', 'Instagram', 'X', 'Blog', 'Replies', 'Starred']

const CHANNEL_BADGE = {
  buffer: { label: 'Buffer', color: 'bg-violet-500/15 text-violet-400 border border-violet-500/25' },
  manual: { label: 'Manual', color: 'bg-white/[0.06] text-white/50 border border-white/[0.1]' },
}

const TIER_CHIP = {
  top:     { label: 'Top',     color: 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25' },
  mid:     { label: 'Mid',     color: 'bg-sky-500/15 text-sky-400 border border-sky-500/25' },
  low:     { label: 'Low',     color: 'bg-orange-500/15 text-orange-400 border border-orange-500/25' },
  unrated: { label: 'Unrated', color: 'bg-white/[0.06] text-white/45 border border-white/[0.1]' },
}

const METRIC_FIELDS = ['likes', 'comments', 'clicks', 'reach']

function platformFilter(filter) {
  if (filter === 'All')      return () => true
  if (filter === 'Starred')  return (d) => d.starred
  if (filter === 'LinkedIn') return (d) => d.platform === 'linkedin'
  if (filter === 'Instagram') return (d) => d.platform === 'instagram'
  if (filter === 'X')        return (d) => d.platform === 'x'
  if (filter === 'Blog')     return (d) => d.platform === 'blog'
  if (filter === 'Replies')  return (d) => d.platform === 'reply'
  return () => true
}

export default function ContentDrafts() {
  const navigate = useNavigate()
  const draftsRef = useRef(null)
  useInViewCards(draftsRef)

  const [drafts, setDrafts]         = useState(() => getDrafts().filter((d) => d.status !== 'archived'))
  const [filter, setFilter]         = useState('All')
  const [selectedId, setSelectedId] = useState(null)
  const [copied, setCopied]         = useState(false)
  const [editBody, setEditBody]     = useState('')
  const [diffMode, setDiffMode]     = useState(false)
  const [view, setView]             = useState('drafts') // 'drafts' | 'published'
  const [ledger, setLedger]         = useState(() => getLedger())
  const [bufferStatus, setBufferStatus] = useState(null) // { available, reason } | null while probing
  const [refreshState, setRefreshState] = useState({ busy: false, result: null })

  // Reload on storage events (e.g. workflow run just added drafts / a publish landed)
  useEffect(() => {
    function onStorage(e) {
      if (e.key === 'flowagent.contentDrafts') {
        setDrafts(getDrafts().filter((d) => d.status !== 'archived'))
      }
      if (e.key === LEDGER_STORAGE_KEY) {
        setLedger(getLedger())
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // Probe Buffer analytics availability when the Published tab opens (cached 10 min)
  useEffect(() => {
    if (view !== 'published') return
    let alive = true
    checkBufferStatsAvailability()
      .then((s) => { if (alive) setBufferStatus(s) })
      .catch(() => { if (alive) setBufferStatus({ available: false, reason: 'Availability check failed.' }) })
    return () => { alive = false }
  }, [view])

  async function handleRefreshMetrics() {
    setRefreshState({ busy: true, result: null })
    try {
      const result = await refreshMetrics()
      setRefreshState({ busy: false, result })
      setBufferStatus({ available: result.available, reason: result.available ? null : result.reason })
      setLedger(getLedger())
    } catch (e) {
      setRefreshState({ busy: false, result: { available: false, reason: e?.message || 'Refresh failed.' } })
    }
  }

  function handleMarkPublished(draft) {
    const fullText = [draft.hook, draft.body].filter(Boolean).join('\n\n')
    recordPublish({ draftId: draft.id, text: fullText, channel: 'manual' })
    updateDraft(draft.id, { status: 'posted' })
    setDrafts(getDrafts().filter((d) => d.status !== 'archived'))
    setLedger(getLedger())
  }

  function handleSaveMetrics(entryId, values) {
    setEntryMetrics(entryId, values, 'manual')
    setLedger(getLedger())
  }

  function handleDeleteLedgerEntry(entryId) {
    deleteLedgerEntry(entryId)
    setLedger(getLedger())
  }

  const visible = drafts.filter(platformFilter(filter))
  const selected = visible.find((d) => d.id === selectedId) ?? null

  usePublishFocus({
    type: selected ? 'draft' : null,
    id: selected?.id ?? null,
    label: selected?.title ?? selected?.platform ?? null,
    snippet: (selected?.body ?? selected?.content ?? '').slice(0, 200) || null,
  }, [selected?.id])

  usePublishViewState({
    activeFilter: filter,
    totalDrafts: drafts.length,
  }, [filter, drafts.length])

  // When selection changes, sync edit body and reset diff mode
  useEffect(() => {
    if (selected) setEditBody(selected.body)
    else setEditBody('')
    setDiffMode(false)
  }, [selectedId, selected?.body])

  function handleCopy(text) {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  function handleStar(id, current) {
    updateDraft(id, { starred: !current })
    setDrafts(getDrafts().filter((d) => d.status !== 'archived'))
  }

  function handleArchive(id) {
    updateDraft(id, { status: 'archived' })
    if (selectedId === id) setSelectedId(null)
    setDrafts(getDrafts().filter((d) => d.status !== 'archived'))
  }

  function handleDelete(id) {
    deleteDraft(id)
    if (selectedId === id) setSelectedId(null)
    setDrafts(getDrafts().filter((d) => d.status !== 'archived'))
  }

  function handleSaveEdit() {
    if (!selected) return
    updateDraft(selected.id, { body: editBody })
    setDrafts(getDrafts().filter((d) => d.status !== 'archived'))
  }

  const badgeCount = (f) => {
    if (f === 'All') return drafts.length
    if (f === 'Starred') return drafts.filter((d) => d.starred).length
    return drafts.filter(platformFilter(f)).length
  }

  return (
    <div
      className="flex flex-col h-full"
      style={{ background: 'radial-gradient(ellipse 40% 20% at 50% 0%, rgba(217,70,239,0.06) 0%, transparent 70%)' }}
    >
      {/* Header */}
      <div className="px-6 pt-6 pb-3 flex-shrink-0">
        <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
          <FileEdit size={20} className="text-[color:var(--color-creator)]" aria-hidden="true" />
          Flow Drafts
        </h1>
        <p className="text-sm text-[color:var(--color-text-tertiary)] mt-1">
          Short-form content generated by your workflows — copy, edit, and post.
        </p>
        {/* View tabs */}
        <div className="mt-3 inline-flex rounded-lg border border-[color:var(--color-border-subtle)] bg-white/[0.02] p-0.5">
          {[
            { id: 'drafts',    label: 'Drafts',    count: drafts.length },
            { id: 'published', label: 'Published', count: ledger.length },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setView(t.id)}
              className={`text-[11.5px] px-3 py-1 rounded-md transition-colors ${
                view === t.id
                  ? 'bg-white/[0.08] text-[color:var(--color-text-primary)]'
                  : 'text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)]'
              }`}
            >
              {t.label}
              {t.count > 0 && <span className="ml-1.5 opacity-60">{t.count}</span>}
            </button>
          ))}
        </div>
      </div>

      {view === 'published' ? (
        <PublishedPanel
          entries={ledger}
          bufferStatus={bufferStatus}
          refreshState={refreshState}
          onRefresh={handleRefreshMetrics}
          onSaveMetrics={handleSaveMetrics}
          onDeleteEntry={handleDeleteLedgerEntry}
          onGoToDrafts={() => setView('drafts')}
        />
      ) : (
      <>
      {/* Filter chips */}
      <div className="px-6 pb-3 flex-shrink-0 flex items-center gap-2 flex-wrap">
        {FILTERS.map((f) => {
          const count = badgeCount(f)
          return (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`text-[11.5px] px-3 py-1 rounded-full border transition-colors ${
                filter === f
                  ? 'text-[color:var(--color-text-primary)] border-[color:var(--color-accent-primary)]'
                  : 'text-[color:var(--color-text-tertiary)] border-[color:var(--color-border-subtle)] hover:border-[color:var(--color-border-default)] hover:text-[color:var(--color-text-secondary)]'
              }`}
              style={filter === f ? { background: 'var(--color-accent-primary)', opacity: 0.85 } : undefined}
            >
              {f}
              {count > 0 && <span className="ml-1.5 opacity-60">{count}</span>}
            </button>
          )
        })}
      </div>

      {/* Content area */}
      <div className="flex-1 min-h-0 flex">
        {/* List */}
        <div ref={draftsRef} className={`flex-shrink-0 overflow-y-auto ${selected ? 'w-[380px]' : 'w-full max-w-2xl'} px-6 pb-6 flex flex-col gap-3`}>
          {visible.length === 0 ? (
            <EmptyState
              icon={FileEdit}
              title={filter === 'All' ? 'No drafts yet' : `No ${filter} drafts yet`}
              body={filter === 'All'
                ? 'Drafts created by content workflows land here. Pick a starter, or browse the full library.'
                : `Run a ${filter} workflow to populate this view.`}
              action={
                (DRAFT_SEEDS[filter] ?? DRAFT_SEEDS['All']).length > 0 ? (
                  <div className="flex flex-col items-stretch gap-2 w-[320px] mx-auto">
                    {(DRAFT_SEEDS[filter] ?? DRAFT_SEEDS['All']).map(s => (
                      <button
                        key={s.id}
                        onClick={() => navigate(`/workflows?run=${s.id}`)}
                        className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/[0.12] transition-colors text-left"
                      >
                        <s.icon size={14} className="text-[color:var(--color-accent-primary)] flex-shrink-0" />
                        <div className="min-w-0">
                          <div className="text-[12px] text-white/85 font-medium truncate">{s.label}</div>
                          <div className="text-[11px] text-white/40 truncate">{s.hint}</div>
                        </div>
                      </button>
                    ))}
                    <button
                      onClick={() => navigate('/workflows')}
                      className="text-[11px] text-white/45 hover:text-white/70 mt-1"
                    >
                      Browse all workflows →
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => navigate('/workflows')}
                    className="text-[11px] text-white/45 hover:text-white/70"
                  >
                    Browse all workflows →
                  </button>
                )
              }
            />
          ) : (
            visible.map((draft) => {
              const badge = PLATFORM_BADGE[draft.platform] ?? PLATFORM_BADGE.blog
              const isSelected = draft.id === selectedId
              const fullText = [draft.hook, draft.body].filter(Boolean).join('\n\n')
              return (
                <div
                  key={draft.id}
                  data-fm-entity="content-draft"
                  data-fm-entity-id={draft.id}
                  data-fm-entity-label={draft.title || draft.kind}
                  onClick={() => setSelectedId(isSelected ? null : draft.id)}
                  className={`canvas-card rounded-lg p-4 cursor-pointer transition-colors border ${
                    isSelected
                      ? 'border-[color:var(--color-accent-primary)] bg-[color:var(--color-bg-glass-strong)]'
                      : 'border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-glass)] hover:bg-[color:var(--color-bg-glass-strong)]'
                  }`}
                >
                  {/* Top row */}
                  <div className="flex items-center gap-2 mb-2">
                    <span className={`text-[10px] font-medium px-2 py-0.5 rounded ${badge.color}`}>
                      {badge.label}
                    </span>
                    {draft.status === 'posted' && (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                        Posted
                      </span>
                    )}
                    {draft.starred && <Star size={11} className="text-amber-400 fill-amber-400 flex-shrink-0" />}
                    <span className="text-[10px] text-[color:var(--color-text-quaternary)] ml-auto flex-shrink-0">
                      {new Date(draft.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                    </span>
                  </div>

                  {/* Hook */}
                  {draft.hook && (
                    <p className="text-[12.5px] font-medium text-[color:var(--color-text-primary)] leading-snug mb-1 line-clamp-2">
                      {draft.hook}
                    </p>
                  )}

                  {/* Body preview */}
                  <p className="text-[11.5px] text-[color:var(--color-text-tertiary)] leading-relaxed line-clamp-2">
                    {draft.body?.slice(0, 120)}{draft.body?.length > 120 ? '…' : ''}
                  </p>

                  {/* Bottom row */}
                  <div className="flex items-center gap-2 mt-3 pt-2 border-t border-[color:var(--color-border-subtle)]">
                    <span className="text-[10px] text-[color:var(--color-text-quaternary)] flex-1">
                      {fullText.length} chars · from {draft.workflowName || 'workflow'}
                    </span>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleCopy(fullText) }}
                      className="p-1 rounded text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)] transition-colors"
                      title="Copy"
                    >
                      <Copy size={12} />
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); if (draft.status !== 'posted') handleMarkPublished(draft) }}
                      className={`p-1 rounded transition-colors ${draft.status === 'posted' ? 'text-emerald-400 cursor-default' : 'text-[color:var(--color-text-tertiary)] hover:text-emerald-400'}`}
                      title={draft.status === 'posted' ? 'Already marked as published' : 'Mark as published manually (adds to the Published ledger)'}
                    >
                      <CheckCircle2 size={12} />
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleStar(draft.id, draft.starred) }}
                      className="p-1 rounded transition-colors"
                      title={draft.starred ? 'Unstar' : 'Star'}
                    >
                      <Star size={12} className={draft.starred ? 'text-amber-400 fill-amber-400' : 'text-[color:var(--color-text-tertiary)] hover:text-amber-400'} />
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleArchive(draft.id) }}
                      className="p-1 rounded text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors"
                      title="Archive"
                    >
                      <Archive size={12} />
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDelete(draft.id) }}
                      className="p-1 rounded text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-danger)] transition-colors"
                      title="Delete"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Detail panel */}
        {selected && (
          <div className="flex-1 min-w-0 border-l border-[color:var(--color-border-subtle)] px-6 pb-6 overflow-y-auto">
            <div className="pt-2 pb-4 flex items-center gap-3">
              <span className={`text-[10px] font-medium px-2 py-0.5 rounded ${(PLATFORM_BADGE[selected.platform] ?? PLATFORM_BADGE.blog).color}`}>
                {(PLATFORM_BADGE[selected.platform] ?? PLATFORM_BADGE.blog).label}
              </span>
              <span className="text-[11px] text-[color:var(--color-text-quaternary)]">
                {new Date(selected.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
              </span>
              <span className="text-[11px] text-[color:var(--color-text-quaternary)] ml-auto">
                {editBody.length} chars
              </span>
            </div>

            {selected.hook && (
              <div className="mb-3">
                <div className="text-[10px] uppercase tracking-wider text-[color:var(--color-text-quaternary)] mb-1">Hook</div>
                <p className="text-[13px] font-medium text-[color:var(--color-text-primary)] leading-snug">{selected.hook}</p>
              </div>
            )}

            <div className="mb-4">
              <div className="flex items-center justify-between mb-1">
                <div className="text-[10px] uppercase tracking-wider text-[color:var(--color-text-quaternary)]">
                  Body {diffMode ? '— diff view' : '(editable)'}
                </div>
                {editBody !== selected.body && (
                  <button
                    onClick={() => setDiffMode(v => !v)}
                    className="text-[10px] px-2 py-0.5 rounded border transition-colors"
                    style={diffMode
                      ? { background: 'rgba(99,102,241,0.15)', color: 'rgb(165,180,252)', borderColor: 'rgba(99,102,241,0.35)' }
                      : { background: 'transparent', color: 'rgba(255,255,255,0.35)', borderColor: 'rgba(255,255,255,0.12)' }
                    }
                  >
                    {diffMode ? 'Edit' : 'Diff'}
                  </button>
                )}
              </div>
              {diffMode
                ? <DraftDiff original={selected.body} revised={editBody} />
                : (
                  <textarea
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    rows={10}
                    className="w-full px-3 py-2 rounded-lg text-[12.5px] text-[color:var(--color-text-primary)] bg-[color:var(--color-surface-inset)] border border-[color:var(--color-border-default)] focus:outline-none focus:border-[color:var(--color-accent-primary)] font-mono resize-none leading-relaxed"
                    style={{ fontFamily: 'var(--font-mono, monospace)' }}
                  />
                )
              }
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button aria-label="Copy"
                onClick={() => handleCopy([selected.hook, editBody].filter(Boolean).join('\n\n'))}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium transition-colors"
                style={{ background: 'rgba(99,102,241,0.15)', color: 'rgb(165,180,252)', border: '1px solid rgba(99,102,241,0.25)' }}
              >
                <Copy size={12} />
                {copied ? 'Copied!' : 'Copy all'}
              </button>
              {editBody !== selected.body && (
                <button
                  onClick={handleSaveEdit}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-[color:var(--color-bg-glass)] border border-[color:var(--color-border-default)] text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)] transition-colors"
                >
                  Save edits
                </button>
              )}
              <button aria-label="Favourite"
                onClick={() => handleStar(selected.id, selected.starred)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-[color:var(--color-bg-glass)] border border-[color:var(--color-border-default)] text-[color:var(--color-text-secondary)] hover:text-amber-400 transition-colors"
              >
                <Star size={12} className={selected.starred ? 'fill-amber-400 text-amber-400' : ''} />
                {selected.starred ? 'Starred' : 'Star'}
              </button>
              <button
                onClick={() => { if (selected.status !== 'posted') handleMarkPublished(selected) }}
                disabled={selected.status === 'posted'}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors ${
                  selected.status === 'posted'
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400 cursor-default'
                    : 'bg-[color:var(--color-bg-glass)] border-[color:var(--color-border-default)] text-[color:var(--color-text-secondary)] hover:text-emerald-400'
                }`}
                title="Records this draft in the Published ledger so its performance can feed future drafts"
              >
                <CheckCircle2 size={12} />
                {selected.status === 'posted' ? 'Published' : 'Mark published'}
              </button>
              <button
                onClick={() => handleArchive(selected.id)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-[color:var(--color-bg-glass)] border border-[color:var(--color-border-default)] text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors"
              >
                <Archive size={12} />
                Archive
              </button>
            </div>

            {selected.workflowName && (
              <div className="mt-4 pt-3 border-t border-[color:var(--color-border-subtle)]">
                <span className="text-[10.5px] text-[color:var(--color-text-quaternary)]">
                  Generated by: {selected.workflowName}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
      </>
      )}
    </div>
  )
}

// ── Published ledger panel ────────────────────────────────────────────────────

function PublishedPanel({ entries, bufferStatus, refreshState, onRefresh, onSaveMetrics, onDeleteEntry, onGoToDrafts }) {
  const summary = summarizePerformance(entries)
  const r = refreshState.result

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-6">
      <div className="max-w-3xl flex flex-col gap-4">

        {/* Buffer analytics availability + refresh */}
        <div className="canvas-card rounded-lg p-3 border border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-glass)]">
          <div className="flex items-center gap-2 flex-wrap">
            {bufferStatus === null ? (
              <span className="text-[11.5px] text-[color:var(--color-text-tertiary)]">Checking Buffer analytics availability…</span>
            ) : bufferStatus.available ? (
              <span className="text-[11.5px] text-emerald-400/90">Buffer API reachable — metrics can be fetched for Buffer-published posts.</span>
            ) : (
              <span className="inline-flex items-start gap-1.5 text-[11.5px] text-amber-400/90">
                <AlertTriangle size={13} className="flex-shrink-0 mt-0.5" />
                <span>
                  Buffer analytics not available on this token — add metrics manually.
                  {bufferStatus.reason && (
                    <span className="block text-[10.5px] text-[color:var(--color-text-quaternary)] mt-0.5">{bufferStatus.reason}</span>
                  )}
                </span>
              </span>
            )}
            <button aria-label="Refresh"
              onClick={onRefresh}
              disabled={refreshState.busy}
              className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-[color:var(--color-bg-glass)] border border-[color:var(--color-border-default)] text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)] transition-colors disabled:opacity-50"
            >
              <RefreshCw size={12} className={refreshState.busy ? 'animate-spin' : ''} />
              {refreshState.busy ? 'Refreshing…' : 'Refresh metrics'}
            </button>
          </div>
          {r && r.available && (
            <div className="text-[10.5px] text-[color:var(--color-text-quaternary)] mt-1.5">
              {r.attempted === 0
                ? 'No Buffer-published posts from the last 30 days to check.'
                : `Checked ${r.attempted} Buffer post${r.attempted === 1 ? '' : 's'} — ${r.updated} updated${r.noStats ? `, ${r.noStats} without stats` : ''}${r.failed ? `, ${r.failed} failed` : ''}.`}
            </div>
          )}
        </div>

        {/* What's working */}
        <WhatsWorking summary={summary} />

        {/* Ledger list */}
        {entries.length === 0 ? (
          <EmptyState
            icon={Send}
            title="Nothing published yet"
            body="Posts sent via Buffer are recorded here automatically. For anything you post by hand, use the green check on a draft — then add its metrics to close the loop."
            action={
              <button onClick={onGoToDrafts} className="text-[11px] text-white/45 hover:text-white/70">
                Back to drafts →
              </button>
            }
          />
        ) : (
          entries.map((entry) => (
            <LedgerEntryCard key={entry.id} entry={entry} onSaveMetrics={onSaveMetrics} onDeleteEntry={onDeleteEntry} />
          ))
        )}
      </div>
    </div>
  )
}

function WhatsWorking({ summary }) {
  const { measuredCount, enough, topPosts, byWeekday, byLengthBand } = summary

  return (
    <div className="canvas-card rounded-lg p-4 border border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-glass)]">
      <div className="flex items-center gap-2 mb-2">
        <BarChart3 size={14} className="text-[color:var(--color-accent-primary)]" />
        <span className="text-[12.5px] font-medium text-[color:var(--color-text-primary)]">What's working</span>
        <span className="text-[10.5px] text-[color:var(--color-text-quaternary)] ml-auto">
          {measuredCount} measured post{measuredCount === 1 ? '' : 's'}
        </span>
      </div>

      {measuredCount === 0 ? (
        <p className="text-[11.5px] text-[color:var(--color-text-tertiary)] leading-relaxed">
          No measured posts yet. Patterns appear once {MIN_MEASURED} published posts have metrics — nothing is estimated or invented.
        </p>
      ) : !enough ? (
        <p className="text-[11.5px] text-[color:var(--color-text-tertiary)] leading-relaxed">
          {measuredCount} of {MIN_MEASURED} measured posts — add metrics to {MIN_MEASURED - measuredCount} more to unlock patterns. Until then no conclusions are drawn.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <div className="text-[10px] uppercase tracking-wider text-[color:var(--color-text-quaternary)] mb-1.5">Top posts by engagement</div>
            <div className="flex flex-col gap-1.5">
              {topPosts.map((p, i) => (
                <div key={p.id} className="flex items-center gap-2 text-[11.5px]">
                  <span className="text-[color:var(--color-text-quaternary)] w-4 flex-shrink-0">{i + 1}.</span>
                  <span className="text-[color:var(--color-text-secondary)] truncate flex-1">{p.text || '(no text)'}</span>
                  {p.tier && TIER_CHIP[p.tier] && (
                    <span className={`text-[9.5px] font-medium px-1.5 py-0.5 rounded flex-shrink-0 ${TIER_CHIP[p.tier].color}`}>{TIER_CHIP[p.tier].label}</span>
                  )}
                  <span className="text-[color:var(--color-text-tertiary)] flex-shrink-0">eng {p.score}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[color:var(--color-text-quaternary)] mb-1.5">Avg engagement by weekday</div>
            <div className="flex flex-col gap-1">
              {byWeekday.map((w) => (
                <div key={w.day} className="flex items-center gap-2 text-[11.5px]">
                  <span className="text-[color:var(--color-text-secondary)] w-9">{w.day}</span>
                  <span className="text-[color:var(--color-text-tertiary)]">avg {w.avg}</span>
                  <span className="text-[color:var(--color-text-quaternary)] ml-auto">n={w.n}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[color:var(--color-text-quaternary)] mb-1.5">Avg engagement by length</div>
            <div className="flex flex-col gap-1">
              {byLengthBand.map((b) => (
                <div key={b.band} className="flex items-center gap-2 text-[11.5px]">
                  <span className="text-[color:var(--color-text-secondary)]">{b.label}</span>
                  <span className="text-[color:var(--color-text-quaternary)] ml-auto">avg {b.avg} · n={b.n}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="sm:col-span-2 text-[10px] text-[color:var(--color-text-quaternary)]">
            Computed only from posts with real metrics (engagement = likes + comments + clicks).
          </div>
        </div>
      )}
    </div>
  )
}

function LedgerEntryCard({ entry, onSaveMetrics, onDeleteEntry }) {
  const [formOpen, setFormOpen] = useState(false)
  const [values, setValues] = useState({})
  const measured = hasMetrics(entry)
  const tier = entry.performanceTier ? TIER_CHIP[entry.performanceTier] : null
  const channel = CHANNEL_BADGE[entry.channel] ?? CHANNEL_BADGE.manual

  function openForm() {
    setValues({
      likes:    entry.metrics?.likes    ?? '',
      comments: entry.metrics?.comments ?? '',
      clicks:   entry.metrics?.clicks   ?? '',
      reach:    entry.metrics?.reach    ?? '',
    })
    setFormOpen(true)
  }

  function save() {
    onSaveMetrics(entry.id, values)
    setFormOpen(false)
  }

  return (
    <div className="canvas-card rounded-lg p-4 border border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-glass)]">
      <div className="flex items-center gap-2 mb-2">
        <span className={`text-[10px] font-medium px-2 py-0.5 rounded ${channel.color}`}>{channel.label}</span>
        {tier && <span className={`text-[10px] font-medium px-2 py-0.5 rounded ${tier.color}`}>{tier.label}</span>}
        <span className="text-[10px] text-[color:var(--color-text-quaternary)] ml-auto flex-shrink-0">
          {new Date(entry.publishedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
        </span>
      </div>

      <p className="text-[11.5px] text-[color:var(--color-text-secondary)] leading-relaxed line-clamp-2 mb-2">
        {entry.text || '(no text recorded)'}
      </p>

      <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-[color:var(--color-border-subtle)]">
        {measured ? (
          <>
            {METRIC_FIELDS.filter((k) => Number.isFinite(entry.metrics?.[k])).map((k) => (
              <span key={k} className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-[color:var(--color-text-tertiary)]">
                {k} {entry.metrics[k]}
              </span>
            ))}
            <span className="text-[10px] text-[color:var(--color-text-quaternary)]">
              eng {engagementScore(entry)} · {entry.metrics?.source === 'buffer' ? 'from Buffer' : 'manual entry'}
            </span>
          </>
        ) : (
          <span className="text-[10.5px] text-[color:var(--color-text-quaternary)]">No metrics yet</span>
        )}
        <button
          onClick={() => (formOpen ? setFormOpen(false) : openForm())}
          className="ml-auto text-[10.5px] px-2 py-0.5 rounded border border-[color:var(--color-border-default)] text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)] transition-colors"
        >
          {formOpen ? 'Close' : measured ? 'Edit metrics' : 'Add metrics'}
        </button>
        <button
          onClick={() => onDeleteEntry(entry.id)}
          className="p-1 rounded text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-danger)] transition-colors"
          title="Remove from ledger"
        >
          <Trash2 size={11} />
        </button>
      </div>

      {formOpen && (
        <div className="mt-2.5 flex items-end gap-2 flex-wrap">
          {METRIC_FIELDS.map((k) => (
            <label key={k} className="flex flex-col gap-0.5">
              <span className="text-[9.5px] uppercase tracking-wider text-[color:var(--color-text-quaternary)]">{k}</span>
              <input
                type="number"
                min="0"
                value={values[k]}
                onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}
                className="w-20 px-2 py-1 rounded text-[11.5px] text-[color:var(--color-text-primary)] bg-[color:var(--color-surface-inset)] border border-[color:var(--color-border-default)] focus:outline-none focus:border-[color:var(--color-accent-primary)]"
              />
            </label>
          ))}
          <button
            onClick={save}
            className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors"
            style={{ background: 'rgba(99,102,241,0.15)', color: 'rgb(165,180,252)', border: '1px solid rgba(99,102,241,0.25)' }}
          >
            Save metrics
          </button>
        </div>
      )}
    </div>
  )
}

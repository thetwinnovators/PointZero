// src/views/Yesterday.jsx
// Yesterday view — timeline of everything that happened in the last 24-hour day window.

import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  Zap, FileText, BookOpen, MessageSquare, Bookmark,
  Clock, CheckCircle2, XCircle, ArrowLeft,
} from 'lucide-react'
import { getExecutions } from './workflows/executionStorage.js'
import { getDrafts } from '../store/directContentDraftsStorage.js'

// ── Date helpers ──────────────────────────────────────────────────────────────

function getYesterdayWindow() {
  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const end   = todayStart.getTime()   // today 00:00 local (exclusive upper bound)
  const start = end - 86_400_000       // yesterday 00:00 local (inclusive lower bound)
  return { start, end }
}

function toMs(v) {
  if (!v) return 0
  if (typeof v === 'number') return v
  const ms = Date.parse(v)
  return isNaN(ms) ? 0 : ms
}

function readMainStore() {
  try {
    return JSON.parse(localStorage.getItem('flowagent.v1') ?? '{}')
  } catch {
    return {}
  }
}

// ── Icon / color config ───────────────────────────────────────────────────────

const ENTRY_META = {
  workflow_run:  { Icon: Zap,            color: '#6366f1' },
  draft:         { Icon: FileText,       color: '#a855f7' },
  document:      { Icon: BookOpen,       color: '#06b6d4' },
  conversation:  { Icon: MessageSquare,  color: '#3b82f6' },
  save:          { Icon: Bookmark,       color: '#14b8a6' },
}

// ── Main component ────────────────────────────────────────────────────────────

export default function Yesterday() {
  const { start, end } = useMemo(getYesterdayWindow, [])

  const entries = useMemo(() => {
    const all = []

    // 1 · Workflow executions
    const executions = getExecutions()
    for (const exec of (Array.isArray(executions) ? executions : [])) {
      const ts = exec.startedAt ?? 0
      if (ts >= start && ts < end) {
        all.push({
          type:     'workflow_run',
          id:       exec.id,
          ts,
          title:    exec.workflowName ?? exec.workflowId ?? 'Workflow',
          subtitle: exec.status === 'success' ? 'Completed' : exec.status === 'failed' ? 'Failed' : exec.status,
          status:   exec.status,
          to:       '/workflows',
          color:    exec.status === 'failed' ? '#f43f5e' : '#6366f1',
        })
      }
    }

    // 2 · Content drafts
    const drafts = getDrafts()
    for (const draft of (Array.isArray(drafts) ? drafts : [])) {
      const ts = toMs(draft.createdAt)
      if (ts >= start && ts < end) {
        all.push({
          type:     'draft',
          id:       draft.id,
          ts,
          title:    draft.hook || draft.workflowName || 'Content draft',
          subtitle: draft.platform ?? 'draft',
          to:       '/content-drafts',
          color:    '#a855f7',
        })
      }
    }

    // 3 · Main store: documents, conversations, saves
    const store = readMainStore()

    for (const doc of Object.values(store.documents ?? {})) {
      const ts = toMs(doc.createdAt)
      if (ts >= start && ts < end) {
        all.push({
          type:     'document',
          id:       doc.id,
          ts,
          title:    doc.title || 'Untitled document',
          subtitle: doc.sourceType ?? 'document',
          to:       `/documents/${doc.id}`,
          color:    '#06b6d4',
        })
      }
    }

    for (const conv of Object.values(store.conversations ?? {})) {
      const ts = toMs(conv.updatedAt)
      if (ts >= start && ts < end) {
        all.push({
          type:     'conversation',
          id:       conv.id,
          ts,
          title:    conv.title || 'Chat',
          subtitle: 'Chat updated',
          to:       `/chat/${conv.id}`,
          color:    '#3b82f6',
        })
      }
    }

    for (const [contentId, save] of Object.entries(store.saves ?? {})) {
      const ts = toMs(save.savedAt)
      if (ts >= start && ts < end) {
        all.push({
          type:     'save',
          id:       contentId,
          ts,
          title:    save.item?.title ?? save.item?.name ?? 'Saved item',
          subtitle: 'Saved to Knowledge Base',
          to:       '/memory',
          color:    '#14b8a6',
        })
      }
    }

    return all.sort((a, b) => b.ts - a.ts)
  }, [start, end])

  const dateLabel = new Date(start).toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long',
  })

  return (
    <div className="flex flex-col h-full overflow-y-auto px-6 py-6 max-w-2xl mx-auto w-full">

      {/* Header */}
      <div className="flex items-center gap-3 mb-8">
        <Link
          to="/"
          className="p-1.5 rounded-lg hover:bg-white/[0.06] transition-colors text-white/40 hover:text-white/80"
          aria-label="Back"
        >
          <ArrowLeft size={16} />
        </Link>
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Yesterday</h1>
          <p className="text-[13px] text-white/40">{dateLabel}</p>
        </div>
      </div>

      {/* Empty state */}
      {entries.length === 0 && (
        <div className="flex flex-col items-center justify-center flex-1 gap-3 text-white/25 py-20">
          <Clock size={32} />
          <p className="text-[14px]">Nothing recorded yesterday</p>
          <p className="text-[12px] text-white/20">Run a workflow, write a draft, or save an article today — it'll show here tomorrow.</p>
        </div>
      )}

      {/* Timeline */}
      {entries.length > 0 && (
        <>
          <div className="relative">
            {/* Connecting line */}
            <div className="absolute left-[18px] top-4 bottom-4 w-px bg-white/[0.07]" />

            <div className="flex flex-col">
              {entries.map((entry, i) => {
                const meta = ENTRY_META[entry.type] ?? ENTRY_META.document
                const color = entry.color ?? meta.color
                const Icon = meta.Icon
                const time = new Date(entry.ts).toLocaleTimeString('en-GB', {
                  hour: '2-digit', minute: '2-digit',
                })

                return (
                  <Link
                    key={`${entry.id}-${i}`}
                    to={entry.to}
                    className="relative flex items-start gap-4 py-3 group"
                  >
                    {/* Dot */}
                    <div
                      className="relative z-10 w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0"
                      style={{ background: `${color}15`, border: `1px solid ${color}30` }}
                    >
                      <Icon size={14} style={{ color }} />
                    </div>

                    {/* Text */}
                    <div className="flex-1 min-w-0 pt-1.5">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-[13px] font-medium text-white/80 group-hover:text-white transition-colors truncate">
                          {entry.title}
                        </span>
                        {entry.type === 'workflow_run' && entry.status === 'success' && (
                          <CheckCircle2 size={12} className="text-emerald-400 flex-shrink-0" />
                        )}
                        {entry.type === 'workflow_run' && entry.status === 'failed' && (
                          <XCircle size={12} className="text-rose-400 flex-shrink-0" />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-white/30">
                        <span className="capitalize">{entry.subtitle}</span>
                        <span>·</span>
                        <span>{time}</span>
                      </div>
                    </div>
                  </Link>
                )
              })}
            </div>
          </div>

          {/* Footer */}
          <p className="mt-6 text-[12px] text-white/20 text-center">
            {entries.length} {entries.length === 1 ? 'item' : 'items'} recorded yesterday
          </p>
        </>
      )}
    </div>
  )
}

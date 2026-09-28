// src/flow-memory/MemoryPermissionCard.jsx
//
// The permission card. This is the moment the user decides whether FlowAI gets
// to remember something, so it has to answer three questions without being
// asked: what exactly will be saved, why FlowAI thinks it is useful, and how
// good the evidence is. Nothing is written until a button here is pressed.

import { useState } from 'react'
import { Brain, Check, Pencil, X, Clock, BellOff, Zap, AlertTriangle } from 'lucide-react'
import { CATEGORY_LABEL, CONFIDENCE_STYLE } from './api.js'

export default function MemoryPermissionCard({
  suggestion,
  conflicts = [],
  onSave,
  onReject,
  onDefer,
  onMuteCategory,
  onEnableAutosave,
  busy = false,
  /** Narrow surfaces (the side chat panel) get tighter padding and hide the
   *  validation metric row — the decision is the same, the room is not. */
  compact = false,
}) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle]     = useState(suggestion.title)
  const [content, setContent] = useState(suggestion.content)

  const conf   = CONFIDENCE_STYLE[suggestion.confidence?.level] ?? CONFIDENCE_STYLE.experimental
  const isTrade = suggestion.domain === 'flow_trade'
  const accent  = isTrade ? '#38bdf8' : '#a78bfa'
  const edited  = title !== suggestion.title || content !== suggestion.content
  const pad     = compact ? 'px-3' : 'px-4'
  // Conflicts may arrive on the suggestion itself (from the queue) or as a
  // prop (when the caller has already resolved them).
  const conflictIds = conflicts.length ? conflicts : (suggestion.conflictsWith ?? [])

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.10)' }}
    >
      {/* Header — what area of memory this would join */}
      <div
        className={`flex items-center gap-2 ${pad} py-2.5`}
        style={{ background: `${accent}14`, borderBottom: '1px solid rgba(255,255,255,0.07)' }}
      >
        <Brain size={13} style={{ color: accent }} aria-hidden="true" />
        <span className="text-[11px] font-semibold tracking-wide" style={{ color: accent }}>
          Save to {isTrade ? 'Flow Trade' : 'Research'} Memory?
        </span>
        <span
          className="ml-auto text-[10px] font-semibold px-2 py-0.5 rounded"
          style={{ background: conf.bg, color: conf.color }}
        >
          {conf.label}
        </span>
      </div>

      <div className={`${pad} py-3.5 space-y-3`}>
        <div>
          <div className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-white/30 mb-1">
            {CATEGORY_LABEL[suggestion.category] ?? suggestion.category}
          </div>
          {editing ? (
            <div className="space-y-2">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                aria-label="Memory title"
                className="w-full rounded-lg px-3 py-2 text-[13px] font-semibold text-white/90 outline-none"
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.14)' }}
              />
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={4}
                aria-label="Memory content"
                className="w-full resize-y rounded-lg px-3 py-2 text-[12.5px] leading-relaxed text-white/80 outline-none"
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.14)' }}
              />
            </div>
          ) : (
            <>
              <p className="text-[13.5px] font-semibold text-white/90 leading-snug">{title}</p>
              <p className="text-[12.5px] text-white/65 leading-relaxed mt-1">{content}</p>
            </>
          )}
        </div>

        {/* Why FlowAI thinks this is worth keeping */}
        {suggestion.rationale && (
          <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(255,255,255,0.025)' }}>
            <div className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-white/30 mb-1">Why this is useful</div>
            <p className="text-[11.5px] text-white/60 leading-relaxed">{suggestion.rationale}</p>
          </div>
        )}

        {/* The evidence, stated plainly so the confidence label is checkable */}
        {(suggestion.evidenceSummary || suggestion.validation) && (
          <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(255,255,255,0.025)' }}>
            <div className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-white/30 mb-1">Evidence</div>
            <p className="text-[11.5px] text-white/60 leading-relaxed">
              {suggestion.evidenceSummary || suggestion.confidence?.explanation}
            </p>
            {suggestion.validation && !compact && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5">
                {[
                  ['Samples',       suggestion.validation.sampleSize],
                  ['Win rate',      suggestion.validation.winRate != null ? `${Math.round(suggestion.validation.winRate * 100)}%` : null],
                  ['Profit factor', suggestion.validation.profitFactor?.toFixed?.(2)],
                  ['Max drawdown',  suggestion.validation.maxDrawdown?.toFixed?.(2)],
                ].filter(([, v]) => v != null && v !== '').map(([k, v]) => (
                  <span key={k} className="text-[10.5px] text-white/45">
                    {k}: <span className="text-white/70 font-medium">{v}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* A contradiction is never resolved silently — the user picks. */}
        {conflictIds.length > 0 && (
          <div
            className="rounded-lg px-3 py-2"
            style={{ background: 'rgba(251,191,36,0.07)', border: '1px solid rgba(251,191,36,0.25)' }}
          >
            <div className="flex items-center gap-1.5 mb-1">
              <AlertTriangle size={11} className="text-amber-300/80" aria-hidden="true" />
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-amber-300/80">
                Conflicts with {conflictIds.length === 1 ? 'a saved memory' : `${conflictIds.length} saved memories`}
              </span>
            </div>
            {conflicts.map((c) => (
              <p key={c.id} className="text-[11.5px] text-white/65 leading-relaxed">“{c.content}”</p>
            ))}
            <p className="text-[11px] text-amber-200/60 leading-relaxed mt-1.5">
              Consider editing this into a conditional exception rather than letting both rules stand.
            </p>
          </div>
        )}
      </div>

      {/* Saving a trading insight is not an execution decision. Stating that on
          the card is the point where the confusion would otherwise start. */}
      {isTrade && (
        <div className={`${pad} pb-3 -mt-1`}>
          <p className="text-[11px] text-white/40 leading-relaxed">
            Saving this records what FlowAI has learned. It does <span className="text-white/65 font-medium">not</span> grant
            Autopilot permission — a strategy still has to earn its place on the validation ladder and be
            approved for Autopilot separately.
          </p>
        </div>
      )}

      {/* Actions — every option the spec requires, and no default that saves. */}
      <div className={`${pad} py-3 flex flex-wrap items-center gap-2`} style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
        <button aria-label="Confirm"
          onClick={() => onSave?.(edited ? { title, content } : undefined)}
          disabled={busy}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold disabled:opacity-40 transition-opacity"
          style={{ background: 'rgba(52,211,153,0.15)', border: '1px solid rgba(52,211,153,0.35)', color: '#6ee7b7' }}
        >
          <Check size={12} aria-hidden="true" /> {edited ? 'Save Edited' : 'Save'}
        </button>

        <button aria-label="Edit"
          onClick={() => setEditing((v) => !v)}
          disabled={busy}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium text-white/70 disabled:opacity-40 hover:bg-white/[0.06] transition-colors"
          style={{ border: '1px solid rgba(255,255,255,0.14)' }}
        >
          <Pencil size={12} aria-hidden="true" /> {editing ? 'Done editing' : 'Edit'}
        </button>

        <button
          onClick={() => onDefer?.()}
          disabled={busy}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium text-white/55 disabled:opacity-40 hover:bg-white/[0.06] transition-colors"
          style={{ border: '1px solid rgba(255,255,255,0.10)' }}
        >
          <Clock size={12} aria-hidden="true" /> Not Now
        </button>

        <button
          onClick={() => onReject?.()}
          disabled={busy}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium text-white/55 disabled:opacity-40 hover:bg-white/[0.06] transition-colors"
          style={{ border: '1px solid rgba(255,255,255,0.10)' }}
        >
          <X size={12} aria-hidden="true" /> Reject
        </button>

        <div className="w-full flex flex-wrap gap-2 mt-1">
          <button
            onClick={() => onMuteCategory?.(suggestion.category)}
            disabled={busy}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] text-white/40 disabled:opacity-40 hover:text-white/70 transition-colors"
          >
            <BellOff size={11} aria-hidden="true" /> Do not save this type
          </button>
          <button
            onClick={() => onEnableAutosave?.(suggestion.category)}
            disabled={busy}
            title={`FlowAI will save future ${CATEGORY_LABEL[suggestion.category] ?? suggestion.category} items without asking. No other category is affected.`}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] text-white/40 disabled:opacity-40 hover:text-white/70 transition-colors"
          >
            <Zap size={11} aria-hidden="true" /> Always autosave {CATEGORY_LABEL[suggestion.category] ?? 'this category'}
          </button>
        </div>
      </div>
    </div>
  )
}

// src/components/moneyFlow/ProposedReplanModal.jsx
// Pure presentational component — NO store calls, NO side effects.
// The CALLER is responsible for wiring onApply / onReject to store actions.
//
// Anti-pattern #126: replans are NEVER applied silently — this modal is the
// mandatory "Apply" gate before any plan mutation reaches the store.

import { X, Plus, Minus, Edit3, Check } from 'lucide-react'

const TEAL = '#2dd4bf'

/**
 * Shows a replan diff and asks the user to apply or reject it.
 *
 * Props:
 *   diff    {object}   — ReplanDiff from computeReplanDiff()
 *   trigger {string}   — human-readable reason the replan was triggered
 *                        (e.g. "Off track by 15% this month")
 *   onApply {Function} — called when the user clicks "Apply changes"; the
 *                        caller is responsible for calling applyReplanDiff()
 *                        and persisting the result
 *   onReject {Function} — called when the user dismisses; no plan changes
 */
export default function ProposedReplanModal({ diff, trigger, onApply, onReject }) {
  // Nothing to show if there is no diff or no actual changes
  if (!diff || !diff.hasChanges) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}
    >
      <div
        className="w-full max-w-md rounded-2xl p-6"
        style={{
          background: 'rgba(15,8,30,0.97)',
          border: '1px solid rgba(255,255,255,0.10)',
          boxShadow: '0 32px 80px rgba(0,0,0,0.75)',
        }}
      >
        {/* ── Header ── */}
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-[17px] font-semibold text-white/90">
            Proposed plan update
          </h2>
          <button
            onClick={onReject}
            className="text-white/30 hover:text-white/70 transition-colors"
            aria-label="Dismiss"
          >
            <X size={16} />
          </button>
        </div>

        {/* ── Trigger reason ── */}
        {trigger && (
          <p className="text-xs text-white/40 mb-4">{trigger}</p>
        )}

        {/* ── Diff list ── */}
        <div className="space-y-2 mb-5 max-h-64 overflow-y-auto pr-1">

          {/* Added items */}
          {diff.itemsAdded.map((item, i) => (
            <div key={`added-${i}`} className="flex items-center gap-2 text-sm">
              <Plus size={13} style={{ color: '#86efac', flexShrink: 0 }} />
              <span className="text-white/70">{item.label}</span>
              {item.dollars > 0 && (
                <span className="ml-auto text-white/35 text-xs">
                  ${Math.round(item.dollars)}/mo
                </span>
              )}
            </div>
          ))}

          {/* Removed items */}
          {diff.itemsRemoved.map((item, i) => (
            <div key={`removed-${i}`} className="flex items-center gap-2 text-sm">
              <Minus size={13} style={{ color: '#fca5a5', flexShrink: 0 }} />
              <span className="text-white/50 line-through">{item.label}</span>
            </div>
          ))}

          {/* Modified items */}
          {diff.itemsModified.map((item, i) => (
            <div key={`modified-${i}`} className="flex items-center gap-2 text-sm">
              <Edit3 size={13} style={{ color: '#fde68a', flexShrink: 0 }} />
              <span className="text-white/70">{item.label}</span>
              {item.before.dollars !== item.after.dollars && (
                <span className="ml-auto text-xs text-white/35">
                  ${Math.round(item.before.dollars)} → ${Math.round(item.after.dollars)}/mo
                </span>
              )}
            </div>
          ))}

          {/* Goal impacts */}
          {diff.goalImpacts.map((impact, i) => (
            <div key={`goal-${i}`} className="flex items-start gap-2 text-sm">
              <Check
                size={13}
                style={{ color: TEAL, flexShrink: 0, marginTop: 2 }}
              />
              <div className="text-white/60 text-xs">
                <span className="font-medium text-white/80">{impact.label}</span>
                {impact.oldDate !== impact.newDate && (
                  <span className="block">
                    {impact.oldDate
                      ? new Date(impact.oldDate).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
                      : 'open'}
                    {' → '}
                    {impact.newDate
                      ? new Date(impact.newDate).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
                      : 'open'}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* ── Actions ── */}
        <div className="flex items-center gap-3 pt-4 border-t border-white/[0.07]">
          <button
            onClick={onApply}
            className="btn btn-teal flex-1 justify-center"
          >
            <Check size={14} /> Apply changes
          </button>
          <button onClick={onReject} className="btn">
            Keep current plan
          </button>
        </div>
      </div>
    </div>
  )
}

// src/components/ui/HowItWorks.jsx
// Inline "How it works" button that opens a modal overlay with usage guidance.
import { useState } from 'react'
import { HelpCircle, X } from 'lucide-react'
import { createPortal } from 'react-dom'

export default function HowItWorks({ pageKey, title, oneLiner, steps = [], caveats = [] }) {
  const [open, setOpen] = useState(false)
  void pageKey

  const modal = open ? (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end p-4 pt-[72px] pr-16"
      onClick={(e) => { if (e.target === e.currentTarget) setOpen(false) }}
      style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(14px)' }}
    >
      <div
        className="glass-panel p-5 w-full max-w-md max-h-[80vh] overflow-y-auto"
        style={{ boxShadow: '0 24px 64px rgba(0,0,0,0.6)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-white/45">{title}</span>
          <button aria-label="Close"
            onClick={() => setOpen(false)}
            className="p-1 rounded-md transition-colors text-white/30 hover:text-white/70 hover:bg-white/[0.06]"
          >
            <X size={13} />
          </button>
        </div>

        {/* One-liner */}
        <p className="text-[13px] text-white/65 mb-4 leading-relaxed">{oneLiner}</p>

        {/* Steps */}
        {steps.length > 0 && (
          <div className="flex flex-col gap-2 mb-4">
            {steps.map((step, i) => (
              <div
                key={i}
                className="flex items-start gap-2.5 rounded-lg p-2.5"
                style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--color-bg-glass-strong)' }}
              >
                <step.icon size={13} style={{ color: 'var(--color-success)' }} className="flex-shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-white/70 mb-0.5">{step.title}</div>
                  <div className="text-[11px] text-white/45 leading-relaxed">{step.body}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Caveats */}
        {caveats.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {caveats.map((c, i) => (
              <div key={i} className="border-l-2 border-amber-400/40 pl-3 text-[11px] text-amber-200/55 leading-relaxed">
                {c}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  ) : null

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="How it works"
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] font-medium transition-all"
        style={{
          background: 'rgba(255,255,255,0.05)',
          border: '1px solid var(--color-border-subtle)',
          color: 'rgba(255,255,255,0.38)',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = 'rgba(255,255,255,0.09)'
          e.currentTarget.style.color = 'rgba(255,255,255,0.70)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'rgba(255,255,255,0.05)'
          e.currentTarget.style.color = 'rgba(255,255,255,0.38)'
        }}
      >
        <HelpCircle size={13} aria-hidden="true" />
        How it works
      </button>
      {modal && createPortal(modal, document.body)}
    </>
  )
}

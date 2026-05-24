// src/components/ui/HowItWorks.jsx
import { useState } from 'react'
import { HelpCircle, X } from 'lucide-react'

const FLAG_PREFIX = 'flowagent.hiw.'

export default function HowItWorks({ pageKey, title, oneLiner, steps = [], caveats = [] }) {
  const storageKey = FLAG_PREFIX + pageKey
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(storageKey) === '1' } catch { return false }
  })
  const [reopened, setReopened] = useState(false)

  const visible = !dismissed || reopened

  function dismiss() {
    try { localStorage.setItem(storageKey, '1') } catch {}
    setDismissed(true)
    setReopened(false)
  }

  if (!visible) {
    return (
      <button
        onClick={() => setReopened(true)}
        className="flex items-center gap-1.5 text-[11px] text-white/30 hover:text-white/60 transition-colors mb-4"
      >
        <HelpCircle size={12} />
        How it works
      </button>
    )
  }

  return (
    <div className="glass-panel p-4 mb-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-white/50">{title}</span>
        <button
          onClick={dismiss}
          className="flex items-center gap-1 text-[11px] text-white/30 hover:text-white/60 transition-colors"
        >
          <X size={11} />Dismiss
        </button>
      </div>

      {/* One-liner */}
      <p className="text-[13px] text-white/65 mb-3">{oneLiner}</p>

      {/* Steps */}
      {steps.length > 0 && (
        <div className="flex flex-col md:flex-row gap-2 mb-3">
          {steps.map((step, i) => (
            <div
              key={i}
              className="flex-1 flex items-start gap-2 rounded-lg p-2.5"
              style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--color-bg-glass-strong)' }}
            >
              <step.icon size={14} style={{ color: 'var(--color-success)' }} className="flex-shrink-0 mt-0.5" />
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
            <div key={i} className="border-l-2 border-amber-400/40 pl-3 text-[11px] text-amber-200/60 leading-relaxed">
              {c}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

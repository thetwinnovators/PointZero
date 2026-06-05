// src/components/moneyFlow/v2/HowToApply.jsx
//
// Turns a calculator's projection into action: a short numbered "how to apply
// this" list plus an "Ask Flow AI" CTA that opens chat pre-seeded with a
// question about the scenario. Shared across the Money Flow v2 calculators.

import { useNavigate } from 'react-router-dom'
import { Bot } from 'lucide-react'

export default function HowToApply({ steps = [], askPrompt, className = '' }) {
  const navigate = useNavigate()
  return (
    <div className={`rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4 ${className}`}>
      <p className="meta-text uppercase tracking-wide">How to apply this</p>
      <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-sm leading-relaxed text-[rgba(255,255,255,0.72)]">
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {askPrompt ? (
        <button
          type="button"
          onClick={() => navigate('/chat', { state: { prompt: askPrompt } })}
          className="btn-magenta mt-4 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium"
        >
          <Bot size={15} className="text-[#d946ef]" /> Ask Flow AI
        </button>
      ) : null}
    </div>
  )
}

// src/components/moneyFlow/AskFlowAIPill.jsx
import { Sparkles } from 'lucide-react'

export default function AskFlowAIPill({ onAsk }) {
  return (
    <button
      onClick={onAsk}
      className="w-full rounded-lg py-3 px-4 flex items-center justify-center gap-2 text-sm font-medium transition-colors"
      style={{
        background: '#3a2a4d',
        border: '1px solid rgba(167,139,250,0.28)',
        color: '#c4b5d8',
      }}
    >
      <Sparkles size={14} strokeWidth={1.75} /> Ask FlowAI
    </button>
  )
}

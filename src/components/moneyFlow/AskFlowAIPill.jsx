// src/components/moneyFlow/AskFlowAIPill.jsx
export default function AskFlowAIPill({ onAsk }) {
  return (
    <button
      onClick={onAsk}
      className="w-full rounded-lg py-3 px-4 flex items-center justify-center gap-2 text-sm font-medium text-[#fae8ff] bg-[rgba(217,70,239,0.18)] hover:bg-[rgba(217,70,239,0.28)] transition-colors"
      style={{ border: 'none' }}
    >
      <span style={{ fontSize: 13 }}>✨</span> Ask FlowAI
    </button>
  )
}

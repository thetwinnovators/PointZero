// src/components/moneyFlow/AskFlowAIPill.jsx
export default function AskFlowAIPill({ onAsk }) {
  return (
    <button
      onClick={onAsk}
      className="w-full rounded-2xl py-3 px-4 flex items-center justify-center gap-2 text-sm font-medium text-white"
      style={{ background: 'linear-gradient(135deg, #2dd4bf 0%, #d946ef 100%)', border: 'none' }}
    >
      <span style={{ fontSize: 13 }}>✨</span> Ask FlowAI
    </button>
  )
}

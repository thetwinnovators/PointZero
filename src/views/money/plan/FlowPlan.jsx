// src/views/money/plan/FlowPlan.jsx — Phase 4 stub (v2)
import MoneyLayout from '../MoneyLayout.jsx'
import { Target } from 'lucide-react'

export default function FlowPlan() {
  return (
    <MoneyLayout>
      <div className="flex flex-col items-center justify-center min-h-[40vh] gap-4 text-center">
        <div className="w-14 h-14 rounded-2xl bg-[#facc15]/10 border border-[#facc15]/20 flex items-center justify-center">
          <Target size={28} className="text-[#facc15]" />
        </div>
        <h2 className="text-xl font-semibold text-white">Flow Plan</h2>
        <p className="text-sm text-white/50 max-w-sm">
          Financial planning workspace — goals, scenarios, timelines, and frameworks. Coming in v2.
        </p>
      </div>
    </MoneyLayout>
  )
}

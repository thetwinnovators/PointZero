// src/components/moneyFlow/QuickActions.jsx
import { PlusCircle, CalendarRange } from 'lucide-react'

export default function QuickActions({ onLogSpend, onPlanWeek }) {
  return (
    <div className="space-y-2">
      <button
        onClick={onLogSpend}
        className="w-full rounded-xl py-2.5 px-3 flex items-center gap-2 text-sm font-medium"
        style={{ background: 'rgba(45,212,191,0.14)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.25)' }}
      >
        <PlusCircle size={14} /> Log spend
      </button>
      <button
        onClick={onPlanWeek}
        className="w-full rounded-xl py-2.5 px-3 flex items-center gap-2 text-sm font-medium bg-white/[0.04] border border-white/[0.08] text-white/85"
      >
        <CalendarRange size={14} /> Plan next week
      </button>
    </div>
  )
}

// src/components/moneyFlow/QuickActions.jsx
import { Plus, CalendarRange } from 'lucide-react'

export default function QuickActions({ onLogSpend, onPlanWeek }) {
  return (
    <div className="space-y-2">
      <button onClick={onLogSpend} className="btn btn-primary w-full justify-center">
        <Plus size={14} strokeWidth={2} /> Quick log
      </button>
      <button onClick={onPlanWeek} className="btn w-full justify-center">
        <CalendarRange size={14} strokeWidth={1.75} /> Plan next week
      </button>
    </div>
  )
}

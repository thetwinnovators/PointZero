// src/views/money/property/FlowProperty.jsx — Phase 6 stub (v2)
import MoneyLayout from '../MoneyLayout.jsx'
import { Home } from 'lucide-react'

export default function FlowProperty() {
  return (
    <MoneyLayout>
      <div className="flex flex-col items-center justify-center min-h-[40vh] gap-4 text-center">
        <div className="w-14 h-14 rounded-2xl bg-[#2dd4bf]/10 border border-[#2dd4bf]/20 flex items-center justify-center">
          <Home size={28} className="text-[#2dd4bf]" />
        </div>
        <h2 className="text-xl font-semibold text-white">Flow Property</h2>
        <p className="text-sm text-white/50 max-w-sm">
          Property intelligence — mortgages, equity tracking, rental analysis, and watchlist. Coming in v2.
        </p>
      </div>
    </MoneyLayout>
  )
}

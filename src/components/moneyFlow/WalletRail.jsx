// src/components/moneyFlow/WalletRail.jsx
import { Wallet, ChevronRight } from 'lucide-react'

export default function WalletRail({ netWorth, accounts, onOpenAccount }) {
  return (
    <div
      className="rounded-lg p-4"
      style={{
        background: 'linear-gradient(135deg, rgba(45,212,191,0.12), rgba(167,139,250,0.10))',
        border: '1px solid rgba(255,255,255,0.10)',
        boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
      }}
    >
      <div className="flex items-center gap-2 mb-3">
        <Wallet size={14} className="text-teal-300" />
        <p className="text-[10px] uppercase tracking-widest text-white/55">Wallet</p>
      </div>
      <p className="text-[11px] text-white/55 mb-0.5">Net worth</p>
      <p className="text-2xl font-semibold money text-white mb-4">
        ${Math.round(netWorth).toLocaleString()}
      </p>

      <ul className="space-y-2">
        {accounts.map((a) => (
          <li key={a.id}>
            <button
              onClick={() => onOpenAccount?.(a)}
              className="w-full flex items-center justify-between rounded-lg p-2 hover:bg-white/[0.04] transition-colors text-left"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-1.5 h-8 rounded-full shrink-0"
                  style={{ background: a.accent ?? '#2dd4bf' }}
                />
                <div className="min-w-0">
                  <p className="text-sm text-white/85 truncate">{a.label}</p>
                  <p className="text-[10px] uppercase tracking-widest text-white/35">{a.kind}</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className={`text-sm money ${a.balance < 0 ? 'text-rose-300' : 'text-white/85'}`}>
                  ${Math.abs(a.balance).toLocaleString()}
                </p>
                <ChevronRight size={11} className="inline text-white/30" />
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// src/components/moneyFlow/PageHeader.jsx
// v2 — gear removed; single gear lives in MoneyLayout header chrome.
import { Wallet, RefreshCw } from 'lucide-react'

export default function PageHeader({ title = 'Money Flow', subtitle, icon: Icon = Wallet, updatedAt }) {
  return (
    <header className="flex items-start justify-between mb-5">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-[20px] font-semibold" style={{ color: 'var(--text-bright, rgba(255,255,255,0.94))' }}>
          <Icon size={20} strokeWidth={1.75} />
          {title}
        </h1>
        {subtitle && (
          <p className="text-[13px] mt-1" style={{ color: 'var(--text-secondary, rgba(255,255,255,0.55))' }}>{subtitle}</p>
        )}
      </div>
      {updatedAt && (
        <span className="text-[11px] inline-flex items-center gap-1 flex-shrink-0" style={{ color: 'var(--text-tertiary, rgba(255,255,255,0.36))' }}>
          <RefreshCw size={11} strokeWidth={1.75} /> Updated {updatedAt}
        </span>
      )}
    </header>
  )
}

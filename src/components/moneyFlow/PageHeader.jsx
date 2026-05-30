// src/components/moneyFlow/PageHeader.jsx
import { Wallet, Settings, RefreshCw } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

export default function PageHeader({ title = 'Money Flow', subtitle, icon: Icon = Wallet, updatedAt }) {
  const navigate = useNavigate()
  return (
    <header className="flex items-start justify-between mb-5">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-[20px] font-semibold" style={{ color: 'var(--text-bright)' }}>
          <Icon size={20} strokeWidth={1.75} />
          {title}
        </h1>
        {subtitle && (
          <p className="text-[13px] mt-1" style={{ color: 'var(--text-secondary)' }}>{subtitle}</p>
        )}
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        {updatedAt && (
          <span className="text-[11px] inline-flex items-center gap-1" style={{ color: 'var(--text-tertiary)' }}>
            <RefreshCw size={11} strokeWidth={1.75} /> Updated {updatedAt}
          </span>
        )}
        <button
          type="button"
          onClick={() => navigate('/money-flow/settings')}
          aria-label="Money Flow settings"
          title="Money Flow settings"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg transition-colors"
          style={{
            color: 'var(--text-secondary)',
            border: '1px solid var(--color-border-subtle)',
          }}
        >
          <Settings size={16} strokeWidth={1.75} />
        </button>
      </div>
    </header>
  )
}

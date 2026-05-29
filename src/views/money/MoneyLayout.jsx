import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Wallet } from 'lucide-react'
import MoneyDisclaimer from '../../components/money/MoneyDisclaimer.jsx'

const TABS = [
  { id: 'overview',  label: 'Overview',  path: '/money'           },
  { id: 'cash',      label: 'Cash',      path: '/money/cash'      },
  { id: 'invest',    label: 'Invest',    path: '/money/invest'    },
  { id: 'plan',      label: 'Plan',      path: '/money/plan'      },
  { id: 'tax',       label: 'Tax',       path: '/money/tax'       },
  { id: 'property',  label: 'Property',  path: '/money/property'  },
]

function formatUpdatedLabel(ts) {
  const diffMs = Date.now() - ts
  const diffMin = Math.floor(diffMs / 60_000)
  if (diffMin < 1) return 'just now'
  if (diffMin === 1) return '1 min ago'
  return `${diffMin} min ago`
}

export default function MoneyLayout({ activeTab, children }) {
  const navigate = useNavigate()
  const lastUpdatedRef = useRef(Date.now())
  const [updatedLabel, setUpdatedLabel] = useState('just now')

  useEffect(() => {
    // Tick every 60 s to keep the label current
    const id = setInterval(() => {
      setUpdatedLabel(formatUpdatedLabel(lastUpdatedRef.current))
    }, 60_000)
    return () => clearInterval(id)
  }, [])

  return (
    <div className="p-6">
      {/* Header */}
      <header className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
            <Wallet size={20} style={{ color: '#facc15' }} />
            Flow Money
          </h1>
          <p className="text-sm text-[color:var(--color-text-secondary)] mt-1">
            Your complete financial picture — education, tracking, and synthesis.
          </p>
        </div>
        <span className="text-xs text-[color:var(--color-text-tertiary)] flex-shrink-0 mt-1">
          Updated {updatedLabel}
        </span>
      </header>

      {/* Tab bar — amber 3px active underline */}
      <div className="flex items-center gap-1 border-b border-[color:var(--color-border-subtle)] mb-6 -mx-6 px-6">
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => navigate(t.path)}
            className={[
              'px-4 py-2.5 text-sm font-medium transition-colors relative',
              activeTab === t.id
                ? 'text-[#facc15]'
                : 'text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]',
            ].join(' ')}
          >
            {t.label}
            {activeTab === t.id && (
              <span
                className="absolute bottom-0 left-0 right-0 h-[3px] rounded-t-full"
                style={{ background: '#facc15' }}
              />
            )}
          </button>
        ))}
      </div>

      {children}
      <MoneyDisclaimer />
    </div>
  )
}

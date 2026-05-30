// src/views/money/MoneyLayout.jsx
// v4 — Horizontal sticky nav replacing the old tab bar and page header.
import { useLocation, useNavigate } from 'react-router-dom'
import MoneyDisclaimer from '../../components/money/MoneyDisclaimer.jsx'

const CORE_TABS = [
  { label: 'Dashboard',    path: '/money-flow' },
  { label: 'Transactions', path: '/money-flow/transactions' },
  { label: 'Goals',        path: '/money-flow/goals' },
  { label: 'Master Plan',  path: '/money-flow/master-plan' },
  { label: 'Budget',       path: '/money-flow/budget' },
  { label: 'Expenses',     path: '/money-flow/expenses' },
  { label: 'Calendar',     path: '/money-flow/calendar' },
]

const OPTIONAL_TABS = [
  { label: '401k Advisor', path: '/money-flow/401k' },
  { label: 'Invest',       path: '/money-flow/invest' },
  { label: 'Property',     path: '/money-flow/property' },
]

function isActive(pathname, tabPath) {
  if (tabPath === '/money-flow') return pathname === '/money-flow'
  return pathname === tabPath || pathname.startsWith(tabPath + '/')
}

// activeTab prop accepted but ignored — active state is derived from the URL.
export default function MoneyLayout({ children, rightRail, activeTab: _activeTab }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()

  return (
    <div className="flex flex-col min-h-full">
      <nav className="site-nav">
        <div className="brand">
          <span className="brand-dot" />
          Money Flow
        </div>
        <div className="tabs">
          <span className="tab-group-label">Core</span>
          {CORE_TABS.map(t => (
            <button
              key={t.path}
              onClick={() => navigate(t.path)}
              className={`tab${isActive(pathname, t.path) ? ' active' : ''}`}
            >
              {t.label}
            </button>
          ))}
          <span className="tab-divider" />
          <span className="tab-group-label">Optional</span>
          {OPTIONAL_TABS.map(t => (
            <button
              key={t.path}
              onClick={() => navigate(t.path)}
              className={`tab optional${isActive(pathname, t.path) ? ' active' : ''}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </nav>

      <div className="p-6 flex-1">
        {rightRail ? (
          <div className="grid grid-cols-[1fr_320px] gap-6">
            <div className="min-w-0">
              {children}
              <MoneyDisclaimer />
            </div>
            <aside className="space-y-2">{rightRail}</aside>
          </div>
        ) : (
          <>
            {children}
            <MoneyDisclaimer />
          </>
        )}
      </div>
    </div>
  )
}

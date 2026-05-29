import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../../MoneyLayout.jsx'

const INVEST_SUB_NAV = [
  { label: 'Overview',     path: '/money/invest' },
  { label: 'Accounts',     path: '/money/invest/accounts' },
  { label: 'Allocation',   path: '/money/invest/allocation' },
  { label: 'Concepts',     path: '/money/invest/concepts' },
  { label: 'Calculators',  path: '/money/invest/calculators' },
  { label: 'Earnings',     path: '/money/invest/earnings' },
  { label: '401(k)',        path: '/money/invest/401k' },
]

const K401_SUB_NAV = [
  { label: 'Overview',    path: '/money/invest/401k' },
  { label: 'Profile',     path: '/money/invest/401k/profile' },
  { label: 'Calculators', path: '/money/invest/401k/calc' },
  { label: 'Strategies',  path: '/money/invest/401k/strategies' },
  { label: 'Year-End',    path: '/money/invest/401k/year-end' },
]

function SubNav({ items, active }) {
  const navigate = useNavigate()
  return (
    <div className="flex gap-1 mb-6 overflow-x-auto pb-0.5">
      {items.map(item => (
        <button
          key={item.path}
          onClick={() => navigate(item.path)}
          className="px-3 py-1.5 text-xs font-medium rounded-full whitespace-nowrap transition-all"
          style={
            active === item.path
              ? { background: 'rgba(250,204,21,0.18)', color: '#facc15', border: '1px solid rgba(250,204,21,0.35)' }
              : { background: 'var(--color-bg-glass)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }
          }
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

export default function Flow401k() {
  const navigate = useNavigate()
  return (
    <MoneyLayout activeTab="invest">
      <SubNav items={INVEST_SUB_NAV} active="/money/invest/401k" />
      <SubNav items={K401_SUB_NAV} active="/money/invest/401k" />
      <div
        className="rounded-xl p-8 text-center"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
      >
        <h2 className="text-lg font-semibold text-[color:var(--color-text-primary)] mb-2">
          401(k) Deep Dive
        </h2>
        <p className="text-sm text-[color:var(--color-text-secondary)] mb-5 max-w-lg mx-auto">
          Set up your 401(k) profile, run contribution and projection calculators, review optimization strategies, and get a year-end checklist.
        </p>
        <div className="flex flex-wrap gap-3 justify-center">
          {K401_SUB_NAV.filter(n => n.path !== '/money/invest/401k').map(item => (
            <button
              key={item.path}
              onClick={() => navigate(item.path)}
              className="px-4 py-2 text-sm font-semibold rounded-lg transition-all"
              style={{ background: 'rgba(250,204,21,0.18)', color: '#facc15', border: '1px solid rgba(250,204,21,0.35)' }}
            >
              {item.label} →
            </button>
          ))}
        </div>
      </div>
    </MoneyLayout>
  )
}

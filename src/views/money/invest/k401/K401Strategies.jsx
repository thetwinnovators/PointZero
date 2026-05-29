import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../../MoneyLayout.jsx'
import { currentLimits } from '../../../../lib/money/irsLimits.js'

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
    <div className="flex gap-1 mb-4 overflow-x-auto pb-0.5">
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

const STRATEGIES = [
  {
    title: 'Always capture the full employer match first',
    priority: 'Critical',
    priorityColor: '#4ade80',
    body: 'An employer match is an immediate 50–100% return on your contribution. No other investment offers a guaranteed return like this. Before maxing your IRA or paying down low-rate debt, always contribute at least enough to get the full match.',
  },
  {
    title: 'Traditional vs Roth 401(k): the bracket arbitrage decision',
    priority: 'High',
    priorityColor: '#facc15',
    body: 'If you\'re in a high bracket now and expect a lower bracket in retirement, Traditional (pre-tax) wins. If you\'re early-career in a low bracket, or expect higher income in retirement, Roth 401(k) wins. Many plans allow splitting between both.',
  },
  {
    title: 'Mega Backdoor Roth (if your plan allows it)',
    priority: 'High',
    priorityColor: '#facc15',
    body: 'If your 401(k) allows after-tax contributions AND in-service withdrawals or in-plan Roth conversions, you can contribute up to the §415(c) limit in Roth-equivalent money. Check your plan\'s Summary Plan Description.',
  },
  {
    title: 'Minimize expense ratios in your fund lineup',
    priority: 'Medium',
    priorityColor: '#60a5fa',
    body: 'A 1% higher expense ratio reduces your ending balance by ~20% over 30 years. In most 401(k) plans, the cheapest option is the institutional share class of a total market index fund. Avoid actively managed funds with >0.3% ER if index alternatives exist.',
  },
  {
    title: 'Consider the True-Up if you front-load contributions',
    priority: 'Medium',
    priorityColor: '#60a5fa',
    body: 'If you maximize your 401(k) early in the year and your employer only matches per-paycheck, you may miss some match dollars. Check if your plan has a "true-up" that credits missed match dollars at year-end. If not, spread contributions evenly.',
  },
  {
    title: 'Age 50–59: Use regular catch-up contributions',
    priority: 'Medium',
    priorityColor: '#60a5fa',
    body: 'At 50+, you can contribute an additional $7,500/yr (2026) above the standard $23,500 limit. This is especially powerful in your final working years when compounding time is shorter and you want to maximize tax-advantaged space.',
  },
  {
    title: 'Ages 60–63: SECURE 2.0 Super Catch-Up',
    priority: 'High',
    priorityColor: '#facc15',
    body: 'SECURE 2.0 created an enhanced catch-up of $11,250 (2026) for ages 60–63 specifically (vs $7,500 for ages 50–59 and 64+). If you\'re in this window, maximize this limited opportunity.',
  },
]

export default function K401Strategies() {
  const limits = currentLimits()
  const year = new Date().getFullYear()

  return (
    <MoneyLayout activeTab="invest">
      <SubNav items={INVEST_SUB_NAV} active="/money/invest/401k" />
      <SubNav items={K401_SUB_NAV} active="/money/invest/401k/strategies" />

      <div
        className="rounded-xl px-4 py-3 mb-5 text-xs"
        style={{ background: 'rgba(250,204,21,0.06)', border: '1px solid rgba(250,204,21,0.15)', color: 'var(--color-text-secondary)' }}
      >
        <span style={{ color: '#facc15' }} className="font-medium">{year} IRS Limits — </span>
        Employee deferral: ${limits.employeeDeferral401k.toLocaleString()} ·
        Catch-up (50–59, 64+): ${limits.catchUp50Plus.toLocaleString()} ·
        Super catch-up (60–63): ${limits.superCatchUp60to63.toLocaleString()} ·
        §415(c) total: ${limits.totalAnnualAdditions.toLocaleString()}
      </div>

      <div className="flex flex-col gap-3">
        {STRATEGIES.map((s, i) => (
          <div
            key={i}
            className="rounded-xl p-5 flex flex-col gap-2"
            style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
          >
            <div className="flex items-start gap-3">
              <span
                className="text-[10px] px-2 py-0.5 rounded-full flex-shrink-0 mt-0.5"
                style={{ background: `${s.priorityColor}20`, color: s.priorityColor, border: `1px solid ${s.priorityColor}44` }}
              >
                {s.priority}
              </span>
              <h4 className="text-sm font-semibold text-[color:var(--color-text-primary)]">{s.title}</h4>
            </div>
            <p className="text-xs text-[color:var(--color-text-secondary)] leading-relaxed pl-0">
              {s.body}
            </p>
          </div>
        ))}
      </div>
    </MoneyLayout>
  )
}

import { useState } from 'react'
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

const CHECKLIST = [
  { id: 'max_contrib', text: 'Verify you\'re on track to maximize employee deferral by Dec 31' },
  { id: 'catch_up', text: 'If age 50–63: confirm catch-up / super catch-up contributions are active' },
  { id: 'employer_match', text: 'Check if your plan requires Dec 31 employment for match eligibility (some plans do)' },
  { id: 'true_up', text: 'Check if your plan has a "true-up" for missed per-paycheck matches' },
  { id: 'rebalance', text: 'Rebalance fund allocations inside the 401(k) to target allocation' },
  { id: 'review_funds', text: 'Review fund lineup for expense ratios — switch to lowest-cost index options if available' },
  { id: 'roth_conversion', text: 'If considering a Roth conversion: do so before Dec 31 to count in current tax year' },
  { id: 'nua_review', text: 'If holding employer stock in 401(k): review Net Unrealized Appreciation (NUA) strategy' },
  { id: 'rmd_check', text: 'If age 73+: confirm Required Minimum Distribution has been taken before Dec 31' },
  { id: 'beneficiary', text: 'Confirm beneficiary designations are current and match your estate plan' },
  { id: 'vesting', text: 'If considering a job change: check vesting cliff/schedule timing before leaving' },
  { id: 'hsa_link', text: 'If HDHP-eligible: confirm HSA is funded to annual limit; consider investing HSA balance' },
]

export default function K401YearEnd() {
  const limits = currentLimits()
  const year = new Date().getFullYear()
  const [checked, setChecked] = useState({})

  function toggle(id) {
    setChecked(p => ({ ...p, [id]: !p[id] }))
  }

  const doneCount = Object.values(checked).filter(Boolean).length
  const totalCount = CHECKLIST.length

  return (
    <MoneyLayout activeTab="invest">
      <SubNav items={INVEST_SUB_NAV} active="/money/invest/401k" />
      <SubNav items={K401_SUB_NAV} active="/money/invest/401k/year-end" />

      <div
        className="rounded-xl p-5 flex flex-col gap-4"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">
            {year} Year-End 401(k) Checklist
          </h3>
          <span className="text-xs font-semibold" style={{ color: doneCount === totalCount ? '#4ade80' : '#facc15' }}>
            {doneCount}/{totalCount}
          </span>
        </div>

        {/* Progress */}
        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${(doneCount / totalCount) * 100}%`,
              background: doneCount === totalCount ? '#4ade80' : '#facc15',
            }}
          />
        </div>

        {/* Limit reminder */}
        <div
          className="rounded-lg px-3 py-2 text-xs"
          style={{ background: 'rgba(250,204,21,0.06)', border: '1px solid rgba(250,204,21,0.15)' }}
        >
          <span style={{ color: '#facc15' }} className="font-medium">{year} Key Limits — </span>
          <span className="text-[color:var(--color-text-secondary)]">
            Employee deferral: ${limits.employeeDeferral401k.toLocaleString()} ·
            Catch-up (50–59, 64+): ${limits.catchUp50Plus.toLocaleString()} ·
            Super catch-up (60–63): ${limits.superCatchUp60to63.toLocaleString()}
          </span>
        </div>

        {/* Checklist items */}
        <div className="flex flex-col gap-2">
          {CHECKLIST.map(item => (
            <label
              key={item.id}
              className="flex items-start gap-3 cursor-pointer rounded-lg px-3 py-2.5 transition-colors"
              style={{
                background: checked[item.id] ? 'rgba(74,222,128,0.06)' : 'rgba(255,255,255,0.02)',
                border: `1px solid ${checked[item.id] ? 'rgba(74,222,128,0.2)' : 'transparent'}`,
              }}
            >
              <input
                type="checkbox"
                checked={Boolean(checked[item.id])}
                onChange={() => toggle(item.id)}
                className="mt-0.5 flex-shrink-0 accent-amber-400"
                style={{ accentColor: '#facc15' }}
              />
              <span
                className="text-xs leading-relaxed"
                style={{
                  color: checked[item.id] ? 'var(--color-text-tertiary)' : 'var(--color-text-secondary)',
                  textDecoration: checked[item.id] ? 'line-through' : undefined,
                }}
              >
                {item.text}
              </span>
            </label>
          ))}
        </div>

        {doneCount === totalCount && (
          <div
            className="rounded-lg px-4 py-3 text-sm font-semibold text-center"
            style={{ background: 'rgba(74,222,128,0.12)', color: '#4ade80', border: '1px solid rgba(74,222,128,0.3)' }}
          >
            All {year} year-end 401(k) items complete.
          </div>
        )}

        <p className="text-[11px] italic" style={{ color: 'var(--color-text-tertiary)' }}>
          This checklist is educational and informational. Confirm contribution limits and plan rules with your plan administrator. Consult a tax professional for Roth conversion and NUA decisions.
        </p>
      </div>
    </MoneyLayout>
  )
}

import { useState, useMemo } from 'react'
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

function fmt(n) {
  if (!Number.isFinite(n)) return '$0'
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 10_000)    return `${sign}$${(abs / 1_000).toFixed(0)}K`
  return `${sign}${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(abs)}`
}

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

const DISCLAIMER = 'This is educational math based on your inputs and stated assumptions. Confirm details with your plan administrator and tax treatment with a tax professional before acting.'

export default function K401Calculators() {
  const limits = currentLimits()
  const year = new Date().getFullYear()

  const [form, setForm] = useState({
    salary: '100000',
    contribPct: '6',
    matchPct: '50',
    matchCap: '6',
    currentBal: '50000',
    age: '35',
    retireAge: '60',
    returnPct: '7',
    taxBracket: '22',
    retireTaxBracket: '22',
  })

  const f = (k, v) => setForm(p => ({ ...p, [k]: v }))

  const result = useMemo(() => {
    const salary = Number(form.salary) || 0
    const contribPct = Number(form.contribPct) || 0
    const matchPct = Number(form.matchPct) || 0
    const matchCap = Number(form.matchCap) || 0
    const currentBal = Number(form.currentBal) || 0
    const age = Number(form.age) || 35
    const retireAge = Number(form.retireAge) || 60
    const returnPct = (Number(form.returnPct) || 7) / 100
    const taxBracket = (Number(form.taxBracket) || 22) / 100
    const retireTaxBracket = (Number(form.retireTaxBracket) || 22) / 100

    const years = Math.max(0, retireAge - age)
    if (years <= 0 || salary <= 0) return null

    const employeeContrib = salary * (contribPct / 100)
    const employerMatch = salary * Math.min(contribPct / 100, matchCap / 100) * (matchPct / 100)
    const totalAnnualContrib = Math.min(employeeContrib + employerMatch, limits.totalAnnualAdditions)
    const annualTaxSavings = employeeContrib * taxBracket

    // Project future value
    const monthly = returnPct / 12
    const monthlyContrib = totalAnnualContrib / 12
    let bal = currentBal
    for (let m = 0; m < years * 12; m++) {
      bal = bal * (1 + monthly) + monthlyContrib
    }

    const totalContributions = currentBal + totalAnnualContrib * years
    const totalGrowth = bal - totalContributions

    return {
      employeeContrib,
      employerMatch,
      totalAnnualContrib,
      annualTaxSavings,
      projectedBalance: bal,
      totalContributions,
      totalGrowth,
      years,
      annualWithdrawal4pct: bal * 0.04,
    }
  }, [form, limits])

  return (
    <MoneyLayout activeTab="invest">
      <SubNav items={INVEST_SUB_NAV} active="/money/invest/401k" />
      <SubNav items={K401_SUB_NAV} active="/money/invest/401k/calc" />

      <div
        className="rounded-xl p-5 flex flex-col gap-4"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
      >
        <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">401(k) Projection Calculator</h3>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            { label: 'Annual Salary ($)', key: 'salary', step: '1000' },
            { label: 'Your Contribution (%)', key: 'contribPct', step: '0.5', max: '100' },
            { label: 'Employer Match (%)', key: 'matchPct', step: '5', max: '200' },
            { label: 'Match Cap (% salary)', key: 'matchCap', step: '0.5', max: '100' },
            { label: 'Current Balance ($)', key: 'currentBal', step: '1000' },
            { label: 'Current Age', key: 'age', step: '1', max: '80' },
            { label: 'Retirement Age', key: 'retireAge', step: '1', max: '80' },
            { label: 'Annual Return (%)', key: 'returnPct', step: '0.5' },
            { label: 'Current Tax Bracket (%)', key: 'taxBracket', step: '1', max: '50' },
          ].map(fl => (
            <div key={fl.key} className="flex flex-col gap-1">
              <label className="text-xs text-[color:var(--color-text-secondary)]">{fl.label}</label>
              <input
                type="number" min="0" step={fl.step} max={fl.max}
                value={form[fl.key]}
                onChange={e => f(fl.key, e.target.value)}
                className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
                style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
              />
            </div>
          ))}
        </div>

        {result && (
          <div
            className="rounded-lg p-4 flex flex-col gap-3"
            style={{ background: 'rgba(250,204,21,0.06)', border: '1px solid rgba(250,204,21,0.15)' }}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-xs">
              <div>
                <p className="text-[color:var(--color-text-tertiary)]">Employee contribution/yr</p>
                <p className="font-semibold text-[color:var(--color-text-primary)]">{fmtFull(result.employeeContrib)}</p>
              </div>
              <div>
                <p className="text-[color:var(--color-text-tertiary)]">Employer match/yr</p>
                <p className="font-semibold" style={{ color: '#4ade80' }}>{fmtFull(result.employerMatch)}</p>
              </div>
              <div>
                <p className="text-[color:var(--color-text-tertiary)]">Tax savings/yr</p>
                <p className="font-semibold" style={{ color: '#60a5fa' }}>{fmtFull(result.annualTaxSavings)}</p>
              </div>
              <div>
                <p className="text-[color:var(--color-text-tertiary)]">Projected balance ({result.years} yr)</p>
                <p className="text-xl font-bold" style={{ color: '#facc15' }}>{fmt(result.projectedBalance)}</p>
              </div>
              <div>
                <p className="text-[color:var(--color-text-tertiary)]">Total contributions</p>
                <p className="font-semibold text-[color:var(--color-text-primary)]">{fmt(result.totalContributions)}</p>
              </div>
              <div>
                <p className="text-[color:var(--color-text-tertiary)]">Total growth</p>
                <p className="font-semibold" style={{ color: '#4ade80' }}>+{fmt(result.totalGrowth)}</p>
              </div>
            </div>
            <p className="text-xs text-[color:var(--color-text-secondary)]">
              At 4% SWR, this projects to {fmtFull(result.annualWithdrawal4pct)}/yr in retirement income from this account.
            </p>
          </div>
        )}

        <p className="text-[11px] italic" style={{ color: 'var(--color-text-tertiary)' }}>{DISCLAIMER}</p>
      </div>
    </MoneyLayout>
  )
}

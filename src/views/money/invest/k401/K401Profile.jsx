import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../../MoneyLayout.jsx'
import { useStoreSelector, useStoreActions } from '../../../../store/useStore.js'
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

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

const EMPTY_PROFILE = {
  annualSalary: '',
  contributionPct: '',
  employerMatchPct: '',
  employerMatchCap: '',
  age: '',
  currentBalance: '',
  vestingSchedule: 'immediate',
  planType: '401k',
}

export default function K401Profile() {
  const flow401kProfile = useStoreSelector(s => s.flow401kProfile)
  const { updateStore } = useStoreActions()
  const limits = currentLimits()
  const year = new Date().getFullYear()

  const [form, setForm] = useState(flow401kProfile || EMPTY_PROFILE)
  const [saved, setSaved] = useState(false)

  function set(k, v) {
    setForm(f => ({ ...f, [k]: v }))
    setSaved(false)
  }

  function save() {
    // Persist by patching store directly via a custom path — we'll use updateCashGoal-style pattern
    // Since flow401kProfile is already in EMPTY state, we update it directly
    if (typeof window !== 'undefined') {
      // Use the store's raw localStorage key approach via the useStore persist mechanism.
      // We persist it as a direct field update — use useStore's internal `persist` via action dispatch
      // In this simple case, we'll use the store selector to get the current state and write back
      const cur = JSON.parse(localStorage.getItem('flowagent.v1') || '{}')
      const next = { ...cur, flow401kProfile: { ...form, updatedAt: new Date().toISOString() } }
      localStorage.setItem('flowagent.v1', JSON.stringify(next))
      setSaved(true)
    }
  }

  // Computed values
  const salary = Number(form.annualSalary) || 0
  const contribPct = Number(form.contributionPct) || 0
  const matchPct = Number(form.employerMatchPct) || 0
  const matchCap = Number(form.employerMatchCap) || 0

  const employeeContrib = salary * (contribPct / 100)
  const employerMatch = salary * Math.min(contribPct / 100, matchCap / 100) * (matchPct / 100)
  const totalContrib = employeeContrib + employerMatch
  const employeeLimit = limits.employeeDeferral401k
  const utilizationPct = employeeLimit > 0 ? Math.min(100, (employeeContrib / employeeLimit) * 100) : 0

  return (
    <MoneyLayout activeTab="invest">
      <SubNav items={INVEST_SUB_NAV} active="/money/invest/401k" />
      <SubNav items={K401_SUB_NAV} active="/money/invest/401k/profile" />

      <div
        className="rounded-xl p-5 flex flex-col gap-4"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
      >
        <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">401(k) Profile</h3>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[
            { label: 'Annual Salary ($)', key: 'annualSalary', placeholder: '100000', step: '1000' },
            { label: 'Your Contribution (%)', key: 'contributionPct', placeholder: '6', step: '0.5', max: '100' },
            { label: 'Employer Match (%)', key: 'employerMatchPct', placeholder: '50', step: '5', max: '200' },
            { label: 'Employer Match Cap (% salary)', key: 'employerMatchCap', placeholder: '6', step: '0.5', max: '100' },
            { label: 'Age', key: 'age', placeholder: '35', step: '1', max: '80' },
            { label: 'Current 401(k) Balance ($)', key: 'currentBalance', placeholder: '50000', step: '1000' },
          ].map(f => (
            <div key={f.key} className="flex flex-col gap-1">
              <label className="text-xs text-[color:var(--color-text-secondary)]">{f.label}</label>
              <input
                type="number"
                min="0"
                step={f.step}
                max={f.max}
                value={form[f.key]}
                onChange={e => set(f.key, e.target.value)}
                placeholder={f.placeholder}
                className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
                style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
              />
            </div>
          ))}

          <div className="flex flex-col gap-1">
            <label className="text-xs text-[color:var(--color-text-secondary)]">Vesting Schedule</label>
            <select
              value={form.vestingSchedule}
              onChange={e => set('vestingSchedule', e.target.value)}
              className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
              style={{ background: 'var(--color-bg-input, rgba(30,30,50,0.9))', border: '1px solid var(--color-border-subtle)' }}
            >
              <option value="immediate">Immediate</option>
              <option value="cliff_1yr">1-year cliff</option>
              <option value="cliff_3yr">3-year cliff</option>
              <option value="graded_3yr">Graded 3-year</option>
              <option value="graded_6yr">Graded 6-year</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={save}
            className="px-4 py-2 text-sm font-semibold rounded-lg"
            style={{ background: 'rgba(250,204,21,0.18)', color: '#facc15', border: '1px solid rgba(250,204,21,0.35)' }}
          >
            Save Profile
          </button>
          {saved && <span className="text-xs" style={{ color: '#4ade80' }}>Saved.</span>}
        </div>

        {/* Quick Summary */}
        {salary > 0 && (
          <div
            className="rounded-lg p-4 flex flex-col gap-2 mt-1"
            style={{ background: 'rgba(250,204,21,0.06)', border: '1px solid rgba(250,204,21,0.15)' }}
          >
            <p className="text-xs font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-wider">
              Annual Contributions Summary ({year})
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div>
                <p className="text-[color:var(--color-text-tertiary)]">Your contribution</p>
                <p className="font-semibold text-[color:var(--color-text-primary)]">{fmtFull(employeeContrib)}</p>
              </div>
              <div>
                <p className="text-[color:var(--color-text-tertiary)]">Employer match</p>
                <p className="font-semibold" style={{ color: '#4ade80' }}>{fmtFull(employerMatch)}</p>
              </div>
              <div>
                <p className="text-[color:var(--color-text-tertiary)]">Total</p>
                <p className="font-semibold" style={{ color: '#facc15' }}>{fmtFull(totalContrib)}</p>
              </div>
              <div>
                <p className="text-[color:var(--color-text-tertiary)]">IRS limit utilization</p>
                <p className="font-semibold" style={{ color: utilizationPct >= 100 ? '#4ade80' : 'var(--color-text-primary)' }}>
                  {utilizationPct.toFixed(0)}%
                </p>
              </div>
            </div>
            <div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
                <div
                  className="h-full rounded-full"
                  style={{ width: `${utilizationPct}%`, background: utilizationPct >= 100 ? '#4ade80' : '#facc15' }}
                />
              </div>
              <p className="text-[10px] text-[color:var(--color-text-tertiary)] mt-0.5">
                {fmtFull(employeeContrib)} of {fmtFull(employeeLimit)} IRS {year} employee deferral limit
              </p>
            </div>
          </div>
        )}
      </div>
    </MoneyLayout>
  )
}

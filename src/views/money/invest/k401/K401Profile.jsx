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
              ? { background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }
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

function SectionLabel({ children }) {
  return (
    <h4 className="text-xs font-semibold uppercase tracking-wider pt-2" style={{ color: 'var(--color-text-tertiary)' }}>
      {children}
    </h4>
  )
}

function NumInput({ label, value, onChange, placeholder, step = '1', min = '0', max }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs text-[color:var(--color-text-secondary)]">{label}</label>
      <input
        type="number"
        min={min}
        step={step}
        max={max}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
        style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
      />
    </div>
  )
}

function Toggle({ label, value, onChange, hint }) {
  return (
    <label className="flex items-center gap-3 cursor-pointer">
      <div
        className="relative w-10 h-5 rounded-full transition-colors flex-shrink-0"
        style={{ background: value ? 'rgba(45,212,191,0.5)' : 'rgba(255,255,255,0.1)' }}
        onClick={() => onChange(!value)}
      >
        <div
          className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full transition-transform"
          style={{ background: value ? '#2dd4bf' : 'rgba(255,255,255,0.5)', transform: value ? 'translateX(20px)' : 'none' }}
        />
      </div>
      <div>
        <p className="text-xs text-[color:var(--color-text-secondary)]">{label}</p>
        {hint && <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>{hint}</p>}
      </div>
    </label>
  )
}

const EMPTY_TIER = { matchOnFirst: 6, matchPct: 50 }

const EMPTY_PROFILE = {
  annualSalary: '',
  payFrequency: 'biweekly',
  preTaxPct: '',
  rothPct: '',
  afterTaxPct: '',
  matchType: 'tiered',
  matchTiers: [{ ...EMPTY_TIER }],
  matchFlatPct: '',
  matchDiscretionaryAmt: '',
  planAllowsAfterTax: false,
  planAllowsInServiceConversion: false,
  planOffersTrueUp: false,
  vestingType: 'immediate',
  vestingCliffYears: '',
  vestingGraded: [
    { year: 1, pct: 0 },
    { year: 2, pct: 20 },
    { year: 3, pct: 40 },
    { year: 4, pct: 60 },
    { year: 5, pct: 100 },
  ],
  bonusPct: '',
  age: '',
  dob: '',
  hireDate: '',
  planYearStartMonth: '1',
  currentBalance: '',
}

export default function K401Profile() {
  const existing = useStoreSelector(s => s.flow401kProfile)
  const { setFlow401kProfile } = useStoreActions()
  const limits = currentLimits()
  const year = new Date().getFullYear()

  const [form, setForm] = useState(() => existing ? { ...EMPTY_PROFILE, ...existing } : EMPTY_PROFILE)
  const [saved, setSaved] = useState(false)

  function set(k, v) {
    setForm(f => ({ ...f, [k]: v }))
    setSaved(false)
  }

  function setTier(i, field, val) {
    setForm(f => {
      const tiers = f.matchTiers.map((t, idx) => idx === i ? { ...t, [field]: val } : t)
      return { ...f, matchTiers: tiers }
    })
    setSaved(false)
  }

  function addTier() {
    setForm(f => ({ ...f, matchTiers: [...(f.matchTiers || []), { ...EMPTY_TIER }] }))
    setSaved(false)
  }

  function removeTier(i) {
    setForm(f => ({ ...f, matchTiers: f.matchTiers.filter((_, idx) => idx !== i) }))
    setSaved(false)
  }

  function setGradedRow(i, field, val) {
    setForm(f => {
      const vestingGraded = f.vestingGraded.map((row, idx) => idx === i ? { ...row, [field]: val } : row)
      return { ...f, vestingGraded }
    })
    setSaved(false)
  }

  function save() {
    // Derive catchUpEligible from age/dob
    const age = Number(form.age) || (form.dob ? Math.floor((Date.now() - new Date(form.dob).getTime()) / (365.25 * 86400000)) : 0)
    setFlow401kProfile({ ...form, age: age || form.age, catchUpEligible: age >= 50 })
    setSaved(true)
  }

  // Live preview
  const salary = Number(form.annualSalary) || 0
  const ppMap = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }
  const totalPP = ppMap[form.payFrequency] || 26
  const preTaxPct  = Number(form.preTaxPct) || 0
  const rothPct    = Number(form.rothPct) || 0
  const afterTaxPct = Number(form.afterTaxPct) || 0
  const totalEmpPct = preTaxPct + rothPct + afterTaxPct
  const annualEmployee = salary * (totalEmpPct / 100)
  const perPaycheck    = totalPP > 0 ? annualEmployee / totalPP : 0
  const employeeLimit  = limits.employeeDeferral401k
  const utilizationPct = employeeLimit > 0 ? Math.min(100, (annualEmployee / employeeLimit) * 100) : 0

  let matchDollars = 0
  if (form.matchType === 'flat') {
    matchDollars = salary * ((Number(form.matchFlatPct) || 0) / 100)
  } else if (form.matchType === 'discretionary') {
    matchDollars = Number(form.matchDiscretionaryAmt) || 0
  } else {
    for (const tier of (form.matchTiers || [])) {
      const cap  = (Number(tier.matchOnFirst) || 0) / 100
      const rate = (Number(tier.matchPct) || 0) / 100
      matchDollars += salary * Math.min((preTaxPct + rothPct) / 100, cap) * rate
    }
  }

  const inputCls = "rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
  const inputStyle = { background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }

  return (
    <MoneyLayout activeTab="invest">
      <SubNav items={INVEST_SUB_NAV} active="/money/invest/401k" />
      <SubNav items={K401_SUB_NAV} active="/money/invest/401k/profile" />

      <div
        className="rounded-xl p-5 flex flex-col gap-5"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
      >
        <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">401(k) Profile</h3>

        {/* ─── Section: Compensation ─── */}
        <SectionLabel>Compensation</SectionLabel>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <NumInput label="Annual Gross Salary ($)" value={form.annualSalary} onChange={v => set('annualSalary', v)} placeholder="100000" step="1000" />
          <div className="flex flex-col gap-1">
            <label className="text-xs text-[color:var(--color-text-secondary)]">Pay Frequency</label>
            <select
              value={form.payFrequency}
              onChange={e => set('payFrequency', e.target.value)}
              className={inputCls}
              style={{ background: 'var(--color-bg-input, rgba(30,30,50,0.9))', border: '1px solid var(--color-border-subtle)' }}
            >
              <option value="weekly">Weekly (52 paychecks)</option>
              <option value="biweekly">Bi-weekly (26 paychecks)</option>
              <option value="semimonthly">Semi-monthly (24 paychecks)</option>
              <option value="monthly">Monthly (12 paychecks)</option>
            </select>
          </div>
          <NumInput label="Age" value={form.age} onChange={v => set('age', v)} placeholder="35" step="1" max="80" />
          <div className="flex flex-col gap-1">
            <label className="text-xs text-[color:var(--color-text-secondary)]">Date of Birth (optional — for auto catch-up)</label>
            <input type="date" value={form.dob || ''} onChange={e => set('dob', e.target.value)} className={inputCls} style={inputStyle} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-[color:var(--color-text-secondary)]">Hire Date (for vesting)</label>
            <input type="date" value={form.hireDate || ''} onChange={e => set('hireDate', e.target.value)} className={inputCls} style={inputStyle} />
          </div>
          <NumInput label="Current 401(k) Balance ($)" value={form.currentBalance} onChange={v => set('currentBalance', v)} placeholder="50000" step="1000" />
        </div>

        {/* ─── Section: Employee Contributions ─── */}
        <SectionLabel>Employee Contributions</SectionLabel>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <NumInput label="Pre-Tax (Traditional) %" value={form.preTaxPct} onChange={v => set('preTaxPct', v)} placeholder="6" step="0.5" max="100" />
          <NumInput label="Roth %" value={form.rothPct} onChange={v => set('rothPct', v)} placeholder="0" step="0.5" max="100" />
          <NumInput label="After-Tax %" value={form.afterTaxPct} onChange={v => set('afterTaxPct', v)} placeholder="0" step="0.5" max="100" />
        </div>
        <NumInput label="Bonus Contribution % (if applicable)" value={form.bonusPct} onChange={v => set('bonusPct', v)} placeholder="0" step="0.5" max="100" />

        {/* ─── Section: Employer Match ─── */}
        <SectionLabel>Employer Match Formula</SectionLabel>
        <div className="flex gap-2 flex-wrap">
          {[['tiered', 'Tiered'], ['flat', 'Flat %'], ['discretionary', 'Discretionary']].map(([val, lbl]) => (
            <button
              key={val}
              onClick={() => set('matchType', val)}
              className="px-3 py-1.5 text-xs font-medium rounded-full"
              style={
                form.matchType === val
                  ? { background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }
                  : { background: 'rgba(255,255,255,0.05)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }
              }
            >
              {lbl}
            </button>
          ))}
        </div>

        {form.matchType === 'tiered' && (
          <div className="flex flex-col gap-2">
            {(form.matchTiers || []).map((tier, i) => (
              <div key={i} className="flex items-end gap-3 flex-wrap">
                <NumInput
                  label={`Tier ${i + 1}: Employer matches…`}
                  value={tier.matchPct}
                  onChange={v => setTier(i, 'matchPct', v)}
                  placeholder="50"
                  step="5"
                  max="200"
                />
                <NumInput
                  label="…% on first X% of salary"
                  value={tier.matchOnFirst}
                  onChange={v => setTier(i, 'matchOnFirst', v)}
                  placeholder="6"
                  step="0.5"
                  max="100"
                />
                {(form.matchTiers || []).length > 1 && (
                  <button
                    onClick={() => removeTier(i)}
                    className="text-xs px-2 py-1 rounded"
                    style={{ background: 'rgba(248,113,113,0.12)', color: '#f87171', border: '1px solid rgba(248,113,113,0.3)', marginBottom: '1px' }}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            {(form.matchTiers || []).length < 3 && (
              <button onClick={addTier} className="self-start text-xs px-3 py-1.5 rounded-lg" style={{ background: 'rgba(45,212,191,0.1)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.25)' }}>
                + Add Tier
              </button>
            )}
            <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
              Common example: 50% match on first 6% of salary = one tier with 50% / 6%.
            </p>
          </div>
        )}

        {form.matchType === 'flat' && (
          <NumInput label="Employer contributes X% of salary regardless" value={form.matchFlatPct} onChange={v => set('matchFlatPct', v)} placeholder="3" step="0.5" max="100" />
        )}

        {form.matchType === 'discretionary' && (
          <NumInput label="Expected annual employer contribution ($)" value={form.matchDiscretionaryAmt} onChange={v => set('matchDiscretionaryAmt', v)} placeholder="2000" step="100" />
        )}

        {/* ─── Section: Plan Features ─── */}
        <SectionLabel>Plan Features</SectionLabel>
        <div className="flex flex-col gap-3">
          <Toggle
            label="Plan allows after-tax contributions"
            value={form.planAllowsAfterTax}
            onChange={v => set('planAllowsAfterTax', v)}
            hint="Required for Mega Backdoor Roth strategy"
          />
          <Toggle
            label="Plan allows in-service conversion (in-plan Roth conversion)"
            value={form.planAllowsInServiceConversion}
            onChange={v => set('planAllowsInServiceConversion', v)}
            hint="Also required for Mega Backdoor Roth"
          />
          <Toggle
            label="Plan offers true-up at year-end"
            value={form.planOffersTrueUp}
            onChange={v => set('planOffersTrueUp', v)}
            hint="If yes, front-loading is safer — plan adds missed match at year-end"
          />
        </div>

        {/* ─── Section: Vesting Schedule ─── */}
        <SectionLabel>Vesting Schedule</SectionLabel>
        <div className="flex gap-2 flex-wrap">
          {[['immediate', 'Immediate'], ['cliff', 'Cliff'], ['graded', 'Graded']].map(([val, lbl]) => (
            <button
              key={val}
              onClick={() => set('vestingType', val)}
              className="px-3 py-1.5 text-xs font-medium rounded-full"
              style={
                form.vestingType === val
                  ? { background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }
                  : { background: 'rgba(255,255,255,0.05)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }
              }
            >
              {lbl}
            </button>
          ))}
        </div>

        {form.vestingType === 'cliff' && (
          <div className="flex flex-col gap-1 sm:w-1/3">
            <NumInput label="Years until 100% vested (cliff)" value={form.vestingCliffYears} onChange={v => set('vestingCliffYears', v)} placeholder="3" step="1" max="6" />
          </div>
        )}

        {form.vestingType === 'graded' && (
          <div className="flex flex-col gap-2">
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>Enter the vesting % at the end of each year:</p>
            <div className="grid grid-cols-5 gap-2">
              {(form.vestingGraded || []).map((row, i) => (
                <div key={i} className="flex flex-col gap-1">
                  <label className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>Year {row.year}</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={row.pct}
                    onChange={e => setGradedRow(i, 'pct', e.target.value)}
                    className="rounded-lg px-2 py-1.5 text-sm text-[color:var(--color-text-primary)] text-center"
                    style={inputStyle}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ─── Section: Plan Year ─── */}
        <SectionLabel>Plan Year</SectionLabel>
        <div className="flex flex-col gap-1 sm:w-1/3">
          <label className="text-xs text-[color:var(--color-text-secondary)]">Plan year start month</label>
          <select
            value={form.planYearStartMonth}
            onChange={e => set('planYearStartMonth', e.target.value)}
            className={inputCls}
            style={{ background: 'var(--color-bg-input, rgba(30,30,50,0.9))', border: '1px solid var(--color-border-subtle)' }}
          >
            {['January','February','March','April','May','June','July','August','September','October','November','December'].map((m, i) => (
              <option key={m} value={String(i + 1)}>{m}</option>
            ))}
          </select>
        </div>

        {/* Save */}
        <div className="flex items-center gap-3 pt-1">
          <button
            onClick={save}
            className="px-4 py-2 text-sm font-semibold rounded-lg"
            style={{ background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }}
          >
            Save Profile
          </button>
          {saved && <span className="text-xs" style={{ color: '#4ade80' }}>Saved.</span>}
        </div>

        {/* ─── Live Summary ─── */}
        {salary > 0 && (
          <div
            className="rounded-lg p-4 flex flex-col gap-3"
            style={{ background: 'rgba(45,212,191,0.06)', border: '1px solid rgba(45,212,191,0.15)' }}
          >
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-secondary)' }}>
              Annual Contributions Preview — {year}
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div>
                <p style={{ color: 'var(--color-text-tertiary)' }}>Employee / yr</p>
                <p className="font-semibold text-[color:var(--color-text-primary)]">{fmtFull(annualEmployee)}</p>
              </div>
              <div>
                <p style={{ color: 'var(--color-text-tertiary)' }}>Per paycheck</p>
                <p className="font-semibold text-[color:var(--color-text-primary)]">{fmtFull(perPaycheck)}</p>
              </div>
              <div>
                <p style={{ color: 'var(--color-text-tertiary)' }}>Employer match / yr</p>
                <p className="font-semibold" style={{ color: '#4ade80' }}>{fmtFull(matchDollars)}</p>
              </div>
              <div>
                <p style={{ color: 'var(--color-text-tertiary)' }}>Total / yr</p>
                <p className="font-semibold" style={{ color: '#2dd4bf' }}>{fmtFull(annualEmployee + matchDollars)}</p>
              </div>
            </div>
            <div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
                <div
                  className="h-full rounded-full"
                  style={{ width: `${utilizationPct}%`, background: utilizationPct >= 100 ? '#4ade80' : '#2dd4bf' }}
                />
              </div>
              <p className="text-[10px] mt-0.5" style={{ color: 'var(--color-text-tertiary)' }}>
                {fmtFull(annualEmployee)} of {fmtFull(employeeLimit)} IRS {year} employee deferral limit ({utilizationPct.toFixed(0)}%)
              </p>
            </div>
            {totalEmpPct > 100 && (
              <p className="text-xs" style={{ color: '#f87171' }}>
                Total contribution % exceeds 100% — please review your inputs.
              </p>
            )}
          </div>
        )}
      </div>
    </MoneyLayout>
  )
}

import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'

// ─── Sub-nav ──────────────────────────────────────────────────────────────────

const INVEST_SUB_NAV = [
  { label: 'Overview',     path: '/money/invest' },
  { label: 'Accounts',     path: '/money/invest/accounts' },
  { label: 'Allocation',   path: '/money/invest/allocation' },
  { label: 'Concepts',     path: '/money/invest/concepts' },
  { label: 'Calculators',  path: '/money/invest/calculators' },
  { label: 'Earnings',     path: '/money/invest/earnings' },
  { label: '401(k)',        path: '/money/invest/401k' },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

function fmt(n) {
  if (!Number.isFinite(n)) return '$0'
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 100_000)   return `${sign}$${(abs / 1_000).toFixed(0)}K`
  if (abs >= 10_000)    return `${sign}$${(abs / 1_000).toFixed(1)}K`
  return `${sign}${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(abs)}`
}

const EDUCATIONAL_DISCLAIMER = 'This is educational math based on your inputs and stated assumptions. Confirm details with your plan administrator and tax treatment with a tax professional before acting.'

function Disclaimer() {
  return (
    <p className="text-[11px] italic mt-2" style={{ color: 'var(--color-text-tertiary)' }}>
      {EDUCATIONAL_DISCLAIMER}
    </p>
  )
}

// ─── Card ─────────────────────────────────────────────────────────────────────

function CalcCard({ title, children }) {
  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-4"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">{title}</h3>
      {children}
    </div>
  )
}

function Field({ label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs text-[color:var(--color-text-secondary)]">{label}</label>
      {children}
    </div>
  )
}

function Input({ value, onChange, placeholder, type = 'number', step = '1', min = '0' }) {
  return (
    <input
      type={type}
      min={min}
      step={step}
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
      style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
    />
  )
}

function ResultBox({ children, color = '#2dd4bf' }) {
  return (
    <div
      className="rounded-lg p-4 flex flex-col gap-1"
      style={{ background: 'rgba(45,212,191,0.06)', border: `1px solid ${color}33` }}
    >
      {children}
    </div>
  )
}

// ─── 1. Compound Interest ─────────────────────────────────────────────────────

function CompoundInterestCalc() {
  const [form, setForm] = useState({
    startBalance: '10000',
    monthlyContrib: '500',
    years: '20',
    annualRate: '7',
  })
  const [showTable, setShowTable] = useState(false)

  const f = (k, v) => setForm(p => ({ ...p, [k]: v }))

  const result = useMemo(() => {
    const P = Number(form.startBalance) || 0
    const c = Number(form.monthlyContrib) || 0
    const n = Math.round(Number(form.years)) || 0
    const r = (Number(form.annualRate) || 0) / 100

    if (n <= 0) return null

    const monthly = r / 12
    const rows = []
    let bal = P

    for (let yr = 1; yr <= n; yr++) {
      let startBal = bal
      for (let m = 0; m < 12; m++) {
        bal = bal * (1 + monthly) + c
      }
      rows.push({ year: yr, balance: bal, startBal })
    }

    return {
      finalValue: bal,
      totalContributions: P + c * 12 * n,
      totalGrowth: bal - (P + c * 12 * n),
      rows,
    }
  }, [form])

  return (
    <CalcCard title="Compound Interest">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starting Balance ($)">
          <Input value={form.startBalance} onChange={v => f('startBalance', v)} placeholder="10000" />
        </Field>
        <Field label="Monthly Contribution ($)">
          <Input value={form.monthlyContrib} onChange={v => f('monthlyContrib', v)} placeholder="500" />
        </Field>
        <Field label="Years">
          <Input value={form.years} onChange={v => f('years', v)} placeholder="20" step="1" max="60" />
        </Field>
        <Field label="Annual Return (%)">
          <Input value={form.annualRate} onChange={v => f('annualRate', v)} placeholder="7" step="0.1" />
        </Field>
      </div>

      {result && (
        <ResultBox>
          <p className="text-xs text-[color:var(--color-text-secondary)]">Final Value after {form.years} years</p>
          <p className="text-2xl font-bold" style={{ color: '#2dd4bf' }}>{fmt(result.finalValue)}</p>
          <div className="flex gap-4 text-xs mt-1">
            <span className="text-[color:var(--color-text-secondary)]">
              Contributions: {fmt(result.totalContributions)}
            </span>
            <span style={{ color: '#4ade80' }}>
              Growth: +{fmt(result.totalGrowth)}
            </span>
          </div>
          <button
            onClick={() => setShowTable(v => !v)}
            className="text-xs mt-2 text-left transition-colors"
            style={{ color: '#2dd4bf' }}
          >
            {showTable ? 'Hide year-by-year ▲' : 'Show year-by-year ▼'}
          </button>
          {showTable && (
            <div className="overflow-x-auto mt-2">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[color:var(--color-text-tertiary)]">
                    <th className="text-left py-1 pr-4 font-normal">Year</th>
                    <th className="text-right py-1 font-normal">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map(r => (
                    <tr key={r.year} className="border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
                      <td className="py-1 pr-4 text-[color:var(--color-text-secondary)]">{r.year}</td>
                      <td className="py-1 text-right text-[color:var(--color-text-primary)]">{fmt(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ResultBox>
      )}
      <Disclaimer />
    </CalcCard>
  )
}

// ─── 2. Time to FI ────────────────────────────────────────────────────────────

function TimeToFICalc() {
  const [form, setForm] = useState({
    portfolio: '50000',
    monthlySavings: '2000',
    monthlyExpenses: '4000',
    annualReturn: '7',
    swr: '4',
  })
  const f = (k, v) => setForm(p => ({ ...p, [k]: v }))

  const result = useMemo(() => {
    const P = Number(form.portfolio) || 0
    const s = Number(form.monthlySavings) || 0
    const e = Number(form.monthlyExpenses) || 0
    const r = (Number(form.annualReturn) || 7) / 100
    const swr = (Number(form.swr) || 4) / 100

    if (e <= 0 || swr <= 0) return null

    const annualExpenses = e * 12
    const target = annualExpenses / swr
    const monthly = r / 12

    if (P >= target) {
      return { years: 0, months: 0, target, pct: 100 }
    }

    let bal = P
    let months = 0
    while (bal < target && months < 1200) {
      bal = bal * (1 + monthly) + s
      months++
    }

    const years = Math.floor(months / 12)
    const remMonths = months % 12
    const pct = Math.min(100, (P / target) * 100)

    return { years, months: remMonths, target, pct }
  }, [form])

  return (
    <CalcCard title="Time to Financial Independence">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Current Portfolio ($)">
          <Input value={form.portfolio} onChange={v => f('portfolio', v)} placeholder="50000" />
        </Field>
        <Field label="Monthly Savings ($)">
          <Input value={form.monthlySavings} onChange={v => f('monthlySavings', v)} placeholder="2000" />
        </Field>
        <Field label="Monthly Expenses ($)">
          <Input value={form.monthlyExpenses} onChange={v => f('monthlyExpenses', v)} placeholder="4000" />
        </Field>
        <Field label="Annual Return (%)">
          <Input value={form.annualReturn} onChange={v => f('annualReturn', v)} step="0.1" />
        </Field>
        <Field label="Safe Withdrawal Rate (%)">
          <select
            value={form.swr}
            onChange={e => f('swr', e.target.value)}
            className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
            style={{ background: 'var(--color-bg-input, rgba(30,30,50,0.9))', border: '1px solid var(--color-border-subtle)' }}
          >
            <option value="3.5">3.5% (conservative / 40+ yr)</option>
            <option value="4">4% (standard 30-yr)</option>
            <option value="4.5">4.5% (flexible spending)</option>
          </select>
        </Field>
      </div>

      {result && (
        <ResultBox>
          <p className="text-xs text-[color:var(--color-text-secondary)]">FI Target</p>
          <p className="text-xl font-bold" style={{ color: '#2dd4bf' }}>{fmt(result.target)}</p>
          {result.years === 0 ? (
            <p className="text-sm font-semibold" style={{ color: '#4ade80' }}>
              You have already reached FI at this spending rate.
            </p>
          ) : (
            <p className="text-sm font-semibold text-[color:var(--color-text-primary)]">
              Time to FI: {result.years} yr{result.years !== 1 ? 's' : ''}
              {result.months > 0 ? ` ${result.months} mo` : ''}
            </p>
          )}
          <div className="mt-2">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-[color:var(--color-text-secondary)]">Progress</span>
              <span>{result.pct.toFixed(1)}%</span>
            </div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${result.pct}%`, background: '#2dd4bf' }}
              />
            </div>
          </div>
        </ResultBox>
      )}
      <Disclaimer />
    </CalcCard>
  )
}

// ─── 3. Target Retirement Number ─────────────────────────────────────────────

function TargetRetirementCalc() {
  const [form, setForm] = useState({
    annualSpend: '60000',
    swr: '4',
  })
  const f = (k, v) => setForm(p => ({ ...p, [k]: v }))

  const result = useMemo(() => {
    const spend = Number(form.annualSpend) || 0
    const swr = (Number(form.swr) || 4) / 100
    if (spend <= 0 || swr <= 0) return null
    return {
      target: spend / swr,
      swr,
      monthly: spend / 12,
    }
  }, [form])

  return (
    <CalcCard title="Target Retirement Number">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Expected Annual Spend in Retirement ($)">
          <Input value={form.annualSpend} onChange={v => f('annualSpend', v)} step="1000" />
        </Field>
        <Field label="Safe Withdrawal Rate">
          <select
            value={form.swr}
            onChange={e => f('swr', e.target.value)}
            className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
            style={{ background: 'var(--color-bg-input, rgba(30,30,50,0.9))', border: '1px solid var(--color-border-subtle)' }}
          >
            <option value="3.5">3.5% — Conservative (40+ yr horizon)</option>
            <option value="4">4% — Standard (30-yr horizon)</option>
            <option value="4.5">4.5% — Flexible spending / Guyton-Klinger</option>
          </select>
        </Field>
      </div>

      {result && (
        <ResultBox>
          <p className="text-xs text-[color:var(--color-text-secondary)]">Required Portfolio at {form.swr}% SWR</p>
          <p className="text-3xl font-bold" style={{ color: '#2dd4bf' }}>{fmt(result.target)}</p>
          <p className="text-xs text-[color:var(--color-text-secondary)]">
            {fmtFull(result.monthly)}/mo spend → {fmtFull(result.target)} portfolio
          </p>
          <p className="text-xs mt-1 text-[color:var(--color-text-tertiary)]">
            This is the portfolio size at which a {form.swr}% annual withdrawal supports your spending indefinitely (historically).
          </p>
        </ResultBox>
      )}
      <Disclaimer />
    </CalcCard>
  )
}

// ─── 4. Withdrawal Sustainability ────────────────────────────────────────────

function WithdrawalSustainabilityCalc() {
  const [form, setForm] = useState({
    portfolio: '1000000',
    annualWithdrawal: '50000',
    years: '30',
    returnPct: '7',
  })
  const f = (k, v) => setForm(p => ({ ...p, [k]: v }))

  const result = useMemo(() => {
    let bal = Number(form.portfolio) || 0
    const w = Number(form.annualWithdrawal) || 0
    const n = Math.round(Number(form.years)) || 30
    const r = (Number(form.returnPct) || 7) / 100

    if (w <= 0 || bal <= 0) return null

    const initialRate = (w / bal) * 100
    let exhaustionYear = null
    let finalBalance = bal

    for (let yr = 1; yr <= n; yr++) {
      bal = bal * (1 + r) - w
      if (bal <= 0 && exhaustionYear === null) {
        exhaustionYear = yr
        bal = 0
      }
    }
    finalBalance = bal

    return { initialRate, exhaustionYear, finalBalance, survived: exhaustionYear === null }
  }, [form])

  return (
    <CalcCard title="Withdrawal Sustainability">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starting Portfolio ($)">
          <Input value={form.portfolio} onChange={v => f('portfolio', v)} step="10000" />
        </Field>
        <Field label="Annual Withdrawal ($)">
          <Input value={form.annualWithdrawal} onChange={v => f('annualWithdrawal', v)} step="1000" />
        </Field>
        <Field label="Time Horizon (years)">
          <Input value={form.years} onChange={v => f('years', v)} step="1" max="60" />
        </Field>
        <Field label="Annual Return Assumption (%)">
          <Input value={form.returnPct} onChange={v => f('returnPct', v)} step="0.1" />
        </Field>
      </div>

      {result && (
        <ResultBox color={result.survived ? '#4ade80' : '#f87171'}>
          <div className="flex items-center gap-2">
            <span
              className="text-sm font-bold"
              style={{ color: result.survived ? '#4ade80' : '#f87171' }}
            >
              {result.survived ? 'Portfolio survives' : `Portfolio exhausted`}
            </span>
            {!result.survived && (
              <span className="text-sm text-[color:var(--color-text-secondary)]">
                in year {result.exhaustionYear}
              </span>
            )}
          </div>
          <p className="text-xs text-[color:var(--color-text-secondary)]">
            Initial withdrawal rate: {result.initialRate.toFixed(2)}%
          </p>
          {result.survived && (
            <p className="text-xs text-[color:var(--color-text-secondary)]">
              Balance after {form.years} years: {fmt(result.finalBalance)}
            </p>
          )}
          <p className="text-xs text-[color:var(--color-text-tertiary)] mt-1">
            Note: This is a deterministic single-return model. Real returns vary year to year.
            Monte Carlo or historical simulations are more accurate for planning.
          </p>
        </ResultBox>
      )}
      <Disclaimer />
    </CalcCard>
  )
}

// ─── 5. Asset Allocation by Age ───────────────────────────────────────────────

function AssetAllocationByAgeCalc() {
  const [age, setAge] = useState('35')
  const [riskTolerance, setRiskTolerance] = useState('moderate')

  const result = useMemo(() => {
    const a = Number(age) || 35

    const frameworks = [
      { name: '100 − Age (Conservative)', stocks: Math.max(0, 100 - a), bonds: Math.min(100, a) },
      { name: '110 − Age (Moderate)',      stocks: Math.max(0, 110 - a), bonds: Math.min(100, a) },
      { name: '120 − Age (Aggressive)',    stocks: Math.max(0, 120 - a), bonds: Math.min(100, a) },
    ]

    const recommended = riskTolerance === 'conservative'
      ? frameworks[0]
      : riskTolerance === 'aggressive'
        ? frameworks[2]
        : frameworks[1]

    return { frameworks, recommended }
  }, [age, riskTolerance])

  return (
    <CalcCard title="Asset Allocation by Age">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Age">
          <Input value={age} onChange={setAge} step="1" min="18" max="100" placeholder="35" />
        </Field>
        <Field label="Risk Tolerance">
          <select
            value={riskTolerance}
            onChange={e => setRiskTolerance(e.target.value)}
            className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
            style={{ background: 'var(--color-bg-input, rgba(30,30,50,0.9))', border: '1px solid var(--color-border-subtle)' }}
          >
            <option value="conservative">Conservative</option>
            <option value="moderate">Moderate</option>
            <option value="aggressive">Aggressive</option>
          </select>
        </Field>
      </div>

      <ResultBox>
        <p className="text-xs text-[color:var(--color-text-secondary)] mb-2">
          Three reference frameworks (educational, not binding):
        </p>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-[color:var(--color-text-tertiary)]">
              <th className="text-left py-1 font-normal">Framework</th>
              <th className="text-right py-1 font-normal">Stocks</th>
              <th className="text-right py-1 font-normal">Bonds</th>
            </tr>
          </thead>
          <tbody>
            {result.frameworks.map((fw, i) => (
              <tr
                key={fw.name}
                className="border-t"
                style={{
                  borderColor: 'var(--color-border-subtle)',
                  background: fw.name === result.recommended.name ? 'rgba(45,212,191,0.08)' : undefined,
                }}
              >
                <td className="py-2 pr-3 text-[color:var(--color-text-secondary)]">
                  {fw.name}
                  {fw.name === result.recommended.name && (
                    <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(45,212,191,0.18)', color: '#2dd4bf' }}>
                      your level
                    </span>
                  )}
                </td>
                <td className="py-2 text-right font-semibold" style={{ color: '#2dd4bf' }}>{fw.stocks}%</td>
                <td className="py-2 text-right text-[color:var(--color-text-secondary)]">{fw.bonds}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-[color:var(--color-text-tertiary)] mt-2">
          These are starting-point rules of thumb, not financial advice. Your situation — income stability, other assets, goals — matters more than your age.
        </p>
      </ResultBox>
      <Disclaimer />
    </CalcCard>
  )
}

// ─── 6. Bond Tent / Equity Glidepath ─────────────────────────────────────────

function BondTentCalc() {
  const [form, setForm] = useState({
    yearsToRetirement: '10',
    currentBondPct: '30',
    peakBondPct: '45',
    finalBondPct: '30',
    yearsInRetirement: '30',
  })
  const f = (k, v) => setForm(p => ({ ...p, [k]: v }))

  const rows = useMemo(() => {
    const pre = Math.max(0, Math.round(Number(form.yearsToRetirement))) || 10
    const post = Math.max(0, Math.round(Number(form.yearsInRetirement))) || 30
    const current = Number(form.currentBondPct) || 30
    const peak = Number(form.peakBondPct) || 45
    const final = Number(form.finalBondPct) || 30

    const result = []

    // Pre-retirement: ramp bonds from current → peak
    for (let i = pre; i >= 1; i--) {
      const t = (pre - i) / Math.max(1, pre)
      const bonds = current + (peak - current) * t
      result.push({ label: `Year -${i}`, bonds: Math.round(bonds * 10) / 10, phase: 'pre' })
    }

    // Retirement year 0
    result.push({ label: 'Retire (Y0)', bonds: peak, phase: 'retire' })

    // Post-retirement: ramp bonds from peak → final
    for (let i = 1; i <= post; i++) {
      const t = i / post
      const bonds = peak + (final - peak) * t
      result.push({ label: `Year +${i}`, bonds: Math.round(bonds * 10) / 10, phase: 'post' })
    }

    return result
  }, [form])

  return (
    <CalcCard title="Bond Tent / Equity Glidepath">
      <p className="text-xs text-[color:var(--color-text-secondary)]">
        A bond tent overweights bonds around retirement to mitigate sequence-of-returns risk, then lets equities rise in later retirement.
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Years to Retirement">
          <Input value={form.yearsToRetirement} onChange={v => f('yearsToRetirement', v)} step="1" max="40" />
        </Field>
        <Field label="Current Bond % (today)">
          <Input value={form.currentBondPct} onChange={v => f('currentBondPct', v)} step="1" max="100" />
        </Field>
        <Field label="Peak Bond % (at retirement)">
          <Input value={form.peakBondPct} onChange={v => f('peakBondPct', v)} step="1" max="100" />
        </Field>
        <Field label="Final Bond % (end of retirement)">
          <Input value={form.finalBondPct} onChange={v => f('finalBondPct', v)} step="1" max="100" />
        </Field>
        <Field label="Years in Retirement">
          <Input value={form.yearsInRetirement} onChange={v => f('yearsInRetirement', v)} step="1" max="60" />
        </Field>
      </div>

      {rows.length > 0 && (
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-xs">
            <thead className="sticky top-0" style={{ background: 'var(--color-bg-glass)' }}>
              <tr className="text-[color:var(--color-text-tertiary)]">
                <th className="text-left py-1.5 pr-4 font-normal">Year</th>
                <th className="text-right py-1.5 pr-4 font-normal">Bonds %</th>
                <th className="text-right py-1.5 font-normal">Equities %</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={i}
                  className="border-t"
                  style={{
                    borderColor: 'var(--color-border-subtle)',
                    background: r.phase === 'retire' ? 'rgba(45,212,191,0.08)' : undefined,
                  }}
                >
                  <td className="py-1.5 pr-4 text-[color:var(--color-text-secondary)]">
                    {r.label}
                    {r.phase === 'retire' && (
                      <span className="ml-1.5 text-[10px] px-1.5 rounded-full" style={{ background: 'rgba(45,212,191,0.18)', color: '#2dd4bf' }}>
                        peak tent
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-4 text-right" style={{ color: '#60a5fa' }}>
                    {r.bonds.toFixed(0)}%
                  </td>
                  <td className="py-1.5 text-right" style={{ color: '#2dd4bf' }}>
                    {(100 - r.bonds).toFixed(0)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Disclaimer />
    </CalcCard>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

function InvestSideNav({ active }) {
  const navigate = useNavigate()
  return (
    <aside className="flex-shrink-0 self-start sticky top-6" style={{ width: 148 }}>
      <p className="text-[10px] uppercase tracking-widest px-2 mb-1.5" style={{ color: 'var(--color-text-tertiary)' }}>
        Invest
      </p>
      <div className="flex flex-col gap-0.5">
        {INVEST_SUB_NAV.map(item => (
          <button
            key={item.path}
            onClick={() => navigate(item.path)}
            className="px-3 py-2 text-xs font-medium rounded-lg text-left transition-all"
            style={
              active === item.path
                ? { background: 'rgba(45,212,191,0.15)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.3)' }
                : { background: 'transparent', color: 'var(--color-text-secondary)', border: '1px solid transparent' }
            }
          >
            {item.label}
          </button>
        ))}
      </div>
    </aside>
  )
}

export default function InvestCalculators() {
  const navigate = useNavigate()

  return (
    <MoneyLayout activeTab="invest">
      <div className="flex gap-6">
        <InvestSideNav active="/money/invest/calculators" />
        <div className="flex-1 min-w-0 flex flex-col gap-5">
        <CompoundInterestCalc />
        <TimeToFICalc />
        <TargetRetirementCalc />
        <WithdrawalSustainabilityCalc />
        <AssetAllocationByAgeCalc />
        <BondTentCalc />
        </div>
      </div>
    </MoneyLayout>
  )
}

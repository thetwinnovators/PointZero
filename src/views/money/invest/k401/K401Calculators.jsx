import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../../MoneyLayout.jsx'
import { useStoreSelector } from '../../../../store/useStore.js'
import { currentLimits, getLimits } from '../../../../lib/money/irsLimits.js'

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

function pct(n) {
  return `${Number.isFinite(n) ? n.toFixed(1) : '0'}%`
}

const DISCLAIMER = 'This is educational math based on your inputs and stated assumptions. Confirm plan details with your plan administrator and tax treatment with a tax professional before acting.'

function DisclaimerFooter() {
  return (
    <p className="text-[11px] italic mt-1" style={{ color: 'var(--color-text-tertiary)' }}>
      {DISCLAIMER}
    </p>
  )
}

function CalcCard({ title, children }) {
  return (
    <div className="rounded-xl p-5 flex flex-col gap-4" style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}>
      <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">{title}</h3>
      {children}
    </div>
  )
}

function Row({ label, value, valueColor, sub }) {
  return (
    <div className="flex items-baseline justify-between text-xs gap-2">
      <span style={{ color: 'var(--color-text-secondary)' }}>{label}</span>
      <div className="text-right">
        <span className="font-semibold" style={{ color: valueColor || 'var(--color-text-primary)' }}>{value}</span>
        {sub && <p className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{sub}</p>}
      </div>
    </div>
  )
}

function NumInput({ label, value, onChange, placeholder, step = '1', min = '0', max, hint }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs text-[color:var(--color-text-secondary)]">{label}</label>
      <input
        type="number" min={min} step={step} max={max}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
        style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
      />
      {hint && <p className="text-[10px]" style={{ color: 'var(--color-text-tertiary)' }}>{hint}</p>}
    </div>
  )
}

function ResultBox({ children }) {
  return (
    <div className="rounded-lg p-4 flex flex-col gap-2" style={{ background: 'rgba(45,212,191,0.06)', border: '1px solid rgba(45,212,191,0.15)' }}>
      {children}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Calc 1: Match Optimizer
// ─────────────────────────────────────────────────────────────
function MatchOptimizer({ profile }) {
  const limits = currentLimits()

  const [f, setF] = useState({
    salary:         String(profile?.annualSalary || '100000'),
    matchType:      profile?.matchType || 'tiered',
    matchTiers:     profile?.matchTiers || [{ matchOnFirst: 6, matchPct: 50 }],
    matchFlatPct:   String(profile?.matchFlatPct || ''),
    matchDiscAmt:   String(profile?.matchDiscretionaryAmt || ''),
    currentPct:     String((Number(profile?.preTaxPct || 0) + Number(profile?.rothPct || 0)) || '6'),
    ppRemaining:    '12',
    trueUp:         profile?.planOffersTrueUp || false,
  })
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))

  const r = useMemo(() => {
    const salary      = Number(f.salary) || 0
    const currentPct  = Number(f.currentPct) / 100 || 0
    const ppRemaining = Number(f.ppRemaining) || 12
    if (salary <= 0) return null

    // Calculate min % for full match
    let minPct = 0
    if (f.matchType === 'tiered') {
      minPct = (f.matchTiers || []).reduce((acc, t) => acc + (Number(t.matchOnFirst) || 0), 0)
    }

    // Full match value
    let fullMatchAmt = 0
    if (f.matchType === 'flat') {
      fullMatchAmt = salary * ((Number(f.matchFlatPct) || 0) / 100)
    } else if (f.matchType === 'discretionary') {
      fullMatchAmt = Number(f.matchDiscAmt) || 0
    } else {
      for (const t of (f.matchTiers || [])) {
        const cap  = (Number(t.matchOnFirst) || 0) / 100
        const rate = (Number(t.matchPct) || 0) / 100
        fullMatchAmt += salary * cap * rate
      }
    }

    // Current match
    let currentMatch = 0
    if (f.matchType === 'flat') {
      currentMatch = fullMatchAmt
    } else if (f.matchType === 'discretionary') {
      currentMatch = fullMatchAmt
    } else {
      for (const t of (f.matchTiers || [])) {
        const cap  = (Number(t.matchOnFirst) || 0) / 100
        const rate = (Number(t.matchPct) || 0) / 100
        currentMatch += salary * Math.min(currentPct, cap) * rate
      }
    }

    const leftOnTable = Math.max(0, fullMatchAmt - currentMatch)

    // Min $ per paycheck to get full match
    // Assume the remaining paychecks represent remaining salary/totalPP * totalPP * minPct
    const annualMinContrib = salary * (minPct / 100)
    const minPerPaycheck   = ppRemaining > 0 ? annualMinContrib / (ppRemaining + (26 - ppRemaining)) : 0

    // Recovery if increasing now
    const increasedMatch = fullMatchAmt
    const recovered = increasedMatch - currentMatch

    return { minPct, fullMatchAmt, currentMatch, leftOnTable, annualMinContrib, minPerPaycheck: minPerPaycheck * 26 / 26, recovered, trueUp: f.trueUp }
  }, [f])

  return (
    <CalcCard title="1 — Match Optimizer">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <NumInput label="Annual Salary ($)" value={f.salary} onChange={v => set('salary', v)} placeholder="100000" step="1000" />
        <NumInput label="Your Current Contribution (%)" value={f.currentPct} onChange={v => set('currentPct', v)} placeholder="6" step="0.5" max="100" />
        <NumInput label="Paychecks Remaining this Year" value={f.ppRemaining} onChange={v => set('ppRemaining', v)} placeholder="12" step="1" max="52" />
      </div>

      {/* Match formula inputs */}
      <div className="flex flex-col gap-2">
        <div className="flex gap-2 flex-wrap">
          {[['tiered', 'Tiered'], ['flat', 'Flat %'], ['discretionary', 'Discretionary']].map(([val, lbl]) => (
            <button key={val} onClick={() => set('matchType', val)} className="px-3 py-1 text-xs font-medium rounded-full"
              style={f.matchType === val
                ? { background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }
                : { background: 'rgba(255,255,255,0.05)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }}>
              {lbl}
            </button>
          ))}
        </div>
        {f.matchType === 'tiered' && (f.matchTiers || []).map((t, i) => (
          <div key={i} className="flex items-end gap-3 flex-wrap">
            <NumInput label={`Tier ${i+1}: Match %`} value={t.matchPct} onChange={v => setF(p => ({ ...p, matchTiers: p.matchTiers.map((r, j) => j===i ? {...r, matchPct:v} : r) }))} placeholder="50" step="5" max="200" />
            <NumInput label="on first X% of salary" value={t.matchOnFirst} onChange={v => setF(p => ({ ...p, matchTiers: p.matchTiers.map((r, j) => j===i ? {...r, matchOnFirst:v} : r) }))} placeholder="6" step="0.5" max="100" />
          </div>
        ))}
        {f.matchType === 'flat' && <NumInput label="Employer contributes X% of salary" value={f.matchFlatPct} onChange={v => set('matchFlatPct', v)} placeholder="3" step="0.5" />}
        {f.matchType === 'discretionary' && <NumInput label="Expected employer $ amount" value={f.matchDiscAmt} onChange={v => set('matchDiscAmt', v)} placeholder="2000" step="100" />}
        <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--color-text-secondary)' }}>
          <input type="checkbox" checked={f.trueUp} onChange={e => set('trueUp', e.target.checked)} style={{ accentColor: '#2dd4bf' }} />
          Plan offers true-up at year-end
        </label>
      </div>

      {r && (
        <ResultBox>
          <Row label="Minimum % to capture full match" value={`${r.minPct}%`} valueColor="#2dd4bf" />
          <Row label="Full match value / year" value={fmtFull(r.fullMatchAmt)} valueColor="#4ade80" />
          <Row label="Current match at your %" value={fmtFull(r.currentMatch)} />
          <Row label="Dollars left on table" value={r.leftOnTable > 0 ? fmtFull(r.leftOnTable) : 'None — full match captured'} valueColor={r.leftOnTable > 0 ? '#f87171' : '#4ade80'} />
          {r.leftOnTable > 0 && r.recovered > 0 && (
            <Row label="If you increase to min % now" value={`+${fmtFull(r.recovered)} recovered`} valueColor="#4ade80" />
          )}
          {r.trueUp && (
            <p className="text-xs mt-1" style={{ color: '#4ade80' }}>
              Your plan has a true-up: front-loading contributions is safe — missed match dollars will be credited at year-end.
            </p>
          )}
          {!r.trueUp && (
            <p className="text-xs mt-1" style={{ color: 'var(--color-text-tertiary)' }}>
              No true-up confirmed: spread contributions evenly to avoid losing per-paycheck match dollars.
            </p>
          )}
        </ResultBox>
      )}
      <DisclaimerFooter />
    </CalcCard>
  )
}

// ─────────────────────────────────────────────────────────────
// Calc 2: Contribution Pacing
// ─────────────────────────────────────────────────────────────
function ContribPacing({ profile }) {
  const year   = new Date().getFullYear()
  const limits = currentLimits()

  const freq = profile?.payFrequency || 'biweekly'
  const ppMap = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }
  const totalPP = ppMap[freq] || 26

  const [f, setF] = useState({
    ytdContributed: '',
    currentPct: String(Number(profile?.preTaxPct || 0) + Number(profile?.rothPct || 0) || '6'),
    ppRemaining: '12',
    salary: String(profile?.annualSalary || '100000'),
    trueUp: profile?.planOffersTrueUp || false,
  })
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))

  const r = useMemo(() => {
    const salary       = Number(f.salary) || 0
    const ytd          = Number(f.ytdContributed) || 0
    const currentPct   = Number(f.currentPct) / 100 || 0
    const ppRemaining  = Number(f.ppRemaining) || 0
    const employeeLimit = limits.employeeDeferral401k

    if (salary <= 0 || ppRemaining <= 0) return null

    const perPaycheck  = salary * currentPct / totalPP
    const projected    = ytd + perPaycheck * ppRemaining
    const limitHit     = projected >= employeeLimit
    const ppToLimit    = Math.max(0, Math.ceil((employeeLimit - ytd) / perPaycheck))
    const shortfall    = Math.max(0, employeeLimit - projected)
    const excess       = Math.max(0, projected - employeeLimit)

    // % to hit limit exactly on last paycheck
    const idealPerPP   = (employeeLimit - ytd) / ppRemaining
    const idealPct     = salary > 0 ? (idealPerPP * totalPP / salary) * 100 : 0

    // Front-loading risk (no true-up): if you max out before year-end and plan
    // pays match per-paycheck, estimate paychecks with no match
    let frontLoadRisk = 0
    if (!f.trueUp && ppToLimit < ppRemaining) {
      const matchTiers = profile?.matchTiers || [{ matchOnFirst: 6, matchPct: 50 }]
      let annualMatch = 0
      for (const t of matchTiers) {
        const cap  = (Number(t.matchOnFirst) || 0) / 100
        const rate = (Number(t.matchPct) || 0) / 100
        annualMatch += salary * Math.min(currentPct, cap) * rate
      }
      const matchPerPP    = annualMatch / totalPP
      const ppWithNoMatch = ppRemaining - ppToLimit
      frontLoadRisk = matchPerPP * ppWithNoMatch
    }

    return { projected, limitHit, shortfall, excess, ppToLimit, idealPct, idealPerPP, frontLoadRisk, employeeLimit, ppRemaining }
  }, [f, limits, totalPP, profile])

  return (
    <CalcCard title="2 — Contribution Pacing">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <NumInput label="Annual Salary ($)" value={f.salary} onChange={v => set('salary', v)} placeholder="100000" step="1000" />
        <NumInput label="YTD Contributed ($)" value={f.ytdContributed} onChange={v => set('ytdContributed', v)} placeholder="8000" step="100" />
        <NumInput label="Current Contribution %" value={f.currentPct} onChange={v => set('currentPct', v)} placeholder="6" step="0.5" max="100" />
        <NumInput label="Paychecks Remaining" value={f.ppRemaining} onChange={v => set('ppRemaining', v)} placeholder="12" step="1" max="52" />
        <label className="flex items-center gap-2 text-xs cursor-pointer col-span-2" style={{ color: 'var(--color-text-secondary)' }}>
          <input type="checkbox" checked={f.trueUp} onChange={e => set('trueUp', e.target.checked)} style={{ accentColor: '#2dd4bf' }} />
          Plan has true-up
        </label>
      </div>

      {r && (
        <ResultBox>
          <Row label={`${year} IRS employee limit`} value={fmtFull(r.employeeLimit)} />
          <Row label="Projected year-end total" value={fmtFull(r.projected)} valueColor={r.limitHit ? '#4ade80' : '#2dd4bf'} />
          {r.shortfall > 0 && <Row label="Shortfall" value={fmtFull(r.shortfall)} valueColor="#f87171" />}
          {r.excess > 0 && <Row label="Over-contribution risk" value={fmtFull(r.excess)} valueColor="#f87171" sub="Excess deferrals must be withdrawn by April 15 and are taxable in the year contributed." />}
          {!r.limitHit && r.ppToLimit < r.ppRemaining && (
            <Row label="IRS limit hit after paycheck" value={`#${r.ppToLimit}`} />
          )}
          {r.frontLoadRisk > 0 && (
            <Row label="Match dollars at risk (front-load, no true-up)" value={fmtFull(r.frontLoadRisk)} valueColor="#f87171" sub="No true-up: paychecks after limit is hit may receive no match." />
          )}
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 8, marginTop: 4 }}>
            <Row label={`% to hit limit exactly on last paycheck`} value={`${r.idealPct.toFixed(2)}%`} valueColor="#4ade80" sub={`= ${fmtFull(r.idealPerPP)} per paycheck`} />
          </div>
        </ResultBox>
      )}
      <DisclaimerFooter />
    </CalcCard>
  )
}

// ─────────────────────────────────────────────────────────────
// Calc 3: Roth vs Traditional
// ─────────────────────────────────────────────────────────────
function RothVsTraditional() {
  const [f, setF] = useState({
    contribution: '10000',
    currentBracket: '22',
    retireBracket: '22',
    years: '25',
    returnPct: '7',
  })
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))

  const r = useMemo(() => {
    const contrib    = Number(f.contribution) || 0
    const curBracket = Number(f.currentBracket) / 100 || 0
    const retBracket = Number(f.retireBracket) / 100 || 0
    const years      = Number(f.years) || 0
    const ret        = Number(f.returnPct) / 100 || 0
    if (contrib <= 0 || years <= 0) return null

    const fv = (pv, r, y) => pv * Math.pow(1 + r, y)

    // Roth: contribute after-tax dollars
    const rothFV         = fv(contrib, ret, years)
    const rothSpendable  = rothFV  // no tax at withdrawal

    // Traditional: contribute pre-tax
    const tradPreTaxSavings = contrib * curBracket  // tax saved today
    const tradFV            = fv(contrib, ret, years)
    const tradAfterTax      = tradFV * (1 - retBracket)
    // If tax savings reinvested (best case for trad)
    const savingsReinvested = fv(tradPreTaxSavings, ret, years) * (1 - retBracket)
    const tradPlusSavings   = tradAfterTax + savingsReinvested

    // Break-even retirement bracket
    // rothFV = tradFV * (1 - breakEvenBracket) → breakEvenBracket = 1 - (rothFV / tradFV)
    const breakEvenBracket = Math.max(0, 1 - (rothFV / tradFV))

    // Sensitivity table
    const brackets = [0.10, 0.12, 0.22, 0.24, 0.32, 0.37]
    const sensitivity = brackets.map(br => ({
      bracket: (br * 100).toFixed(0),
      tradSpendable: fmtFull(tradFV * (1 - br)),
      rothSpendable: fmtFull(rothFV),
      rothWins: rothFV > tradFV * (1 - br),
    }))

    return { rothFV, rothSpendable, tradFV, tradAfterTax, tradPreTaxSavings, tradPlusSavings, breakEvenBracket, sensitivity }
  }, [f])

  return (
    <CalcCard title="3 — Roth vs Traditional">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <NumInput label="Annual Contribution ($)" value={f.contribution} onChange={v => set('contribution', v)} placeholder="10000" step="500" />
        <NumInput label="Current Marginal Bracket (%)" value={f.currentBracket} onChange={v => set('currentBracket', v)} placeholder="22" step="1" max="50" />
        <NumInput label="Expected Retirement Bracket (%)" value={f.retireBracket} onChange={v => set('retireBracket', v)} placeholder="22" step="1" max="50" />
        <NumInput label="Years to Retirement" value={f.years} onChange={v => set('years', v)} placeholder="25" step="1" max="50" />
        <NumInput label="Expected Annual Return (%)" value={f.returnPct} onChange={v => set('returnPct', v)} placeholder="7" step="0.5" />
      </div>

      {r && (
        <>
          <ResultBox>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <p className="font-semibold mb-1" style={{ color: '#60a5fa' }}>Roth Path</p>
                <p style={{ color: 'var(--color-text-secondary)' }}>Contribute after-tax: {fmtFull(Number(f.contribution))}</p>
                <p style={{ color: 'var(--color-text-secondary)' }}>Grows to: {fmt(r.rothFV)}</p>
                <p style={{ color: 'var(--color-text-secondary)' }}>Tax at withdrawal: $0</p>
                <p className="mt-1 font-bold" style={{ color: '#4ade80' }}>Spendable: {fmt(r.rothSpendable)}</p>
              </div>
              <div>
                <p className="font-semibold mb-1" style={{ color: '#2dd4bf' }}>Traditional Path</p>
                <p style={{ color: 'var(--color-text-secondary)' }}>Contribute pre-tax: {fmtFull(Number(f.contribution))}</p>
                <p style={{ color: 'var(--color-text-secondary)' }}>Tax saved today: {fmtFull(r.tradPreTaxSavings)}</p>
                <p style={{ color: 'var(--color-text-secondary)' }}>Grows to: {fmt(r.tradFV)}</p>
                <p style={{ color: 'var(--color-text-secondary)' }}>After-tax (at ret. bracket): {fmt(r.tradAfterTax)}</p>
                <p className="mt-1 font-bold" style={{ color: '#2dd4bf' }}>Spendable: {fmt(r.tradAfterTax)}</p>
                <p style={{ color: 'var(--color-text-tertiary)' }}>If tax savings also invested: {fmt(r.tradPlusSavings)}</p>
              </div>
            </div>
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 8, marginTop: 4 }}>
              <Row label="Break-even retirement bracket" value={`${(r.breakEvenBracket * 100).toFixed(1)}%`} sub="At this rate, Roth and Traditional produce the same spendable amount." />
            </div>
          </ResultBox>

          {/* Sensitivity table */}
          <div>
            <p className="text-xs font-semibold mb-2" style={{ color: 'var(--color-text-secondary)' }}>Sensitivity: Spendable by Retirement Bracket</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr style={{ color: 'var(--color-text-tertiary)' }}>
                    <th className="text-left py-1 pr-3">Ret. Bracket</th>
                    <th className="text-right py-1 px-2">Traditional</th>
                    <th className="text-right py-1 px-2">Roth</th>
                    <th className="text-right py-1 pl-2">Higher</th>
                  </tr>
                </thead>
                <tbody>
                  {r.sensitivity.map(row => (
                    <tr key={row.bracket} style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                      <td className="py-1 pr-3" style={{ color: 'var(--color-text-secondary)' }}>{row.bracket}%</td>
                      <td className="text-right px-2" style={{ color: '#2dd4bf' }}>{row.tradSpendable}</td>
                      <td className="text-right px-2" style={{ color: '#60a5fa' }}>{row.rothSpendable}</td>
                      <td className="text-right pl-2 font-semibold" style={{ color: row.rothWins ? '#60a5fa' : '#2dd4bf' }}>
                        {row.rothWins ? 'Roth' : 'Traditional'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-lg p-3 text-xs flex flex-col gap-1" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
            <p className="font-semibold mb-1" style={{ color: 'var(--color-text-secondary)' }}>Your choice depends on:</p>
            <ul className="list-disc pl-4 flex flex-col gap-0.5" style={{ color: 'var(--color-text-tertiary)' }}>
              <li>Whether you expect your tax bracket to be higher or lower in retirement</li>
              <li>Whether you value tax diversification across account types</li>
              <li>Your state's tax treatment of Traditional distributions vs Roth</li>
              <li>Whether you have other pre-tax balances affecting RMDs</li>
            </ul>
            <p className="font-semibold mt-2 mb-1" style={{ color: 'var(--color-text-secondary)' }}>Frameworks people use:</p>
            <ul className="list-disc pl-4 flex flex-col gap-0.5" style={{ color: 'var(--color-text-tertiary)' }}>
              <li>Early career / low bracket: lean Roth (lock in low rate now)</li>
              <li>Peak earning years / high bracket: lean Traditional (defer at high rate)</li>
              <li>Uncertain: split between both for bracket diversification</li>
            </ul>
          </div>
        </>
      )}
      <DisclaimerFooter />
    </CalcCard>
  )
}

// ─────────────────────────────────────────────────────────────
// Calc 4: Mega Backdoor Roth
// ─────────────────────────────────────────────────────────────
function MegaBackdoorRoth({ profile }) {
  const limits = currentLimits()

  const canUse = profile?.planAllowsAfterTax && profile?.planAllowsInServiceConversion

  const [f, setF] = useState({
    salary: String(profile?.annualSalary || '100000'),
    employeePreTax: String((Number(profile?.preTaxPct || 0) * (Number(profile?.annualSalary || 0)) / 100) || ''),
    employeeRoth: String((Number(profile?.rothPct || 0) * (Number(profile?.annualSalary || 0)) / 100) || ''),
    employerMatch: '',
  })
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))

  const freq = profile?.payFrequency || 'biweekly'
  const ppMap = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }
  const totalPP = ppMap[freq] || 26

  const r = useMemo(() => {
    const salary          = Number(f.salary) || 0
    const employeePreTax  = Number(f.employeePreTax) || 0
    const employeeRoth    = Number(f.employeeRoth) || 0
    const employerMatch   = Number(f.employerMatch) || 0
    const limit415c       = limits.totalAnnualAdditions

    const alreadyUsed     = employeePreTax + employeeRoth + employerMatch
    const afterTaxCapacity = Math.max(0, limit415c - alreadyUsed)
    const afterTaxPctPP    = salary > 0 && totalPP > 0 ? (afterTaxCapacity / salary) * 100 : 0

    return { limit415c, alreadyUsed, afterTaxCapacity, afterTaxPctPP }
  }, [f, limits, totalPP])

  if (!canUse) {
    return (
      <CalcCard title="4 — Mega Backdoor Roth Capacity">
        <div className="rounded-lg p-4 flex flex-col gap-2" style={{ background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.2)' }}>
          <p className="text-sm font-semibold" style={{ color: '#f87171' }}>Your plan does not support this strategy.</p>
          <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            Mega Backdoor Roth requires <strong>both</strong> plan features:
          </p>
          <ul className="text-xs list-disc pl-4 flex flex-col gap-1" style={{ color: 'var(--color-text-tertiary)' }}>
            <li>Plan allows after-tax contributions — {profile?.planAllowsAfterTax ? 'Yes' : 'Not set in profile'}</li>
            <li>Plan allows in-service conversion (in-plan Roth conversion) — {profile?.planAllowsInServiceConversion ? 'Yes' : 'Not set in profile'}</li>
          </ul>
          <p className="text-xs mt-1" style={{ color: 'var(--color-text-tertiary)' }}>
            Confirm both features with your HR department or plan administrator. Review the Summary Plan Description (SPD).
          </p>
        </div>
        <DisclaimerFooter />
      </CalcCard>
    )
  }

  return (
    <CalcCard title="4 — Mega Backdoor Roth Capacity">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <NumInput label="Annual Salary ($)" value={f.salary} onChange={v => set('salary', v)} placeholder="100000" step="1000" />
        <NumInput label="Employee Pre-Tax Contributions ($)" value={f.employeePreTax} onChange={v => set('employeePreTax', v)} placeholder="10000" step="500" />
        <NumInput label="Employee Roth Contributions ($)" value={f.employeeRoth} onChange={v => set('employeeRoth', v)} placeholder="0" step="500" />
        <NumInput label="Employer Match / Contributions ($)" value={f.employerMatch} onChange={v => set('employerMatch', v)} placeholder="3000" step="100" hint="Include all employer dollars: match + profit sharing" />
      </div>

      <ResultBox>
        <Row label={`§415(c) total limit (${new Date().getFullYear()})`} value={fmtFull(r.limit415c)} />
        <Row label="Employee + employer (already used)" value={fmtFull(r.alreadyUsed)} />
        <Row label="Remaining after-tax capacity" value={fmtFull(r.afterTaxCapacity)} valueColor={r.afterTaxCapacity > 0 ? '#4ade80' : '#f87171'} />
        <Row label="After-tax % of salary per paycheck" value={`${r.afterTaxPctPP.toFixed(1)}%`} sub="Set this in your plan's after-tax contribution election" />
        {r.afterTaxCapacity === 0 && (
          <p className="text-xs mt-1" style={{ color: '#f87171' }}>
            No after-tax room remaining — §415(c) limit is fully used by employee + employer contributions.
          </p>
        )}
      </ResultBox>
      <DisclaimerFooter />
    </CalcCard>
  )
}

// ─────────────────────────────────────────────────────────────
// Calc 5: Catch-Up & Super Catch-Up
// ─────────────────────────────────────────────────────────────
function CatchUpCalc({ profile }) {
  const limits = currentLimits()
  const year   = new Date().getFullYear()

  const [f, setF] = useState({
    age: String(profile?.age || ''),
    salary: String(profile?.annualSalary || ''),
    currentEmpContrib: '',
  })
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))

  const r = useMemo(() => {
    const age    = Number(f.age) || 0
    const salary = Number(f.salary) || 0
    const current = Number(f.currentEmpContrib) || 0
    if (age < 50) return null

    const base           = limits.employeeDeferral401k
    const catchUp50      = limits.catchUp50Plus
    const superCatchUp   = limits.superCatchUp60to63
    const isSuperWindow  = age >= 60 && age <= 63
    const catchUpAmount  = isSuperWindow ? superCatchUp : catchUp50
    const totalLimit     = base + catchUpAmount
    const additional     = Math.max(0, totalLimit - current)
    const highEarner     = salary >= 145000

    return { age, base, catchUp50, superCatchUp, isSuperWindow, catchUpAmount, totalLimit, additional, highEarner }
  }, [f, limits])

  const age = Number(f.age) || 0

  return (
    <CalcCard title="5 — Catch-Up & Super Catch-Up">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <NumInput label="Your Age" value={f.age} onChange={v => set('age', v)} placeholder="52" step="1" max="80" />
        <NumInput label="Annual Salary ($)" value={f.salary} onChange={v => set('salary', v)} placeholder="100000" step="1000" hint="Used to check SECURE 2.0 high-earner rule" />
        <NumInput label="Current Annual Employee Contributions ($)" value={f.currentEmpContrib} onChange={v => set('currentEmpContrib', v)} placeholder="15000" step="500" />
      </div>

      {age > 0 && age < 50 && (
        <div className="rounded-lg p-3 text-xs" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
          <p style={{ color: 'var(--color-text-secondary)' }}>Catch-up contributions become available at age 50. You are {50 - age} year{50 - age !== 1 ? 's' : ''} away.</p>
        </div>
      )}

      {r && (
        <ResultBox>
          <Row label={`${year} base employee deferral limit`} value={fmtFull(r.base)} />
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 8, marginTop: 4 }}>
            {r.isSuperWindow ? (
              <>
                <p className="text-xs font-semibold mb-2" style={{ color: '#2dd4bf' }}>
                  SECURE 2.0 Super Catch-Up (Ages 60–63)
                </p>
                <Row label="Super catch-up amount" value={fmtFull(r.superCatchUp)} valueColor="#2dd4bf" sub="$11,250 for ages 60–63 in 2026 — greater than the standard $7,500 for ages 50–59 and 64+" />
                <Row label="Standard catch-up (age 50–59, 64+)" value={fmtFull(r.catchUp50)} sub="For comparison" />
                <Row label="Your total deferral limit" value={fmtFull(r.totalLimit)} valueColor="#4ade80" />
              </>
            ) : (
              <>
                <p className="text-xs font-semibold mb-2" style={{ color: '#4ade80' }}>
                  Standard Catch-Up (Ages 50–59, 64+)
                </p>
                <Row label="Catch-up amount" value={fmtFull(r.catchUp50)} valueColor="#4ade80" />
                <Row label="Your total deferral limit" value={fmtFull(r.totalLimit)} valueColor="#4ade80" />
                {r.age >= 57 && r.age < 60 && (
                  <p className="text-xs mt-2" style={{ color: '#2dd4bf' }}>
                    Note: When you turn 60, you enter the SECURE 2.0 super catch-up window and your catch-up increases to ${r.superCatchUp.toLocaleString()}.
                  </p>
                )}
                {r.age === 64 && (
                  <p className="text-xs mt-2" style={{ color: 'var(--color-text-tertiary)' }}>
                    Age 64: the super catch-up window (60–63) has passed. Standard catch-up of ${r.catchUp50.toLocaleString()} applies.
                  </p>
                )}
              </>
            )}
          </div>
          {Number(f.currentEmpContrib) > 0 && (
            <Row label="Additional catch-up room available" value={fmtFull(r.additional)} valueColor={r.additional > 0 ? '#2dd4bf' : '#4ade80'} />
          )}
          {r.highEarner && (
            <div className="rounded-lg px-3 py-2 mt-2 text-xs" style={{ background: 'rgba(45,212,191,0.07)', border: '1px solid rgba(45,212,191,0.2)' }}>
              <p className="font-semibold mb-1" style={{ color: '#2dd4bf' }}>SECURE 2.0 High-Earner Catch-Up Rule</p>
              <p style={{ color: 'var(--color-text-secondary)' }}>
                Your salary exceeds $145,000. Under SECURE 2.0, catch-up contributions for high earners (prior-year wages &gt; $145,000)
                must be designated as Roth — they cannot be made on a pre-tax basis. Confirm this requirement with your plan administrator.
              </p>
            </div>
          )}
        </ResultBox>
      )}
      <DisclaimerFooter />
    </CalcCard>
  )
}

// ─────────────────────────────────────────────────────────────
// Calc 6: Vesting & Job-Change Cost
// ─────────────────────────────────────────────────────────────
function VestingCost({ profile }) {
  const [vestType, setVestType] = useState(profile?.vestingType || profile?.vestingSchedule || 'cliff')
  const [f, setF] = useState({
    tenureYears: '',
    tenureMonths: '',
    annualMatch: '',
    lifetimeMatch: '',
    cliffYears: String(profile?.vestingCliffYears || '3'),
  })
  const [graded, setGraded] = useState(profile?.vestingGraded || [
    { year: 1, pct: 20 }, { year: 2, pct: 40 }, { year: 3, pct: 60 }, { year: 4, pct: 80 }, { year: 5, pct: 100 },
  ])
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))

  const r = useMemo(() => {
    const tenureYrs   = Number(f.tenureYears) + Number(f.tenureMonths) / 12 || 0
    const annualMatch = Number(f.annualMatch) || 0
    const lifetime    = Number(f.lifetimeMatch) || annualMatch * tenureYrs

    if (lifetime <= 0) return null

    let vestedPct = 0
    let nextPct   = 100
    let nextDate  = null

    const today = new Date()
    if (vestType === 'immediate') {
      vestedPct = 100
    } else if (vestType === 'cliff') {
      const cliff = Number(f.cliffYears) || 3
      vestedPct = tenureYrs >= cliff ? 100 : 0
      const nextYear = cliff - Math.floor(tenureYrs)
      const nd = new Date(today)
      nd.setFullYear(nd.getFullYear() + nextYear)
      if (vestedPct < 100) nextDate = nd.toISOString().slice(0, 10)
    } else {
      for (const row of graded) {
        if (tenureYrs >= row.year) vestedPct = row.pct
        else if (!nextDate) {
          nextPct = row.pct
          const nd = new Date(today)
          nd.setFullYear(nd.getFullYear() + Math.ceil(row.year - tenureYrs))
          nextDate = nd.toISOString().slice(0, 10)
        }
      }
    }

    const vestedAmt   = lifetime * vestedPct / 100
    const unvestedAmt = lifetime - vestedAmt
    const nextEventAmt = vestType === 'cliff' ? (unvestedAmt) : lifetime * (nextPct / 100) - vestedAmt
    const perMonthVest = tenureYrs > 0 && vestType !== 'cliff' ? vestedAmt / (tenureYrs * 12) : null

    return { vestedPct, vestedAmt, unvestedAmt, nextDate, nextEventAmt, perMonthVest }
  }, [f, vestType, graded])

  return (
    <CalcCard title="6 — Vesting & Job-Change Cost">
      <div className="flex gap-2 flex-wrap">
        {[['immediate', 'Immediate'], ['cliff', 'Cliff'], ['graded', 'Graded']].map(([val, lbl]) => (
          <button key={val} onClick={() => setVestType(val)} className="px-3 py-1 text-xs font-medium rounded-full"
            style={vestType === val
              ? { background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }
              : { background: 'rgba(255,255,255,0.05)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }}>
            {lbl}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <NumInput label="Years at company" value={f.tenureYears} onChange={v => set('tenureYears', v)} placeholder="2" step="1" />
        <NumInput label="Additional months" value={f.tenureMonths} onChange={v => set('tenureMonths', v)} placeholder="6" step="1" max="11" />
        <NumInput label="Annual Employer Match ($)" value={f.annualMatch} onChange={v => set('annualMatch', v)} placeholder="3000" step="100" />
        <NumInput label="Lifetime Employer Match ($)" value={f.lifetimeMatch} onChange={v => set('lifetimeMatch', v)} placeholder="9000" step="500" hint="Leave blank to compute from tenure × annual" />
        {vestType === 'cliff' && <NumInput label="Cliff vesting years" value={f.cliffYears} onChange={v => set('cliffYears', v)} placeholder="3" step="1" max="6" />}
      </div>

      {vestType === 'graded' && (
        <div className="grid grid-cols-5 gap-2">
          {graded.map((row, i) => (
            <div key={i} className="flex flex-col gap-1">
              <label className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>Yr {row.year} %</label>
              <input type="number" min="0" max="100" value={row.pct}
                onChange={e => setGraded(g => g.map((r2, j) => j === i ? { ...r2, pct: e.target.value } : r2))}
                className="rounded-lg px-2 py-1.5 text-sm text-center text-[color:var(--color-text-primary)]"
                style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }} />
            </div>
          ))}
        </div>
      )}

      {r && (
        <ResultBox>
          <Row label="Vested employer match" value={fmtFull(r.vestedAmt)} valueColor="#4ade80" />
          <Row label="Unvested (forfeited if you leave now)" value={fmtFull(r.unvestedAmt)} valueColor={r.unvestedAmt > 0 ? '#f87171' : '#4ade80'} />
          {r.nextDate && (
            <Row label="Next vesting date" value={r.nextDate} sub={`${fmtFull(r.nextEventAmt)} vests on this date`} valueColor="#2dd4bf" />
          )}
          {r.perMonthVest != null && (
            <Row label="Monthly vest pace" value={fmtFull(r.perMonthVest)} />
          )}
          {r.unvestedAmt > 0 && r.nextDate && (
            <p className="text-xs mt-1" style={{ color: 'var(--color-text-tertiary)' }}>
              Staying until {r.nextDate} preserves an additional {fmtFull(r.nextEventAmt)} in vested employer contributions.
            </p>
          )}
        </ResultBox>
      )}
      <DisclaimerFooter />
    </CalcCard>
  )
}

// ─────────────────────────────────────────────────────────────
// Main export
// ─────────────────────────────────────────────────────────────
export default function K401Calculators() {
  const profile = useStoreSelector(s => s.flow401kProfile)

  return (
    <MoneyLayout activeTab="invest">
      <SubNav items={INVEST_SUB_NAV} active="/money/invest/401k" />
      <SubNav items={K401_SUB_NAV} active="/money/invest/401k/calc" />

      <div className="flex flex-col gap-5">
        <MatchOptimizer profile={profile} />
        <ContribPacing profile={profile} />
        <RothVsTraditional />
        <MegaBackdoorRoth profile={profile} />
        <CatchUpCalc profile={profile} />
        <VestingCost profile={profile} />
      </div>
    </MoneyLayout>
  )
}

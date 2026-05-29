import { useState, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { TaxAdviceBanner } from './FlowTax.jsx'
import { useStoreSelector, useStoreActions } from '../../../store/useStore.js'

// ─── Sub-nav ──────────────────────────────────────────────────────────────────

const TAX_SUB_NAV = [
  { label: 'Overview',      path: '/money/tax' },
  { label: 'Current Year',  path: '/money/tax/current' },
  { label: 'Opportunities', path: '/money/tax/opportunities' },
  { label: 'Year-End',      path: '/money/tax/year-end' },
  { label: 'History',       path: '/money/tax/history' },
  { label: 'Concepts',      path: '/money/tax/concepts' },
]

function TaxSubNav({ active }) {
  const navigate = useNavigate()
  return (
    <div className="flex gap-1 mb-6 overflow-x-auto pb-0.5">
      {TAX_SUB_NAV.map(item => (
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

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

function genId() {
  return `inc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
}

// 2026 federal brackets — keyed by filing status
const BRACKETS_2026 = {
  single: [
    { rate: 0.10, min: 0,       max: 11600 },
    { rate: 0.12, min: 11600,   max: 47150 },
    { rate: 0.22, min: 47150,   max: 100525 },
    { rate: 0.24, min: 100525,  max: 191950 },
    { rate: 0.32, min: 191950,  max: 243725 },
    { rate: 0.35, min: 243725,  max: 609350 },
    { rate: 0.37, min: 609350,  max: Infinity },
  ],
  mfj: [
    { rate: 0.10, min: 0,       max: 23200 },
    { rate: 0.12, min: 23200,   max: 94300 },
    { rate: 0.22, min: 94300,   max: 201050 },
    { rate: 0.24, min: 201050,  max: 383900 },
    { rate: 0.32, min: 383900,  max: 487450 },
    { rate: 0.35, min: 487450,  max: 731200 },
    { rate: 0.37, min: 731200,  max: Infinity },
  ],
  hoh: [
    { rate: 0.10, min: 0,       max: 16550 },
    { rate: 0.12, min: 16550,   max: 63100 },
    { rate: 0.22, min: 63100,   max: 100500 },
    { rate: 0.24, min: 100500,  max: 191950 },
    { rate: 0.32, min: 191950,  max: 243700 },
    { rate: 0.35, min: 243700,  max: 609350 },
    { rate: 0.37, min: 609350,  max: Infinity },
  ],
}

const STANDARD_DEDUCTIONS_2026 = { single: 14600, mfj: 29200, hoh: 21900 }

function getBracketKey(fs) {
  if (fs === 'mfj' || fs === 'mfs') return 'mfj'
  if (fs === 'hoh') return 'hoh'
  return 'single'
}

function computeFederalTax(taxable, filingStatus) {
  const key = getBracketKey(filingStatus)
  const brackets = BRACKETS_2026[key]
  let tax = 0
  const breakdown = []
  for (const b of brackets) {
    if (taxable <= b.min) break
    const portion = Math.min(taxable, b.max) - b.min
    const bracketTax = portion * b.rate
    tax += bracketTax
    if (portion > 0) breakdown.push({ rate: b.rate, portion, bracketTax })
  }
  return { tax, breakdown }
}

// ─── Section: Income Sources ──────────────────────────────────────────────────

const INCOME_TYPES = ['W-2', '1099-NEC', '1099-INT', '1099-DIV', '1099-B', 'K-1', 'Other']

function IncomeSources({ rows, setRows }) {
  const total = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0)

  const addRow = () => setRows(prev => [...prev, { id: genId(), type: 'W-2', amount: '', payer: '' }])
  const removeRow = id => setRows(prev => prev.filter(r => r.id !== id))
  const updateRow = (id, field, val) =>
    setRows(prev => prev.map(r => r.id === id ? { ...r, [field]: val } : r))

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">Income Sources</h3>
        <button
          onClick={addRow}
          className="text-xs px-3 py-1 rounded-full transition-all"
          style={{ background: 'rgba(45,212,191,0.12)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.3)' }}
        >
          + Add
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="text-xs text-[color:var(--color-text-tertiary)]">No income sources added yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[color:var(--color-text-tertiary)] border-b" style={{ borderColor: 'var(--color-border-subtle)' }}>
                <th className="text-left py-2 pr-2">Type</th>
                <th className="text-left py-2 pr-2">Payer</th>
                <th className="text-right py-2 pr-2">Amount</th>
                <th className="py-2 w-6"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id} className="border-b" style={{ borderColor: 'var(--color-border-subtle)' }}>
                  <td className="py-1.5 pr-2">
                    <select
                      value={r.type}
                      onChange={e => updateRow(r.id, 'type', e.target.value)}
                      className="rounded px-1.5 py-1 text-xs w-full"
                      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
                    >
                      {INCOME_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      value={r.payer}
                      onChange={e => updateRow(r.id, 'payer', e.target.value)}
                      placeholder="Payer name"
                      className="rounded px-1.5 py-1 text-xs w-full"
                      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      type="number"
                      value={r.amount}
                      onChange={e => updateRow(r.id, 'amount', e.target.value)}
                      placeholder="0"
                      className="rounded px-1.5 py-1 text-xs w-full text-right"
                      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
                    />
                  </td>
                  <td className="py-1.5 text-center">
                    <button onClick={() => removeRow(r.id)} className="text-red-400/60 hover:text-red-400 transition-colors">&#x2715;</button>
                  </td>
                </tr>
              ))}
              <tr>
                <td colSpan={2} className="pt-2 text-[color:var(--color-text-secondary)] font-semibold">Total</td>
                <td className="pt-2 text-right font-bold text-[color:var(--color-text-primary)]">{fmtFull(total)}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ─── Section: Above-the-Line Deductions ──────────────────────────────────────

const ATL_ITEMS = [
  { key: 'studentLoanInterest',  label: 'Student loan interest',       max: 2500 },
  { key: 'hsaContribution',      label: 'HSA contribution',            max: null },
  { key: 'selfEmploymentTax',    label: 'Self-employment tax (50%)',   max: null },
  { key: 'iraContribution',      label: 'IRA contribution',            max: null },
  { key: 'alimonyPre2019',       label: 'Alimony (pre-2019 divorce)', max: null },
  { key: 'movingMilitary',       label: 'Moving (military only)',      max: null },
]

function AboveTheLineDeductions({ deductions, setDeductions }) {
  const total = ATL_ITEMS.reduce((s, item) => s + (Number(deductions[item.key]) || 0), 0)

  const toggle = key => setDeductions(prev => {
    const next = { ...prev }
    if (key in next) delete next[key]
    else next[key] = ''
    return next
  })

  const setAmount = (key, val) => setDeductions(prev => ({ ...prev, [key]: val }))

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">Above-the-Line Deductions</h3>
      <div className="flex flex-col gap-2">
        {ATL_ITEMS.map(item => {
          const active = item.key in deductions
          return (
            <div key={item.key} className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={active}
                onChange={() => toggle(item.key)}
                id={`atl_${item.key}`}
                className="rounded"
              />
              <label htmlFor={`atl_${item.key}`} className="text-xs text-[color:var(--color-text-secondary)] flex-1">
                {item.label}
                {item.max && <span className="text-[10px] text-[color:var(--color-text-tertiary)] ml-1">(max {fmtFull(item.max)})</span>}
              </label>
              {active && (
                <input
                  type="number"
                  value={deductions[item.key]}
                  onChange={e => setAmount(item.key, e.target.value)}
                  placeholder="0"
                  className="rounded px-2 py-1 text-xs w-28 text-right"
                  style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
                />
              )}
            </div>
          )
        })}
      </div>
      <div className="flex items-center justify-between pt-2 border-t text-sm font-semibold" style={{ borderColor: 'var(--color-border-subtle)' }}>
        <span className="text-[color:var(--color-text-secondary)]">Total above-the-line deductions</span>
        <span style={{ color: '#4ade80' }}>{fmtFull(total)}</span>
      </div>
    </div>
  )
}

// ─── Section: Standard vs Itemized ───────────────────────────────────────────

const ITEMIZED_ITEMS = [
  { key: 'mortgageInterest', label: 'Mortgage interest' },
  { key: 'stateTaxes',       label: 'State & local taxes (SALT, max $10K)' },
  { key: 'charitable',       label: 'Charitable contributions' },
  { key: 'medicalExpenses',  label: 'Medical expenses (>7.5% AGI)' },
]

function StandardVsItemized({ filingStatus, agi, itemized, setItemized }) {
  const key = filingStatus === 'mfj' ? 'mfj' : filingStatus === 'hoh' ? 'hoh' : 'single'
  const stdDed = STANDARD_DEDUCTIONS_2026[key]
  const itemizedTotal = ITEMIZED_ITEMS.reduce((s, item) => s + (Number(itemized[item.key]) || 0), 0)
  const itemizedCapped = { ...itemized, stateTaxes: Math.min(Number(itemized.stateTaxes) || 0, 10000) }
  const itemizedTotalCapped = ITEMIZED_ITEMS.reduce((s, item) => s + (Number(itemizedCapped[item.key]) || 0), 0)
  const useSd = stdDed >= itemizedTotalCapped

  const setAmount = (key2, val) => setItemized(prev => ({ ...prev, [key2]: val }))

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">Standard vs Itemized Deduction</h3>

      <div className="grid gap-3 sm:grid-cols-2">
        {/* Standard */}
        <div
          className="rounded-xl p-4"
          style={{
            background: useSd ? 'rgba(74,222,128,0.08)' : 'var(--color-bg-glass)',
            border: `1px solid ${useSd ? 'rgba(74,222,128,0.3)' : 'var(--color-border-subtle)'}`,
          }}
        >
          <p className="text-xs font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-wider mb-2">Standard Deduction</p>
          <p className="text-2xl font-bold" style={{ color: useSd ? '#4ade80' : 'var(--color-text-primary)' }}>{fmtFull(stdDed)}</p>
          <p className="text-[10px] text-[color:var(--color-text-tertiary)] mt-1">2026 {key === 'mfj' ? 'MFJ' : key === 'hoh' ? 'HoH' : 'Single'}</p>
          {useSd && <p className="text-xs mt-2" style={{ color: '#4ade80' }}>&#10003; Likely better for you</p>}
        </div>

        {/* Itemized */}
        <div
          className="rounded-xl p-4"
          style={{
            background: !useSd ? 'rgba(74,222,128,0.08)' : 'var(--color-bg-glass)',
            border: `1px solid ${!useSd ? 'rgba(74,222,128,0.3)' : 'var(--color-border-subtle)'}`,
          }}
        >
          <p className="text-xs font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-wider mb-2">Itemized Deductions</p>
          <div className="flex flex-col gap-1.5 mb-2">
            {ITEMIZED_ITEMS.map(item => (
              <div key={item.key} className="flex items-center gap-2">
                <span className="text-[10px] text-[color:var(--color-text-secondary)] flex-1">{item.label}</span>
                <input
                  type="number"
                  value={itemized[item.key] || ''}
                  onChange={e => setAmount(item.key, e.target.value)}
                  placeholder="0"
                  className="rounded px-1.5 py-0.5 text-[10px] w-20 text-right"
                  style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
                />
              </div>
            ))}
          </div>
          <p className="text-2xl font-bold" style={{ color: !useSd ? '#4ade80' : 'var(--color-text-primary)' }}>{fmtFull(itemizedTotalCapped)}</p>
          {!useSd && <p className="text-xs mt-2" style={{ color: '#4ade80' }}>&#10003; May be better for you — verify with CPA</p>}
        </div>
      </div>
      <p className="text-[10px] text-[color:var(--color-text-tertiary)]">Estimate only. Consult a CPA to confirm the correct deduction approach for your situation.</p>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function TaxCurrentYear() {
  const taxYears       = useStoreSelector(s => s.taxYears)
  const taxAssumptions = useStoreSelector(s => s.taxAssumptions)
  const { updateTaxYear, setTaxAssumptions } = useStoreActions()

  const year = new Date().getFullYear()
  const yearData = taxYears?.[year] ?? {}
  const filingStatus = taxAssumptions?.filingStatus || 'single'
  const state = (taxAssumptions?.state || '').toUpperCase()

  // Local UI state for income rows and deductions (persisted on change)
  const [incomeRows, setIncomeRowsLocal] = useState(
    () => (yearData.incomeRows || []).length > 0 ? yearData.incomeRows : []
  )
  const [atlDeductions, setAtlDeductionsLocal] = useState(() => yearData.atlDeductions || {})
  const [itemized, setItemizedLocal] = useState(() => yearData.itemized || {})

  const setIncomeRows = useCallback(fn => {
    setIncomeRowsLocal(prev => {
      const next = typeof fn === 'function' ? fn(prev) : fn
      updateTaxYear(year, { incomeRows: next })
      return next
    })
  }, [updateTaxYear, year])

  const setAtlDeductions = useCallback(fn => {
    setAtlDeductionsLocal(prev => {
      const next = typeof fn === 'function' ? fn(prev) : fn
      updateTaxYear(year, { atlDeductions: next })
      return next
    })
  }, [updateTaxYear, year])

  const setItemized = useCallback(fn => {
    setItemizedLocal(prev => {
      const next = typeof fn === 'function' ? fn(prev) : fn
      updateTaxYear(year, { itemized: next })
      return next
    })
  }, [updateTaxYear, year])

  // Computed values
  const grossIncome = useMemo(() =>
    incomeRows.reduce((s, r) => s + (Number(r.amount) || 0), 0), [incomeRows])

  const atlTotal = useMemo(() =>
    ATL_ITEMS.reduce((s, item) => s + (Number(atlDeductions[item.key]) || 0), 0), [atlDeductions])

  const agi = grossIncome - atlTotal

  const bkey = getBracketKey(filingStatus)
  const stdDed = STANDARD_DEDUCTIONS_2026[bkey]
  const itemizedTotal = useMemo(() => {
    const capped = { ...itemized, stateTaxes: Math.min(Number(itemized.stateTaxes) || 0, 10000) }
    return ITEMIZED_ITEMS.reduce((s, item) => s + (Number(capped[item.key]) || 0), 0)
  }, [itemized])

  const deduction = Math.max(stdDed, itemizedTotal)
  const taxableIncome = Math.max(0, agi - deduction)
  const { tax: federalTax, breakdown } = useMemo(() => computeFederalTax(taxableIncome, filingStatus), [taxableIncome, filingStatus])
  const effectiveRate = agi > 0 ? (federalTax / agi) * 100 : 0

  // AMT/NIIT exposure
  const amtThresholdSingle = 137000
  const amtThresholdMFJ = 183400
  const niitThresholdSingle = 200000
  const niitThresholdMFJ = 250000
  const amtThreshold = (filingStatus === 'mfj') ? amtThresholdMFJ : amtThresholdSingle
  const niitThreshold = (filingStatus === 'mfj') ? niitThresholdMFJ : niitThresholdSingle
  const showAMT = agi > amtThreshold
  const showNIIT = agi > niitThreshold

  const Section = ({ children }) => (
    <div
      className="rounded-xl p-5 flex flex-col gap-4"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      {children}
    </div>
  )

  return (
    <MoneyLayout activeTab="tax">
      <TaxSubNav active="/money/tax/current" />
      <TaxAdviceBanner />

      {/* Filing status selector */}
      <div className="flex items-center gap-3 mb-6 flex-wrap">
        <span className="text-xs text-[color:var(--color-text-secondary)]">Filing status:</span>
        {[['single', 'Single'], ['mfj', 'Married Filing Jointly'], ['hoh', 'Head of Household']].map(([val, label]) => (
          <button
            key={val}
            onClick={() => setTaxAssumptions({ filingStatus: val })}
            className="px-3 py-1 text-xs rounded-full transition-all"
            style={
              filingStatus === val
                ? { background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }
                : { background: 'var(--color-bg-glass)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }
            }
          >
            {label}
          </button>
        ))}
        <span className="text-xs text-[color:var(--color-text-secondary)] ml-2">State:</span>
        <input
          value={taxAssumptions?.state || ''}
          onChange={e => setTaxAssumptions({ state: e.target.value.toUpperCase() })}
          placeholder="FL"
          maxLength={2}
          className="rounded px-2 py-1 text-xs w-14 text-center uppercase"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
        />
      </div>

      <div className="flex flex-col gap-5">
        {/* Income Sources */}
        <Section>
          <IncomeSources rows={incomeRows} setRows={setIncomeRows} />
        </Section>

        {/* Above-the-Line Deductions */}
        <Section>
          <AboveTheLineDeductions deductions={atlDeductions} setDeductions={setAtlDeductions} />
          <div className="flex items-center justify-between pt-2 border-t text-sm font-semibold" style={{ borderColor: 'var(--color-border-subtle)' }}>
            <span className="text-[color:var(--color-text-secondary)]">Adjusted Gross Income (AGI)</span>
            <span style={{ color: '#2dd4bf' }}>{fmtFull(agi)}</span>
          </div>
        </Section>

        {/* Standard vs Itemized */}
        <Section>
          <StandardVsItemized filingStatus={filingStatus} agi={agi} itemized={itemized} setItemized={setItemized} />
          <div className="flex items-center justify-between pt-2 border-t text-sm font-semibold" style={{ borderColor: 'var(--color-border-subtle)' }}>
            <span className="text-[color:var(--color-text-secondary)]">Taxable Income</span>
            <span style={{ color: '#2dd4bf' }}>{fmtFull(taxableIncome)}</span>
          </div>
        </Section>

        {/* Federal Tax Calculation */}
        <Section>
          <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">Projected Federal Tax — Bracket Math</h3>
          {taxableIncome === 0 ? (
            <p className="text-xs text-[color:var(--color-text-tertiary)]">Enter income data above to see bracket math.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {breakdown.map((b, i) => (
                <div key={i} className="flex items-center justify-between text-xs">
                  <span className="text-[color:var(--color-text-secondary)]">{(b.rate * 100).toFixed(0)}% bracket</span>
                  <span className="text-[color:var(--color-text-tertiary)]">on {fmtFull(b.portion)}</span>
                  <span className="font-semibold text-[color:var(--color-text-primary)]">{fmtFull(b.bracketTax)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between pt-2 border-t font-bold text-sm" style={{ borderColor: 'var(--color-border-subtle)' }}>
                <span className="text-[color:var(--color-text-secondary)]">Total Federal Tax</span>
                <span style={{ color: '#2dd4bf' }}>{fmtFull(federalTax)}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[color:var(--color-text-secondary)]">Effective Rate</span>
                <span className="font-semibold" style={{ color: '#2dd4bf' }}>{effectiveRate.toFixed(1)}%</span>
              </div>
              {state === 'FL' && (
                <p className="text-xs mt-1" style={{ color: '#4ade80' }}>Florida has no state income tax.</p>
              )}
            </div>
          )}
        </Section>

        {/* Exposure Warnings */}
        {(showAMT || showNIIT) && (
          <Section>
            <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">Additional Tax Exposure</h3>
            {showAMT && (
              <div className="rounded-lg p-3 text-xs" style={{ background: 'rgba(249,115,22,0.1)', border: '1px solid rgba(249,115,22,0.3)' }}>
                <p className="font-semibold mb-1" style={{ color: '#f97316' }}>AMT Exposure Possible</p>
                <p className="text-[color:var(--color-text-secondary)]">
                  AGI exceeds the AMT exemption phase-out threshold for {filingStatus === 'mfj' ? 'MFJ' : 'single'} filers. ISO exercises, high state deductions, and other preference items can trigger AMT. Consult a CPA.
                </p>
                <a href="https://www.irs.gov/taxtopics/tc556" target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-block text-[color:var(--color-text-tertiary)] hover:text-[#2dd4bf] underline">IRS: AMT &rarr;</a>
              </div>
            )}
            {showNIIT && (
              <div className="rounded-lg p-3 text-xs" style={{ background: 'rgba(249,115,22,0.1)', border: '1px solid rgba(249,115,22,0.3)' }}>
                <p className="font-semibold mb-1" style={{ color: '#f97316' }}>3.8% NIIT May Apply</p>
                <p className="text-[color:var(--color-text-secondary)]">
                  MAGI exceeds the Net Investment Income Tax threshold. Dividends, interest, capital gains, and rental income may be subject to an additional 3.8% tax. Consult a CPA.
                </p>
                <a href="https://www.irs.gov/taxtopics/tc559" target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-block text-[color:var(--color-text-tertiary)] hover:text-[#2dd4bf] underline">IRS: NIIT &rarr;</a>
              </div>
            )}
          </Section>
        )}
      </div>
    </MoneyLayout>
  )
}

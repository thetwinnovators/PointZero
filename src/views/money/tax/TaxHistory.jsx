import { useState, useMemo } from 'react'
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

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtFull(n) {
  if (!Number.isFinite(n) || n === null || n === undefined) return '—'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

function fmtPct(n) {
  if (!Number.isFinite(n) || n === null) return '—'
  return `${Number(n).toFixed(1)}%`
}

function getNumVal(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

// ─── Add Year Form ────────────────────────────────────────────────────────────

const EMPTY_FORM = { year: '', agi: '', taxable: '', federal: '', state: '', effectiveRate: '', contributions: '' }

function AddYearForm({ onAdd, onCancel }) {
  const [form, setForm] = useState(EMPTY_FORM)

  const set = (field, val) => setForm(prev => ({ ...prev, [field]: val }))

  const handleSubmit = () => {
    const year = parseInt(form.year, 10)
    if (!year || year < 2000 || year > 2100) return
    onAdd(year, {
      agi: getNumVal(form.agi),
      taxable: getNumVal(form.taxable),
      federal: getNumVal(form.federal),
      state: getNumVal(form.state),
      effectiveRate: getNumVal(form.effectiveRate),
      contributions: getNumVal(form.contributions),
    })
    setForm(EMPTY_FORM)
  }

  const InputField = ({ label, field, placeholder }) => (
    <div className="flex flex-col gap-1">
      <label className="text-[10px] text-[color:var(--color-text-tertiary)] uppercase tracking-wider">{label}</label>
      <input
        type="number"
        value={form[field]}
        onChange={e => set(field, e.target.value)}
        placeholder={placeholder || '0'}
        className="rounded px-2 py-1.5 text-xs"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
      />
    </div>
  )

  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-4"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid rgba(250,204,21,0.25)' }}
    >
      <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">Add Past Tax Year</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label className="text-[10px] text-[color:var(--color-text-tertiary)] uppercase tracking-wider">Year *</label>
          <input
            type="number"
            value={form.year}
            onChange={e => set('year', e.target.value)}
            placeholder="2024"
            className="rounded px-2 py-1.5 text-xs"
            style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
          />
        </div>
        <InputField label="AGI" field="agi" />
        <InputField label="Taxable Income" field="taxable" />
        <InputField label="Federal Tax" field="federal" />
        <InputField label="State Tax" field="state" />
        <InputField label="Effective Rate %" field="effectiveRate" placeholder="18.5" />
        <InputField label="Tax-Adv Contributions" field="contributions" />
      </div>
      <div className="flex gap-3">
        <button
          onClick={handleSubmit}
          disabled={!form.year}
          className="px-4 py-2 text-xs font-semibold rounded-full transition-all"
          style={{
            background: form.year ? 'rgba(250,204,21,0.15)' : 'rgba(255,255,255,0.05)',
            color: form.year ? '#facc15' : 'var(--color-text-tertiary)',
            border: `1px solid ${form.year ? 'rgba(250,204,21,0.35)' : 'var(--color-border-subtle)'}`,
          }}
        >
          Save Year
        </button>
        <button
          onClick={onCancel}
          className="px-4 py-2 text-xs rounded-full text-[color:var(--color-text-secondary)] transition-colors hover:text-[color:var(--color-text-primary)]"
          style={{ border: '1px solid var(--color-border-subtle)' }}
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

// ─── Trend visualization (arrow-based) ───────────────────────────────────────

function TrendArrow({ prev, current, format, invert = false }) {
  if (prev === null || prev === undefined || current === null || current === undefined) return null
  const delta = current - prev
  const pct = prev !== 0 ? ((delta / Math.abs(prev)) * 100).toFixed(1) : null
  const up = delta > 0
  const positive = invert ? !up : up
  const color = positive ? '#4ade80' : '#f87171'
  return (
    <span className="text-[10px] ml-1" style={{ color }}>
      {up ? '▲' : '▼'} {pct !== null ? `${Math.abs(pct)}%` : format(Math.abs(delta))}
    </span>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function TaxHistory() {
  const taxYears = useStoreSelector(s => s.taxYears)
  const { addTaxYear } = useStoreActions()

  const [showForm, setShowForm] = useState(false)

  const sortedYears = useMemo(() =>
    Object.keys(taxYears || {})
      .map(Number)
      .sort((a, b) => b - a),
    [taxYears]
  )

  const handleAdd = (year, data) => {
    addTaxYear(year, data)
    setShowForm(false)
  }

  const colClass = "px-3 py-3 text-right text-xs"
  const hdrClass = "px-3 py-2 text-right text-[10px] font-semibold text-[color:var(--color-text-tertiary)] uppercase tracking-wider"

  return (
    <MoneyLayout activeTab="tax">
      <TaxSubNav active="/money/tax/history" />
      <TaxAdviceBanner />

      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-base font-semibold text-[color:var(--color-text-primary)]">Tax Year History</h2>
          <p className="text-xs text-[color:var(--color-text-tertiary)] mt-0.5">Useful for trend-spotting and CPA prep. Enter data from prior-year returns.</p>
        </div>
        {!showForm && (
          <button
            onClick={() => setShowForm(true)}
            className="text-xs px-3 py-1.5 rounded-full transition-all font-medium"
            style={{ background: 'rgba(250,204,21,0.12)', color: '#facc15', border: '1px solid rgba(250,204,21,0.3)' }}
          >
            + Add Year
          </button>
        )}
      </div>

      {showForm && <div className="mb-5"><AddYearForm onAdd={handleAdd} onCancel={() => setShowForm(false)} /></div>}

      {sortedYears.length === 0 ? (
        <div
          className="rounded-xl p-8 text-center"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
        >
          <p className="text-sm text-[color:var(--color-text-secondary)]">No tax years recorded yet.</p>
          <p className="text-xs text-[color:var(--color-text-tertiary)] mt-1">Add data from your prior-year returns to build a trend history.</p>
          {!showForm && (
            <button
              onClick={() => setShowForm(true)}
              className="mt-4 text-xs px-4 py-2 rounded-full"
              style={{ background: 'rgba(250,204,21,0.12)', color: '#facc15', border: '1px solid rgba(250,204,21,0.3)' }}
            >
              + Add First Year
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl" style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}>
          <table className="w-full">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--color-border-subtle)' }}>
                <th className="px-3 py-2 text-left text-[10px] font-semibold text-[color:var(--color-text-tertiary)] uppercase tracking-wider">Year</th>
                <th className={hdrClass}>AGI</th>
                <th className={hdrClass}>Taxable Income</th>
                <th className={hdrClass}>Federal Tax</th>
                <th className={hdrClass}>State Tax</th>
                <th className={hdrClass}>Eff. Rate</th>
                <th className={hdrClass}>Tax-Adv Contribs</th>
              </tr>
            </thead>
            <tbody>
              {sortedYears.map((yr, idx) => {
                const d = taxYears[yr] || {}
                const prevYr = sortedYears[idx + 1]
                const prev = prevYr ? (taxYears[prevYr] || {}) : null
                return (
                  <tr
                    key={yr}
                    className="border-b last:border-0 transition-colors hover:bg-white/[0.02]"
                    style={{ borderColor: 'var(--color-border-subtle)' }}
                  >
                    <td className="px-3 py-3 text-sm font-bold" style={{ color: '#facc15' }}>{yr}</td>
                    <td className={colClass}>
                      {fmtFull(d.agi)}
                      {prev && <TrendArrow prev={getNumVal(prev.agi)} current={getNumVal(d.agi)} format={fmtFull} />}
                    </td>
                    <td className={colClass}>{fmtFull(d.taxable)}</td>
                    <td className={colClass}>
                      {fmtFull(d.federal)}
                      {prev && <TrendArrow prev={getNumVal(prev.federal)} current={getNumVal(d.federal)} format={fmtFull} invert />}
                    </td>
                    <td className={colClass}>{fmtFull(d.state)}</td>
                    <td className={colClass}>
                      {fmtPct(d.effectiveRate)}
                      {prev && <TrendArrow prev={getNumVal(prev.effectiveRate)} current={getNumVal(d.effectiveRate)} format={v => `${v.toFixed(1)}%`} invert />}
                    </td>
                    <td className={colClass}>{fmtFull(d.contributions)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Trend notes */}
      {sortedYears.length >= 2 && (
        <div className="mt-4 p-3 rounded-lg text-xs text-[color:var(--color-text-tertiary)]" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--color-border-subtle)' }}>
          <p className="mb-1 font-semibold text-[color:var(--color-text-secondary)]">How to use this data</p>
          <ul className="flex flex-col gap-1 list-none pl-0">
            <li>&#9679; Bring this table to your CPA for year-over-year context</li>
            <li>&#9679; Rising effective rate may signal new income sources worth planning around</li>
            <li>&#9679; Declining tax-advantaged contributions is an opportunity to investigate</li>
            <li>&#9679; Year-over-year AGI trend helps with estimated tax planning</li>
          </ul>
        </div>
      )}
    </MoneyLayout>
  )
}

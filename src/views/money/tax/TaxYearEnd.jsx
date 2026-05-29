import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { TaxAdviceBanner } from './FlowTax.jsx'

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

// ─── Checklist data ───────────────────────────────────────────────────────────

function buildChecklist(year) {
  const nextYear = year + 1
  return [
    {
      id: 'q4_estimated',
      label: 'Q4 Estimated Tax Payment',
      detail: `Due January 15, ${nextYear}. If you have self-employment income or other non-withheld income, submit Q4 estimated payment to avoid underpayment penalty.`,
      deadline: `Jan 15, ${nextYear}`,
      irsLink: { url: 'https://www.irs.gov/payments/estimated-taxes', label: 'IRS: Estimated Taxes' },
    },
    {
      id: 'ira_contribution',
      label: 'IRA Contribution (Prior Year)',
      detail: `You have until April 15, ${nextYear} to make ${year} IRA contributions (Traditional or Roth). Don't leave the $7,000 limit on the table.`,
      deadline: `Apr 15, ${nextYear}`,
      irsLink: { url: 'https://www.irs.gov/retirement-plans/ira-faqs-contributions', label: 'IRS: IRA Contributions FAQs' },
    },
    {
      id: 'roth_conversion',
      label: 'Roth Conversion Deadline',
      detail: `Roth conversions must be completed by December 31, ${year} to count for this tax year. Plan your conversion amount and tax impact before year-end.`,
      deadline: `Dec 31, ${year}`,
      irsLink: { url: 'https://www.irs.gov/retirement-plans/roth-iras', label: 'IRS: Roth IRAs' },
    },
    {
      id: 'hsa_contribution',
      label: 'HSA Contribution (Prior Year)',
      detail: `Like IRAs, HSA contributions for ${year} can be made until April 15, ${nextYear}. Max: $4,400 individual / $8,750 family (2026).`,
      deadline: `Apr 15, ${nextYear}`,
      irsLink: { url: 'https://www.irs.gov/publications/p969', label: 'IRS Pub 969: HSAs' },
    },
    {
      id: '401k_contribution',
      label: '401(k) Deferral Deadline',
      detail: `Employee 401(k) deferrals must be elected and contributed by December 31, ${year} (payroll cutoffs may be earlier). If you haven't maxed the $23,500 limit, contact HR.`,
      deadline: `Dec 31, ${year}`,
      irsLink: { url: 'https://www.irs.gov/retirement-plans/401k-plans', label: 'IRS: 401(k) Plans' },
    },
    {
      id: 'fsa_grace',
      label: 'FSA Grace Period / Use-It-or-Lose-It',
      detail: `Most FSA plans require spending by December 31, ${year} (some offer a 2.5-month grace period or $660 rollover). Submit claims for eligible expenses — dental, vision, medical, OTC items.`,
      deadline: `Dec 31, ${year}`,
      irsLink: { url: 'https://www.irs.gov/publications/p969', label: 'IRS Pub 969: FSAs' },
    },
    {
      id: 'rmd',
      label: 'RMD Deadline (if applicable)',
      detail: `Required Minimum Distributions from Traditional IRAs and 401(k)s must be taken by December 31, ${year} (age 73+ per SECURE 2.0). First-year RMDs have an April 1 extension.`,
      deadline: `Dec 31, ${year}`,
      irsLink: { url: 'https://www.irs.gov/retirement-plans/retirement-plans-faqs-regarding-required-minimum-distributions', label: 'IRS: RMD FAQs' },
    },
    {
      id: 'charitable_giving',
      label: 'Charitable Giving Cutoff',
      detail: `Charitable contributions must be made by December 31, ${year} to be deductible this tax year. Donating appreciated securities can provide both a charitable deduction and avoid capital gains.`,
      deadline: `Dec 31, ${year}`,
      irsLink: { url: 'https://www.irs.gov/charities-non-profits/charitable-contributions', label: 'IRS: Charitable Contributions' },
    },
    {
      id: 'tax_loss_harvest',
      label: 'Tax-Loss Harvesting Cutoff',
      detail: `Harvest tax losses by December 31, ${year}. Wash-sale rule: don't buy the same or substantially identical security within 30 days before or after the sale. Buy a similar ETF immediately to maintain exposure.`,
      deadline: `Dec 31, ${year}`,
      irsLink: { url: 'https://www.irs.gov/publications/p550', label: 'IRS Pub 550: Investment Income' },
    },
    {
      id: 'w4_adjustment',
      label: 'W-4 Adjustment for Next Year',
      detail: `If you owed taxes or received a large refund this year, update your W-4 for ${nextYear} to better calibrate withholding. Use the IRS Tax Withholding Estimator.`,
      deadline: `Before first ${nextYear} paycheck`,
      irsLink: { url: 'https://www.irs.gov/individuals/tax-withholding-estimator', label: 'IRS: Withholding Estimator' },
    },
  ]
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function TaxYearEnd() {
  const year = new Date().getFullYear()
  const STORAGE_KEY = `fm_tax_yearend_${year}`
  const checklist = buildChecklist(year)

  const [checked, setChecked] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })

  const [generatedAt] = useState(() => new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }))

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(checked))
    } catch {
      // ignore storage errors
    }
  }, [checked, STORAGE_KEY])

  const toggleItem = id => setChecked(prev => ({ ...prev, [id]: !prev[id] }))

  const completedCount = checklist.filter(item => checked[item.id]).length

  return (
    <MoneyLayout activeTab="tax">
      <TaxSubNav active="/money/tax/year-end" />
      <TaxAdviceBanner />

      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-6 flex-wrap">
        <div>
          <h2 className="text-lg font-semibold text-[color:var(--color-text-primary)]">
            {year} Year-End Tax Checklist
          </h2>
          <p className="text-xs text-[color:var(--color-text-tertiary)] mt-1">
            Generated {generatedAt} &middot; Refreshed weekly through Dec 31, {year}
          </p>
        </div>
        <div
          className="rounded-full px-4 py-1.5 text-sm font-semibold"
          style={{ background: 'rgba(250,204,21,0.12)', color: '#facc15', border: '1px solid rgba(250,204,21,0.25)' }}
        >
          {completedCount} / {checklist.length} done
        </div>
      </div>

      {/* Progress bar */}
      <div
        className="h-2 rounded-full mb-6 overflow-hidden"
        style={{ background: 'rgba(255,255,255,0.08)' }}
      >
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${(completedCount / checklist.length) * 100}%`,
            background: completedCount === checklist.length ? '#4ade80' : '#facc15',
          }}
        />
      </div>

      {/* Checklist items */}
      <div className="flex flex-col gap-3">
        {checklist.map((item, idx) => {
          const done = !!checked[item.id]
          return (
            <div
              key={item.id}
              className="rounded-xl p-4 flex gap-4 transition-all"
              style={{
                background: done ? 'rgba(74,222,128,0.05)' : 'var(--color-bg-glass)',
                border: `1px solid ${done ? 'rgba(74,222,128,0.2)' : 'var(--color-border-subtle)'}`,
                opacity: done ? 0.7 : 1,
              }}
            >
              <div className="flex-shrink-0 mt-0.5">
                <button
                  onClick={() => toggleItem(item.id)}
                  className="w-5 h-5 rounded flex items-center justify-center transition-all"
                  style={{
                    background: done ? '#4ade80' : 'rgba(255,255,255,0.06)',
                    border: `2px solid ${done ? '#4ade80' : 'rgba(255,255,255,0.2)'}`,
                  }}
                  aria-label={done ? 'Mark incomplete' : 'Mark complete'}
                >
                  {done && <span className="text-black text-[10px] font-bold">&#10003;</span>}
                </button>
              </div>
              <div className="flex flex-col gap-1 flex-1 min-w-0">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <p
                    className="text-sm font-semibold"
                    style={{
                      color: done ? 'var(--color-text-tertiary)' : 'var(--color-text-primary)',
                      textDecoration: done ? 'line-through' : 'none',
                    }}
                  >
                    {idx + 1}. {item.label}
                  </p>
                  <span
                    className="text-[10px] px-2 py-0.5 rounded-full flex-shrink-0"
                    style={{ background: 'rgba(250,204,21,0.1)', color: '#facc15' }}
                  >
                    {item.deadline}
                  </span>
                </div>
                <p className="text-xs text-[color:var(--color-text-secondary)] leading-relaxed">
                  {item.detail}
                </p>
                <a
                  href={item.irsLink.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[10px] text-[color:var(--color-text-tertiary)] hover:text-amber-400 underline self-start mt-0.5"
                >
                  {item.irsLink.label} &rarr;
                </a>
              </div>
            </div>
          )
        })}
      </div>

      {/* Footer note */}
      <div className="mt-6 p-3 rounded-lg text-xs text-[color:var(--color-text-tertiary)]" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--color-border-subtle)' }}>
        Checklist progress is saved locally in your browser. This is a personal planning tool &mdash; consult a CPA or Enrolled Agent for decisions specific to your tax situation.
        <div className="flex gap-3 mt-2">
          <a href="https://www.aicpa-cima.com/forms/findacpa" target="_blank" rel="noopener noreferrer" className="text-amber-400 hover:underline">Find a CPA &rarr;</a>
          <a href="https://irs.treasury.gov/rpo/rpo.jsf" target="_blank" rel="noopener noreferrer" className="text-amber-400 hover:underline">Find an EA &rarr;</a>
        </div>
      </div>
    </MoneyLayout>
  )
}

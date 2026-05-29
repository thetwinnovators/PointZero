import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { useStoreSelector } from '../../../store/useStore.js'
import { currentLimits } from '../../../lib/money/irsLimits.js'

// ─── Sub-nav ──────────────────────────────────────────────────────────────────

const TAX_SUB_NAV = [
  { label: 'Overview',     path: '/money/tax' },
  { label: 'Current Year', path: '/money/tax/current' },
  { label: 'Opportunities',path: '/money/tax/opportunities' },
  { label: 'Year-End',     path: '/money/tax/year-end' },
  { label: 'History',      path: '/money/tax/history' },
  { label: 'Concepts',     path: '/money/tax/concepts' },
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

// ─── Tax Advice Banner ────────────────────────────────────────────────────────

export function TaxAdviceBanner() {
  return (
    <div className="mb-4 p-3 rounded-lg border border-[#0f766e]/40 bg-[#042f2e]/30">
      <p className="text-sm text-[#99f6e4]">
        &#9888; Flow Tax provides educational information and observations only.
        This is not tax advice. Consult a CPA or Enrolled Agent for decisions specific to your situation.
      </p>
      <div className="flex gap-3 mt-2">
        <a href="https://www.aicpa-cima.com/forms/findacpa" target="_blank" rel="noopener noreferrer"
           className="text-xs text-[#2dd4bf] hover:underline">Find a CPA &rarr;</a>
        <a href="https://irs.treasury.gov/rpo/rpo.jsf" target="_blank" rel="noopener noreferrer"
           className="text-xs text-[#2dd4bf] hover:underline">Find an EA &rarr;</a>
      </div>
    </div>
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(n) {
  if (!Number.isFinite(n)) return '$0'
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`
  return `${sign}${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(abs)}`
}

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

// 2026 federal tax brackets (MFJ, single, HoH)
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

function getBracketKey(filingStatus) {
  if (filingStatus === 'mfj' || filingStatus === 'mfs') return 'mfj'
  if (filingStatus === 'hoh') return 'hoh'
  return 'single'
}

function getMarginalBracket(agi, filingStatus) {
  const key = getBracketKey(filingStatus)
  const brackets = BRACKETS_2026[key]
  for (let i = brackets.length - 1; i >= 0; i--) {
    if (agi > brackets[i].min) return brackets[i]
  }
  return brackets[0]
}

// ─── Card shell ───────────────────────────────────────────────────────────────

function Card({ title, children, action }) {
  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-3"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </div>
  )
}

function Empty({ text }) {
  return <p className="text-xs text-[color:var(--color-text-tertiary)] py-2">{text}</p>
}

// ─── 1. Projected Bracket ─────────────────────────────────────────────────────

function ProjectedBracketCard({ taxYears, taxAssumptions }) {
  const year = new Date().getFullYear()
  const yearData = taxYears?.[year]
  const agi = Number(yearData?.agi) || 0
  const filingStatus = taxAssumptions?.filingStatus || 'single'
  const state = (taxAssumptions?.state || '').toUpperCase()
  const navigate = useNavigate()

  const bracket = useMemo(() => agi > 0 ? getMarginalBracket(agi, filingStatus) : null, [agi, filingStatus])

  return (
    <Card
      title="Projected Bracket"
      action={
        <button className="text-[11px]" style={{ color: '#2dd4bf' }} onClick={() => navigate('/money/tax/current')}>
          Edit &rarr;
        </button>
      }
    >
      {!bracket ? (
        <Empty text="Add AGI in Current Year to see your projected bracket." />
      ) : (
        <>
          <p className="text-3xl font-bold" style={{ color: '#2dd4bf' }}>
            {(bracket.rate * 100).toFixed(0)}%
          </p>
          <p className="text-xs text-[color:var(--color-text-secondary)]">
            Marginal federal rate &middot; AGI {fmtFull(agi)}
          </p>
          {state === 'FL' && (
            <div className="rounded-lg px-3 py-2 text-xs" style={{ background: 'rgba(74,222,128,0.08)', border: '1px solid rgba(74,222,128,0.2)' }}>
              <span style={{ color: '#4ade80' }}>Florida has no state income tax.</span>
            </div>
          )}
        </>
      )}
    </Card>
  )
}

// ─── 2. Effective Rate ────────────────────────────────────────────────────────

function EffectiveRateCard({ taxYears }) {
  const year = new Date().getFullYear()
  const yearData = taxYears?.[year]
  const agi = Number(yearData?.agi) || 0
  const federal = Number(yearData?.federal) || 0
  const state = Number(yearData?.state) || 0
  const effectiveRate = agi > 0 ? ((federal + state) / agi) * 100 : null

  return (
    <Card title="Effective Rate">
      {effectiveRate === null ? (
        <Empty text="Add income data to see effective rate." />
      ) : (
        <>
          <p className="text-3xl font-bold" style={{ color: '#2dd4bf' }}>
            {effectiveRate.toFixed(1)}%
          </p>
          <div className="text-xs text-[color:var(--color-text-secondary)] flex flex-col gap-0.5">
            <span>Federal: {fmtFull(federal)}</span>
            {state > 0 && <span>State: {fmtFull(state)}</span>}
            <span>AGI: {fmtFull(agi)}</span>
          </div>
        </>
      )}
    </Card>
  )
}

// ─── 3. Withholding Status ────────────────────────────────────────────────────

function WithholdingStatusCard({ taxYears }) {
  const year = new Date().getFullYear()
  const yearData = taxYears?.[year]
  const withheld = Number(yearData?.withheld) || 0
  const federal = Number(yearData?.federal) || 0
  const hasData = yearData && (withheld > 0 || federal > 0)
  const delta = withheld - federal

  return (
    <Card title="Withholding Status">
      {!hasData ? (
        <Empty text="Add W-4 and withholding data in Current Year." />
      ) : (
        <>
          <p
            className="text-3xl font-bold"
            style={{ color: delta >= 0 ? '#4ade80' : '#f87171' }}
          >
            {delta >= 0 ? '+' : ''}{fmtFull(delta)}
          </p>
          <p className="text-xs text-[color:var(--color-text-secondary)]">
            {delta >= 0 ? 'Projected refund' : 'Projected owed'} &middot; withheld {fmtFull(withheld)} vs estimated tax {fmtFull(federal)}
          </p>
          <p className="text-[10px] text-[color:var(--color-text-tertiary)]">Estimate only — consult a CPA to confirm</p>
        </>
      )}
    </Card>
  )
}

// ─── 4. Tax-Advantaged YTD ────────────────────────────────────────────────────

function TaxAdvantYTDCard({ investContributions, flow401kSnapshots }) {
  const year = new Date().getFullYear()
  const limits = useMemo(() => currentLimits(), [])

  const totals = useMemo(() => {
    let contrib401k = 0
    let contribIRA = 0
    let contribHSA = 0

    // From investContributions (IRA, HSA keyed by accountId_year)
    Object.entries(investContributions || {}).forEach(([key, amount]) => {
      if (!key.endsWith(`_${year}`)) return
      // We don't have type in contributions key alone — use as sum
      contribIRA += Number(amount) || 0
    })

    // From 401k snapshots (current year)
    ;(flow401kSnapshots || []).forEach(snap => {
      if (snap.year === year) contrib401k += Number(snap.employeeDeferral) || 0
    })

    return { contrib401k, contribIRA, contribHSA, total: contrib401k + contribIRA + contribHSA }
  }, [investContributions, flow401kSnapshots, year])

  return (
    <Card title="Tax-Advantaged YTD">
      <p className="text-3xl font-bold" style={{ color: '#2dd4bf' }}>
        {fmtFull(totals.total)}
      </p>
      <div className="flex flex-col gap-1 text-xs text-[color:var(--color-text-secondary)]">
        <div className="flex justify-between">
          <span>401(k) deferrals</span>
          <span>{fmtFull(totals.contrib401k)} / {fmt(limits.employeeDeferral401k)}</span>
        </div>
        <div className="flex justify-between">
          <span>IRA contributions</span>
          <span>{fmtFull(totals.contribIRA)} / {fmt(limits.iraContribution)}</span>
        </div>
        <div className="flex justify-between">
          <span>HSA contributions</span>
          <span>{fmtFull(totals.contribHSA)} / {fmt(limits.hsaIndividual)}</span>
        </div>
      </div>
    </Card>
  )
}

// ─── 5. Harvestable Losses ────────────────────────────────────────────────────

function HarvestableLossesCard({ investHoldings }) {
  const losses = useMemo(() => {
    let total = 0
    Object.values(investHoldings || {}).forEach(h => {
      const shares = Number(h.shares) || 0
      const costBasis = shares * (Number(h.costBasisPerShare) || 0)
      const currentVal = shares * (Number(h.currentPrice) || 0)
      if (costBasis > 0 && currentVal > 0 && currentVal < costBasis) {
        total += costBasis - currentVal
      }
    })
    return total
  }, [investHoldings])

  const hasHoldings = Object.keys(investHoldings || {}).length > 0

  return (
    <Card title="Harvestable Losses">
      {!hasHoldings ? (
        <Empty text="Add investment holdings to see harvest opportunities." />
      ) : losses === 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-3xl font-bold" style={{ color: '#4ade80' }}>$0</p>
          <p className="text-xs text-[color:var(--color-text-secondary)]">No unrealized losses in current holdings.</p>
        </div>
      ) : (
        <>
          <p className="text-3xl font-bold" style={{ color: '#f87171' }}>
            ({fmtFull(losses)})
          </p>
          <p className="text-xs text-[color:var(--color-text-secondary)]">Potential harvest &middot; consult a CPA before acting</p>
        </>
      )}
    </Card>
  )
}

// ─── 6. Deadlines ─────────────────────────────────────────────────────────────

function DeadlinesCard() {
  const today = new Date()
  const yr = today.getFullYear()
  const nextYr = yr + 1

  const deadlines = useMemo(() => [
    { label: 'Q1 Estimated Payment', date: new Date(`${yr}-04-15`) },
    { label: 'Q2 Estimated Payment', date: new Date(`${yr}-06-15`) },
    { label: 'Q3 Estimated Payment', date: new Date(`${yr}-09-15`) },
    { label: 'Q4 Estimated Payment', date: new Date(`${nextYr}-01-15`) },
    { label: 'IRA Contribution Deadline', date: new Date(`${nextYr}-04-15`) },
    { label: 'Roth Conversion Deadline', date: new Date(`${yr}-12-31`) },
    { label: '401(k) Deferral Deadline', date: new Date(`${yr}-12-31`) },
  ]
    .map(d => ({ ...d, daysAway: Math.ceil((d.date - today) / 86400000) }))
    .filter(d => d.daysAway > -30)
    .sort((a, b) => a.daysAway - b.daysAway)
    .slice(0, 5), [yr, nextYr, today])

  const fmt2 = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

  return (
    <Card title="Upcoming Tax Deadlines">
      <div className="flex flex-col gap-2">
        {deadlines.map(d => {
          const soon = d.daysAway >= 0 && d.daysAway < 30
          const past = d.daysAway < 0
          return (
            <div key={d.label} className="flex items-center justify-between gap-2 text-xs">
              <span
                className="text-[color:var(--color-text-secondary)] flex-1 truncate"
                style={soon ? { color: '#2dd4bf' } : past ? { color: 'var(--color-text-tertiary)' } : {}}
              >
                {soon && '⚡ '}{d.label}
              </span>
              <span className="flex-shrink-0 font-medium" style={soon ? { color: '#2dd4bf' } : {}}>
                {fmt2(d.date)}
              </span>
              {soon && (
                <span className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(45,212,191,0.15)', color: '#2dd4bf' }}>
                  {d.daysAway}d
                </span>
              )}
            </div>
          )
        })}
      </div>
    </Card>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function FlowTax() {
  const taxYears        = useStoreSelector(s => s.taxYears)
  const taxAssumptions  = useStoreSelector(s => s.taxAssumptions)
  const investHoldings  = useStoreSelector(s => s.investHoldings)
  const investContributions = useStoreSelector(s => s.investContributions)
  const flow401kSnapshots   = useStoreSelector(s => s.flow401kSnapshots)

  return (
    <MoneyLayout activeTab="tax">
      <TaxSubNav active="/money/tax" />
      <TaxAdviceBanner />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <ProjectedBracketCard taxYears={taxYears} taxAssumptions={taxAssumptions} />
        <EffectiveRateCard taxYears={taxYears} />
        <WithholdingStatusCard taxYears={taxYears} />
        <TaxAdvantYTDCard investContributions={investContributions} flow401kSnapshots={flow401kSnapshots} />
        <HarvestableLossesCard investHoldings={investHoldings} />
        <DeadlinesCard />
      </div>
    </MoneyLayout>
  )
}

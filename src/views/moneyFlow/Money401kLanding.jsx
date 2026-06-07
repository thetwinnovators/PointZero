// src/views/moneyFlow/Money401kLanding.jsx
// M6 — 401(k) Planner landing at /money-flow/401k.
// One chart, one proactive guidance card, one calculators link, disclaimer footer only.

import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyFlowChart from '../../components/moneyFlow/MoneyFlowChart.jsx'
import { annualizeIncome } from '../../lib/money/onboardingDefaults.js'
import { currentLimits } from '../../lib/money/irsLimits.js'
import { useStoreSelector } from '../../store/useStore.js'
import { openChatWithMessage } from '../../lib/chatPanelState.js'
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import { runRules401k, parseMatchFormula, computeAnnualMatch } from '../../lib/moneyFlow/rules401k.js'
import { recordMoneyFlowAudit } from '../../lib/moneyFlow/moneyFlowAudit.js'

// ── Time-range options ────────────────────────────────────────────────────────

const TIME_RANGE_OPTIONS = [
  { value: 'year',  label: 'This year' },
  { value: '5yr',   label: '5 years'   },
  { value: '10yr',  label: '10 years'  },
  { value: 'full',  label: 'To age 65' },
]

// ── Projection math ───────────────────────────────────────────────────────────

function fvAnnuity(annualContrib, rate, years) {
  if (years <= 0 || rate === 0) return annualContrib * years
  return annualContrib * ((Math.pow(1 + rate, years) - 1) / rate)
}

function computeProjections(onboarding, timeRange) {
  const fourOhOneK    = onboarding?.retirement?.fourOhOneK ?? {}
  const net           = Number(onboarding?.income?.net ?? 0)
  const frequency     = onboarding?.income?.frequency ?? 'biweekly'
  const age           = Number(onboarding?.income?.age ?? 0)
  const contribPct    = Number(fourOhOneK.contribPct ?? 0)
  const matchFormula  = fourOhOneK.matchFormula ?? ''
  const balance       = Number(fourOhOneK.balance ?? 0)

  const annualSalary  = annualizeIncome(net, frequency)
  const annualContrib = annualSalary * (contribPct / 100)
  const matchAnnual   = computeAnnualMatch(matchFormula, annualSalary, contribPct)

  const yearsToRetirement = Math.max(0, 65 - (age || 35))

  // Map timeRange to years
  let years
  if (timeRange === 'year')  years = 1
  else if (timeRange === '5yr')  years = 5
  else if (timeRange === '10yr') years = 10
  else years = yearsToRetirement  // 'full'

  const RATE = 0.07

  const yourContribFV  = fvAnnuity(annualContrib, RATE, years)
  const matchFV        = fvAnnuity(matchAnnual,   RATE, years)
  const balanceLumpFV  = balance * Math.pow(1 + RATE, years)
  const totalFV        = yourContribFV + matchFV + balanceLumpFV

  // Growth = total minus all principal (contributions + existing balance)
  const totalPrincipal = (annualContrib * years) + (matchAnnual * years) + balance
  const growthOnly     = Math.max(0, totalFV - totalPrincipal)

  // Rough pre-tax savings at assumed 22% bracket
  const taxSaved = annualContrib * 0.22 * years

  return {
    projectedRetirementBalance: Math.round(totalFV),
    projectedYourContribs:  Math.round(yourContribFV),
    projectedEmployerMatch: Math.round(matchFV),
    projectedGrowth:        Math.round(growthOnly),
    projectedTaxSaved:      Math.round(taxSaved),
    contribPct,
    annualContrib,
    matchAnnual,
    years,
    yearsToRetirement,
    balance,
    annualSalary,
  }
}

// ── Main component ────────────────────────────────────────────────────────────

export default function Money401kLanding() {
  const navigate  = useNavigate()
  const onboarding = useStoreSelector(s => s.moneyFlowOnboarding)
  const limits    = currentLimits()

  const [timeRange, setTimeRange] = useState('full')
  const [mathOpen, setMathOpen]   = useState(false)
  const [selectedBucket, setSelectedBucket] = useState(null)

  // Projection — memoized: only recomputes when onboarding data or time range changes
  const proj = useMemo(() => computeProjections(onboarding, timeRange), [onboarding, timeRange])

  // Buckets for chart
  const chartBuckets = useMemo(() => [
    { id: 'your_contribs',  label: 'Yours',     value: proj.projectedYourContribs,  deltaGood: true },
    { id: 'employer_match', label: 'Match',     value: proj.projectedEmployerMatch, deltaGood: true },
    { id: 'growth',         label: 'Growth',    value: proj.projectedGrowth,        deltaGood: true },
    { id: 'tax_saved',      label: 'Tax saved', value: proj.projectedTaxSaved,      deltaGood: true },
  ].filter(b => b.value > 0), [proj])

  // Rules engine — memoized: only reruns when onboarding changes
  const rules   = useMemo(() => runRules401k(onboarding, limits), [onboarding, limits])
  const topRule = rules[0] ?? null

  const is401kEnabled = onboarding?.retirement?.fourOhOneK?.enabled

  // Top-rule apply handler — records to audit log then opens chat
  const handleTopRuleApply = () => {
    if (!topRule) return
    recordMoneyFlowAudit({
      feature: '401k-planner',
      recommendation: topRule.ask,
      action: topRule.actionLabel,
    })
    openChatWithMessage(
      `401k recommendation: ${topRule.ask}. ${topRule.math}. Help me understand the steps to implement this.`
    )
  }

  // Anchor label
  const anchorSubline = proj.contribPct > 0
    ? `at current ${proj.contribPct}% contribution`
    : 'set up your profile to see a projection'

  return (
    <MoneyLayout activeTab="overview">
      <PageHeader title="401k Advisor" subtitle="Project your balance, catch free match money, and plan contributions." />

      {/* Back nav */}
      <button
        className="flex items-center gap-1.5 text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors mb-4"
        onClick={() => navigate('/money-flow')}
      >
        ← Back to Money Flow
      </button>

      {/* Chart */}
      <div data-fm-feature="money-flow-401k-chart">
      <MoneyFlowChart
        anchor={{
          label: 'At 65',
          value: proj.projectedRetirementBalance,
          valuePrefix: '~',
          valueSuffix: ' projected',
          subline: anchorSubline,
          valuePositive: true,
        }}
        buckets={chartBuckets}
        selectedBucket={selectedBucket}
        onBucketSelect={setSelectedBucket}
        timeRange={timeRange}
        timeRangeOptions={TIME_RANGE_OPTIONS}
        onTimeRangeChange={setTimeRange}
      />
      </div>{/* /money-flow-401k-chart */}

      {/* Proactive guidance card */}
      {is401kEnabled && topRule ? (
        <div
          className="rounded-xl p-4 mt-4"
          data-fm-feature="money-flow-401k-guidance"
          style={{
            background: 'rgba(168,85,247,0.08)',
            border: '1px solid rgba(168,85,247,0.25)',
          }}
        >
          <div className="flex items-start gap-2 mb-3">
            <span style={{ fontSize: 14 }}>⚡</span>
            <div>
              <p className="text-xs font-semibold text-[color:var(--color-text-primary)] mb-1">
                FlowAI says:
              </p>
              <p className="text-sm text-[color:var(--color-text-secondary)]">{topRule.ask}</p>
            </div>
          </div>
          {mathOpen && (
            <p className="text-xs text-[color:var(--color-text-tertiary)] mb-3 ml-6">
              {topRule.math}
            </p>
          )}
          <div className="flex items-center gap-2 ml-6">
            <button
              className="btn btn-primary text-xs"
              onClick={handleTopRuleApply}
            >
              {topRule.actionLabel}
            </button>
            <button
              className="text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)]"
              onClick={() => setMathOpen(o => !o)}
            >
              {mathOpen ? 'Hide math' : 'Show me the math'}
            </button>
          </div>
        </div>
      ) : (
        <div
          className="rounded-xl p-4 mt-4"
          data-fm-feature="money-flow-401k-guidance"
          style={{
            background: 'var(--color-bg-glass)',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <p className="text-sm text-[color:var(--color-text-secondary)]">
            Set up your 401(k) profile in onboarding to see personalized recommendations.
          </p>
        </div>
      )}

      {/* Calculators deep-link */}
      <div className="mt-5">
        <button
          className="text-sm text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)] transition-colors flex items-center gap-1"
          onClick={() => navigate('/money-flow/401k/calculators')}
        >
          Show me all 6 calculators →
        </button>
      </div>

    </MoneyLayout>
  )
}

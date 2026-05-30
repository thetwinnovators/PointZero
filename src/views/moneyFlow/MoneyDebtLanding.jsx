// src/views/moneyFlow/MoneyDebtLanding.jsx
// M7 — Debt Eliminator at /money-flow/debt.
// One chart, proactive guidance card, extra payment slider, side-by-side comparison panel.

import { useState, useMemo, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyFlowChart from '../../components/moneyFlow/MoneyFlowChart.jsx'
import { avalanche, snowball } from '../../lib/moneyFlow/debtStrategies.js'
import { useStoreSelector } from '../../store/useStore.js'
import { openChatWithMessage } from '../../lib/chatPanelState.js'
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import { recordMoneyFlowAudit } from '../../lib/moneyFlow/moneyFlowAudit.js'

// ── Formatting helpers ────────────────────────────────────────────────────────

function fmtDollar(n) {
  if (n == null) return '$—'
  const abs = Math.abs(n)
  if (abs >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

function capitalize(str) {
  if (!str) return ''
  return str.charAt(0).toUpperCase() + str.slice(1)
}

function fmtDate(date) {
  if (!date) return '—'
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
}

// ── Toast ──────────────────────────────────────────────────────────────────────

function Toast({ message }) {
  return (
    <div
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-xl text-sm font-medium"
      style={{
        background: 'rgba(20,184,166,0.15)',
        border: '1px solid rgba(20,184,166,0.35)',
        color: '#2dd4bf',
        backdropFilter: 'blur(12px)',
        animation: 'fadeInUp 0.25s ease',
      }}
    >
      {message}
    </div>
  )
}

// ── Strategy comparison card (simplified visual summary) ──────────────────────

function StrategyCard({ label, result, color, accentBg, accentBorder, onApply }) {
  return (
    <div
      className="flex-1 rounded-xl p-4 space-y-3"
      style={{
        background: accentBg,
        border: `1px solid ${accentBorder}`,
      }}
    >
      {/* Header */}
      <p className="text-xs font-semibold uppercase tracking-widest" style={{ color }}>
        {label}
      </p>

      {/* Key numbers */}
      {result?.monthsToPayoff === 600 ? (
        <p className="text-sm text-[color:var(--color-text-secondary)]">
          Exceeds 50-year horizon — reduce balances first.
        </p>
      ) : (
        <>
          <div>
            <span className="text-2xl font-bold text-[color:var(--color-text-primary)]">
              {result?.monthsToPayoff ?? '—'}
            </span>
            <span className="text-xs text-[color:var(--color-text-secondary)] ml-1">months to debt-free</span>
          </div>

          <div className="text-sm text-[color:var(--color-text-secondary)]">
            Total interest:{' '}
            <span className="font-medium text-[color:var(--color-text-primary)]">
              {result?.totalInterestPaid != null ? fmtDollar(result.totalInterestPaid) : '—'}
            </span>
          </div>

          {result?.payoffDate && (
            <div className="text-sm text-[color:var(--color-text-secondary)]">
              Debt-free date:{' '}
              <span className="font-medium text-[color:var(--color-text-primary)]">
                {fmtDate(result.payoffDate)}
              </span>
            </div>
          )}
        </>
      )}

      {/* Apply button */}
      <button
        className="btn btn-primary text-xs mt-1"
        onClick={onApply}
      >
        Apply {label}
      </button>
    </div>
  )
}

// ── Module-level constants ────────────────────────────────────────────────────

const TIME_RANGE_OPTIONS = [
  { value: 'today',       label: 'Today'        },
  { value: '6mo',         label: '6 months'     },
  { value: '1yr',         label: '1 year'       },
  { value: 'payoff_date', label: 'Payoff date'  },
]

// ── Main component ────────────────────────────────────────────────────────────

export default function MoneyDebtLanding() {
  const navigate    = useNavigate()
  const onboarding  = useStoreSelector(s => s.moneyFlowOnboarding)
  const debts       = onboarding?.debts ?? []

  const [timeRange,       setTimeRange]       = useState('today')
  const [extraMonthly,    setExtraMonthly]    = useState(0)
  const [showComparison,  setShowComparison]  = useState(false)
  const [appliedStrategy, setAppliedStrategy] = useState(null)
  const [toast,           setToast]           = useState(null)
  const toastTimerRef = useRef(null)

  // Cleanup toast timer on unmount
  useEffect(() => () => clearTimeout(toastTimerRef.current), [])

  // ── Strategy computations ─────────────────────────────────────────────────
  const avalancheResult = useMemo(() => avalanche(debts, extraMonthly), [debts, extraMonthly])
  const snowballResult  = useMemo(() => snowball(debts, extraMonthly),  [debts, extraMonthly])
  const baselineResult  = useMemo(() => avalanche(debts, 0),            [debts])

  // ── Chart buckets (up to 5 debts + "Other") ───────────────────────────────
  const chartBuckets = useMemo(() => {
    const sorted    = [...debts].sort((a, b) => (b.balance || 0) - (a.balance || 0))
    const main      = sorted.slice(0, 5)
    const rest      = sorted.slice(5)
    const restTotal = rest.reduce((s, d) => s + (d.balance || 0), 0)
    const buckets   = main.map(d => ({
      id: d.id,
      label: d.label || d.type || 'Debt',
      value: Math.round(d.balance || 0),
      deltaGood: false,
    }))
    if (restTotal > 0) buckets.push({ id: 'other', label: 'Other', value: Math.round(restTotal), deltaGood: false })
    return buckets.filter(b => b.value > 0)
  }, [debts])

  const totalDebt = useMemo(
    () => debts.reduce((s, d) => s + (d.balance || 0), 0),
    [debts]
  )

  // ── Guidance card logic ───────────────────────────────────────────────────
  const avalancheSavesMonths = avalancheResult.monthsToPayoff < baselineResult.monthsToPayoff

  const interestSavings = useMemo(() => {
    if (
      baselineResult.totalInterestPaid == null ||
      avalancheResult.totalInterestPaid == null
    ) return null
    return Math.max(0, baselineResult.totalInterestPaid - avalancheResult.totalInterestPaid)
  }, [baselineResult, avalancheResult])

  // ── Apply handler ─────────────────────────────────────────────────────────
  const handleApply = (strategyId) => {
    setAppliedStrategy(strategyId)
    setToast(`${capitalize(strategyId)} strategy applied. Check Debt Eliminator weekly.`)
    clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToast(null), 3500)
    recordMoneyFlowAudit({
      feature: 'debt-eliminator',
      recommendation: `${capitalize(strategyId)} payoff strategy`,
      action: `Applied ${capitalize(strategyId)}`,
    })
  }

  // ── Subline for anchor ────────────────────────────────────────────────────
  const anchorSubline = debts.length > 0
    ? `${fmtDollar(totalDebt)} across ${debts.length} account${debts.length === 1 ? '' : 's'} · payoff in ${baselineResult.monthsToPayoff} months at current rate`
    : 'Add debts in onboarding to see a projection'

  return (
    <MoneyLayout activeTab="overview">
      <PageHeader title="Debts" subtitle="Track balances, interest, and your fastest payoff path." />

      {/* Back nav */}
      <button
        className="flex items-center gap-1.5 text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors mb-4"
        onClick={() => navigate('/money-flow')}
      >
        ← Back to Money Flow
      </button>

      {/* Chart */}
      <div data-fm-feature="money-flow-debt-chart">
      <MoneyFlowChart
        anchor={{
          label: 'Total debt',
          value: Math.round(totalDebt),
          subline: anchorSubline,
          valuePositive: false,
        }}
        buckets={chartBuckets}
        timeRange={timeRange}
        timeRangeOptions={TIME_RANGE_OPTIONS}
        onTimeRangeChange={setTimeRange}
      />
      </div>{/* /money-flow-debt-chart */}

      {/* Empty state */}
      {debts.length === 0 && (
        <div
          className="rounded-xl p-5 mt-4"
          style={{
            background: 'var(--color-bg-glass)',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <p className="text-sm text-[color:var(--color-text-secondary)]">
            No debts recorded yet. Update your onboarding profile to add debts.
          </p>
        </div>
      )}

      {/* Proactive guidance card — only when there are debts */}
      {debts.length > 0 && (
        <div
          className="rounded-xl p-4 mt-4"
          data-fm-feature="money-flow-debt-guidance"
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
              {avalancheSavesMonths && interestSavings != null ? (
                <p className="text-sm text-[color:var(--color-text-secondary)]">
                  Avalanche cuts payoff to{' '}
                  <span className="font-medium text-[color:var(--color-text-primary)]">
                    {avalancheResult.monthsToPayoff} months
                  </span>{' '}
                  and saves{' '}
                  <span className="font-medium text-[color:var(--color-text-primary)]">
                    {fmtDollar(interestSavings)}
                  </span>{' '}
                  in interest. Switch from Snowball?
                </p>
              ) : (
                <p className="text-sm text-[color:var(--color-text-secondary)]">
                  Avalanche payoff:{' '}
                  <span className="font-medium text-[color:var(--color-text-primary)]">
                    {avalancheResult.monthsToPayoff} months
                  </span>
                  {' '}· Snowball:{' '}
                  <span className="font-medium text-[color:var(--color-text-primary)]">
                    {snowballResult.monthsToPayoff} months
                  </span>
                  . Add an extra payment to accelerate.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 ml-6 flex-wrap">
            <button
              className="btn btn-primary text-xs"
              onClick={() => handleApply('avalanche')}
            >
              Apply: Avalanche
            </button>
            <button
              className="text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors"
              onClick={() => setShowComparison(o => !o)}
            >
              {showComparison ? 'Hide comparison' : 'Show me both side-by-side'}
            </button>
            <button
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ml-auto"
              style={{ background: 'linear-gradient(135deg, #2dd4bf 0%, #d946ef 100%)', color: '#fff', border: 'none' }}
              onClick={() =>
                openChatWithMessage(
                  `I have ${debts.length} debts totalling ${fmtDollar(totalDebt)}. Help me build a personalised payoff plan using the ${appliedStrategy ?? 'avalanche'} strategy.`
                )
              }
            >
              ✨ Ask FlowAI →
            </button>
          </div>
        </div>
      )}

      {/* Extra payment slider */}
      {debts.length > 0 && (
        <div
          className="rounded-xl p-4 mt-4"
          data-fm-feature="money-flow-debt-extra-payment"
          style={{
            background: 'var(--color-bg-glass)',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <p className="text-[10px] uppercase tracking-widest text-[color:var(--color-text-tertiary)] mb-3">
            Extra payment per month
          </p>

          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold" style={{ color: '#2dd4bf', minWidth: 44, textAlign: 'right' }}>
              {fmtDollar(extraMonthly)}
            </span>
            <input
              type="range"
              min={0}
              max={500}
              step={10}
              value={extraMonthly}
              onChange={e => setExtraMonthly(Number(e.target.value))}
              aria-label="Extra monthly payment"
              className="flex-1 h-1.5 appearance-none rounded-full cursor-pointer"
              style={{
                accentColor: '#2dd4bf',
                background: `linear-gradient(to right, rgba(20,184,166,0.6) ${(extraMonthly / 500) * 100}%, rgba(255,255,255,0.10) ${(extraMonthly / 500) * 100}%)`,
              }}
            />
            <span className="text-xs text-[color:var(--color-text-tertiary)]">$500</span>
          </div>

          {/* Live hint — always shown when debts exist */}
          {avalancheResult.totalInterestPaid != null && (() => {
            const totalMinPayments = debts.reduce((s, d) => s + (Number(d.minPayment) || 0), 0)
            const interestDelta = baselineResult.totalInterestPaid != null
              ? Math.max(0, baselineResult.totalInterestPaid - avalancheResult.totalInterestPaid)
              : 0
            return (
              <p className="text-[11px] mt-2" style={{ color: 'rgba(45,212,191,0.75)' }}>
                {extraMonthly === 0
                  ? `Payoff in ${avalancheResult.monthsToPayoff} months · total interest: ${fmtDollar(avalancheResult.totalInterestPaid)}`
                  : `Payoff in ${avalancheResult.monthsToPayoff} months · saves ${fmtDollar(interestDelta)} in interest · `
                    + `On ${fmtDate(avalancheResult.payoffDate)}, you'll have ${fmtDollar(totalMinPayments + extraMonthly)}/month back`
                }
              </p>
            )
          })()}
        </div>
      )}

      {/* Side-by-side comparison panel */}
      {showComparison && debts.length > 0 && (
        <div className="flex gap-3 mt-4">
          <StrategyCard
            label="Avalanche"
            result={avalancheResult}
            color="#2dd4bf"
            accentBg="rgba(20,184,166,0.07)"
            accentBorder="rgba(20,184,166,0.25)"
            onApply={() => handleApply('avalanche')}
          />
          <StrategyCard
            label="Snowball"
            result={snowballResult}
            color="#a855f7"
            accentBg="rgba(168,85,247,0.07)"
            accentBorder="rgba(168,85,247,0.25)"
            onApply={() => handleApply('snowball')}
          />
        </div>
      )}

      {/* Applied indicator */}
      {appliedStrategy && !toast && (
        <p className="text-xs mt-4 text-center text-[color:var(--color-text-tertiary)]">
          Active strategy: <span className="font-medium text-[color:var(--color-text-secondary)]">{capitalize(appliedStrategy)}</span>
        </p>
      )}

      {/* Ask FlowAI deep-link */}
      {debts.length > 0 && (
        <div className="mt-5">
          <button
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg transition-all"
            style={{ background: 'linear-gradient(135deg, #2dd4bf 0%, #d946ef 100%)', color: '#fff', border: 'none' }}
            onClick={() =>
              openChatWithMessage(
                `I have ${debts.length} debts totalling ${fmtDollar(totalDebt)}. Help me build a personalised payoff plan using the ${appliedStrategy ?? 'avalanche'} strategy.`
              )
            }
          >
            ✨ Ask FlowAI for a personalised payoff plan →
          </button>
        </div>
      )}

      {/* Toast */}
      {toast && <Toast message={toast} />}
    </MoneyLayout>
  )
}

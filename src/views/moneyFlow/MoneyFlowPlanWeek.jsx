// src/views/moneyFlow/MoneyFlowPlanWeek.jsx
// M5 — Weekly Budget Planner at /money-flow/plan-week.
// Spec §5: sliders for each discretionary bucket, live math hints, over-budget
// warning, "Apply for next week" and "Ask FlowAI to plan" actions.

import { useState, useCallback, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyFlowChart from '../../components/moneyFlow/MoneyFlowChart.jsx'
import { annualizeIncome } from '../../lib/money/onboardingDefaults.js'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { openChatWithMessage } from '../../lib/chatPanelState.js'
import MoneyLayout from '../money/MoneyLayout.jsx'

// ── Live math helpers (§5.1) ──────────────────────────────────────────────────

function yearlyFromWeekly(weekly) {
  return weekly * 52
}

function growIn10Years(weekly, rate = 0.05) {
  const annual = weekly * 52
  return annual * ((Math.pow(1 + rate, 10) - 1) / rate)
}

function growToRetirement(weekly, rate = 0.07, years = 25) {
  const annual = weekly * 52
  return annual * ((Math.pow(1 + rate, years) - 1) / rate)
}

function fmtDollar(n) {
  if (n == null) return '$—'
  const abs = Math.abs(n)
  if (abs >= 10_000) return `$${Math.round(n / 1000)}k`
  if (abs >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

// ── Live hint line for each bucket type ──────────────────────────────────────

function liveHint(bucketId, newValue, defaultValue) {
  const delta = newValue - defaultValue   // positive = increased, negative = decreased
  if (delta === 0) return null

  if (bucketId === 'saved') {
    if (delta > 0) {
      return `+${fmtDollar(delta)}/week = +${fmtDollar(yearlyFromWeekly(delta))}/year = ~${fmtDollar(growIn10Years(delta))} in 10 years at 5%`
    }
    return `${fmtDollar(delta)}/week = ${fmtDollar(yearlyFromWeekly(delta))}/year`
  }

  if (bucketId === 'invested') {
    if (delta > 0) {
      return `+${fmtDollar(delta)}/week = +${fmtDollar(yearlyFromWeekly(delta))}/year = ~${fmtDollar(growToRetirement(delta))} by 65 at 7%`
    }
    return `${fmtDollar(delta)}/week = ${fmtDollar(yearlyFromWeekly(delta))}/year`
  }

  if (bucketId === 'fun') {
    if (delta < 0) {
      const saved = Math.abs(delta)
      return `−${fmtDollar(saved)}/week = +${fmtDollar(yearlyFromWeekly(saved))} toward Emergency Fund in a year`
    }
    return `${fmtDollar(delta)}/week more allocated to Fun`
  }

  const label = bucketId.charAt(0).toUpperCase() + bucketId.slice(1)
  return `${fmtDollar(newValue)}/week allocated to ${label}`
}

// ── Bucket constants (module scope — stable, no closure capture) ──────────────

const BUCKETS = [
  { id: 'groceries', label: 'Groceries', deltaGood: false },
  { id: 'gas',       label: 'Gas',       deltaGood: false },
  { id: 'fun',       label: 'Fun',       deltaGood: false },
  { id: 'saved',     label: 'Saved',     deltaGood: true  },
  { id: 'invested',  label: 'Invested',  deltaGood: true  },
]

const RATIOS = { groceries: 0.20, gas: 0.10, fun: 0.20, saved: 0.20, invested: 0.15 }

function buildDefaultTargets(savedPlan, weeklyDiscretionary) {
  const out = {}
  for (const b of BUCKETS) {
    const savedVal = savedPlan?.weeklyTargets?.[b.id]
    out[b.id] = savedVal != null
      ? savedVal
      : Math.round(weeklyDiscretionary * (RATIOS[b.id] ?? 0))
  }
  return out
}

// ── Bills row (locked) ────────────────────────────────────────────────────────

function BillsRow({ weeklyBills, bills, isExpanded, onToggle }) {
  return (
    <div className="space-y-1.5">
      <div
        className="flex items-center gap-3 cursor-pointer group"
        onClick={onToggle}
        role="button"
        tabIndex={0}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onToggle() }}
      >
        {/* Lock icon */}
        <span className="text-sm text-[color:var(--color-text-tertiary)] w-4 text-center flex-shrink-0">
          🔒
        </span>

        {/* Label */}
        <span className="text-sm font-medium text-[color:var(--color-text-primary)] w-28 flex-shrink-0">
          Bills
        </span>

        {/* Value */}
        <span className="text-sm font-semibold text-[color:var(--color-text-primary)] w-14 text-right flex-shrink-0">
          {fmtDollar(weeklyBills)}
        </span>

        {/* Locked bar (non-interactive) */}
        <div className="flex-1 relative h-1.5 rounded-full overflow-hidden"
          style={{ background: 'rgba(255,255,255,0.08)' }}>
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{
              width: '100%',
              background: 'rgba(255,255,255,0.18)',
            }}
          />
        </div>

        {/* Toggle arrow */}
        <span
          className={`text-xs text-[color:var(--color-text-tertiary)] group-hover:text-[color:var(--color-text-secondary)] transition-colors flex-shrink-0 inline-block transition-transform duration-200${isExpanded ? ' rotate-180' : ''}`}
        >
          ▾
        </span>
      </div>

      {/* Expanded bill list */}
      {isExpanded && (
        <div
          className="ml-7 rounded-lg px-3 py-2 space-y-1"
          style={{
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.07)',
          }}
        >
          {(bills || []).length === 0 ? (
            <p className="text-xs text-[color:var(--color-text-tertiary)]">
              No bills recorded in onboarding.
            </p>
          ) : (
            bills.map((b) => (
              <div key={b.id} className="flex items-center justify-between text-xs">
                <span className="text-[color:var(--color-text-secondary)]">{b.label || 'Bill'}</span>
                <span className="text-[color:var(--color-text-primary)] font-medium">
                  ${Number(b.amount || 0).toFixed(0)}/mo
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

// ── Slider row ─────────────────────────────────────────────────────────────────

function SliderRow({ bucket, value, defaultValue, weeklyBudget, isActive, onFocus, onChange }) {
  const hint = isActive ? liveHint(bucket.id, value, defaultValue) : null

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-3">
        {/* Spacer to align with Bills lock icon */}
        <span className="w-4 flex-shrink-0" />

        {/* Label */}
        <span className="text-sm font-medium text-[color:var(--color-text-primary)] w-28 flex-shrink-0">
          {bucket.label}
        </span>

        {/* Current value */}
        <span
          className="text-sm font-semibold w-14 text-right flex-shrink-0"
          style={{ color: '#2dd4bf' }}
        >
          {fmtDollar(value)}
        </span>

        {/* Slider */}
        <input
          type="range"
          min={0}
          max={Math.max(weeklyBudget, 1)}
          step={5}
          value={value}
          onFocus={onFocus}
          onChange={e => onChange(Number(e.target.value))}
          aria-label={`${bucket.label} weekly allocation`}
          className="flex-1 h-1.5 appearance-none rounded-full cursor-pointer"
          style={{
            accentColor: isActive ? 'rgba(168,85,247,0.9)' : '#2dd4bf',
            background: `linear-gradient(to right, ${isActive ? 'rgba(168,85,247,0.8)' : 'rgba(20,184,166,0.6)'} ${(value / Math.max(weeklyBudget, 1)) * 100}%, rgba(255,255,255,0.10) ${(value / Math.max(weeklyBudget, 1)) * 100}%)`,
          }}
        />
      </div>

      {/* Live hint */}
      {hint && (
        <p
          className="text-[11px] ml-7 pl-[12rem]"
          style={{ color: 'rgba(45,212,191,0.75)' }}
        >
          {hint}
        </p>
      )}
    </div>
  )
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

// ── Main component ─────────────────────────────────────────────────────────────

export default function MoneyFlowPlanWeek() {
  const navigate = useNavigate()
  const onboarding = useStoreSelector(s => s.moneyFlowOnboarding)
  const savedPlan  = useStoreSelector(s => s.moneyFlowPlan)
  const { setMoneyFlowPlan } = useStoreActions()

  // ── Budget math (mirrors MoneyFlowLanding §4.1) ──────────────────────────
  const monthlyNetIncome = annualizeIncome(
    Number(onboarding?.income?.net ?? 0),
    onboarding?.income?.frequency ?? 'monthly',
  ) / 12

  const totalFixedBills = (onboarding?.bills ?? []).reduce(
    (sum, b) => sum + (Number(b.amount) || 0),
    0,
  )

  const weeklyBudget       = (monthlyNetIncome * 12) / 52
  const weeklyFixedShare   = (totalFixedBills * 12) / 52
  const weeklyDiscretionary = weeklyBudget - weeklyFixedShare

  // ── Slider state — initialised from saved plan or default ratios ────────────
  const [values, setValues] = useState(() =>
    buildDefaultTargets(savedPlan, weeklyDiscretionary)
  )
  const [activeId, setActiveId] = useState(null)
  const [billsOpen, setBillsOpen] = useState(false)
  const [toast, setToast] = useState(null)
  const toastTimerRef = useRef(null)

  // Re-seed values once onboarding data has hydrated from the store
  const didHydrate = useRef(false)
  useEffect(() => {
    if (!onboarding || didHydrate.current) return
    didHydrate.current = true
    setValues(buildDefaultTargets(savedPlan, weeklyDiscretionary))
  }, [onboarding]) // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup toast timer on unmount
  useEffect(() => () => clearTimeout(toastTimerRef.current), [])

  const setValue = useCallback((id, v) => {
    setValues(prev => ({ ...prev, [id]: v }))
  }, [])

  // ── Derived ───────────────────────────────────────────────────────────────
  const discretionaryTotal = BUCKETS.reduce((s, b) => s + (values[b.id] ?? 0), 0)
  const allBucketsTotal    = Math.round(weeklyFixedShare) + discretionaryTotal
  const overAmount         = allBucketsTotal - Math.round(weeklyBudget)
  const isOverBudget       = overAmount > 0

  // Chart buckets (planned values, not spent)
  const chartBuckets = [
    {
      id: 'bills',
      label: 'Bills',
      value: Math.round(weeklyFixedShare),
      deltaGood: false,
    },
    ...BUCKETS.map(b => ({
      id: b.id,
      label: b.label,
      value: values[b.id] ?? 0,
      deltaGood: b.deltaGood,
    })),
  ].filter(b => b.value > 0)

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleApply = () => {
    setMoneyFlowPlan({
      weeklyTargets: { ...values },
      appliedAt: new Date().toISOString(),
    })
    setToast('Plan saved. New week starts Monday.')
    clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToast(null), 3500)
  }

  const handleAskFlowAI = () => {
    const sliderValues = BUCKETS
      .map(b => `${b.label}: $${values[b.id] ?? 0}`)
      .join(', ')
    openChatWithMessage(
      `Plan my next week given $${weeklyBudget.toFixed(0)} budget, my recent spending patterns, and my goals. Current allocation: ${sliderValues}. Suggest improvements.`
    )
  }

  const rightRail = (
    <div className="space-y-3">
      {/* Budget summary card */}
      <div
        className="rounded-xl p-4 space-y-3"
        style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}
      >
        <p className="text-[10px] uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.35)' }}>
          Budget summary
        </p>
        <div className="space-y-2">
          {[
            { label: 'Weekly income', value: fmtDollar(Math.round(weeklyBudget)), color: '#5eead4' },
            { label: 'Fixed bills',   value: fmtDollar(Math.round(weeklyFixedShare)),   color: 'rgba(255,255,255,0.45)' },
            { label: 'Discretionary', value: fmtDollar(Math.round(weeklyDiscretionary)), color: '#a78bfa' },
          ].map(r => (
            <div key={r.label} className="flex items-center justify-between">
              <span className="text-xs" style={{ color: 'rgba(255,255,255,0.50)' }}>{r.label}</span>
              <span className="text-sm font-semibold tabular-nums" style={{ color: r.color }}>{r.value}</span>
            </div>
          ))}
          <div className="border-t pt-2" style={{ borderColor: 'rgba(255,255,255,0.07)' }}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium" style={{ color: 'rgba(255,255,255,0.60)' }}>Allocated</span>
              <span
                className="text-sm font-bold tabular-nums"
                style={{ color: isOverBudget ? '#f87171' : '#2dd4bf' }}
              >
                {fmtDollar(allBucketsTotal)} / {fmtDollar(Math.round(weeklyBudget))}
              </span>
            </div>
          </div>
        </div>

        {/* Over-budget warning */}
        {isOverBudget && (
          <div
            className="rounded-lg px-3 py-2 text-xs font-medium"
            style={{ background: 'rgba(248,113,113,0.10)', border: '1px solid rgba(248,113,113,0.25)', color: '#f87171' }}
          >
            {fmtDollar(overAmount)} over budget
          </div>
        )}
      </div>

      {/* Actions */}
      <button className="btn btn-primary w-full justify-center" onClick={handleApply}>
        Apply for next week
      </button>
      <button
        className="btn w-full justify-center flex items-center gap-1.5"
        onClick={handleAskFlowAI}
        style={{ background: 'linear-gradient(135deg, #2dd4bf 0%, #d946ef 100%)', color: '#fff', border: 'none' }}
      >
        <span style={{ fontSize: '12px' }}>✨</span> Ask FlowAI to plan
      </button>

      {/* Quick tips */}
      <div
        className="rounded-xl p-4"
        style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}
      >
        <p className="text-[10px] uppercase tracking-widest mb-2.5" style={{ color: 'rgba(255,255,255,0.30)' }}>Tips</p>
        <ul className="space-y-2">
          {[
            'Drag sliders to redistribute.',
            'Raise Saved to build your emergency fund.',
            'Increase Invested for long-term compounding.',
          ].map(t => (
            <li key={t} className="flex items-start gap-1.5 text-[11px]" style={{ color: 'rgba(255,255,255,0.40)' }}>
              <span style={{ color: '#a78bfa', flexShrink: 0 }}>·</span>{t}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )

  return (
    <MoneyLayout activeTab="overview" rightRail={rightRail}>
      {/* Back link */}
      <button
        onClick={() => navigate('/money-flow')}
        className="flex items-center gap-1.5 text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] mb-5 transition-colors"
      >
        ← Back to overview
      </button>

      {/* Chart — shows PLANNED values */}
      <div data-fm-feature="money-flow-plan-week">
      <MoneyFlowChart
        anchor={{
          label: 'Weekly budget',
          value: weeklyBudget,
          subline: `$${Math.round(weeklyFixedShare)} fixed + $${Math.round(weeklyDiscretionary)} discretionary`,
          valuePositive: true,
        }}
        buckets={chartBuckets}
        selectedBucket={activeId}
        onBucketSelect={id => setActiveId(prev => prev === id ? null : id)}
      />

      {/* Bucket rows */}
      <div
        className="rounded-xl p-4 mt-4 space-y-4"
        data-fm-feature="money-flow-plan-sliders"
        style={{
          background: 'var(--color-bg-glass)',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <p className="text-[10px] uppercase tracking-widest text-[color:var(--color-text-tertiary)]">
          Next week allocation
        </p>

        {/* Bills row — locked */}
        <BillsRow
          weeklyBills={Math.round(weeklyFixedShare)}
          bills={onboarding?.bills ?? []}
          isExpanded={billsOpen}
          onToggle={() => setBillsOpen(o => !o)}
        />

        {/* Discretionary sliders */}
        {BUCKETS.map(b => (
          <SliderRow
            key={b.id}
            bucket={b}
            value={values[b.id] ?? 0}
            defaultValue={Math.round(weeklyDiscretionary * (RATIOS[b.id] ?? 0))}
            weeklyBudget={weeklyBudget}
            isActive={activeId === b.id}
            onFocus={() => setActiveId(b.id)}
            onChange={v => { setActiveId(b.id); setValue(b.id, v) }}
          />
        ))}

        {/* Divider + total */}
        <div
          className="pt-3 border-t flex items-center justify-between"
          style={{ borderColor: 'rgba(255,255,255,0.07)' }}
        >
          <span className="text-xs text-[color:var(--color-text-tertiary)]">Total</span>
          <span
            className="text-sm font-semibold"
            style={{ color: isOverBudget ? '#f87171' : '#2dd4bf' }}
          >
            {fmtDollar(allBucketsTotal)} / {fmtDollar(Math.round(weeklyBudget))}
          </span>
        </div>
      </div>
      </div>{/* /money-flow-plan-week */}

      {/* Toast */}
      {toast && <Toast message={toast} />}
    </MoneyLayout>
  )
}

import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Bot, ArrowLeft, ArrowRight, Target, Plus, X, Check, Info, Wallet,
} from 'lucide-react'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { annualizeIncome } from '../../lib/money/onboardingDefaults.js'
import {
  generatePlan,
  computeGoalFeasibility,
  computeMonthlyCapacity,
} from '../../lib/moneyFlow/planGenerator.js'

// ─── Constants ───────────────────────────────────────────────────────────────

const NAME = 'JENO'
const TOTAL_STEPS = 5
const TEAL = '#2dd4bf'

const PRIORITY_CHIPS = [
  { value: 'debt',        label: '🔥 Get out of debt' },
  { value: 'safety',      label: '🛟 Build a safety net' },
  { value: 'bigpurchase', label: '🏠 Buy something big' },
  { value: 'retire',      label: '🚀 Retire early' },
  { value: 'specific',    label: '✈️ Save for something specific' },
  { value: 'wealth',      label: '🪙 Build wealth in general' },
]

const SLIDERS = [
  { key: 'riskComfort', label: 'Risk comfort',  left: 'Very safe',              right: 'Very aggressive'  },
  { key: 'frugality',   label: 'Frugality',     left: 'I like to spend',        right: 'I like to save'   },
  { key: 'detailLevel', label: 'Detail level',  left: 'Just tell me what to do', right: 'Show me all the math' },
]

const MAX_GOALS = 3

// Default priority value from focus chip selection
function defaultPriorityFromFocus(focus) {
  if (focus === 'debt' || focus === 'safety') return 5
  return 3
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function uid() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

function fmt(n) {
  const v = Number(n) || 0
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', maximumFractionDigits: 0,
  }).format(Math.round(v))
}

function fmtDate(iso) {
  if (!iso) return 'open-ended'
  try {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
  } catch {
    return iso
  }
}

function emptyGoal(focus) {
  return {
    id: uid(),
    label: '',
    target: 0,
    targetDate: '',
    noDate: false,
    priority: defaultPriorityFromFocus(focus),
    autoAllocate: true,
  }
}

// ─── Reusable UI bits (copied from MoneyFlowOnboarding pattern) ───────────────

function ProgressDots({ current }) {
  return (
    <div
      className="flex items-center justify-center gap-2 mb-7"
      aria-label={`Step ${current} of ${TOTAL_STEPS}`}
    >
      {Array.from({ length: TOTAL_STEPS }, (_, i) => {
        const n = i + 1
        const done = n <= current
        return (
          <span
            key={n}
            className="rounded-full transition-all duration-300"
            style={{
              width: n === current ? 22 : 8,
              height: 8,
              background: done ? TEAL : 'rgba(255,255,255,0.14)',
            }}
          />
        )
      })}
    </div>
  )
}

function AiMessage({ children }) {
  return (
    <div
      className="flex gap-3 mb-6 pl-4"
      style={{ borderLeft: '2px solid rgba(168,139,250,0.5)' }}
    >
      <span
        className="flex-shrink-0 mt-0.5 rounded-lg p-1.5 h-fit"
        style={{ background: 'rgba(45,212,191,0.12)' }}
      >
        <Bot size={15} aria-hidden="true" style={{ color: TEAL }} />
      </span>
      <div className="text-[15px] leading-relaxed text-[color:var(--color-text-primary)] pt-1">
        {children}
      </div>
    </div>
  )
}

// AiNote uses Check instead of Sparkles per constraint
function AiNote({ children, tone = 'info' }) {
  const palette = tone === 'warn'
    ? { bg: 'rgba(248,113,113,0.10)', border: 'rgba(248,113,113,0.28)', icon: '#f87171' }
    : { bg: 'rgba(45,212,191,0.08)', border: 'rgba(45,212,191,0.22)', icon: TEAL }
  return (
    <div
      className="flex items-start gap-2.5 rounded-xl px-4 py-3 mt-5 text-sm leading-relaxed text-[color:var(--color-text-secondary)]"
      style={{ background: palette.bg, border: `1px solid ${palette.border}` }}
    >
      <Check size={14} style={{ color: palette.icon, marginTop: 2, flexShrink: 0 }} />
      <span>{children}</span>
    </div>
  )
}

function CurrencyInput({ value, onChange, placeholder = '0', className = '', autoFocus = false }) {
  return (
    <div className={`relative ${className}`}>
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--color-text-tertiary)] text-sm pointer-events-none">
        $
      </span>
      <input
        type="number"
        inputMode="decimal"
        min="0"
        autoFocus={autoFocus}
        value={value === 0 || value == null ? '' : value}
        onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
        placeholder={placeholder}
        className="glass-input w-full pl-7"
      />
    </div>
  )
}

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="flex items-center justify-between gap-4 cursor-pointer py-2 select-none">
      <span className="text-sm text-[color:var(--color-text-primary)]">
        {label}
        {hint && (
          <span className="block text-xs text-[color:var(--color-text-tertiary)] mt-0.5">
            {hint}
          </span>
        )}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="relative flex-shrink-0 rounded-full transition-colors duration-200"
        style={{
          width: 42, height: 24,
          background: checked ? TEAL : 'rgba(255,255,255,0.14)',
        }}
      >
        <span
          className="absolute top-0.5 rounded-full bg-white transition-all duration-200"
          style={{ width: 20, height: 20, left: checked ? 20 : 2 }}
        />
      </button>
    </label>
  )
}

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="px-3.5 py-2 rounded-full text-sm font-medium transition-all duration-150"
      style={
        active
          ? { background: 'rgba(45,212,191,0.16)', border: `1px solid ${TEAL}`, color: '#99f6e4' }
          : { background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-secondary)' }
      }
    >
      {children}
    </button>
  )
}

function SectionLabel({ children }) {
  return (
    <p className="text-xs uppercase tracking-widest text-[color:var(--color-text-tertiary)] mb-2 mt-5 first:mt-0">
      {children}
    </p>
  )
}

// ─── Goal form (used in G-2 and G-3) ─────────────────────────────────────────

function GoalForm({ goal, monthlyCapacity, onPatch, onRemove, showRemove = false }) {
  const target = Number(goal.target) || 0
  const hasContent = goal.label.trim() && target > 0

  const feasibility = useMemo(() => {
    if (!hasContent) return null
    return computeGoalFeasibility(
      { target, targetDate: goal.noDate ? null : (goal.targetDate || null) },
      monthlyCapacity,
    )
  }, [hasContent, target, goal.noDate, goal.targetDate, monthlyCapacity])

  return (
    <div
      className="rounded-xl p-4"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      {/* Header row */}
      <div className="flex items-center gap-2 mb-3">
        <span className="flex-1 text-sm font-medium text-[color:var(--color-text-tertiary)]">
          Goal details
        </span>
        {showRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="p-1 rounded-md text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)] transition-colors"
            aria-label="Remove goal"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* Label */}
      <SectionLabel>Name</SectionLabel>
      <input
        type="text"
        value={goal.label}
        onChange={(e) => onPatch({ label: e.target.value })}
        placeholder="e.g. Emergency fund, House down payment, Debt-free"
        className="glass-input w-full text-sm"
      />

      {/* Target + date */}
      <div className="grid grid-cols-2 gap-3 mt-1">
        <div>
          <SectionLabel>Target $</SectionLabel>
          <CurrencyInput
            value={goal.target}
            onChange={(v) => onPatch({ target: v })}
          />
        </div>
        <div>
          <SectionLabel>Target date</SectionLabel>
          <input
            type="date"
            value={goal.noDate ? '' : (goal.targetDate || '')}
            disabled={goal.noDate}
            onChange={(e) => onPatch({ targetDate: e.target.value })}
            className="glass-input w-full disabled:opacity-40"
          />
        </div>
      </div>

      {/* No-date toggle */}
      <div className="mt-1">
        <Toggle
          label="No specific date"
          checked={goal.noDate}
          onChange={(on) => onPatch({ noDate: on, targetDate: on ? '' : goal.targetDate })}
        />
      </div>

      {/* Priority slider */}
      <SectionLabel>Priority</SectionLabel>
      <input
        type="range"
        min="1"
        max="5"
        step="1"
        value={goal.priority}
        onChange={(e) => onPatch({ priority: Number(e.target.value) })}
        className="w-full"
        style={{ accentColor: TEAL }}
        aria-label="Goal priority"
      />
      <div className="flex justify-between text-xs text-[color:var(--color-text-tertiary)] -mt-1">
        <span>Low priority</span>
        <span>High priority</span>
      </div>

      {/* Auto-allocate */}
      <Toggle
        label="Auto-allocate?"
        hint="Let FlowAI route money toward this automatically"
        checked={goal.autoAllocate}
        onChange={(on) => onPatch({ autoAllocate: on })}
      />

      {/* Live feasibility block */}
      {hasContent && feasibility && (() => {
        const { monthlyNeeded, feasibility: feas, impliedDate } = feasibility
        if (feas === 'feasible') {
          const dateLabel = goal.noDate
            ? (impliedDate ? fmtDate(impliedDate) : 'open-ended')
            : fmtDate(goal.targetDate)
          const pct = monthlyCapacity > 0 ? Math.round(monthlyNeeded / monthlyCapacity * 100) : 0
          return (
            <AiNote>
              At your current {fmt(monthlyCapacity)}/month free capacity, this needs{' '}
              <strong>{fmt(monthlyNeeded)}/month</strong> to hit by {dateLabel}.
              That&rsquo;s {pct}% of your free money.{' '}
              <strong style={{ color: TEAL }}>Feasible.</strong>
            </AiNote>
          )
        }
        if (feas === 'tight') {
          return (
            <AiNote tone="warn">
              This needs <strong>{fmt(monthlyNeeded)}/month</strong> but you have{' '}
              <strong>{fmt(monthlyCapacity)}/month</strong> free. <strong>Tight.</strong>
            </AiNote>
          )
        }
        return (
          <AiNote tone="warn">
            This needs <strong>{fmt(monthlyNeeded)}/month</strong> but you only have{' '}
            <strong>{fmt(monthlyCapacity)}/month</strong> free.
            Consider pushing the date out or increasing income.
          </AiNote>
        )
      })()}
    </div>
  )
}

// ─── Step G-1 — What matters most? ───────────────────────────────────────────

function StepFocus({ focus, setFocus, onboarding }) {
  const monthlyCapacity = computeMonthlyCapacity(onboarding)

  const debtMins = (onboarding.debts || []).reduce(
    (sum, d) => sum + (Number(d.minPayment) || 0), 0,
  )
  const totalDebt = (onboarding.debts || []).reduce(
    (sum, d) => sum + (Number(d.balance) || 0), 0,
  )
  const debtCount = (onboarding.debts || []).filter(d => Number(d.balance) > 0).length
  const hasDebts = debtCount > 0

  return (
    <>
      <AiMessage>
        {NAME}, given what you told me, here&rsquo;s what I see:
        <ul className="mt-2 mb-1 space-y-1 list-none pl-0">
          <li>
            <span className="text-[color:var(--color-text-secondary)]">•</span>{' '}
            <strong>{fmt(monthlyCapacity)}/month</strong> discretionary
          </li>
          <li>
            <span className="text-[color:var(--color-text-secondary)]">•</span>{' '}
            <strong>{fmt(debtMins)}/month</strong> going to debt minimums
          </li>
          {hasDebts && (
            <li>
              <span className="text-[color:var(--color-text-secondary)]">•</span>{' '}
              <strong>{debtCount} active debt{debtCount === 1 ? '' : 's'}</strong> totaling{' '}
              <strong>{fmt(totalDebt)}</strong>
            </li>
          )}
        </ul>
        Before we build your plan, what&rsquo;s weighing on you the most?
      </AiMessage>

      <div className="flex flex-wrap gap-2">
        {PRIORITY_CHIPS.map(chip => (
          <Chip
            key={chip.value}
            active={focus === chip.value}
            onClick={() => setFocus(chip.value)}
          >
            {chip.label}
          </Chip>
        ))}
      </div>
    </>
  )
}

// ─── Step G-2 — Set Goal #1 ───────────────────────────────────────────────────

function StepGoal1({ goals, setGoals, monthlyCapacity }) {
  const goal = goals[0]

  const patchGoal = (patch) => {
    setGoals(prev => {
      const next = [...prev]
      next[0] = { ...next[0], ...patch }
      return next
    })
  }

  return (
    <>
      <AiMessage>Let&rsquo;s set your first goal.</AiMessage>
      <GoalForm
        goal={goal}
        monthlyCapacity={monthlyCapacity}
        onPatch={patchGoal}
        showRemove={false}
      />
    </>
  )
}

// ─── Step G-3 — Add a second goal? ───────────────────────────────────────────

function StepAdditionalGoals({ goals, setGoals, monthlyCapacity, focus }) {
  const additionalGoals = goals.slice(1)
  const atMax = goals.length >= MAX_GOALS

  const addGoal = () => {
    if (atMax) return
    setGoals(prev => [...prev, emptyGoal(focus)])
  }

  const patchGoal = (idx, patch) => {
    setGoals(prev => {
      const next = [...prev]
      next[idx + 1] = { ...next[idx + 1], ...patch }
      return next
    })
  }

  const removeGoal = (idx) => {
    setGoals(prev => prev.filter((_, i) => i !== idx + 1))
  }

  // Combined monthly needed
  const allWithContent = goals.filter(g => g.label.trim() && Number(g.target) > 0)
  const combinedMonthly = allWithContent.reduce((sum, g) => {
    const { monthlyNeeded } = computeGoalFeasibility(
      { target: g.target, targetDate: g.noDate ? null : (g.targetDate || null) },
      monthlyCapacity / (allWithContent.length || 1),
    )
    return sum + monthlyNeeded
  }, 0)

  const remaining = monthlyCapacity - combinedMonthly
  const overCapacity = combinedMonthly > monthlyCapacity

  return (
    <>
      <AiMessage>
        Want to add a second goal? You can always add more later from Goals.
      </AiMessage>

      {/* Additional goal forms */}
      {additionalGoals.map((goal, idx) => (
        <div key={goal.id} className="mb-4">
          <GoalForm
            goal={goal}
            monthlyCapacity={monthlyCapacity / (goals.length || 1)}
            onPatch={(patch) => patchGoal(idx, patch)}
            onRemove={() => removeGoal(idx)}
            showRemove={true}
          />
        </div>
      ))}

      {/* Add goal button */}
      {!atMax && (
        <button
          type="button"
          onClick={addGoal}
          className="flex items-center gap-1.5 text-[13px] font-medium mt-3 transition-colors"
          style={{ color: TEAL }}
        >
          <Plus size={13} /> Add goal
        </button>
      )}

      {/* Summary / note */}
      {goals.length === 1 && (
        <AiNote>
          One goal is great. You can always add more later.
        </AiNote>
      )}

      {goals.length >= 2 && combinedMonthly > 0 && (
        <AiNote tone={overCapacity ? 'warn' : 'info'}>
          {goals.length === 2 ? 'Two goals' : `${goals.length} goals`} ={' '}
          <strong>{fmt(combinedMonthly)}/month</strong> combined. You have{' '}
          <strong>{fmt(monthlyCapacity)}/month</strong> free.{' '}
          {overCapacity
            ? <><strong>{fmt(Math.abs(remaining))}</strong> over capacity.</>
            : <><strong>{fmt(remaining)}</strong> left over.</>}
        </AiNote>
      )}

      {overCapacity && (
        <AiNote tone="warn">
          Adding more goals here would make the plan tight. You can adjust allocations
          in the full plan.
        </AiNote>
      )}
    </>
  )
}

// ─── Step G-4 — Money personality recap ──────────────────────────────────────

function StepPersonality({ personality, setPersonality }) {
  return (
    <>
      <AiMessage>
        Quick check — how do you like to handle money? These shape how aggressive
        your plan is.
      </AiMessage>

      <div className="space-y-6">
        {SLIDERS.map(s => (
          <div key={s.key}>
            <p className="text-sm font-medium text-[color:var(--color-text-primary)] mb-2">
              {s.label}
            </p>
            <input
              type="range"
              min="1"
              max="5"
              step="1"
              value={personality[s.key] ?? 3}
              onChange={(e) => setPersonality(prev => ({ ...prev, [s.key]: Number(e.target.value) }))}
              className="w-full"
              style={{ accentColor: TEAL }}
              aria-label={s.label}
            />
            <div className="flex justify-between text-xs text-[color:var(--color-text-tertiary)] mt-1">
              <span>{s.left}</span>
              <span>{s.right}</span>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

// ─── Step G-5 — Review and generate ──────────────────────────────────────────

function StepReview({ goals, personality, monthlyCapacity, onGenerate, onAdjust, onSaveLater, generating }) {
  const frugality = Number(personality.frugality) || 3
  const debtStrategy = frugality >= 3 ? 'Avalanche' : 'Snowball'

  const validGoals = goals.filter(g => g.label.trim() && Number(g.target) > 0)

  const goalSummaries = validGoals.map(g => {
    const { monthlyNeeded, feasibility } = computeGoalFeasibility(
      { target: g.target, targetDate: g.noDate ? null : (g.targetDate || null) },
      monthlyCapacity / (validGoals.length || 1),
    )
    const feasIcon = feasibility === 'feasible' ? '✅' : feasibility === 'tight' ? '⚠️' : '❌'
    const dateLabel = g.noDate ? 'open-ended' : fmtDate(g.targetDate)
    return { ...g, monthlyNeeded, feasibility, feasIcon, dateLabel }
  })

  return (
    <>
      <AiMessage>Here&rsquo;s the plan we&rsquo;re going to build:</AiMessage>

      {/* Summary list */}
      <ul className="space-y-2 mb-6">
        {goalSummaries.map(g => (
          <li
            key={g.id}
            className="flex items-start gap-2 text-sm text-[color:var(--color-text-primary)]"
          >
            <span className="mt-0.5 flex-shrink-0">{g.feasIcon}</span>
            <span>
              <strong>{g.label}</strong>: {fmt(g.target)} by {g.dateLabel}
              {' '}&mdash; <span style={{ color: TEAL }}>{fmt(g.monthlyNeeded)}/mo</span>
            </span>
          </li>
        ))}
        <li className="flex items-start gap-2 text-sm text-[color:var(--color-text-secondary)]">
          <span className="mt-0.5 flex-shrink-0">•</span>
          <span>Debt strategy: <strong>{debtStrategy}</strong></span>
        </li>
        <li className="flex items-start gap-2 text-sm text-[color:var(--color-text-secondary)]">
          <span className="mt-0.5 flex-shrink-0">•</span>
          <span>Monthly check-in: <strong>1st of each month</strong>, two numbers</span>
        </li>
      </ul>

      {/* Action buttons */}
      <div className="space-y-2">
        <button aria-label="Generate"
          type="button"
          onClick={onGenerate}
          disabled={generating || validGoals.length === 0}
          className="w-full flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition-all duration-150 disabled:opacity-40 disabled:cursor-not-allowed"
          style={{
            background: generating ? 'rgba(45,212,191,0.20)' : 'rgba(45,212,191,0.18)',
            border: `1px solid ${TEAL}`,
            color: '#99f6e4',
          }}
        >
          {generating ? 'Generating…' : 'Generate my plan'}
          {!generating && <ArrowRight size={15} />}
        </button>

        <button
          type="button"
          onClick={onAdjust}
          className="w-full flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-medium transition-all duration-150"
          style={{
            background: 'var(--color-bg-glass)',
            border: '1px solid var(--color-border-subtle)',
            color: 'var(--color-text-secondary)',
          }}
        >
          <ArrowLeft size={14} /> Adjust
        </button>

        <button
          type="button"
          onClick={onSaveLater}
          className="w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm transition-all duration-150"
          style={{
            background: 'transparent',
            border: '1px solid var(--color-border-subtle)',
            color: 'var(--color-text-tertiary)',
          }}
        >
          Save for later
        </button>
      </div>
    </>
  )
}

// ─── canAdvance per step ──────────────────────────────────────────────────────

function canAdvance(step, { focus, goals }) {
  switch (step) {
    case 1: return Boolean(focus)
    case 2: {
      const g = goals[0]
      return Boolean(g?.label?.trim()) && (Number(g?.target) > 0 || g?.noDate === true)
    }
    case 3: return true   // optional step
    case 4: return true   // personality — always advanceable
    case 5: return false  // step 5 handles its own actions inline
    default: return true
  }
}

// ─── Main component ──────────────────────────────────────────────────────────

export default function GoalPlannerWizard() {
  const navigate = useNavigate()
  const onboarding = useStoreSelector(s => s.moneyFlowOnboarding)
  const { addMoneyFlowGoal, setMoneyFlowAdvisorPlan } = useStoreActions()

  // ── State ──────────────────────────────────────────────────────────────────
  const [step, setStep] = useState(1)
  const [focus, setFocus] = useState(null)
  const [goals, setGoals] = useState(() => [emptyGoal(null)])
  const [personality, setPersonality] = useState(
    () => onboarding.personality ?? { riskComfort: 3, frugality: 3, detailLevel: 3 },
  )
  const [generating, setGenerating] = useState(false)

  // Sync initial goal priority when focus is set on step 1
  const handleSetFocus = (val) => {
    setFocus(val)
    setGoals(prev => {
      const next = [...prev]
      next[0] = { ...next[0], priority: defaultPriorityFromFocus(val) }
      return next
    })
  }

  // ── Derived values ─────────────────────────────────────────────────────────
  const monthlyCapacity = useMemo(
    () => computeMonthlyCapacity(onboarding),
    [onboarding],
  )

  // ── Navigation ─────────────────────────────────────────────────────────────
  const goNext = () => setStep(s => Math.min(s + 1, TOTAL_STEPS))
  const goBack = () => setStep(s => Math.max(s - 1, 1))

  // ── Generate plan (Anti-pattern #133: only on button tap) ─────────────────
  const handleGenerate = async () => {
    setGenerating(true)
    try {
      const validGoals = goals.filter(g => g.label.trim() && Number(g.target) > 0)
      const goalCount = validGoals.length || 1

      const storedGoals = validGoals.map(g => {
        const { monthlyNeeded, feasibility } = computeGoalFeasibility(
          { target: g.target, targetDate: g.noDate ? null : (g.targetDate || null) },
          monthlyCapacity / goalCount,
        )
        return {
          label: g.label,
          target: g.target,
          targetDate: g.noDate ? null : (g.targetDate || null),
          priority: g.priority,
          autoAllocate: g.autoAllocate,
          monthlyNeeded,
          feasibility,
          status: 'active',
        }
      })

      const addedGoals = storedGoals.map(g => addMoneyFlowGoal(g))

      const updatedProfile = {
        ...onboarding,
        personality: { ...onboarding.personality, ...personality },
      }

      const plan = generatePlan(updatedProfile, addedGoals)
      setMoneyFlowAdvisorPlan(plan)

      navigate('/money-flow/plan')
    } finally {
      setGenerating(false)
    }
  }

  // ── Save for later (goals only) ────────────────────────────────────────────
  const handleSaveLater = () => {
    const validGoals = goals.filter(g => g.label.trim() && Number(g.target) > 0)
    validGoals.forEach(g => {
      addMoneyFlowGoal({
        label: g.label,
        target: g.target,
        targetDate: g.noDate ? null : (g.targetDate || null),
        priority: g.priority,
        autoAllocate: g.autoAllocate,
        status: 'active',
      })
    })
    navigate('/money-flow')
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col min-h-full">
      {/* Page header */}
      <div className="px-6 pt-6 pb-1 flex-shrink-0">
        <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
          <Target size={20} className="text-teal-400" aria-hidden="true" />
          Goal Planner
        </h1>
      </div>

      {/* Card area */}
      <div className="relative flex flex-1 items-start justify-center px-4 pt-6 pb-8 overflow-hidden">
        {/* Dotted canvas backdrop */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(rgba(255,255,255,0.05) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
            maskImage: 'radial-gradient(ellipse at center, black 30%, rgba(0,0,0,0.5) 70%, transparent 100%)',
            WebkitMaskImage: 'radial-gradient(ellipse at center, black 30%, rgba(0,0,0,0.5) 70%, transparent 100%)',
          }}
        />

        <div className="relative max-w-xl w-full mx-auto">
          <div
            className="canvas-card in-view p-8"
            style={{ backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }}
          >
            <ProgressDots current={step} />

            <div className="min-h-[280px]">
              {step === 1 && (
                <StepFocus
                  focus={focus}
                  setFocus={handleSetFocus}
                  onboarding={onboarding}
                />
              )}
              {step === 2 && (
                <StepGoal1
                  goals={goals}
                  setGoals={setGoals}
                  monthlyCapacity={monthlyCapacity}
                />
              )}
              {step === 3 && (
                <StepAdditionalGoals
                  goals={goals}
                  setGoals={setGoals}
                  monthlyCapacity={monthlyCapacity}
                  focus={focus}
                />
              )}
              {step === 4 && (
                <StepPersonality
                  personality={personality}
                  setPersonality={setPersonality}
                />
              )}
              {step === 5 && (
                <StepReview
                  goals={goals}
                  personality={personality}
                  monthlyCapacity={monthlyCapacity}
                  onGenerate={handleGenerate}
                  onAdjust={() => setStep(1)}
                  onSaveLater={handleSaveLater}
                  generating={generating}
                />
              )}
            </div>

            {/* Nav row — hidden on step 5 (actions are inline in StepReview) */}
            {step < 5 && (
              <div className="flex items-center justify-between mt-8 pt-5 border-t border-[color:var(--color-border-subtle)]">
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={goBack}
                    className="btn"
                  >
                    <ArrowLeft size={15} /> Back
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate(-1)}
                    className="btn"
                  >
                    <ArrowLeft size={15} /> Back
                  </button>
                )}

                <button
                  type="button"
                  onClick={goNext}
                  disabled={!canAdvance(step, { focus, goals })}
                  className="btn btn-teal disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Next <ArrowRight size={15} />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

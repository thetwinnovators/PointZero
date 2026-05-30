import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarCheck, Bot, ArrowRight, ArrowLeft, Check, Info, HelpCircle } from 'lucide-react'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { annualizeIncome } from '../../lib/money/onboardingDefaults.js'

// ─── Constants ──────────────────────────────────────────────────────────────

const TEAL = '#2dd4bf'

// ─── Helpers ────────────────────────────────────────────────────────────────

function fmt(n) {
  const v = Number(n) || 0
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', maximumFractionDigits: 0,
  }).format(Math.round(v))
}

// ─── Reusable components ────────────────────────────────────────────────────

function CurrencyInput({ value, onChange, disabled = false, placeholder = '0' }) {
  return (
    <div className="relative">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--color-text-tertiary)] text-sm pointer-events-none">
        $
      </span>
      <input
        type="number"
        inputMode="decimal"
        min="0"
        value={value === 0 || value == null ? '' : value}
        onChange={e => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
        placeholder={placeholder}
        disabled={disabled}
        className="glass-input w-full pl-7 disabled:opacity-40"
      />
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

function SkipLink({ onClick, children = "Don't know" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors underline decoration-dotted underline-offset-2 mt-1"
    >
      {children}
    </button>
  )
}

// ─── Main component ──────────────────────────────────────────────────────────

export default function MonthlyCheckIn() {
  const navigate = useNavigate()

  // Store
  const checkIns    = useStoreSelector(s => s.moneyFlowCheckIns)  || []
  const onboarding  = useStoreSelector(s => s.moneyFlowOnboarding) || {}
  const { addMoneyFlowCheckIn } = useStoreActions()

  // Derived dates
  const forMonth = useMemo(() => {
    const d = new Date()
    d.setMonth(d.getMonth() - 1)
    return d.toISOString().slice(0, 7)   // "2026-04"
  }, [])

  const lastMonthName = useMemo(() => {
    const d = new Date()
    d.setMonth(d.getMonth() - 1)
    return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  }, [])

  // Last day label for balance prompt, e.g. "April 30"
  const lastDayLabel = useMemo(() => {
    const d = new Date()
    d.setDate(0) // last day of previous month
    return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
  }, [])

  // Already done this month?
  const alreadyDoneThisMonth = checkIns.some(c => c.forMonth === forMonth)

  // Plan target: rough monthly spending capacity from onboarding data
  const planTargetSpend = useMemo(() => {
    const income = onboarding.income || {}
    const annual = annualizeIncome(Number(income.net) || 0, income.frequency || 'biweekly')
    const monthlyNet = annual / 12
    const totalBills = (onboarding.bills || []).reduce((s, b) => s + (Number(b.amount) || 0), 0)
    const totalDebtMins = (onboarding.debts || []).reduce((s, d) => s + (Number(d.minPayment) || 0), 0)
    const monthlyCapacity = monthlyNet - totalBills - totalDebtMins
    return Math.max(0, monthlyCapacity * 0.5)
  }, [onboarding])

  // ── Form state ──────────────────────────────────────────────────────────────
  const [step, setStep]               = useState(1)   // 1 | 2 | 'done'
  const [endingBalance, setEndingBalance]   = useState(0)
  const [balanceUnknown, setBalanceUnknown] = useState(false)
  const [savedThisMonth, setSavedThisMonth] = useState(0)
  const [savedUnknown, setSavedUnknown]     = useState(false)
  const [paidToDebt, setPaidToDebt]         = useState(0)
  const [debtUnknown, setDebtUnknown]       = useState(false)
  const [tooltipOpen, setTooltipOpen]       = useState(false)

  // Computed spend (shown live on step 2)
  const effectiveBalance = balanceUnknown ? 0 : endingBalance
  const effectiveSaved   = savedUnknown   ? 0 : savedThisMonth
  const effectivePaid    = debtUnknown    ? 0 : paidToDebt
  const computedSpent    = Math.max(0, effectiveBalance - effectiveSaved - effectivePaid)
  const spendDelta       = planTargetSpend > 0 ? computedSpent - planTargetSpend : null

  // Can advance from step 1?
  const canAdvanceStep1 = balanceUnknown || endingBalance > 0

  // ── Submit ──────────────────────────────────────────────────────────────────
  const handleSubmit = () => {
    const spentThisMonth = Math.max(0, effectiveBalance - effectiveSaved - effectivePaid)

    addMoneyFlowCheckIn({
      forMonth,
      endingBalance:       effectiveBalance,
      savedThisMonth:      effectiveSaved,
      paidToDebtThisMonth: effectivePaid,
      spentThisMonth,
      isUnverified:        balanceUnknown || savedUnknown || debtUnknown,
      decisions:           [],
    })
    setStep('done')
  }

  // ── On-track message ────────────────────────────────────────────────────────
  const onTrackMessage = useMemo(() => {
    if (effectiveBalance > 0 && effectiveSaved > 0) {
      return `You saved ${fmt(effectiveSaved)} this month. Keep it up.`
    }
    if (effectivePaid > 0) {
      return `You paid ${fmt(effectivePaid)} toward debt this month.`
    }
    return 'Your progress is logged.'
  }, [effectiveBalance, effectiveSaved, effectivePaid])

  // ── Render ───────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col min-h-full">
      {/* Page header */}
      <div className="px-6 pt-6 pb-1 flex-shrink-0">
        <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
          <CalendarCheck size={20} className="text-teal-400" aria-hidden="true" />
          Monthly Check-In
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
            {/* Already-done banner */}
            {alreadyDoneThisMonth && (
              <div
                className="mb-5 rounded-xl px-4 py-3 flex items-center gap-2"
                style={{ background: 'rgba(45,212,191,0.07)', border: '1px solid rgba(45,212,191,0.20)' }}
              >
                <Check size={14} style={{ color: TEAL }} />
                <p className="text-sm text-[color:var(--color-text-secondary)]">
                  You already checked in for {lastMonthName}.
                </p>
              </div>
            )}

            {/* ── Step 1 — Ending balance ── */}
            {step === 1 && (
              <div>
                <AiMessage>
                  What was your ending balance on{' '}
                  <span className="font-medium text-[color:var(--color-text-primary)]">{lastDayLabel}</span>?{' '}
                  <button
                    type="button"
                    onClick={() => setTooltipOpen(v => !v)}
                    className="inline-flex align-middle ml-1 text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors"
                    aria-label="What is ending balance?"
                  >
                    <HelpCircle size={14} />
                  </button>
                </AiMessage>

                {/* Tooltip */}
                {tooltipOpen && (
                  <div
                    className="mb-5 rounded-xl px-4 py-3 flex items-start gap-2 text-sm text-[color:var(--color-text-secondary)]"
                    style={{ background: 'rgba(168,139,250,0.08)', border: '1px solid rgba(168,139,250,0.22)' }}
                  >
                    <Info size={14} style={{ color: '#a78bfa', marginTop: 2, flexShrink: 0 }} />
                    <span>
                      Sum of every checking + savings account as of the last day of last month.
                      Look at your bank app's home screen.
                    </span>
                  </div>
                )}

                {/* Input */}
                <div className="mb-2">
                  {balanceUnknown ? (
                    <div className="glass-input w-full pl-7 opacity-40 flex items-center text-sm text-[color:var(--color-text-tertiary)] relative">
                      <span className="absolute left-3 text-[color:var(--color-text-tertiary)]">$</span>
                      <span className="pl-4">Using last month's estimate</span>
                    </div>
                  ) : (
                    <CurrencyInput
                      value={endingBalance}
                      onChange={setEndingBalance}
                    />
                  )}
                </div>
                <SkipLink
                  onClick={() => {
                    setBalanceUnknown(v => !v)
                    if (!balanceUnknown) setEndingBalance(0)
                  }}
                >
                  {balanceUnknown ? 'Enter a balance instead' : "Don't know"}
                </SkipLink>

                {/* Footer */}
                <div className="flex justify-end mt-8">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    disabled={!canAdvanceStep1}
                    className="btn btn-teal flex items-center gap-2 disabled:opacity-40"
                  >
                    Next <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            )}

            {/* ── Step 2 — What moved ── */}
            {step === 2 && (
              <div>
                <AiMessage>
                  And how did the money move last month?
                </AiMessage>

                <div className="space-y-5">
                  {/* Saved / invested */}
                  <div>
                    <label className="block text-sm font-medium text-[color:var(--color-text-primary)] mb-1.5">
                      Saved / invested
                    </label>
                    <CurrencyInput
                      value={savedThisMonth}
                      onChange={setSavedThisMonth}
                      disabled={savedUnknown}
                    />
                    <SkipLink
                      onClick={() => {
                        setSavedUnknown(v => !v)
                        if (!savedUnknown) setSavedThisMonth(0)
                      }}
                    >
                      {savedUnknown ? 'Enter a value' : "Don't know"}
                    </SkipLink>
                  </div>

                  {/* Paid toward debt */}
                  <div>
                    <label className="block text-sm font-medium text-[color:var(--color-text-primary)] mb-1.5">
                      Paid toward debt
                    </label>
                    <CurrencyInput
                      value={paidToDebt}
                      onChange={setPaidToDebt}
                      disabled={debtUnknown}
                    />
                    <SkipLink
                      onClick={() => {
                        setDebtUnknown(v => !v)
                        if (!debtUnknown) setPaidToDebt(0)
                      }}
                    >
                      {debtUnknown ? 'Enter a value' : "Don't know"}
                    </SkipLink>
                  </div>

                  {/* Computed spend line */}
                  <div
                    className="rounded-xl px-4 py-3 flex items-center justify-between"
                    style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.10)' }}
                  >
                    <span className="text-sm text-[color:var(--color-text-secondary)]">
                      Spent (everything else)
                    </span>
                    <span className="text-sm font-semibold text-[color:var(--color-text-primary)]">
                      {fmt(computedSpent)}
                    </span>
                  </div>
                </div>

                {/* Live AI read-back */}
                {effectiveBalance > 0 && (
                  <div
                    className="mt-5 rounded-xl px-4 py-3 flex items-start gap-2.5 text-sm text-[color:var(--color-text-secondary)]"
                    style={{ background: 'rgba(45,212,191,0.08)', border: '1px solid rgba(45,212,191,0.20)' }}
                  >
                    <Bot size={14} style={{ color: TEAL, marginTop: 2, flexShrink: 0 }} />
                    <span>
                      Last month you spent{' '}
                      <span className="font-medium text-[color:var(--color-text-primary)]">{fmt(computedSpent)}</span>.
                      {spendDelta !== null && (
                        <>
                          {' '}That's{' '}
                          <span
                            style={{ color: spendDelta <= 0 ? TEAL : '#f87171' }}
                            className="font-medium"
                          >
                            {spendDelta <= 0
                              ? `${fmt(Math.abs(spendDelta))} under`
                              : `${fmt(spendDelta)} over`}
                          </span>
                          {' '}your plan target.
                        </>
                      )}
                    </span>
                  </div>
                )}

                {/* Footer */}
                <div className="flex items-center justify-between mt-8">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="btn flex items-center gap-2 text-sm"
                  >
                    <ArrowLeft size={15} /> Back
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmit}
                    className="btn btn-teal flex items-center gap-2"
                  >
                    Submit check-in <Check size={15} />
                  </button>
                </div>
              </div>
            )}

            {/* ── Done ── */}
            {step === 'done' && (
              <div className="text-center">
                <div
                  className="inline-flex rounded-2xl p-3 mb-5"
                  style={{ background: 'rgba(45,212,191,0.12)' }}
                >
                  <Check size={26} style={{ color: TEAL }} />
                </div>
                <h2 className="text-xl font-semibold mb-4">Check-in complete</h2>
                <p className="text-sm text-[color:var(--color-text-secondary)] mb-6">
                  {lastMonthName} check-in recorded. {onTrackMessage}
                </p>
                <div className="space-y-2">
                  <button
                    onClick={() => navigate('/money-flow/plan')}
                    className="btn btn-teal w-full justify-center"
                  >
                    Open my plan
                  </button>
                  <button
                    onClick={() => navigate('/money-flow')}
                    className="btn w-full justify-center"
                  >
                    Back to Money Flow
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

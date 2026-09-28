import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate, useParams, Navigate } from 'react-router-dom'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { ArrowRight, ArrowLeft, CreditCard, ShieldCheck, Target, TrendingUp, Scissors, LayoutDashboard } from 'lucide-react'
import MoneyLayout from '../money/MoneyLayout.jsx'
import { saveLocal } from '../../lib/storage/saveLocal.js'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(n) {
  return '$' + Number(n).toLocaleString('en-US')
}

function fuzzyFilter(list, query) {
  if (!query.trim()) return list
  const q = query.toLowerCase()
  return list.filter(item => item.name.toLowerCase().includes(q))
}

// ─── Inline SVG icons ────────────────────────────────────────────────────────

function IconLock({ size = 10 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  )
}

function IconArrow({ size = 10 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M12 5l7 7-7 7" />
    </svg>
  )
}

function IconCheck({ size = 28, color = '#2dd4bf' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

function IconX({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  )
}

// ─── StepBadge ───────────────────────────────────────────────────────────────

function StepBadge({ number, state }) {
  // state: 'required' | 'optional' | 'done'
  const isRequired = state === 'required'
  const isOptional = state === 'optional'

  return (
    <div
      className="num"
      style={{
        width: 48, height: 48, borderRadius: '50%',
        border: `1.5px solid ${isRequired ? 'rgba(167,139,250,0.40)' : 'rgba(255,255,255,0.10)'}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 18, fontWeight: 600,
        color: isRequired ? '#c4b5d8' : 'rgba(255,255,255,0.78)',
        position: 'relative', marginTop: 4, flexShrink: 0,
      }}
    >
      {number}
      {isRequired && (
        <span
          style={{
            position: 'absolute', bottom: -4, right: -4,
            width: 18, height: 18, borderRadius: '50%',
            background: 'rgba(10,8,20,0.95)',
            border: '1px solid rgba(167,139,250,0.40)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 9,
            color: '#c4b5d8',
          }}
        >
          <IconLock size={9} />
        </span>
      )}
    </div>
  )
}

// ─── Onboarding intro (shown only on step 1) ─────────────────────────────────

function OnboardingIntro({ currentStep }) {
  if (currentStep > 1) return null
  return (
    <div className="onb-header">
      <h1 className="onb-page-title">Let's set up Money Flow</h1>
      <p className="onb-page-sub">Four quick questions unlock your dashboard. Five more steps are optional and you can do them anytime.</p>
    </div>
  )
}

// ─── Progress rail ───────────────────────────────────────────────────────────

function ProgressRail({ currentStep, unlockedDashboard }) {
  const totalSteps = unlockedDashboard ? 9 : 4
  const pct = Math.min(100, (currentStep / totalSteps) * 100)
  const right = unlockedDashboard
    ? `${currentStep} of 9 total`
    : `${currentStep} of 4 required`
  return (
    <div className="onb-progress-rail">
      <span className="rail-meta">Setup</span>
      <div className="rail-track">
        <div className="rail-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="rail-meta">{right}</span>
    </div>
  )
}

// ─── Combo input (reusable) ──────────────────────────────────────────────────

function ComboInput({ value, onChange, placeholder, items, onSelect, addCustomLabel }) {
  const [open, setOpen] = useState(false)
  const [focused, setFocused] = useState(0)
  const filtered = fuzzyFilter(items, value)

  function handleBlur() {
    setTimeout(() => setOpen(false), 150)
  }

  function handleFocus() {
    setOpen(true)
    setFocused(0)
  }

  function handleKeyDown(e) {
    if (!open) return
    const total = filtered.length + 1 // +1 for custom row
    if (e.key === 'ArrowDown') { e.preventDefault(); setFocused(f => (f + 1) % total) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setFocused(f => (f - 1 + total) % total) }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (focused < filtered.length) onSelect(filtered[focused])
      else onSelect(null) // custom
      setOpen(false)
    }
    if (e.key === 'Escape') setOpen(false)
  }

  return (
    <div className="combo-wrap" style={{ marginBottom: 16 }}>
      <input
        className="combo-input"
        value={value}
        onChange={e => { onChange(e.target.value); setOpen(true); setFocused(0) }}
        placeholder={placeholder}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
      />
      {open && (filtered.length > 0 || value.trim()) && (
        <div className="combo-dropdown">
          {filtered.map((item, i) => (
            <button
              key={item.key}
              className={`combo-option${i === focused ? ' focused' : ''}`}
              onMouseDown={() => { onSelect(item); setOpen(false) }}
            >
              {item.name}
              {item.industry && <span className="combo-meta">{item.industry}</span>}
              {item.type && <span className="combo-meta">{item.type}</span>}
            </button>
          ))}
          {value.trim() && (
            <button
              className={`combo-option add-custom${focused === filtered.length ? ' focused' : ''}`}
              onMouseDown={() => { onSelect(null); setOpen(false) }}
            >
              + Add "{value}" as a custom {addCustomLabel || 'entry'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ─── StepActions helper ───────────────────────────────────────────────────────

function StepActions({ onBack, onContinue, onSkip, continueLabel = 'Continue', meta, disabled }) {
  return (
    <>
      <div className="left">
        {onBack && (
          <button className="btn btn-ghost" type="button" onClick={onBack}>
            <ArrowLeft size={14} strokeWidth={2} /> Back
          </button>
        )}
        {onSkip && (
          <button className="btn btn-ghost onb-skip" type="button" onClick={onSkip}>Skip for now</button>
        )}
      </div>
      <div className="right">
        {meta && <span className="step-meta">{meta}</span>}
        <button
          className="btn btn-primary"
          type="button"
          onClick={onContinue}
          disabled={disabled}
        >
          {continueLabel} <ArrowRight size={14} strokeWidth={2} />
        </button>
      </div>
    </>
  )
}

// ─── Shared layout wrapper ───────────────────────────────────────────────────

function StepLayout({ stepNum, state, currentStep, unlockedDashboard, eyebrow, title, sub, actions, children }) {
  const isRequired = state === 'required'
  return (
    <MoneyLayout onboardingMode>
      <div className="onb-page">
        <OnboardingIntro currentStep={currentStep} />
        <ProgressRail currentStep={currentStep} unlockedDashboard={unlockedDashboard} />
        <div className="onb-step">
          <StepBadge number={stepNum} state={state} />
          <div className="onb-card">
            <div className="onb-eyebrow">
              <span>{eyebrow}</span>
              <span className={`badge ${isRequired ? 'req' : 'skip'}`}>
                {isRequired ? 'Required' : 'Skippable'}
              </span>
            </div>
            <div className="onb-title">{title}</div>
            {sub && <div className="onb-sub">{sub}</div>}
            {children}
            <div className="onb-actions">{actions}</div>
          </div>
        </div>
      </div>
    </MoneyLayout>
  )
}

// ─── Step 1: Welcome ─────────────────────────────────────────────────────────

function Step1Welcome({ onboarding, setMoneyFlowOnboarding, navigate }) {
  const [name, setName] = useState(onboarding.firstName || '')
  const canContinue = name.trim().length > 0

  function handleContinue() {
    const trimmed = name.trim()
    setMoneyFlowOnboarding({ firstName: trimmed, v2Step: 2 })
    // Sync to TopBar UserBlock
    // Their name, typed during onboarding — small, but it is something they
    // entered rather than something the app decided.
    saveLocal('fm_user_name', trimmed, { matters: true, what: 'Your name' })
    navigate('/money-flow/onboarding/snapshot')
  }

  return (
    <StepLayout
      stepNum={1} state="required" currentStep={1}
      unlockedDashboard={onboarding.unlockedDashboard}
      eyebrow="Step 1 of 9"
      title="Hey. What should we call you?"
      sub="Just a first name. We use it to make the dashboard feel a little less robotic."
      actions={
        <StepActions
          onContinue={handleContinue}
          meta="Takes 5 seconds"
          disabled={!canContinue}
        />
      }
    >
      <input
        type="text"
        value={name}
        onChange={e => setName(e.target.value)}
        placeholder="First name"
        onKeyDown={e => e.key === 'Enter' && canContinue && handleContinue()}
        style={inputStyle()}
      />
    </StepLayout>
  )
}

// ─── Step 2: Snapshot ────────────────────────────────────────────────────────

function Step2Snapshot({ onboarding, setMoneyFlowOnboarding, navigate }) {
  const [takeHome, setTakeHome] = useState(onboarding.monthlyTakeHome ?? 5800)
  const [fixed, setFixed] = useState(onboarding.monthlyFixedBills ?? 0)
  const [variable, setVariable] = useState(onboarding.monthlyVariableSpend ?? 0)
  const net = takeHome - fixed - variable

  function handleContinue() {
    setMoneyFlowOnboarding({
      monthlyTakeHome: takeHome,
      monthlyFixedBills: fixed,
      monthlyVariableSpend: variable,
      v2Step: 3,
    })
    navigate('/money-flow/onboarding/goal')
  }

  return (
    <StepLayout
      stepNum={2} state="required" currentStep={2}
      unlockedDashboard={onboarding.unlockedDashboard}
      eyebrow="Step 2 of 9"
      title="A quick money snapshot"
      sub="Slide three numbers. They never leave your device, and you can refine them later."
      actions={
        <StepActions
          onBack={() => navigate('/money-flow/onboarding/welcome')}
          onContinue={handleContinue}
          meta="Slide. Don't type."
        />
      }
    >
      <SliderRow label="Monthly take-home" value={takeHome} min={0} max={20000} step={100}
        onChange={setTakeHome} />
      <SliderRow label="Fixed bills" value={fixed} min={0} max={8000} step={50}
        onChange={setFixed} />
      <SliderRow label="Variable spend" value={variable} min={0} max={5000} step={50}
        onChange={setVariable} />

      <div className="snap-summary">
        <div className="row">
          <span className="label">Money in</span>
          <span className="value money">{fmt(takeHome)}</span>
        </div>
        <div className="row">
          <span className="label">Fixed bills</span>
          <span className="value neg money">{net < 0 || fixed > 0 ? `-${fmt(fixed)}` : fmt(fixed)}</span>
        </div>
        <div className="row">
          <span className="label">Variable spend</span>
          <span className="value neg money">{variable > 0 ? `-${fmt(variable)}` : fmt(variable)}</span>
        </div>
        <div className="divider" />
        <div className="row">
          <span className="label" style={{ fontWeight: 600 }}>Net</span>
          <span className="value net money">{fmt(net)}</span>
        </div>
      </div>
      {net < 0 && (
        <div className="snap-tight-note">
          Looks tight. We'll surface ways to find slack on the dashboard.
        </div>
      )}
    </StepLayout>
  )
}

function SliderRow({ label, value, min, max, step, onChange }) {
  return (
    <div className="onb-slider-row">
      <div className="slider-label">
        <span className="slider-name">{label}</span>
        <span className="slider-value money">{fmt(value)} /mo</span>
      </div>
      <input
        type="range"
        min={min} max={max} step={step}
        value={value}
        onChange={e => onChange(Number(e.target.value))}
      />
    </div>
  )
}

// ─── Step 3: Goal ────────────────────────────────────────────────────────────

const GOAL_CHIPS = [
  { id: 'debt',       Icon: CreditCard,      label: 'Pay off debt',            sub: 'Credit cards, loans, student debt' },
  { id: 'emergency',  Icon: ShieldCheck,     label: 'Build emergency fund',    sub: '3 to 6 months of expenses' },
  { id: 'purchase',   Icon: Target,          label: 'Save for a big purchase', sub: 'House, car, vacation' },
  { id: 'invest',     Icon: TrendingUp,      label: 'Invest for the future',   sub: 'Retirement, brokerage' },
  { id: 'cut',        Icon: Scissors,        label: 'Cut monthly spending',    sub: 'Lower bills, reduce waste' },
  { id: 'organized',  Icon: LayoutDashboard, label: 'Just get organized',      sub: 'See everything in one place' },
]

function Step3Goal({ onboarding, setMoneyFlowOnboarding, navigate }) {
  const savedGoal = onboarding.primaryGoal
  const initialId = savedGoal
    ? (typeof savedGoal === 'object' ? 'custom' : savedGoal)
    : null
  const [selected, setSelected] = useState(initialId)
  const [customLabel, setCustomLabel] = useState(
    savedGoal && typeof savedGoal === 'object' ? savedGoal.label : ''
  )

  const canContinue = selected !== null &&
    (selected !== 'custom' || customLabel.trim().length > 0)

  function handleContinue() {
    const goal = selected === 'custom'
      ? { kind: 'custom', label: customLabel.trim() }
      : selected
    setMoneyFlowOnboarding({ primaryGoal: goal, v2Step: 4 })
    navigate('/money-flow/onboarding/income')
  }

  return (
    <StepLayout
      stepNum={3} state="required" currentStep={3}
      unlockedDashboard={onboarding.unlockedDashboard}
      eyebrow="Step 3 of 9"
      title="What's the one thing you want Money Flow to help with?"
      sub="Pick a primary goal. We use it to prioritize what shows up on your dashboard."
      actions={
        <StepActions
          onBack={() => navigate('/money-flow/onboarding/snapshot')}
          onContinue={handleContinue}
          disabled={!canContinue}
        />
      }
    >
      <div className="goal-grid">
        {GOAL_CHIPS.map(({ id, Icon, label, sub }) => {
          const active = selected === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSelected(id)}
              className={`goal-chip${active ? ' selected' : ''}`}
            >
              <span className="gc-icon"><Icon size={16} strokeWidth={1.75} /></span>
              <span>
                <span className="gc-label">{label}</span>
                <span className="gc-sub">{sub}</span>
              </span>
            </button>
          )
        })}
        {/* Custom option spanning full width */}
        <button
          type="button"
          onClick={() => setSelected('custom')}
          className={`goal-chip${selected === 'custom' ? ' selected' : ''}`}
          style={{ gridColumn: '1 / -1' }}
        >
          <span className="gc-icon"><Target size={16} strokeWidth={1.75} /></span>
          <span>
            <span className="gc-label">Something else</span>
            <span className="gc-sub">Tell us in your own words</span>
          </span>
        </button>
      </div>
      {selected === 'custom' && (
        <input
          type="text"
          value={customLabel}
          onChange={e => setCustomLabel(e.target.value)}
          placeholder="Describe your goal"
          style={{ ...inputStyle(), marginTop: 4 }}
        />
      )}
    </StepLayout>
  )
}

// ─── Step 4: Income (unlocks dashboard) ──────────────────────────────────────

function Step4Income({ onboarding, setMoneyFlowOnboarding, setMoneyFlowAdvisorPlan, navigate }) {
  const src = onboarding.incomeSource ?? {}
  const [employer, setEmployer] = useState(src.employer || '')
  const [employerKey, setEmployerKey] = useState(src.employerKey || null)
  const [cadence, setCadence] = useState(src.cadence || 'biweekly')
  const [takeHome, setTakeHome] = useState(src.takeHomePerPaycheck ?? 2700)
  const [employers, setEmployers] = useState([])

  useEffect(() => {
    fetch('/data/employers-us.json')
      .then(r => r.json())
      .then(setEmployers)
      .catch(() => {})
  }, [])

  const canContinue = employer.trim().length > 0

  function handleSelectEmployer(item) {
    if (item) {
      setEmployer(item.name)
      setEmployerKey(item.key)
    } else {
      setEmployerKey(null)
    }
  }

  function handleContinue() {
    setMoneyFlowOnboarding({
      unlockedDashboard: true,
      v2Step: 5,
      incomeSource: {
        employer: employer.trim(),
        employerKey,
        cadence,
        takeHomePerPaycheck: takeHome,
      },
    })
    // A14.9: Seed a starter Master Plan on first unlock so dashboard is not empty.
    setMoneyFlowAdvisorPlan({
      id: `plan-${Date.now()}`,
      generatedAt: new Date().toISOString(),
      progress: { totalItems: 3, doneItems: 0, onTrackPercent: 100 },
      items: [
        { id: 'starter-1', title: `Save $${Math.round(takeHome * 0.10)}/mo toward emergency fund`, status: 'open', kind: 'savings', dollars: Math.round(takeHome * 0.10) },
        { id: 'starter-2', title: 'Log every spend this week',                                     status: 'open', kind: 'habit',   dollars: 0 },
        { id: 'starter-3', title: `Keep total bills under $${Math.round(takeHome * 0.50)}`,        status: 'open', kind: 'budget',  dollars: Math.round(takeHome * 0.50) },
      ],
    })
    navigate('/money-flow')
  }

  return (
    <StepLayout
      stepNum={4} state="required" currentStep={4}
      unlockedDashboard={onboarding.unlockedDashboard}
      eyebrow="Step 4 of 9"
      title="Income"
      sub="One paycheck source unlocks your dashboard. You can add more later in settings."
      actions={
        <StepActions
          onBack={() => navigate('/money-flow/onboarding/goal')}
          onContinue={handleContinue}
          meta="Saves automatically"
          disabled={!canContinue}
        />
      }
    >
      <div style={{ marginBottom: 6 }}>
        <label style={labelStyle()}>Employer or income source</label>
        <ComboInput
          value={employer}
          onChange={v => { setEmployer(v); setEmployerKey(null) }}
          placeholder="Search or type employer name"
          items={employers}
          onSelect={handleSelectEmployer}
          addCustomLabel="employer"
        />
      </div>

      <div style={{ marginBottom: 16 }}>
        <label style={labelStyle()}>Pay cadence</label>
        <select value={cadence} onChange={e => setCadence(e.target.value)} style={selectStyle()}>
          <option value="biweekly">Biweekly (every 2 weeks)</option>
          <option value="semimonthly">Semimonthly (twice a month)</option>
          <option value="monthly">Monthly</option>
          <option value="weekly">Weekly</option>
          <option value="irregular">Irregular / freelance</option>
        </select>
      </div>

      <div>
        <div className="slider-label">
          <span className="slider-name">Take-home per paycheck</span>
          <span className="slider-value money">{fmt(takeHome)}</span>
        </div>
        <input
          type="range"
          min={500} max={10000} step={50}
          value={takeHome}
          onChange={e => setTakeHome(Number(e.target.value))}
          style={{ width: '100%', accentColor: '#5eead4' }}
        />
      </div>
    </StepLayout>
  )
}

// ─── Step 5: Bills (optional) ────────────────────────────────────────────────

function Step5Bills({ onboarding, setMoneyFlowOnboarding, navigate }) {
  const [bills, setBills] = useState(onboarding.recurringBills || [])
  const [merchants, setMerchants] = useState([])
  const [merchant, setMerchant] = useState('')
  const [amount, setAmount] = useState('')
  const [billCadence, setBillCadence] = useState('monthly')

  useEffect(() => {
    fetch('/data/merchants-common.json')
      .then(r => r.json())
      .then(setMerchants)
      .catch(() => {})
  }, [])

  function handleAdd() {
    if (!merchant.trim() || amount === '') return
    setBills(prev => [...prev, {
      id: `bill_${Date.now()}`,
      merchant: merchant.trim(),
      amount: Number(amount),
      cadence: billCadence,
    }])
    setMerchant('')
    setAmount('')
    setBillCadence('monthly')
  }

  function handleRemove(id) {
    setBills(prev => prev.filter(b => b.id !== id))
  }

  function handleSkip() {
    navigate('/money-flow/onboarding/debts')
  }

  function handleSave() {
    setMoneyFlowOnboarding({ recurringBills: bills, v2Step: Math.max(onboarding.v2Step || 1, 6) })
    navigate('/money-flow/onboarding/debts')
  }

  return (
    <StepLayout
      stepNum={5} state="optional" currentStep={5}
      unlockedDashboard={onboarding.unlockedDashboard}
      eyebrow="Step 5 of 9"
      title="Recurring bills (optional)"
      sub="Rent, utilities, subscriptions. Add what you remember. Skip and import a statement later if it's easier."
      actions={
        <StepActions
          onBack={() => navigate('/money-flow/onboarding/income')}
          onContinue={handleSave}
          onSkip={() => navigate('/money-flow/onboarding/debts')}
          meta="Skip if you want"
        />
      }
    >
      {bills.length > 0 && (
        <div className="add-stack">
          {bills.map(b => (
            <div key={b.id} className="add-bill">
              <span className="bill-name">{b.merchant}</span>
              <span className="bill-meta">{b.cadence}</span>
              <span className="bill-amount money">-{fmt(b.amount)}</span>
              <button aria-label="Remove" className="bill-remove" onClick={() => handleRemove(b.id)}>
                <IconX size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      {bills.length === 0 && (
        <div className="add-bill-hint">
          Don't remember any off the top of your head? Skip and we'll spot them from your imports.
        </div>
      )}

      <div className="add-bill-input">
        <div style={{ flex: 2, minWidth: 140 }}>
          <ComboInput
            value={merchant}
            onChange={setMerchant}
            placeholder="Merchant name"
            items={merchants}
            onSelect={item => item && setMerchant(item.name)}
            addCustomLabel="merchant"
          />
        </div>
        <input
          type="number"
          value={amount}
          onChange={e => setAmount(e.target.value)}
          placeholder="Amount"
          min={0}
          style={{ ...inputStyle(), width: 90, marginBottom: 0 }}
        />
        <select value={billCadence} onChange={e => setBillCadence(e.target.value)}
          style={{ ...selectStyle(), marginBottom: 0 }}>
          <option value="weekly">Weekly</option>
          <option value="biweekly">Biweekly</option>
          <option value="monthly">Monthly</option>
          <option value="quarterly">Quarterly</option>
          <option value="yearly">Yearly</option>
        </select>
        <button
          onClick={handleAdd}
          disabled={!merchant.trim() || amount === ''}
          style={{
            padding: '9px 16px',
            background: merchant.trim() && amount !== '' ? 'rgba(94,234,212,0.12)' : 'rgba(255,255,255,0.04)',
            border: `1px solid ${merchant.trim() && amount !== '' ? 'rgba(94,234,212,0.35)' : 'rgba(255,255,255,0.10)'}`,
            borderRadius: 8,
            color: merchant.trim() && amount !== '' ? '#5eead4' : 'rgba(255,255,255,0.36)',
            cursor: merchant.trim() && amount !== '' ? 'pointer' : 'not-allowed',
            fontSize: 13, fontFamily: 'inherit', whiteSpace: 'nowrap',
          }}
        >
          + Add
        </button>
      </div>
    </StepLayout>
  )
}

// ─── Step 6: Debts (optional) ────────────────────────────────────────────────

function Step6Debts({ onboarding, setMoneyFlowOnboarding, navigate }) {
  const [debts, setDebts] = useState(onboarding.v2Debts || [])
  const [lenders, setLenders] = useState([])
  const [debtType, setDebtType] = useState('credit_card')
  const [lender, setLender] = useState('')
  const [lenderKey, setLenderKey] = useState(null)
  const [balance, setBalance] = useState(0)
  const [apr, setApr] = useState(18)

  useEffect(() => {
    fetch('/data/lenders-us.json')
      .then(r => r.json())
      .then(setLenders)
      .catch(() => {})
  }, [])

  function handleAddDebt() {
    if (!lender.trim()) return
    setDebts(prev => [...prev, {
      id: `debt_${Date.now()}`,
      type: debtType,
      lender: lender.trim(),
      lenderKey,
      balance,
      apr,
    }])
    setLender('')
    setLenderKey(null)
    setBalance(0)
    setApr(18)
  }

  function handleNoDebts() {
    navigate('/money-flow/onboarding/retirement')
  }

  function handleSave() {
    const allDebts = lender.trim()
      ? [...debts, { id: `debt_${Date.now()}`, type: debtType, lender: lender.trim(), lenderKey, balance, apr }]
      : debts
    setMoneyFlowOnboarding({ v2Debts: allDebts, v2Step: Math.max(onboarding.v2Step || 1, 7) })
    navigate('/money-flow/onboarding/retirement')
  }

  return (
    <StepLayout
      stepNum={6} state="optional" currentStep={6}
      unlockedDashboard={onboarding.unlockedDashboard}
      eyebrow="Step 6 of 9"
      title="Debts (optional)"
      sub="Credit cards, loans, student debt. The Master Plan uses these to pace payoff."
      actions={
        <StepActions
          onBack={() => navigate('/money-flow/onboarding/bills')}
          onContinue={handleSave}
          onSkip={() => navigate('/money-flow/onboarding/retirement')}
          meta="Skip if you want"
        />
      }
    >
      {debts.length > 0 && (
        <div className="add-stack" style={{ marginBottom: 20 }}>
          {debts.map(d => (
            <div key={d.id} className="add-bill">
              <span className="bill-name">{d.lender}</span>
              <span className="bill-meta">{d.type} / {d.apr}% APR</span>
              <span className="bill-amount money">{fmt(d.balance)}</span>
              <button aria-label="Remove this debt" className="bill-remove" onClick={() => setDebts(prev => prev.filter(x => x.id !== d.id))}>
                <IconX size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{ marginBottom: 12 }}>
        <label style={labelStyle()}>Debt type</label>
        <select value={debtType} onChange={e => setDebtType(e.target.value)} style={selectStyle()}>
          <option value="credit_card">Credit card</option>
          <option value="auto">Auto loan</option>
          <option value="student">Student loan</option>
          <option value="mortgage">Mortgage</option>
          <option value="personal">Personal loan</option>
          <option value="medical">Medical debt</option>
          <option value="other">Other</option>
        </select>
      </div>

      <div style={{ marginBottom: 12 }}>
        <label style={labelStyle()}>Lender</label>
        <ComboInput
          value={lender}
          onChange={v => { setLender(v); setLenderKey(null) }}
          placeholder="Search or type lender name"
          items={lenders.filter(l => l.type === debtType || true)}
          onSelect={item => {
            if (item) {
              setLender(item.name)
              setLenderKey(item.key)
              if (item.defaultApr !== undefined) setApr(item.defaultApr)
            } else {
              setLenderKey(null)
            }
          }}
          addCustomLabel="lender"
        />
      </div>

      <div className="onb-slider-row">
        <div className="slider-label">
          <span className="slider-name">Balance</span>
          <span className="slider-value money">{fmt(balance)}</span>
        </div>
        <input type="range" min={0} max={100000} step={500} value={balance}
          onChange={e => setBalance(Number(e.target.value))}
          style={{ width: '100%', accentColor: '#5eead4' }} />
      </div>

      <div className="onb-slider-row">
        <div className="slider-label">
          <span className="slider-name">APR</span>
          <span className="slider-value">{apr}%</span>
        </div>
        <input type="range" min={0} max={35} step={0.5} value={apr}
          onChange={e => setApr(Number(e.target.value))}
          style={{ width: '100%', accentColor: '#5eead4' }} />
      </div>

      {lender.trim() && (
        <button
          onClick={handleAddDebt}
          style={{
            padding: '9px 16px', marginTop: 4,
            background: 'rgba(94,234,212,0.12)',
            border: '1px solid rgba(94,234,212,0.35)',
            borderRadius: 8, color: '#5eead4',
            cursor: 'pointer', fontSize: 13, fontFamily: 'inherit',
          }}
        >
          + Add this debt to list
        </button>
      )}
    </StepLayout>
  )
}

// ─── Step 7: Retirement (optional) ───────────────────────────────────────────

function Step7Retirement({ onboarding, setMoneyFlowOnboarding, navigate }) {
  const saved = onboarding.v2Retirement ?? {}
  const [accountType, setAccountType] = useState(saved.accountType || '401k')
  const [contribRate, setContribRate] = useState(saved.contributionRatePercent ?? 6)
  const [matchRate, setMatchRate] = useState(saved.employerMatchPercent ?? 3)

  function handleSkip() {
    navigate('/money-flow/onboarding/notifications')
  }

  function handleSave() {
    setMoneyFlowOnboarding({
      v2Retirement: { accountType, contributionRatePercent: contribRate, employerMatchPercent: matchRate },
      v2Step: Math.max(onboarding.v2Step || 1, 8),
    })
    navigate('/money-flow/onboarding/notifications')
  }

  return (
    <StepLayout
      stepNum={7} state="optional" currentStep={7}
      unlockedDashboard={onboarding.unlockedDashboard}
      eyebrow="Step 7 of 9"
      title="Retirement (optional)"
      sub="401k or IRA. Pull from a recent statement, or skip and we'll prompt later."
      actions={
        <StepActions
          onBack={() => navigate('/money-flow/onboarding/debts')}
          onContinue={handleSave}
          onSkip={() => navigate('/money-flow/onboarding/notifications')}
          meta="Skip if you want"
        />
      }
    >
      <div style={{ marginBottom: 16 }}>
        <label style={labelStyle()}>Account type</label>
        <select value={accountType} onChange={e => setAccountType(e.target.value)} style={selectStyle()}>
          <option value="401k">401(k)</option>
          <option value="roth_ira">Roth IRA</option>
          <option value="traditional_ira">Traditional IRA</option>
          <option value="403b">403(b)</option>
          <option value="sep_solo">SEP / Solo 401(k)</option>
          <option value="none">None / not sure yet</option>
        </select>
      </div>

      {accountType === 'none' ? (
        <div style={{
          padding: '14px 16px',
          background: 'rgba(94,234,212,0.06)',
          border: '1px solid rgba(94,234,212,0.20)',
          borderRadius: 10,
          fontSize: 13.5,
          color: 'rgba(255,255,255,0.62)',
          lineHeight: 1.6,
        }}>
          Hop over to the 401k Advisor when you want help setting one up.
        </div>
      ) : (
        <>
          <div className="onb-slider-row">
            <div className="slider-label">
              <span className="slider-name">Your contribution rate</span>
              <span className="slider-value">{contribRate}%</span>
            </div>
            <input type="range" min={0} max={20} step={1} value={contribRate}
              onChange={e => setContribRate(Number(e.target.value))}
              style={{ width: '100%', accentColor: '#5eead4' }} />
          </div>

          <div className="onb-slider-row">
            <div className="slider-label">
              <span className="slider-name">Employer match</span>
              <span className="slider-value">{matchRate}%</span>
            </div>
            <input type="range" min={0} max={10} step={1} value={matchRate}
              onChange={e => setMatchRate(Number(e.target.value))}
              style={{ width: '100%', accentColor: '#5eead4' }} />
          </div>
        </>
      )}
    </StepLayout>
  )
}

// ─── Step 8: Notifications (optional) ────────────────────────────────────────

function Step8Notifications({ onboarding, setMoneyFlowOnboarding, navigate }) {
  const saved = onboarding.notifications ?? {}
  const [spendAlerts, setSpendAlerts] = useState(saved.spendAlerts ?? true)
  const [billReminders, setBillReminders] = useState(saved.billReminders ?? true)
  const [weeklyRecap, setWeeklyRecap] = useState(saved.weeklyRecap ?? false)
  const [goalMilestones, setGoalMilestones] = useState(saved.goalMilestones ?? true)
  const [quietHours, setQuietHours] = useState(saved.quietHours || '10p_7a')

  const defaults = { spendAlerts: true, billReminders: true, weeklyRecap: false, goalMilestones: true, quietHours: '10p_7a' }

  function saveAndGo(prefs) {
    setMoneyFlowOnboarding({
      notifications: prefs,
      v2Step: Math.max(onboarding.v2Step || 1, 9),
    })
    navigate('/money-flow/onboarding/finish')
  }

  return (
    <StepLayout
      stepNum={8} state="optional" currentStep={8}
      unlockedDashboard={onboarding.unlockedDashboard}
      eyebrow="Step 8 of 9"
      title="Notifications (optional)"
      sub="Choose where you want nudges and how often. Quiet hours are respected."
      actions={
        <StepActions
          onBack={() => navigate('/money-flow/onboarding/retirement')}
          onContinue={() => saveAndGo({ spendAlerts, billReminders, weeklyRecap, goalMilestones, quietHours })}
          meta="Change anytime"
        />
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 20 }}>
        <ToggleRow label="Spend alerts" sub="Get notified when you approach a budget limit"
          value={spendAlerts} onChange={setSpendAlerts} />
        <ToggleRow label="Bill reminders" sub="Reminder a few days before a bill is due"
          value={billReminders} onChange={setBillReminders} />
        <ToggleRow label="Weekly recap" sub="Summary of your spending each Sunday"
          value={weeklyRecap} onChange={setWeeklyRecap} />
        <ToggleRow label="Goal milestones" sub="Celebrate when you hit a savings target"
          value={goalMilestones} onChange={setGoalMilestones} />
      </div>

      <div>
        <label style={labelStyle()}>Quiet hours</label>
        <select value={quietHours} onChange={e => setQuietHours(e.target.value)} style={selectStyle()}>
          <option value="10p_7a">10pm to 7am</option>
          <option value="9p_8a">9pm to 8am</option>
          <option value="11p_6a">11pm to 6am</option>
          <option value="never_quiet">No quiet hours</option>
          <option value="always_quiet">Always quiet</option>
        </select>
      </div>
    </StepLayout>
  )
}

function ToggleRow({ label, sub, value, onChange }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '12px 14px',
      background: 'rgba(255,255,255,0.03)',
      border: '1px solid rgba(255,255,255,0.10)',
      borderRadius: 10,
    }}>
      <div>
        <div style={{ fontSize: 13.5, fontWeight: 500, color: 'rgba(255,255,255,0.78)', marginBottom: 2 }}>
          {label}
        </div>
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.38)' }}>{sub}</div>
      </div>
      <button aria-label={label}
        onClick={() => onChange(!value)}
        style={{
          width: 44, height: 24, borderRadius: 12, border: 'none',
          background: value ? 'rgba(94,234,212,0.35)' : 'rgba(255,255,255,0.10)',
          cursor: 'pointer', position: 'relative', flexShrink: 0, transition: 'background 0.2s',
        }}
      >
        <span style={{
          position: 'absolute', top: 3,
          left: value ? 23 : 3,
          width: 18, height: 18, borderRadius: '50%',
          background: value ? '#5eead4' : 'rgba(255,255,255,0.40)',
          transition: 'left 0.2s',
        }} />
      </button>
    </div>
  )
}

// ─── Master Plan generator ───────────────────────────────────────────────────
// Deterministic rules-based plan — no API needed, runs instantly on completion.

function generateAdvisorPlan(onboarding) {
  const income        = onboarding.monthlyTakeHome ?? 0
  const fixedBills    = onboarding.monthlyFixedBills ?? 0
  const variableSpend = onboarding.monthlyVariableSpend ?? 0
  const debts         = onboarding.v2Debts ?? []
  const primaryGoal   = onboarding.primaryGoal
  const retirement    = onboarding.v2Retirement ?? {}

  const totalDebt  = debts.reduce((s, d) => s + (Number(d.balance) || 0), 0)
  const totalSpend = fixedBills + variableSpend
  const surplus    = Math.max(0, income - totalSpend)
  const needsPct   = income > 0 ? fixedBills / income : 0
  const savingsPct = income > 0 ? surplus / income : 0

  const items = []
  let idx = 0
  function addItem(label, dollars, priority = 2, category = 'general') {
    items.push({ id: `plan-${++idx}`, label, dollars: Math.round(Math.max(0, dollars)),
      status: 'pending', missedAt: null, priority, category })
  }

  // 1. Emergency fund (3-month buffer) — always first
  addItem('Build a 3-month emergency fund', income * 3, 1, 'savings')

  // 2. Debt payoff — highest balance first
  if (debts.length > 0) {
    const top = [...debts].sort((a, b) => (Number(b.balance) || 0) - (Number(a.balance) || 0))[0]
    const label = top.lender
      ? `Pay off ${top.lender} (${top.type?.replace('_', ' ') ?? 'debt'})`
      : `Pay off ${top.type?.replace('_', ' ') ?? 'high-interest debt'}`
    addItem(label, Number(top.balance) || 0, 1, 'debt')
    if (debts.length > 1) {
      addItem('Clear remaining debt balances using avalanche method',
        totalDebt - (Number(top.balance) || 0), 1, 'debt')
    }
  }

  // 3. 401k / retirement optimisation
  const contrib = Number(retirement.contributionRatePercent ?? 0)
  const match   = Number(retirement.employerMatchPercent ?? 3)
  if (retirement.accountType) {
    if (contrib < match) {
      const annualMissed = income * (match - contrib) / 100 * 12
      addItem(
        `Increase ${retirement.accountType} contributions to capture full ${match}% employer match`,
        annualMissed, 1, 'retirement')
    } else if (contrib < 15) {
      addItem(`Increase ${retirement.accountType} contributions toward 15% of income`,
        income * 0.15 * 12, 2, 'retirement')
    }
  } else {
    // No retirement account set up
    addItem('Open and start contributing to a retirement account (401k or IRA)',
      income * 0.10 * 12, 2, 'retirement')
  }

  // 4. Savings rate < 20%
  if (savingsPct < 0.20 && income > 0) {
    addItem('Increase savings rate to 20% of monthly take-home pay',
      income * 0.20 * 12, 2, 'savings')
  }

  // 5. Needs over 50% — flag fixed cost reduction
  if (needsPct > 0.50) {
    addItem('Reduce fixed bills below 50% of income — review subscriptions and housing',
      (fixedBills - income * 0.50) * 12, 2, 'budget')
  }

  // 6. Goal-specific item
  if (primaryGoal === 'save_house') {
    addItem('Save for a 20% house down payment', income * 12 * 0.20, 2, 'goals')
  } else if (primaryGoal === 'retire') {
    addItem('Maximise annual IRA / 401k contributions ($23,000 limit)',
      23000, 1, 'retirement')
  } else if (primaryGoal === 'pay_off_debt' && totalDebt === 0) {
    addItem('Stay debt-free — redirect freed payments to savings', income * 0.10 * 12, 3, 'savings')
  } else if (primaryGoal === 'paycheck_to_paycheck') {
    addItem('Create a $1,000 starter buffer to break the paycheck cycle', 1000, 1, 'savings')
  }

  // 7. Invest surplus if debt-free
  if (surplus > 300 && totalDebt === 0) {
    addItem('Invest surplus in a low-cost index fund (S&P 500)',
      surplus * 12, 3, 'invest')
  }

  // Sort by priority, cap at 8
  const sorted = items.sort((a, b) => a.priority - b.priority).slice(0, 8)
  return {
    id:          `plan-${Date.now()}`,
    generatedAt: new Date().toISOString(),
    items:       sorted,
    progress:    { totalItems: sorted.length, doneItems: 0, onTrackPercent: 0 },
  }
}

// ─── Step 9: Finish ───────────────────────────────────────────────────────────

function Step9Finish({ onboarding, setMoneyFlowOnboarding, setMoneyFlowAdvisorPlan, navigate }) {
  const name = onboarding.firstName || 'there'
  // Generate plan once on mount — synchronous, no network required
  const [plan] = useState(() => generateAdvisorPlan(onboarding))

  function handleOpen() {
    setMoneyFlowAdvisorPlan(plan)
    setMoneyFlowOnboarding({ completedAt: new Date().toISOString() })
    navigate('/money-flow')
  }

  // Category labels for the summary pills
  const CATEGORY_LABEL = {
    savings:    'Savings',
    debt:       'Debt',
    retirement: 'Retirement',
    budget:     'Budget',
    invest:     'Invest',
    goals:      'Goals',
    general:    'General',
  }

  // Tally categories
  const categoryCounts = plan.items.reduce((acc, item) => {
    const cat = item.category ?? 'general'
    acc[cat] = (acc[cat] ?? 0) + 1
    return acc
  }, {})

  return (
    <MoneyLayout onboardingMode>
    <div className="onb-page">
      <ProgressRail currentStep={9} unlockedDashboard={true} />
      <div className="onb-step">
        <StepBadge number={9} state="done" />
        <div className="onb-card">
          <div className="onb-eyebrow">
            <span>Step 9 of 9</span>
          </div>

          <div className="onb-finish-hero">
            <div className="check-circle">
              <IconCheck size={28} color="#2dd4bf" />
            </div>
            <h2>You're set up.</h2>
            <p>
              Your dashboard is ready. Anything you skipped lives in settings.
            </p>
          </div>

          {/* Master Plan preview */}
          <div
            style={{
              background: 'rgba(45,212,191,0.06)', borderRadius: 10,
              border: '1px solid rgba(45,212,191,0.20)', padding: '14px 16px', marginBottom: 16,
            }}
          >
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              marginBottom: 10,
            }}>
              <span style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase',
                letterSpacing: '0.08em', color: '#2dd4bf' }}>
                ✦ Master Plan ready
              </span>
              <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)' }}>
                {plan.items.length} action items
              </span>
            </div>
            {/* Top 3 items preview */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
              {plan.items.slice(0, 3).map((item, i) => (
                <div key={item.id} style={{
                  display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5,
                  color: 'rgba(255,255,255,0.72)',
                }}>
                  <span style={{ color: i === 0 ? '#f87171' : '#a78bfa', fontSize: 10, flexShrink: 0 }}>
                    {i === 0 ? '⚠' : '⌁'}
                  </span>
                  {item.label}
                  {item.dollars > 0 && (
                    <span style={{ marginLeft: 'auto', color: '#2dd4bf', fontWeight: 600,
                      fontSize: 11, flexShrink: 0 }}>
                      ${item.dollars.toLocaleString()}
                    </span>
                  )}
                </div>
              ))}
              {plan.items.length > 3 && (
                <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', paddingLeft: 18 }}>
                  +{plan.items.length - 3} more items on the dashboard
                </div>
              )}
            </div>
            {/* Category chips */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {Object.entries(categoryCounts).map(([cat, count]) => (
                <span key={cat} style={{
                  fontSize: 10, fontWeight: 600, padding: '2px 8px',
                  borderRadius: 20, textTransform: 'uppercase', letterSpacing: '0.06em',
                  background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.50)',
                  border: '1px solid rgba(255,255,255,0.08)',
                }}>
                  {CATEGORY_LABEL[cat] ?? cat} · {count}
                </span>
              ))}
            </div>
          </div>

          <div className="onb-next-card">
            <div className="next-title">What happens next</div>
            <ul>
              <li>Your Master Plan is ready — each item has a recommended action.</li>
              <li>Import a bank statement to let FlowMap spot your real spending patterns.</li>
              <li>Complete monthly check-ins to keep your plan up to date.</li>
            </ul>
          </div>

          <div className="onb-actions">
            <StepActions
              onBack={() => navigate('/money-flow/onboarding/notifications')}
              onContinue={handleOpen}
              continueLabel="Open dashboard"
            />
          </div>
        </div>
      </div>
    </div>
    </MoneyLayout>
  )
}

// ─── Shared style helpers ─────────────────────────────────────────────────────

function inputStyle() {
  return {
    width: '100%', padding: '10px 14px', boxSizing: 'border-box',
    background: 'rgba(0,0,0,0.18)',
    border: '1px solid rgba(255,255,255,0.10)',
    borderRadius: 8,
    color: 'rgba(255,255,255,0.78)',
    fontFamily: 'inherit', fontSize: 13.5, outline: 'none',
    marginBottom: 16,
  }
}

function selectStyle() {
  return {
    width: '100%', padding: '10px 12px', boxSizing: 'border-box',
    background: 'rgba(0,0,0,0.18)',
    border: '1px solid rgba(255,255,255,0.10)',
    borderRadius: 8,
    color: 'rgba(255,255,255,0.78)',
    fontFamily: 'inherit', fontSize: 13, outline: 'none',
    marginBottom: 0,
    appearance: 'none',
  }
}

function labelStyle() {
  return {
    display: 'block', marginBottom: 6,
    fontSize: 12.5, fontWeight: 500,
    color: 'rgba(255,255,255,0.55)',
    textTransform: 'uppercase', letterSpacing: '0.08em',
  }
}

function plumBtn(enabled) {
  return {
    padding: '10px 22px', borderRadius: 8, border: 'none',
    background: enabled ? 'rgba(167,139,250,0.20)' : 'rgba(255,255,255,0.05)',
    color: enabled ? '#c4b5d8' : 'rgba(255,255,255,0.30)',
    fontFamily: 'inherit', fontSize: 13.5, fontWeight: 600,
    cursor: enabled ? 'pointer' : 'not-allowed',
    transition: 'all 0.15s',
    border: `1px solid ${enabled ? 'rgba(167,139,250,0.35)' : 'rgba(255,255,255,0.08)'}`,
    display: 'inline-flex', alignItems: 'center', gap: 6,
  }
}

// ─── Step slug map ────────────────────────────────────────────────────────────

const SLUG_TO_STEP = {
  welcome: 1, snapshot: 2, goal: 3, income: 4,
  bills: 5, debts: 6, retirement: 7, notifications: 8, finish: 9,
}
const STEP_TO_SLUG = ['welcome', 'snapshot', 'goal', 'income', 'bills', 'debts', 'retirement', 'notifications', 'finish']

// ─── Root component ───────────────────────────────────────────────────────────

export default function MoneyFlowOnboardingV2() {
  const { step: stepSlug } = useParams()
  const navigate = useNavigate()
  const onboarding = useStoreSelector(s => s.moneyFlowOnboarding)
  const { setMoneyFlowOnboarding, setMoneyFlowAdvisorPlan } = useStoreActions()

  // Redirect bare /money-flow/onboarding to first incomplete step
  useEffect(() => {
    if (!stepSlug) {
      const v2Step = onboarding?.v2Step || 1
      const clampedStep = Math.min(Math.max(v2Step, 1), 9)
      const slug = STEP_TO_SLUG[clampedStep - 1]
      navigate(`/money-flow/onboarding/${slug}`, { replace: true })
    }
  }, [stepSlug, onboarding, navigate])

  if (!stepSlug) return null

  const currentStep = SLUG_TO_STEP[stepSlug] ?? 1
  const props = { onboarding: onboarding ?? {}, setMoneyFlowOnboarding, setMoneyFlowAdvisorPlan, navigate }

  switch (stepSlug) {
    case 'welcome':      return <Step1Welcome {...props} />
    case 'snapshot':     return <Step2Snapshot {...props} />
    case 'goal':         return <Step3Goal {...props} />
    case 'income':       return <Step4Income {...props} />
    case 'bills':        return <Step5Bills {...props} />
    case 'debts':        return <Step6Debts {...props} />
    case 'retirement':   return <Step7Retirement {...props} />
    case 'notifications':return <Step8Notifications {...props} />
    case 'finish':       return <Step9Finish {...props} />
    default:
      return <Navigate to="/money-flow/onboarding/welcome" replace />
  }
}

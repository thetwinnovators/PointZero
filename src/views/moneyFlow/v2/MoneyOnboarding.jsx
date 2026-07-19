// src/views/moneyFlow/v2/MoneyOnboarding.jsx
//
// First-run onboarding (Redesign Spec §2). The user onboards before the app so
// their data is captured upfront. Six steps + two sub-steps — frictionless
// inputs only (chips, dials, pickers). On finish we mark onboarded and route to
// the dashboard. Captured to local state for now; wired to the store with the
// data layer.

import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Bot, Pencil, Upload, X, Check } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import PillRow from '../../../components/moneyFlow/v2/PillRow.jsx'
import PresetChips from '../../../components/moneyFlow/v2/PresetChips.jsx'
import MoneyDial from '../../../components/moneyFlow/v2/MoneyDial.jsx'
import MonthYearPicker from '../../../components/moneyFlow/v2/MonthYearPicker.jsx'
import AddAnotherButton from '../../../components/moneyFlow/v2/AddAnotherButton.jsx'
import RoundGraph from '../../../components/moneyFlow/v2/RoundGraph.jsx'
import Autocomplete from '../../../components/moneyFlow/v2/Autocomplete.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import { openChatProactive } from '../../../lib/chatPanelState.js'
import { getUserName } from '../../../lib/money/userName.js'
import { BILL_PRESETS, SUBSCRIPTION_PRESETS, GOAL_PRESETS } from '../../../lib/money/presets.js'
import { OPTIONAL_SECTIONS, useEnabledSections, setSectionEnabled } from '../../../lib/money/sections.js'
import { setOnboarded } from '../../../lib/money/onboarding.js'
import { fmtDollarFull } from '../../../lib/money/format.js'
import { useStoreActions, getState } from '../../../store/useStore.js'

const STEPS = [
  { key: 'income', n: '1', label: 'Income' },
  { key: 'bills', n: '2', label: 'Bills' },
  { key: 'import', n: '3', label: 'Import' },
  { key: 'subs', n: '4', label: 'Subscriptions' },
  { key: 'goal', n: '5', label: 'First goal' },
  { key: 'review', n: '6', label: 'Review' },
  { key: 'others', n: '7', label: 'Others' },
  { key: 'done', n: '8', label: 'Done' },
]
const FREQ = [
  { value: 'weekly', label: 'Weekly', pm: 52 / 12 },
  { value: 'biweekly', label: 'Every 2 weeks', pm: 26 / 12 },
  { value: 'twice_month', label: 'Twice a month', pm: 2 },
  { value: 'monthly', label: 'Monthly', pm: 1 },
  { value: 'yearly', label: 'Yearly', pm: 1 / 12 },
]
const pmOf = (f) => (FREQ.find((x) => x.value === f) || FREQ[3]).pm
const toOpts = (arr) => arr.map((x) => ({ value: x, label: x }))
const BILL_OPTS = toOpts(BILL_PRESETS)
const SUB_OPTS = toOpts(SUBSCRIPTION_PRESETS)
const GOAL_OPTS = toOpts(GOAL_PRESETS.slice(0, 6))
const VARIABLE_BILLS = new Set(['Electric', 'Gas', 'Water']) // usage-based → default "varies"

// Typical US monthly $ per category — a first-pass estimate so the review can
// show expenses + savings before the user logs real amounts. Sharpened later
// once actual amounts land from imports / Expenses.
const BILL_EST = {
  Rent: 1600, Mortgage: 1850, Electric: 120, Gas: 60, Water: 45, Internet: 70,
  Phone: 90, 'Car insurance': 150, 'Health insurance': 400, Trash: 30, HOA: 250, Cable: 80,
}
const SUB_EST = {
  Netflix: 16, Spotify: 12, 'YouTube Premium': 14, 'Disney+': 14, Hulu: 18, Max: 16,
  'Apple One': 20, iCloud: 3, 'Google One': 3, ChatGPT: 20, Claude: 20, Cursor: 20,
  'GitHub Copilot': 10, Adobe: 23, Notion: 10, Linear: 8, '1Password': 3, Audible: 15,
  'Amazon Prime': 15, 'Paramount+': 12,
  'Apple TV+': 10, 'Apple Music': 11, Dropbox: 12, 'Claude Pro': 20, 'Claude Max': 100, Midjourney: 30,
  Figma: 15, GitHub: 4, Higgsfield: 20, Supabase: 25, Instacart: 10, DoorDash: 10,
  'Planet Fitness': 25, 'LA Fitness': 40, Strava: 12, Headspace: 13, Calm: 13,
}
const estBills = (list) => list.reduce((a, b) => a + (BILL_EST[b] ?? 75), 0)
const estSubs = (list) => list.reduce((a, s) => a + (SUB_EST[s] ?? 12), 0)

// Onboarding cadences → the store's PAY_PERIODS cadence keys. 'yearly' has no
// per-paycheck representation; income is stored monthly in that case.
const CADENCE_MAP = { weekly: 'weekly', biweekly: 'biweekly', twice_month: 'semimonthly', monthly: 'monthly' }

// Opening message the real Flow AI chat shows when the user arrives at onboarding.
// Friendly, contextual, and action-oriented — leads straight into Step 1.
const ONBOARDING_WELCOME = (name) =>
  `Hi${name ? ` ${name}` : ''}! I'm here to help you set up your money. ` +
  `Let's start with what you bring home after taxes — set the amount and how often you're paid, then add any other income sources.`

function Toggle({ on, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-[rgba(45,212,191,0.5)]' : 'bg-[rgba(255,255,255,0.12)]'}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  )
}

function KindPick({ kind, onPick }) {
  const base = 'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors'
  return (
    <div className="flex shrink-0 gap-1.5">
      <button
        type="button"
        onClick={() => onPick('fixed')}
        className={`${base} ${kind === 'fixed' ? 'border-[rgba(45,212,191,0.45)] bg-[rgba(45,212,191,0.16)] text-[#5eead4]' : 'border-[rgba(255,255,255,0.1)] text-[rgba(255,255,255,0.5)] hover:text-white'}`}
      >
        Fixed
      </button>
      <button
        type="button"
        onClick={() => onPick('varies')}
        className={`${base} ${kind === 'varies' ? 'border-[rgba(167,139,250,0.45)] bg-[rgba(167,139,250,0.16)] text-[#c4b5fd]' : 'border-[rgba(255,255,255,0.1)] text-[rgba(255,255,255,0.5)] hover:text-white'}`}
      >
        Varies
      </button>
    </div>
  )
}

// Reusable "type a custom one" row: ghost button → autocomplete + Add.
function AddInline({ open, setOpen, draft, setDraft, onAdd, presets, fieldKey, placeholder, label }) {
  return (
    <div className="mt-3">
      {open ? (
        <div className="flex items-center gap-2">
          <Autocomplete value={draft} onChange={setDraft} presets={presets} fieldKey={fieldKey} placeholder={placeholder} className="flex-1" />
          <button type="button" onClick={onAdd} className="shrink-0 rounded-lg bg-[#a855f7] px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-[#9333ea]">
            Add
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              setDraft('')
            }}
            aria-label="Cancel"
            className="shrink-0 text-[rgba(255,255,255,0.4)] hover:text-white"
          >
            <X size={16} />
          </button>
        </div>
      ) : (
        <AddAnotherButton label={label} onClick={() => setOpen(true)} />
      )}
    </div>
  )
}

// Tertiary "jump back to this step" link shown in each review section header.
function EditLink({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[rgba(255,255,255,0.45)] transition-colors hover:text-white"
    >
      <Pencil size={11} aria-hidden="true" /> Edit
    </button>
  )
}

export default function MoneyOnboarding() {
  const navigate = useNavigate()
  const [stepIdx, setStepIdx] = useState(0)

  const [income, setIncome] = useState(4200)
  const [freq, setFreq] = useState('biweekly')
  const [extras, setExtras] = useState([])
  const idRef = useRef(0)

  const [bills, setBills] = useState(['Rent', 'Electric', 'Internet'])
  const [customBills, setCustomBills] = useState([])
  const [addingCat, setAddingCat] = useState(false)
  const [draftCat, setDraftCat] = useState('')
  const [billKinds, setBillKinds] = useState({})
  const kindOf = (name) => billKinds[name] || (VARIABLE_BILLS.has(name) ? 'varies' : 'fixed')
  const setKind = (name, kind) => setBillKinds((k) => ({ ...k, [name]: kind }))
  const billOptions = [...BILL_OPTS, ...customBills.map((b) => ({ value: b, label: b }))]
  const addCategory = () => {
    const name = draftCat.trim()
    if (!name) return
    if (!BILL_PRESETS.includes(name) && !customBills.includes(name)) setCustomBills((l) => [...l, name])
    if (!bills.includes(name)) setBills((l) => [...l, name])
    setDraftCat('')
    setAddingCat(false)
  }
  const [subs, setSubs] = useState(['Netflix', 'Spotify'])
  const [customSubs, setCustomSubs] = useState([])
  const [addingSub, setAddingSub] = useState(false)
  const [draftSub, setDraftSub] = useState('')
  const subOptions = [...SUB_OPTS, ...customSubs.map((s) => ({ value: s, label: s }))]
  const addSub = () => {
    const name = draftSub.trim()
    if (!name) return
    if (!SUBSCRIPTION_PRESETS.includes(name) && !customSubs.includes(name)) setCustomSubs((l) => [...l, name])
    if (!subs.includes(name)) setSubs((l) => [...l, name])
    setDraftSub('')
    setAddingSub(false)
  }

  const [goalName, setGoalName] = useState('Emergency fund')
  const [goalTarget, setGoalTarget] = useState(10000)
  const [goalDate, setGoalDate] = useState(() => ({ month: 12, year: new Date().getFullYear() + 1 }))
  const [customGoals, setCustomGoals] = useState([])
  const [addingGoal, setAddingGoal] = useState(false)
  const [draftGoal, setDraftGoal] = useState('')
  const goalOptions = [...GOAL_OPTS, ...customGoals.map((g) => ({ value: g, label: g }))]
  const addGoal = () => {
    const name = draftGoal.trim()
    if (!name) return
    if (!GOAL_PRESETS.includes(name) && !customGoals.includes(name)) setCustomGoals((l) => [...l, name])
    setGoalName(name)
    setDraftGoal('')
    setAddingGoal(false)
  }

  const enabled = useEnabledSections()

  const monthlyIncome = Math.round(income * pmOf(freq) + extras.reduce((a, e) => a + e.amount * pmOf(e.freq), 0))
  const monthlyExpenses = estBills(bills) + estSubs(subs)
  const leftToSave = monthlyIncome - monthlyExpenses
  const overspending = leftToSave < 0
  const savingsRate = monthlyIncome > 0 ? Math.max(0, Math.round((leftToSave / monthlyIncome) * 100)) : 0
  const expPct = monthlyIncome > 0 ? Math.min(100, Math.round((monthlyExpenses / monthlyIncome) * 100)) : 0
  const savePct = Math.max(0, 100 - expPct)
  const freqLabel = (FREQ.find((f) => f.value === freq) || FREQ[3]).label
  const step = STEPS[stepIdx]
  const isLast = step.key === 'done'

  // On arrival, open the real Flow AI chat and greet the user proactively.
  // hasFiredRef prevents double-firing from two sources:
  //   1. React StrictMode cleanup-remount cycle (ref persists across it)
  //   2. The MoneyShell <Navigate> redirect causing a brief pre-redirect mount
  const hasFiredRef = useRef(false)
  useEffect(() => {
    if (hasFiredRef.current) return
    hasFiredRef.current = true
    openChatProactive(ONBOARDING_WELCOME(getUserName()))
  }, [])

  const next = () => setStepIdx((i) => Math.min(i + 1, STEPS.length - 1))
  const back = () => setStepIdx((i) => Math.max(i - 1, 0))
  const goTo = (key) => setStepIdx(STEPS.findIndex((s) => s.key === key))

  // Persist what the user actually captured (redesign fix #2 — onboarding data
  // used to be discarded: only mf2.onboarded was set). Each slice is written
  // only if the user reached past its step, so "Skip for now" on step 1 writes
  // nothing and never fabricates data. Amount-less bill/sub picks are stored
  // with typical-US estimates, explicitly flagged isAssumed until real amounts
  // land from imports / Expenses.
  const { setMoneyFlowOnboarding, addMoneyFlowGoal } = useStoreActions()
  const maxStepRef = useRef(0)
  useEffect(() => {
    maxStepRef.current = Math.max(maxStepRef.current, stepIdx)
  }, [stepIdx])

  const persistCaptured = () => {
    const maxStep = maxStepRef.current
    const patch = {}
    if (maxStep >= 1) {
      // Income confirmed (user moved past the income step).
      patch.monthlyTakeHome = monthlyIncome
      patch.incomeProvenance = 'user'
      const cadence = CADENCE_MAP[freq] || 'monthly'
      patch.incomeSource = {
        cadence,
        takeHomePerPaycheck: freq === 'yearly' ? null : income,
      }
      patch.income = freq === 'yearly'
        ? { net: monthlyIncome, frequency: 'monthly' }
        : { net: income, frequency: cadence }
    }
    const recurringBills = []
    if (maxStep >= 2) {
      for (const name of bills) {
        recurringBills.push({
          id: `ob_bill_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
          label: name,
          amount: BILL_EST[name] ?? 75,
          dueDay: 1,
          category: 'bill',
          fixed: kindOf(name) === 'fixed',
          isAssumed: true,           // typical-US estimate, not a user-entered amount
          provenance: 'onboarding_estimate',
        })
      }
    }
    if (maxStep >= 4) {
      for (const name of subs) {
        recurringBills.push({
          id: `ob_sub_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
          label: name,
          amount: SUB_EST[name] ?? 12,
          dueDay: 1,
          category: 'subscription',
          fixed: true,
          isAssumed: true,
          provenance: 'onboarding_estimate',
        })
      }
    }
    if (recurringBills.length) patch.recurringBills = recurringBills
    if (Object.keys(patch).length) {
      patch.completedAt = new Date().toISOString()
      setMoneyFlowOnboarding(patch)
    }
    if (maxStep >= 5 && goalName && goalTarget > 0) {
      // First goal — skip if a goal with the same label already exists (re-runs
      // of onboarding must not duplicate).
      const existing = getState()?.moneyFlowGoals || []
      const dup = existing.some((g) => String(g.label || '').toLowerCase() === goalName.toLowerCase())
      if (!dup) {
        const targetDate = new Date(goalDate.year, goalDate.month, 0) // last day of picked month
        addMoneyFlowGoal({ label: goalName, target: goalTarget, targetDate: targetDate.toISOString() })
      }
    }
  }

  const finish = () => {
    persistCaptured()
    setOnboarded(true)
    navigate('/money-flow')
  }
  const addExtra = () => {
    idRef.current += 1
    setExtras((e) => [...e, { id: idRef.current, amount: 500, freq: 'monthly' }])
  }

  return (
    <main className="h-full overflow-y-auto" style={{ fontFamily: 'var(--font-sans)' }}>
      <div className="mx-auto max-w-4xl px-6 py-10 text-white">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="meta-text mb-1 flex items-center gap-1.5 uppercase tracking-wide">
            <Bot size={14} className="text-[#d946ef]" /> Flow AI setup
          </p>
          <h1 className="text-3xl font-semibold">Let&apos;s set up your money</h1>
          <p className="body-text mt-1 text-sm">Two minutes — so your dashboard starts with real numbers, not zeros.</p>
        </div>
        <button type="button" onClick={finish} className="shrink-0 text-sm text-[rgba(255,255,255,0.5)] transition-colors hover:text-white">
          Skip for now
        </button>
      </div>

      {/* Stepper */}
      <div className="mt-6 flex flex-wrap gap-2">
        {STEPS.map((s, i) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setStepIdx(i)}
            className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${
              i === stepIdx
                ? 'bg-[#a855f7] font-medium text-white'
                : 'border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.04)] text-[rgba(255,255,255,0.6)] hover:text-white'
            }`}
          >
            <span className={i === stepIdx ? 'opacity-70' : 'opacity-50'}>{s.n}</span> {s.label}
          </button>
        ))}
      </div>

      {/* Progress */}
      <div className="mt-4 h-1 overflow-hidden rounded-full bg-[rgba(255,255,255,0.08)]">
        <div className="h-full rounded-full bg-[#a855f7] transition-all" style={{ width: `${((stepIdx + 1) / STEPS.length) * 100}%` }} />
      </div>

      <MoneyCard className="mt-6">
        <p className="meta-text">Step {stepIdx + 1} of {STEPS.length}</p>

        {step.key === 'income' ? (
          <div className="mt-1">
            <h2 className="h-section">How much do you bring home?</h2>
            <p className="body-text mt-1 text-sm">After taxes. We&apos;ll add other sources later.</p>
            <div className="mt-5 rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-medium text-white">Take-home</p>
                <PillRow options={FREQ} value={freq} onChange={setFreq} />
              </div>
              <div className="mt-4">
                <MoneyDial value={income} onChange={setIncome} min={0} max={200000} />
              </div>
              <p className="meta-text mt-1">≈ {fmtDollarFull(Math.round(income * pmOf(freq)))}/mo</p>
            </div>
            {extras.map((e) => (
              <div key={e.id} className="mt-3 rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm font-medium text-white">Other income</p>
                  <div className="flex items-center gap-2">
                    <PillRow options={FREQ} value={e.freq} onChange={(v) => setExtras((l) => l.map((x) => (x.id === e.id ? { ...x, freq: v } : x)))} />
                    <button type="button" onClick={() => setExtras((l) => l.filter((x) => x.id !== e.id))} aria-label="Remove" className="text-[rgba(255,255,255,0.4)] hover:text-white">
                      <X size={16} />
                    </button>
                  </div>
                </div>
                <div className="mt-4">
                  <MoneyDial value={e.amount} onChange={(v) => setExtras((l) => l.map((x) => (x.id === e.id ? { ...x, amount: v } : x)))} min={0} max={50000} />
                </div>
              </div>
            ))}
            <div className="mt-4">
              <AddAnotherButton label="Add another income source" onClick={addExtra} />
            </div>
            <CoachNote tone="positive" className="mt-4">
              That&apos;s about {fmtDollarFull(monthlyIncome)}/mo coming in — I&apos;ll budget and plan against this.
            </CoachNote>
          </div>
        ) : null}

        {step.key === 'bills' ? (
          <div className="mt-1">
            <h2 className="h-section">What are your monthly bills?</h2>
            <p className="body-text mt-1 text-sm">Tap the ones you pay — add amounts later.</p>
            <PresetChips multi options={billOptions} value={bills} onChange={setBills} className="mt-5" />
            <AddInline open={addingCat} setOpen={setAddingCat} draft={draftCat} setDraft={setDraftCat} onAdd={addCategory} presets={BILL_PRESETS} fieldKey="bill" placeholder="Name a category — e.g. Gym, Daycare" label="Add category" />
            {bills.length > 0 ? (
              <div className="mt-5">
                <p className="meta-text mb-2 uppercase tracking-wide">Fixed or varies each month?</p>
                <div className="space-y-2">
                  {bills.map((b) => (
                    <div key={b} className="flex items-center justify-between gap-3 rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] px-3.5 py-2">
                      <span className="truncate text-sm text-white">{b}</span>
                      <KindPick kind={kindOf(b)} onPick={(k) => setKind(b, k)} />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            <CoachNote className="mt-4">
              Picked {bills.length}. Mark which vary month to month — I&apos;ll budget those by their recent average. Next, import a
              statement and I&apos;ll fill in the amounts.
            </CoachNote>
          </div>
        ) : null}

        {step.key === 'import' ? (
          <div className="mt-1">
            <h2 className="h-section">Import a statement?</h2>
            <p className="body-text mt-1 text-sm">Optional — I&apos;ll auto-detect bills, subscriptions, and amounts. Or skip and add them yourself.</p>
            <div className="mt-5 rounded-xl border border-dashed border-[rgba(217,70,239,0.45)] bg-[rgba(217,70,239,0.08)] px-6 py-10 text-center">
              <Upload size={20} className="mx-auto text-[#d946ef]" />
              <p className="mt-2 text-sm text-[rgba(255,255,255,0.85)]">Drop a statement or receipt, paste, or click to import</p>
              <p className="meta-text mt-1">PDF · JPG · PNG · CSV · processed on-device, nothing is saved to the cloud</p>
            </div>
            <CoachNote className="mt-4">No statement handy? Skip it — you can import anytime from Transactions.</CoachNote>
          </div>
        ) : null}

        {step.key === 'subs' ? (
          <div className="mt-1">
            <h2 className="h-section">Any subscriptions?</h2>
            <p className="body-text mt-1 text-sm">I&apos;ll watch these for price hikes and unused ones.</p>
            <PresetChips multi options={subOptions} value={subs} onChange={setSubs} className="mt-5" />
            <AddInline open={addingSub} setOpen={setAddingSub} draft={draftSub} setDraft={setDraftSub} onAdd={addSub} presets={SUBSCRIPTION_PRESETS} fieldKey="subscription" placeholder="Name a subscription — e.g. Audible" label="Add subscription" />
            <CoachNote className="mt-4">{subs.length} selected. I&apos;ll flag any you stop using so you can cancel.</CoachNote>
          </div>
        ) : null}

        {step.key === 'goal' ? (
          <div className="mt-1">
            <h2 className="h-section">Your first goal</h2>
            <p className="body-text mt-1 text-sm">Pick something to work toward — I&apos;ll plan around it.</p>
            <PresetChips options={goalOptions} value={goalName} onChange={setGoalName} className="mt-5" />
            <AddInline open={addingGoal} setOpen={setAddingGoal} draft={draftGoal} setDraft={setDraftGoal} onAdd={addGoal} presets={GOAL_PRESETS} fieldKey="goal" placeholder="Name a goal — e.g. Buy a camera" label="Add a goal" />
            <div className="mt-5 grid gap-6 sm:grid-cols-2">
              <div>
                <p className="meta-text mb-2">Target amount</p>
                <MoneyDial value={goalTarget} onChange={setGoalTarget} min={0} max={200000} />
              </div>
              <div>
                <p className="meta-text mb-2">By when</p>
                <MonthYearPicker value={goalDate} onChange={setGoalDate} />
              </div>
            </div>
          </div>
        ) : null}

        {step.key === 'review' ? (
          <div className="mt-1">
            <h2 className="h-section">Quick review</h2>
            <p className="body-text mt-1 text-sm">Here&apos;s your money at a glance — change anything by tapping a step above.</p>

            {/* Cash-flow snapshot — toned money cards */}
            <div className="mt-5 grid gap-4 sm:grid-cols-3">
              <MoneyCard tone="positive" padding="p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="meta-text">Monthly income</p>
                  <EditLink onClick={() => goTo('income')} />
                </div>
                <div className="mt-1">
                  <MoneyAmount value={monthlyIncome} full size="base" tone="positive" suffix="/mo" />
                </div>
                <p className="meta-text mt-1">{freqLabel} take-home</p>
              </MoneyCard>
              <MoneyCard tone="negative" padding="p-5">
                <p className="meta-text">Monthly expenses</p>
                <div className="mt-1">
                  <MoneyAmount value={monthlyExpenses} full size="base" tone="default" suffix="/mo" />
                </div>
                <p className="meta-text mt-1">Est. · {bills.length} bills, {subs.length} subs</p>
              </MoneyCard>
              <MoneyCard tone={overspending ? 'negative' : 'magenta'} padding="p-5">
                <p className="meta-text">{overspending ? 'Over budget' : 'Left to save'}</p>
                <div className="mt-1">
                  <MoneyAmount value={Math.abs(leftToSave)} full size="base" tone="default" suffix="/mo" />
                </div>
                <p className="meta-text mt-1">{overspending ? 'More going out than in' : `${savingsRate}% of income`}</p>
              </MoneyCard>
            </div>

            {/* Allocation ring — where the income goes */}
            <div className="mt-4 rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4">
              <p className="meta-text uppercase tracking-wide mb-3">Where your income goes</p>
              <RoundGraph
                hue="magenta"
                size={110}
                thickness={14}
                segments={[
                  { label: 'Expenses', value: monthlyExpenses, color: '#9e2a3b' },
                  { label: 'Savings',  value: Math.max(0, leftToSave) },
                ]}
              />
            </div>

            {/* Captured detail */}
            <p className="meta-text mt-5 uppercase tracking-wide">Captured</p>
            <div className="mt-2 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="meta-text">First goal</p>
                  <EditLink onClick={() => goTo('goal')} />
                </div>
                <p className="mt-0.5 text-sm font-medium text-white">
                  {goalName} · {fmtDollarFull(goalTarget)}
                </p>
              </div>
              <div className="rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="meta-text">Subscriptions</p>
                  <EditLink onClick={() => goTo('subs')} />
                </div>
                <p className="mt-0.5 text-sm text-white">{subs.length ? subs.join(', ') : 'None yet'}</p>
              </div>
              <div className="rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="meta-text">Bills</p>
                  <EditLink onClick={() => goTo('bills')} />
                </div>
                <p className="mt-0.5 text-sm text-white">{bills.length ? bills.join(', ') : 'None yet'}</p>
              </div>
            </div>

            <CoachNote tone={overspending ? 'caution' : 'positive'} className="mt-4">
              {overspending
                ? `Heads up — your bills and subscriptions run about ${fmtDollarFull(monthlyExpenses)}/mo, a little more than what's coming in. We'll find room together once you add real amounts.`
                : `Nice — after about ${fmtDollarFull(monthlyExpenses)}/mo in bills and subscriptions, you've got around ${fmtDollarFull(leftToSave)} left to put toward ${goalName}. These are typical estimates; I'll sharpen them once you log real amounts.`}
            </CoachNote>
          </div>
        ) : null}

        {step.key === 'others' ? (
          <div className="mt-1">
            <h2 className="h-section">Anything else to track?</h2>
            <p className="body-text mt-1 text-sm">Turn on the sections you want. You can change these anytime in Settings.</p>
            <div className="mt-5 divide-y divide-[rgba(255,255,255,0.06)] overflow-hidden rounded-xl border border-[rgba(255,255,255,0.08)]">
              {OPTIONAL_SECTIONS.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-4 bg-[rgba(255,255,255,0.02)] px-5 py-3.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">{s.label}</p>
                    <p className="meta-text">{s.desc}</p>
                  </div>
                  <Toggle on={enabled.includes(s.id)} onChange={(v) => setSectionEnabled(s.id, v)} />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {step.key === 'done' ? (
          <div className="mt-1 py-6 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[rgba(45,212,191,0.16)]">
              <Check size={28} className="text-[#2dd4bf]" />
            </div>
            <h2 className="mt-4 text-2xl font-semibold text-white">You&apos;re all set</h2>
            <p className="body-text mx-auto mt-2 max-w-md text-sm">
              I&apos;ve got {fmtDollarFull(monthlyIncome)}/mo of income, {bills.length} bills, {subs.length} subscriptions, and
              your {goalName} goal. Your dashboard is ready.
            </p>
          </div>
        ) : null}
      </MoneyCard>

      <div className="mt-6 flex items-center justify-between">
        <button
          type="button"
          onClick={back}
          disabled={stepIdx === 0}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(255,255,255,0.12)] px-4 py-2 text-sm text-[rgba(255,255,255,0.75)] transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowLeft size={15} /> Back
        </button>
        <button
          type="button"
          onClick={isLast ? finish : next}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#a855f7] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#9333ea]"
        >
          {isLast ? 'Go to my dashboard' : 'Continue'}
          <ArrowRight size={15} />
        </button>
      </div>
      </div>
    </main>
  )
}

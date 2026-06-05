// src/views/moneyFlow/v2/MoneyBusinessOnboarding.jsx
//
// Setup wizard for a *business* Money Flow dashboard. Reached from the entity
// switcher's "Add dashboard". Captures the business profile, revenue, operating
// expenses, tools, and a first goal up front, then creates the entity (via the
// entities store, which sets it active) and routes to the dashboard. Mirrors the
// personal first-run onboarding's frictionless, chip-first UX.

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Building2, Upload, X, Check, Pencil, Minus, Plus } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import PillRow from '../../../components/moneyFlow/v2/PillRow.jsx'
import PresetChips from '../../../components/moneyFlow/v2/PresetChips.jsx'
import MoneyDial from '../../../components/moneyFlow/v2/MoneyDial.jsx'
import MonthYearPicker from '../../../components/moneyFlow/v2/MonthYearPicker.jsx'
import AddAnotherButton from '../../../components/moneyFlow/v2/AddAnotherButton.jsx'
import Autocomplete from '../../../components/moneyFlow/v2/Autocomplete.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import { addEntity } from '../../../lib/money/entities.js'
import { getUserName } from '../../../lib/money/userName.js'
import { fmtDollarFull } from '../../../lib/money/format.js'

const STEPS = [
  { key: 'profile', n: '1', label: 'Business' },
  { key: 'revenue', n: '2', label: 'Revenue' },
  { key: 'import', n: '3', label: 'Import' },
  { key: 'expenses', n: '4', label: 'Expenses' },
  { key: 'team', n: '5', label: 'Team' },
  { key: 'tools', n: '6', label: 'Tools' },
  { key: 'goal', n: '7', label: 'First goal' },
  { key: 'review', n: '8', label: 'Review' },
  { key: 'done', n: '9', label: 'Done' },
]
const FREQ = [
  { value: 'weekly', label: 'Weekly', pm: 52 / 12 },
  { value: 'monthly', label: 'Monthly', pm: 1 },
  { value: 'quarterly', label: 'Quarterly', pm: 1 / 3 },
  { value: 'yearly', label: 'Yearly', pm: 1 / 12 },
]
const pmOf = (f) => (FREQ.find((x) => x.value === f) || FREQ[1]).pm
const ENTITY_TYPES = [
  { value: 'sole_prop', label: 'Sole prop' },
  { value: 'llc', label: 'LLC' },
  { value: 's_corp', label: 'S-corp' },
  { value: 'c_corp', label: 'C-corp' },
  { value: 'partnership', label: 'Partnership' },
]
const INDUSTRY_PRESETS = [
  'SaaS', 'E-commerce', 'Agency', 'Consulting', 'Freelance', 'Creator / Media',
  'Retail', 'Restaurant', 'Real estate', 'Construction', 'Healthcare', 'Professional services',
]
const REVENUE_MODEL_PRESETS = ['Product sales', 'Services', 'Subscriptions (MRR)', 'Retainers', 'Marketplace', 'Advertising', 'Consulting', 'Licensing']
const EXPENSE_PRESETS = ['Rent / lease', 'Payroll', 'Software', 'Contractors', 'Utilities', 'Insurance', 'Marketing', 'Inventory', 'Merchant fees', 'Bank fees', 'Accounting', 'Legal', 'Shipping', 'Hosting', 'Equipment', 'Travel', 'Meals', 'Office']
const TOOL_PRESETS = ['QuickBooks', 'Stripe', 'Slack', 'Google Workspace', 'Microsoft 365', 'AWS', 'Vercel', 'Supabase', 'GitHub', 'Cloudflare', 'Notion', 'Linear', 'Loom', 'Miro', 'HubSpot', 'Figma', 'Adobe CC', 'Midjourney', 'Shopify', 'Mailchimp', 'Xero', 'Zoom', 'Claude Max', 'Claude Pro', 'ChatGPT Pro', 'Perplexity AI Pro', 'Gemini Pro', 'Higgsfield']
const GOAL_PRESETS = ['Build 6-month runway', 'Hit $10k MRR', 'Pay off business loan', 'Save for equipment', 'Hire first employee', 'Build a tax reserve', 'Open business savings', 'Reach profitability']
const VARIABLE_EXPENSES = new Set(['Utilities', 'Marketing', 'Inventory', 'Merchant fees', 'Shipping', 'Contractors'])

const toOpts = (arr) => arr.map((x) => ({ value: x, label: x }))

// Typical small-business monthly $ for a first-pass estimate, refined later.
const EXPENSE_EST = {
  'Rent / lease': 2200, Payroll: 6000, Software: 400, Contractors: 1500, Utilities: 220, Insurance: 350,
  Marketing: 800, Inventory: 1800, 'Merchant fees': 180, 'Bank fees': 120, Accounting: 300, Legal: 400,
  Shipping: 250, Hosting: 120, Equipment: 400, Travel: 600, Meals: 300, Office: 150,
}
const TOOL_EST = {
  QuickBooks: 30, Stripe: 0, Slack: 12, 'Google Workspace': 18, 'Microsoft 365': 22, AWS: 300,
  Vercel: 20, Supabase: 25, GitHub: 4, Cloudflare: 20, Notion: 16, Linear: 8, Loom: 15, Miro: 16,
  HubSpot: 50, Figma: 15, 'Adobe CC': 60, Midjourney: 30, Shopify: 39, Mailchimp: 20, Xero: 40, Zoom: 16,
  'Claude Max': 100, 'Claude Pro': 20, 'ChatGPT Pro': 200, 'Perplexity AI Pro': 20, 'Gemini Pro': 20, Higgsfield: 20,
}
const estExpenses = (list) => list.reduce((a, x) => a + (EXPENSE_EST[x] ?? 300), 0)
const estTools = (list) => list.reduce((a, x) => a + (TOOL_EST[x] ?? 20), 0)

// Per-step Flow.AI guidance, shown persistently so Flow.AI welcomes and narrates
// the whole setup (one entry per STEPS key).
const GUIDE = {
  profile: 'Welcome. Tell me about the business so I can label things and tune the advice to your entity type.',
  revenue: 'Add each revenue source and roughly what it brings in. Multiple streams? Add them all so I can size the rest.',
  import: 'Optional. A bank or accounting export lets me auto-detect revenue, costs, and tools. Skip and add them yourself.',
  expenses: "Tap the operating costs you pay, then mark which vary month to month. I'll budget the variable ones by average.",
  team: 'How many people do you pay? This sets up Payroll for employees and contractors, and the taxes that come with them.',
  tools: "Pick the software you pay for. I'll watch for price hikes and unused seats so the SaaS bill stays lean.",
  goal: "Choose a goal, runway, profitability, or a big purchase, and I'll plan around it.",
  review: 'Here is your business at a glance. Tap any step above to change something, or open the dashboard.',
  done: 'Your business dashboard is ready. Switch between it and Personal anytime from the menu.',
}

// Quick questions offered in the onboarding Flow AI chat (kept on-topic so the
// pivot guard treats them as money questions, not off-topic).
const CHAT_SUGGESTIONS = ['How much runway should I budget?', 'Should I pay myself a salary?', 'How do I pick a goal?', 'What counts as income?']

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

// Whole-number stepper for headcount (employees / contractors).
function CountField({ label, hint, value, onChange }) {
  const set = (v) => onChange(Math.max(0, Math.min(9999, v)))
  const n = Number(value) || 0
  return (
    <div className="rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-5">
      <p className="text-sm font-medium text-white">{label}</p>
      {hint ? <p className="meta-text mt-0.5">{hint}</p> : null}
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => set(n - 1)}
          disabled={n <= 0}
          aria-label={`Decrease ${label}`}
          className="grid h-9 w-9 place-items-center rounded-lg border border-[rgba(255,255,255,0.12)] text-white transition-colors hover:bg-[rgba(255,255,255,0.06)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Minus size={16} />
        </button>
        <input
          inputMode="numeric"
          value={value}
          onChange={(e) => set(parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 0)}
          aria-label={label}
          className="w-16 rounded-lg border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.05)] py-2 text-center text-lg tabular-nums text-white focus:border-[rgba(217,70,239,0.45)] focus:outline-none"
        />
        <button
          type="button"
          onClick={() => set(n + 1)}
          aria-label={`Increase ${label}`}
          className="grid h-9 w-9 place-items-center rounded-lg border border-[rgba(255,255,255,0.12)] text-white transition-colors hover:bg-[rgba(255,255,255,0.06)]"
        >
          <Plus size={16} />
        </button>
      </div>
    </div>
  )
}

export default function MoneyBusinessOnboarding() {
  const navigate = useNavigate()
  const [stepIdx, setStepIdx] = useState(0)

  // Profile
  const [name, setName] = useState('')
  const [entityType, setEntityType] = useState('llc')
  const [industry, setIndustry] = useState('')

  // Revenue — one or more named sources, each with its own amount + cadence
  const [revenues, setRevenues] = useState([{ id: 'r0', name: '', amount: 12000, freq: 'monthly' }])
  const [models, setModels] = useState(['Services'])
  const addRevenue = () =>
    setRevenues((l) => [...l, { id: `r${l.length}-${Math.round(Math.random() * 1e6)}`, name: '', amount: 5000, freq: 'monthly' }])
  const removeRevenue = (id) => setRevenues((l) => (l.length > 1 ? l.filter((r) => r.id !== id) : l))
  const updateRevenue = (id, patch) => setRevenues((l) => l.map((r) => (r.id === id ? { ...r, ...patch } : r)))

  // Team — headcount the business pays (drives the Payroll section)
  const [employees, setEmployees] = useState(0)
  const [contractors, setContractors] = useState(0)

  // Expenses
  const [expenses, setExpenses] = useState(['Rent / lease', 'Software', 'Contractors'])
  const [customExpenses, setCustomExpenses] = useState([])
  const [addingExpense, setAddingExpense] = useState(false)
  const [draftExpense, setDraftExpense] = useState('')
  const [expenseKinds, setExpenseKinds] = useState({})
  const kindOf = (e) => expenseKinds[e] || (VARIABLE_EXPENSES.has(e) ? 'varies' : 'fixed')
  const setKind = (e, k) => setExpenseKinds((m) => ({ ...m, [e]: k }))
  const expenseOptions = [...toOpts(EXPENSE_PRESETS), ...customExpenses.map((e) => ({ value: e, label: e }))]
  const addExpense = () => {
    const v = draftExpense.trim()
    if (!v) return
    if (!EXPENSE_PRESETS.includes(v) && !customExpenses.includes(v)) setCustomExpenses((l) => [...l, v])
    if (!expenses.includes(v)) setExpenses((l) => [...l, v])
    setDraftExpense('')
    setAddingExpense(false)
  }

  // Tools
  const [tools, setTools] = useState(['QuickBooks', 'Stripe'])
  const [customTools, setCustomTools] = useState([])
  const [addingTool, setAddingTool] = useState(false)
  const [draftTool, setDraftTool] = useState('')
  const toolOptions = [...toOpts(TOOL_PRESETS), ...customTools.map((t) => ({ value: t, label: t }))]
  const addTool = () => {
    const v = draftTool.trim()
    if (!v) return
    if (!TOOL_PRESETS.includes(v) && !customTools.includes(v)) setCustomTools((l) => [...l, v])
    if (!tools.includes(v)) setTools((l) => [...l, v])
    setDraftTool('')
    setAddingTool(false)
  }

  // Goal
  const [goalName, setGoalName] = useState('Build 6-month runway')
  const [goalTarget, setGoalTarget] = useState(50000)
  const [goalDate, setGoalDate] = useState(() => ({ month: 12, year: new Date().getFullYear() + 1 }))
  const [customGoals, setCustomGoals] = useState([])
  const [addingGoal, setAddingGoal] = useState(false)
  const [draftGoal, setDraftGoal] = useState('')
  const goalOptions = [...toOpts(GOAL_PRESETS), ...customGoals.map((g) => ({ value: g, label: g }))]
  const addGoal = () => {
    const v = draftGoal.trim()
    if (!v) return
    if (!GOAL_PRESETS.includes(v) && !customGoals.includes(v)) setCustomGoals((l) => [...l, v])
    setGoalName(v)
    setDraftGoal('')
    setAddingGoal(false)
  }

  const monthlyRevenue = revenues.reduce((a, r) => a + Math.round((Number(r.amount) || 0) * pmOf(r.freq)), 0)
  const monthlyExpenses = estExpenses(expenses) + estTools(tools)
  const net = monthlyRevenue - monthlyExpenses
  const profitable = net >= 0
  const marginPct = monthlyRevenue > 0 ? Math.round((net / monthlyRevenue) * 100) : 0
  const expPct = monthlyRevenue > 0 ? Math.min(100, Math.round((monthlyExpenses / monthlyRevenue) * 100)) : 100
  const profitPct = Math.max(0, 100 - expPct)
  const entityLabel = (ENTITY_TYPES.find((t) => t.value === entityType) || {}).label || ''

  const step = STEPS[stepIdx]
  const isLast = step.key === 'done'
  const next = () => setStepIdx((i) => Math.min(i + 1, STEPS.length - 1))
  const back = () => setStepIdx((i) => Math.max(i - 1, 0))
  const goTo = (key) => setStepIdx(STEPS.findIndex((s) => s.key === key))
  const finish = () => {
    addEntity(name.trim() || 'Business', 'business') // creates + sets active (tagged business)
    navigate('/money-flow')
  }
  const cancel = () => navigate('/money-flow') // bail without creating a dashboard
  const welcome = `Hi ${getUserName() || 'there'}! I'm here to help track, optimize, and grow your money so you get the absolute most out of your finances.`

  return (
    <div className="flex h-full" style={{ fontFamily: 'var(--font-sans)' }}>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-6 py-10 text-white">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="meta-text mb-1 flex items-center gap-1.5 uppercase tracking-wide">
            <Building2 size={14} className="text-[#c084fc]" /> New business dashboard
          </p>
          <h1 className="text-3xl font-semibold">Set up your business</h1>
          <p className="body-text mt-1 text-sm">A separate Money Flow for your company. Toggle between it and Personal anytime.</p>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <button type="button" onClick={cancel} className="text-sm text-[rgba(255,255,255,0.55)] transition-colors hover:text-white">
            Cancel
          </button>
          <button type="button" onClick={finish} className="text-sm text-[rgba(255,255,255,0.55)] transition-colors hover:text-white">
            Skip for now
          </button>
        </div>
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

        {step.key === 'profile' ? (
          <div className="mt-1">
            <h2 className="h-section">Tell me about the business</h2>
            <p className="body-text mt-1 text-sm">Just the basics so I can label things and tune the advice.</p>
            <div className="mt-5 space-y-5">
              <div>
                <p className="meta-text mb-1.5">Business name</p>
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Twinnovators LLC"
                  className="glass-input w-full text-sm"
                />
              </div>
              <div>
                <p className="meta-text mb-2">Entity type</p>
                <PillRow options={ENTITY_TYPES} value={entityType} onChange={setEntityType} />
              </div>
              <div>
                <p className="meta-text mb-1.5">Industry</p>
                <Autocomplete value={industry} onChange={setIndustry} presets={INDUSTRY_PRESETS} fieldKey="industry" placeholder="e.g. SaaS, Agency, E-commerce" />
              </div>
            </div>
            <CoachNote className="mt-4">
              Your {entityLabel || 'business'} books stay separate from your personal money. I&apos;ll keep taxable income, expenses, and runway on their own ledger.
            </CoachNote>
          </div>
        ) : null}

        {step.key === 'revenue' ? (
          <div className="mt-1">
            <h2 className="h-section">What does the business bring in?</h2>
            <p className="body-text mt-1 text-sm">Name each revenue source and roughly what it brings in. I&apos;ll sharpen it from imports later.</p>
            <div className="mt-5 space-y-3">
              {revenues.map((r, i) => (
                <div key={r.id} className="rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <input
                      value={r.name}
                      onChange={(e) => updateRevenue(r.id, { name: e.target.value })}
                      placeholder={i === 0 ? 'Source name — e.g. Product sales' : 'Name this source'}
                      className="glass-input min-w-0 flex-1 text-sm"
                    />
                    <div className="flex items-center gap-2">
                      <PillRow options={FREQ} value={r.freq} onChange={(v) => updateRevenue(r.id, { freq: v })} />
                      {revenues.length > 1 ? (
                        <button type="button" onClick={() => removeRevenue(r.id)} aria-label="Remove source" className="shrink-0 text-[rgba(255,255,255,0.4)] hover:text-white">
                          <X size={16} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-4">
                    <MoneyDial value={r.amount} onChange={(v) => updateRevenue(r.id, { amount: v })} min={0} max={1000000} />
                  </div>
                  <p className="meta-text mt-1">≈ {fmtDollarFull(Math.round((Number(r.amount) || 0) * pmOf(r.freq)))}/mo</p>
                </div>
              ))}
            </div>
            <div className="mt-3">
              <AddAnotherButton label="Add revenue source" onClick={addRevenue} />
            </div>
            <p className="meta-text mb-2 mt-5 uppercase tracking-wide">Revenue model</p>
            <PresetChips multi options={toOpts(REVENUE_MODEL_PRESETS)} value={models} onChange={setModels} />
            <CoachNote tone="positive" className="mt-4">
              About {fmtDollarFull(monthlyRevenue)}/mo across {revenues.length} source{revenues.length !== 1 ? 's' : ''}. I&apos;ll track it against expenses to show your margin and runway.
            </CoachNote>
          </div>
        ) : null}

        {step.key === 'import' ? (
          <div className="mt-1">
            <h2 className="h-section">Import a business statement?</h2>
            <p className="body-text mt-1 text-sm">Optional. I&apos;ll auto-detect revenue, recurring costs, and tools. Or skip and add them yourself.</p>
            <div className="mt-5 rounded-xl border border-dashed border-[rgba(217,70,239,0.45)] bg-[rgba(217,70,239,0.08)] px-6 py-10 text-center">
              <Upload size={20} className="mx-auto text-[#d946ef]" />
              <p className="mt-2 text-sm text-[rgba(255,255,255,0.85)]">Drop a bank or accounting export, paste, or click to import</p>
              <p className="meta-text mt-1">PDF · CSV · QBO · processed on-device, nothing is saved to the cloud</p>
            </div>
            <CoachNote className="mt-4">No export handy? Skip it — you can import anytime from Transactions.</CoachNote>
          </div>
        ) : null}

        {step.key === 'expenses' ? (
          <div className="mt-1">
            <h2 className="h-section">What are the operating expenses?</h2>
            <p className="body-text mt-1 text-sm">Tap the ones you pay. Add amounts later.</p>
            <PresetChips multi options={expenseOptions} value={expenses} onChange={setExpenses} className="mt-5" />
            <AddInline open={addingExpense} setOpen={setAddingExpense} draft={draftExpense} setDraft={setDraftExpense} onAdd={addExpense} presets={EXPENSE_PRESETS} fieldKey="bill" placeholder="Name a cost — e.g. Warehouse, Legal" label="Add category" />
            {expenses.length > 0 ? (
              <div className="mt-5">
                <p className="meta-text mb-2 uppercase tracking-wide">Fixed or varies each month?</p>
                <div className="space-y-2">
                  {expenses.map((e) => (
                    <div key={e} className="flex items-center justify-between gap-3 rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] px-3.5 py-2">
                      <span className="truncate text-sm text-white">{e}</span>
                      <KindPick kind={kindOf(e)} onPick={(k) => setKind(e, k)} />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            <CoachNote className="mt-4">Picked {expenses.length}. Mark which vary month to month — I&apos;ll budget those by their recent average.</CoachNote>
          </div>
        ) : null}

        {step.key === 'team' ? (
          <div className="mt-1">
            <h2 className="h-section">Who&apos;s on the team?</h2>
            <p className="body-text mt-1 text-sm">Headcount you pay. This sets up Payroll for staff and vendors.</p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <CountField label="Employees" hint="On payroll (W-2)" value={employees} onChange={setEmployees} />
              <CountField label="Contractors" hint="1099 / vendors" value={contractors} onChange={setContractors} />
            </div>
            <CoachNote className="mt-4">
              {employees + contractors > 0
                ? `I'll set up Payroll to track ${employees} employee${employees !== 1 ? 's' : ''} and ${contractors} contractor${contractors !== 1 ? 's' : ''}, and keep payroll taxes and 1099s on your radar.`
                : "No team yet? No problem. Add people anytime and I'll start tracking payroll then."}
            </CoachNote>
          </div>
        ) : null}

        {step.key === 'tools' ? (
          <div className="mt-1">
            <h2 className="h-section">Which tools do you pay for?</h2>
            <p className="body-text mt-1 text-sm">Software and services. I&apos;ll watch for price hikes and unused seats.</p>
            <PresetChips multi options={toolOptions} value={tools} onChange={setTools} className="mt-5" />
            <AddInline open={addingTool} setOpen={setAddingTool} draft={draftTool} setDraft={setDraftTool} onAdd={addTool} presets={TOOL_PRESETS} fieldKey="subscription" placeholder="Name a tool — e.g. Linear, Twilio" label="Add tool" />
            <CoachNote className="mt-4">{tools.length} selected. I&apos;ll flag any with no recent activity so you can trim seats.</CoachNote>
          </div>
        ) : null}

        {step.key === 'goal' ? (
          <div className="mt-1">
            <h2 className="h-section">Your first business goal</h2>
            <p className="body-text mt-1 text-sm">Pick something to work toward — I&apos;ll plan around it.</p>
            <PresetChips options={goalOptions} value={goalName} onChange={setGoalName} className="mt-5" />
            <AddInline open={addingGoal} setOpen={setAddingGoal} draft={draftGoal} setDraft={setDraftGoal} onAdd={addGoal} presets={GOAL_PRESETS} fieldKey="goal" placeholder="Name a goal — e.g. Buy a delivery van" label="Add a goal" />
            <div className="mt-5 grid gap-6 sm:grid-cols-2">
              <div>
                <p className="meta-text mb-2">Target amount</p>
                <MoneyDial value={goalTarget} onChange={setGoalTarget} min={0} max={1000000} />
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
            <p className="body-text mt-1 text-sm">Your business at a glance — change anything by tapping a step above.</p>

            <div className="mt-5 grid gap-4 sm:grid-cols-3">
              <MoneyCard tone="positive" padding="p-5">
                <p className="meta-text">Monthly revenue</p>
                <div className="mt-1">
                  <MoneyAmount value={monthlyRevenue} full size="base" tone="positive" suffix="/mo" />
                </div>
                <p className="meta-text mt-1">{revenues.length} source{revenues.length !== 1 ? 's' : ''}</p>
              </MoneyCard>
              <MoneyCard tone="negative" padding="p-5">
                <p className="meta-text">Operating expenses</p>
                <div className="mt-1">
                  <MoneyAmount value={monthlyExpenses} full size="base" tone="default" suffix="/mo" />
                </div>
                <p className="meta-text mt-1">Est. · {expenses.length} costs, {tools.length} tools</p>
              </MoneyCard>
              <MoneyCard tone={profitable ? 'magenta' : 'negative'} padding="p-5">
                <p className="meta-text">{profitable ? 'Monthly profit' : 'Monthly burn'}</p>
                <div className="mt-1">
                  <MoneyAmount value={Math.abs(net)} full size="base" tone="default" suffix="/mo" />
                </div>
                <p className="meta-text mt-1">{profitable ? `${marginPct}% margin` : 'Spending more than you bring in'}</p>
              </MoneyCard>
            </div>

            <div className="mt-4 rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="meta-text uppercase tracking-wide">Where revenue goes</p>
                <p className="text-xs font-medium text-[rgba(255,255,255,0.7)]">{profitable ? `${marginPct}% kept as profit` : 'Operating at a loss'}</p>
              </div>
              <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-[rgba(255,255,255,0.06)]">
                <div className="h-full bg-[#9e2a3b] transition-all" style={{ width: `${expPct}%` }} />
                <div className="h-full bg-[#d946ef] transition-all" style={{ width: `${profitPct}%` }} />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="flex items-center gap-1.5 text-xs text-[rgba(255,255,255,0.7)]">
                  <span className="h-2 w-2 rounded-full bg-[#9e2a3b]" /> Expenses {fmtDollarFull(monthlyExpenses)}
                </span>
                <span className="flex items-center gap-1.5 text-xs text-[rgba(255,255,255,0.7)]">
                  <span className="h-2 w-2 rounded-full bg-[#d946ef]" /> Profit {profitable ? fmtDollarFull(net) : '$0'}
                </span>
              </div>
            </div>

            <p className="meta-text mt-5 uppercase tracking-wide">Captured</p>
            <div className="mt-2 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="meta-text">Business</p>
                  <EditLink onClick={() => goTo('profile')} />
                </div>
                <p className="mt-0.5 text-sm font-medium text-white">
                  {name.trim() || 'Business'}
                  {entityLabel ? <span className="text-[rgba(255,255,255,0.45)]"> · {entityLabel}</span> : null}
                </p>
              </div>
              <div className="rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="meta-text">Revenue</p>
                  <EditLink onClick={() => goTo('revenue')} />
                </div>
                <p className="mt-0.5 text-sm font-medium text-white">
                  {fmtDollarFull(monthlyRevenue)}/mo
                  <span className="text-[rgba(255,255,255,0.45)]"> · {revenues.length} source{revenues.length !== 1 ? 's' : ''}</span>
                </p>
              </div>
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
                  <p className="meta-text">Tools</p>
                  <EditLink onClick={() => goTo('tools')} />
                </div>
                <p className="mt-0.5 text-sm text-white">{tools.length ? tools.join(', ') : 'None yet'}</p>
              </div>
              <div className="rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="meta-text">Operating expenses</p>
                  <EditLink onClick={() => goTo('expenses')} />
                </div>
                <p className="mt-0.5 text-sm text-white">{expenses.length ? expenses.join(', ') : 'None yet'}</p>
              </div>
              <div className="rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="meta-text">Team</p>
                  <EditLink onClick={() => goTo('team')} />
                </div>
                <p className="mt-0.5 text-sm text-white">
                  {employees} employee{employees !== 1 ? 's' : ''}, {contractors} contractor{contractors !== 1 ? 's' : ''}
                </p>
              </div>
            </div>

            <CoachNote tone={profitable ? 'positive' : 'caution'} className="mt-4">
              {profitable
                ? `Nice — after about ${fmtDollarFull(monthlyExpenses)}/mo in costs you're keeping roughly ${fmtDollarFull(net)}/mo. These are typical estimates; I'll sharpen them once you log real amounts and put the surplus toward ${goalName}.`
                : `Heads up — estimated costs of ${fmtDollarFull(monthlyExpenses)}/mo run a little ahead of revenue. We'll find room together once you add real numbers.`}
            </CoachNote>
          </div>
        ) : null}

        {step.key === 'done' ? (
          <div className="mt-1 py-6 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[rgba(45,212,191,0.16)]">
              <Check size={28} className="text-[#2dd4bf]" />
            </div>
            <h2 className="mt-4 text-2xl font-semibold text-white">{name.trim() || 'Business'} dashboard is ready</h2>
            <p className="body-text mx-auto mt-2 max-w-md text-sm">
              I&apos;ve got {fmtDollarFull(monthlyRevenue)}/mo revenue, {expenses.length} expense lines, {tools.length} tools, and your {goalName} goal. Switch between this and Personal from the dashboard menu anytime.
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
          {isLast ? 'Open my business dashboard' : 'Continue'}
          <ArrowRight size={15} />
        </button>
      </div>
        </div>
      </main>
    </div>
  )
}

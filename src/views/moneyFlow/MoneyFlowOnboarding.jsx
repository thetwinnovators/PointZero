import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Bot, Plus, X, Check, ArrowRight, ArrowLeft, Wand2, Wallet, Info, Sparkles,
} from 'lucide-react'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import {
  DEFAULT_APR, MEDIAN_BILLS, ASSUMED_MEDIAN_SALARY,
  annualizeIncome, monthlyIncome, project401kAt65,
} from '../../lib/money/onboardingDefaults.js'
import { syncOnboardingToModules } from '../../lib/moneyFlow/syncOnboardingToModules.js'

// ─── Constants ──────────────────────────────────────────────────────────────

const NAME = 'JENO'           // single-user tool — see flowmap_personal_tool memory
const TOTAL_STEPS = 6
const TEAL = '#2dd4bf'

const FREQUENCIES = [
  { value: 'weekly',      label: 'every week'    },
  { value: 'biweekly',    label: 'every 2 weeks' },
  { value: 'semimonthly', label: 'twice a month' },
  { value: 'monthly',     label: 'every month'   },
  { value: 'annual',      label: 'per year'      },
]

const BILL_CHIPS = [
  'Rent', 'Mortgage', 'Car payment', 'Insurance', 'Phone',
  'Internet', 'Streaming', 'Utilities', 'Gym', 'Other',
]

const DEBT_TYPES = [
  { type: 'credit-card',   label: 'Credit cards'  },
  { type: 'student-loan',  label: 'Student loans' },
  { type: 'auto-loan',     label: 'Auto loan'     },
  { type: 'personal-loan', label: 'Personal loan' },
  { type: 'medical',       label: 'Medical'       },
  { type: 'other',         label: 'Other'         },
]

const APR_QUICK_PICKS = [9, 15, 22]

const MATCH_FORMULAS = [
  '100% up to 3%',
  '50% up to 6%',
  '100% up to 4% then 50% to 6%',
  'Other',
  'I don’t know',
]

const VESTING_OPTIONS = [
  { value: 'immediate', label: 'Immediate' },
  { value: 'cliff',     label: 'Cliff'     },
  { value: 'graded',    label: 'Graded'    },
]

const GOAL_CHIPS = ['Emergency fund', 'Big purchase', 'Travel', 'Down payment']
const MAX_GOALS = 3

const SLIDERS = [
  { key: 'riskComfort', label: 'Risk comfort',  left: 'Very safe',         right: 'Very aggressive'  },
  { key: 'frugality',   label: 'Frugality',     left: 'I like to spend',   right: 'I like to save'   },
  { key: 'detailLevel', label: 'Detail level',  left: 'Just tell me what to do', right: 'Show me all the math' },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

function uid() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

function fmt(n) {
  const v = Number(n) || 0
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', maximumFractionDigits: 0,
  }).format(Math.round(v))
}

// Annualized net across primary + additional income sources.
function totalAnnualNet(income) {
  const primary = annualizeIncome(Number(income.net) || 0, income.frequency)
  const extra = (income.additionalSources || []).reduce(
    (sum, src) => sum + annualizeIncome(Number(src.net) || 0, src.frequency || 'biweekly'),
    0,
  )
  const bonus = income.hasBonus ? (Number(income.bonusAnnualEstimate) || 0) : 0
  return primary + extra + bonus
}

function monthlyBills(bills) {
  return (bills || []).reduce((sum, b) => sum + (Number(b.amount) || 0), 0)
}

function monthlyDebtMins(debts) {
  return (debts || []).reduce((sum, d) => sum + (Number(d.minPayment) || 0), 0)
}

// Rough monthly contribution implied by a goal target + date. No date → spread
// over 24 months as a neutral default so the conflict check still has a number.
function goalMonthly(goal) {
  const target = Number(goal.target) || 0
  if (target <= 0) return 0
  if (!goal.dueDate) return target / 24
  const months = Math.max(
    1,
    Math.round((new Date(goal.dueDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24 * 30.4)),
  )
  return target / months
}

// ─── Reusable bits ──────────────────────────────────────────────────────────

function ProgressDots({ current }) {
  return (
    <div className="flex items-center justify-center gap-2 mb-7" aria-label={`Step ${current} of ${TOTAL_STEPS}`}>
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

// FlowAI "message" bubble — light purple left-border, robot icon.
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

// FlowAI computed read-back ("That's about $X/month…").
function AiNote({ children, tone = 'info' }) {
  const palette = tone === 'warn'
    ? { bg: 'rgba(248,113,113,0.10)', border: 'rgba(248,113,113,0.28)', icon: '#f87171' }
    : { bg: 'rgba(45,212,191,0.08)', border: 'rgba(45,212,191,0.22)', icon: TEAL }
  return (
    <div
      className="flex items-start gap-2.5 rounded-xl px-4 py-3 mt-5 text-sm leading-relaxed text-[color:var(--color-text-secondary)]"
      style={{ background: palette.bg, border: `1px solid ${palette.border}` }}
    >
      <Sparkles size={14} style={{ color: palette.icon, marginTop: 2, flexShrink: 0 }} />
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
        {hint && <span className="block text-xs text-[color:var(--color-text-tertiary)] mt-0.5">{hint}</span>}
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

function SkipLink({ onClick, children = 'I don’t know' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors underline decoration-dotted underline-offset-2"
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

// ─── How It Works modal ───────────────────────────────────────────────────────

const HOW_IT_WORKS = [
  { step: '1', title: 'Your income', body: 'Take-home pay after tax. Add every source — salary, freelance, side income.' },
  { step: '2', title: 'Fixed bills', body: 'Rent, subscriptions, insurance — anything that hits every month on a schedule.' },
  { step: '3', title: 'Debt', body: 'Credit cards, loans, anything with a balance. We calculate your fastest payoff path.' },
  { step: '4', title: 'Long-term accounts', body: '401(k), IRA, investment accounts. Optional — helps us project your future money.' },
  { step: '5', title: 'Goals', body: 'Emergency fund, big purchase, travel. We slot these into your monthly budget.' },
  { step: '6', title: 'Your style', body: 'Risk comfort, frugality, detail level. Shapes how FlowAI talks to you about money.' },
]

function HowItWorksModal({ onClose }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(6px)' }}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-2xl p-6"
        style={{
          background: 'rgba(15,8,30,0.95)',
          border: '1px solid rgba(255,255,255,0.10)',
          boxShadow: '0 16px 40px rgba(0,0,0,0.55)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-[17px] font-semibold text-white/90">How it works</h2>
          <button
            onClick={onClose}
            className="p-1 rounded-lg transition-colors text-white/30 hover:text-white/70"
          >
            <X size={16} />
          </button>
        </div>

        <p className="text-[13px] text-white/50 mb-5 leading-relaxed">
          Six quick questions — all local, never sent anywhere. FlowAI uses your answers to give you a real monthly picture and personalised guidance.
        </p>

        <div className="space-y-3.5">
          {HOW_IT_WORKS.map(({ step, title, body }) => (
            <div key={step} className="flex gap-3">
              <span
                className="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold mt-0.5"
                style={{ background: 'rgba(45,212,191,0.15)', color: TEAL }}
              >
                {step}
              </span>
              <div>
                <p className="text-[13px] font-medium text-white/80 leading-snug">{title}</p>
                <p className="text-[12px] text-white/40 leading-relaxed mt-0.5">{body}</p>
              </div>
            </div>
          ))}
        </div>

        <p className="text-[11px] text-white/25 mt-5 text-center">
          🔒 All data stays on your device — no accounts, no cloud.
        </p>
      </div>
    </div>
  )
}

// ─── Step 1 — Income ──────────────────────────────────────────────────────────

function StepIncome({ income, set }) {
  const annual = totalAnnualNet(income)
  const monthly = monthlyIncome(annual)
  return (
    <>
      <AiMessage>Hey {NAME} — let&rsquo;s set this up. What&rsquo;s your take-home pay?</AiMessage>

      <div className="flex items-end gap-2">
        <CurrencyInput
          value={income.net}
          onChange={(v) => set({ net: v })}
          placeholder="0"
          className="flex-1"
          autoFocus
        />
        <select
          value={income.frequency}
          onChange={(e) => set({ frequency: e.target.value })}
          className="glass-input"
          style={{ minWidth: 150 }}
        >
          {FREQUENCIES.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
      </div>

      {/* ── Additional income sources ────────────────────────────────── */}
      {(income.additionalSources || []).length > 0 && (
        <div className="mt-3 space-y-2">
          {(income.additionalSources).map((src) => (
            <div key={src.id} className="flex items-end gap-2">
              <CurrencyInput
                value={src.net}
                onChange={(v) => set({
                  additionalSources: income.additionalSources.map(s =>
                    s.id === src.id ? { ...s, net: v } : s
                  ),
                })}
                className="flex-1"
                placeholder="0"
              />
              <select
                value={src.frequency}
                onChange={(e) => set({
                  additionalSources: income.additionalSources.map(s =>
                    s.id === src.id ? { ...s, frequency: e.target.value } : s
                  ),
                })}
                className="glass-input"
                style={{ minWidth: 140 }}
              >
                {FREQUENCIES.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
              </select>
              <button
                type="button"
                onClick={() => set({
                  additionalSources: income.additionalSources.filter(s => s.id !== src.id),
                })}
                className="p-1.5 rounded-lg transition-colors flex-shrink-0"
                style={{ color: 'rgba(255,255,255,0.25)' }}
                title="Remove"
                onMouseEnter={(e) => e.currentTarget.style.color = 'rgba(248,113,113,0.75)'}
                onMouseLeave={(e) => e.currentTarget.style.color = 'rgba(255,255,255,0.25)'}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => set({
          additionalSources: [
            ...(income.additionalSources || []),
            { id: uid(), net: 0, frequency: 'biweekly' },
          ],
        })}
        className="flex items-center gap-1.5 text-[13px] font-medium mt-3 transition-colors"
        style={{ color: TEAL }}
      >
        <Plus size={13} /> Add income source
      </button>

      <div className="mt-3 divide-y divide-[color:var(--color-border-subtle)]">
        <Toggle
          label="I get occasional bonuses or 1099 income"
          checked={income.hasBonus}
          onChange={(on) => set({ hasBonus: on, bonusAnnualEstimate: on ? income.bonusAnnualEstimate : 0 })}
        />
        {income.hasBonus && (
          <div className="py-3">
            <SectionLabel>Rough annual estimate</SectionLabel>
            <CurrencyInput
              value={income.bonusAnnualEstimate}
              onChange={(v) => set({ bonusAnnualEstimate: v })}
              placeholder="e.g. 5000"
            />
          </div>
        )}
      </div>

      {annual > 0 && (
        <AiNote>
          That works out to about <strong className="text-[color:var(--color-text-primary)]">{fmt(monthly)}/month</strong>.
          If that looks off, adjust the amount or switch the frequency above.
        </AiNote>
      )}
    </>
  )
}

// ─── Step 2 — Fixed Bills ───────────────────────────────────────────────────

const DUE_DAYS = [...Array.from({ length: 31 }, (_, i) => String(i + 1)), 'varies']

function StepBills({ bills, monthly, set }) {
  const selectedLabels = new Set((bills || []).map(b => b.label))
  const totalBills = monthlyBills(bills)
  const leftover = monthly - totalBills

  // Functional updates so rapid/batched chip taps always operate on the latest
  // list rather than a stale closure over `bills`.
  const toggleBill = (label) => set(prev => (prev || []).some(b => b.label === label)
    ? (prev || []).filter(b => b.label !== label)
    : [...(prev || []), { id: uid(), label, amount: 0, dueDay: '1', category: label.toLowerCase(), isAssumed: false }])
  const patchBill = (id, patch) => set(prev => (prev || []).map(b => b.id === id ? { ...b, ...patch } : b))

  return (
    <>
      <AiMessage>What do you pay every month, no matter what?</AiMessage>

      <div className="flex flex-wrap gap-2">
        {BILL_CHIPS.map(label => (
          <Chip key={label} active={selectedLabels.has(label)} onClick={() => toggleBill(label)}>
            {label}
          </Chip>
        ))}
      </div>

      {(bills || []).length > 0 && (
        <div className="mt-5 space-y-3">
          {bills.map(bill => (
            <div key={bill.id} className="flex items-center gap-2">
              <span className="text-sm text-[color:var(--color-text-primary)] w-28 flex-shrink-0 flex items-center gap-1">
                {bill.label}
                {bill.isAssumed && <span title="Estimated from US median" style={{ color: TEAL }}>~</span>}
              </span>
              <CurrencyInput
                value={bill.amount}
                onChange={(v) => patchBill(bill.id, { amount: v, isAssumed: false })}
                className="flex-1"
              />
              <select
                value={bill.dueDay}
                onChange={(e) => patchBill(bill.id, { dueDay: e.target.value })}
                className="glass-input"
                style={{ minWidth: 110 }}
                title="Due day"
              >
                {DUE_DAYS.map(d => (
                  <option key={d} value={d}>{d === 'varies' ? 'Varies' : `Day ${d}`}</option>
                ))}
              </select>
              {bill.amount === 0 && MEDIAN_BILLS[bill.label] != null && (
                <SkipLink onClick={() => patchBill(bill.id, { amount: MEDIAN_BILLS[bill.label], isAssumed: true })}>
                  Use ~{fmt(MEDIAN_BILLS[bill.label])}
                </SkipLink>
              )}
            </div>
          ))}
        </div>
      )}

      {totalBills > 0 && (
        <AiNote>
          That&rsquo;s <strong className="text-[color:var(--color-text-primary)]">{fmt(totalBills)}/month</strong> in fixed bills.
          Leaves <strong className="text-[color:var(--color-text-primary)]">{fmt(leftover)}/month</strong> for everything else.
        </AiNote>
      )}
    </>
  )
}

// ─── Step 3 — Debt ────────────────────────────────────────────────────────────

function StepDebt({ debts, none, setNone, set }) {
  const byType = new Map((debts || []).map(d => [d.type, d]))
  const totalBalance = (debts || []).reduce((s, d) => s + (Number(d.balance) || 0), 0)
  const totalMins = monthlyDebtMins(debts)

  const toggleType = (type) => set(prev => (prev || []).some(d => d.type === type)
    ? (prev || []).filter(d => d.type !== type)
    : [...(prev || []), { id: uid(), type, balance: 0, apr: 0, minPayment: 0, isAssumed: false }])
  const patchDebt = (id, patch) => set(prev => (prev || []).map(d => d.id === id ? { ...d, ...patch } : d))

  return (
    <>
      <AiMessage>Any debt? Be honest — this is just for you.</AiMessage>

      <div className="flex flex-wrap gap-2">
        {DEBT_TYPES.map(({ type, label }) => (
          <Chip
            key={type}
            active={byType.has(type)}
            onClick={() => { setNone(false); toggleType(type) }}
          >
            {label}
          </Chip>
        ))}
        <Chip
          active={none}
          onClick={() => { setNone(true); set([]) }}
        >
          None
        </Chip>
      </div>

      {!none && (debts || []).length > 0 && (
        <div className="mt-5 space-y-4">
          {debts.map(debt => {
            const meta = DEBT_TYPES.find(d => d.type === debt.type)
            return (
              <div
                key={debt.id}
                className="rounded-xl p-3.5"
                style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
              >
                <p className="text-sm font-medium text-[color:var(--color-text-primary)] mb-2.5 flex items-center gap-1">
                  {meta?.label || debt.type}
                  {debt.isAssumed && <span title="Estimated APR" style={{ color: TEAL }}>~</span>}
                </p>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <SectionLabel>Balance</SectionLabel>
                    <CurrencyInput value={debt.balance} onChange={(v) => patchDebt(debt.id, { balance: v })} />
                  </div>
                  <div>
                    <SectionLabel>Min / month</SectionLabel>
                    <CurrencyInput value={debt.minPayment} onChange={(v) => patchDebt(debt.id, { minPayment: v })} />
                  </div>
                  <div>
                    <SectionLabel>APR</SectionLabel>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        value={debt.apr === 0 ? '' : debt.apr}
                        onChange={(e) => patchDebt(debt.id, { apr: e.target.value === '' ? 0 : Number(e.target.value), isAssumed: false })}
                        placeholder="0"
                        className="glass-input w-full pr-7"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[color:var(--color-text-tertiary)] text-sm pointer-events-none">%</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 mt-2.5 flex-wrap">
                  {APR_QUICK_PICKS.map(pct => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => patchDebt(debt.id, { apr: pct, isAssumed: false })}
                      className="px-2.5 py-1 rounded-md text-xs font-medium transition-colors"
                      style={{ background: 'var(--color-bg-glass-strong)', color: 'var(--color-text-secondary)' }}
                    >
                      {pct}%
                    </button>
                  ))}
                  <SkipLink onClick={() => patchDebt(debt.id, { apr: DEFAULT_APR[debt.type] ?? 15, isAssumed: true })} />
                </div>
              </div>
            )
          })}
        </div>
      )}

      {!none && totalBalance > 0 && (
        <AiNote>
          Total: <strong className="text-[color:var(--color-text-primary)]">{fmt(totalBalance)}</strong> across {(debts || []).length} account{(debts || []).length === 1 ? '' : 's'}.
          Combined minimums: <strong className="text-[color:var(--color-text-primary)]">{fmt(totalMins)}/month</strong>.
        </AiNote>
      )}
    </>
  )
}

// ─── Step 4 — Retirement & Investments ──────────────────────────────────────

function AccountToggle({ enabled, onToggle, label, children }) {
  return (
    <div
      className="rounded-xl p-3.5"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      <Toggle label={label} checked={enabled} onChange={onToggle} />
      {enabled && children && <div className="mt-2 pt-1">{children}</div>}
    </div>
  )
}

function StepRetirement({ retirement, set }) {
  const r = retirement
  const k = r.fourOhOneK
  const patch401k = (p) => set({ fourOhOneK: { ...k, ...p } })

  // Teaser projection — uses current 401k balance, contribution %, and assumes
  // the employer match adds roughly the contribution again (rough = teaser).
  const projection = useMemo(() => {
    if (!k.enabled || (!k.balance && !k.contribPct)) return null
    // Without salary we approximate annual contribution from % of a ~$60k median.
    const assumedSalary = ASSUMED_MEDIAN_SALARY
    const annualContrib = (Number(k.contribPct) || 0) / 100 * assumedSalary
    const employerMatch = annualContrib * 0.5
    return project401kAt65(Number(k.balance) || 0, annualContrib, employerMatch)
  }, [k.enabled, k.balance, k.contribPct])

  return (
    <>
      <AiMessage>What&rsquo;s set up for the long term?</AiMessage>

      <div className="space-y-3">
        <AccountToggle label="401(k)" enabled={k.enabled} onToggle={(on) => patch401k({ enabled: on })}>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <SectionLabel>Current balance</SectionLabel>
              <CurrencyInput value={k.balance} onChange={(v) => patch401k({ balance: v })} />
            </div>
            <div>
              <SectionLabel>Contribution %</SectionLabel>
              <div className="relative">
                <input
                  type="number" min="0" max="100"
                  value={k.contribPct === 0 ? '' : k.contribPct}
                  onChange={(e) => patch401k({ contribPct: e.target.value === '' ? 0 : Number(e.target.value) })}
                  placeholder="0"
                  className="glass-input w-full pr-7"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[color:var(--color-text-tertiary)] text-sm pointer-events-none">%</span>
              </div>
            </div>
          </div>
          <SectionLabel>Employer match</SectionLabel>
          <select
            value={k.matchFormula}
            onChange={(e) => patch401k({ matchFormula: e.target.value })}
            className="glass-input w-full"
          >
            <option value="">Select a match formula…</option>
            {MATCH_FORMULAS.map(f => <option key={f} value={f}>{f}</option>)}
          </select>
          <SectionLabel>Vesting</SectionLabel>
          <div className="flex gap-2">
            {VESTING_OPTIONS.map(v => (
              <Chip key={v.value} active={k.vesting === v.value} onClick={() => patch401k({ vesting: v.value })}>
                {v.label}
              </Chip>
            ))}
          </div>
        </AccountToggle>

        <AccountToggle
          label="Roth IRA"
          enabled={r.rothIra.enabled}
          onToggle={(on) => set({ rothIra: { ...r.rothIra, enabled: on } })}
        >
          <SectionLabel>Contributions this year to date</SectionLabel>
          <CurrencyInput
            value={r.rothIra.ytdContrib}
            onChange={(v) => set({ rothIra: { ...r.rothIra, ytdContrib: v } })}
          />
        </AccountToggle>

        <AccountToggle
          label="Traditional IRA"
          enabled={r.tradIra.enabled}
          onToggle={(on) => set({ tradIra: { ...r.tradIra, enabled: on } })}
        >
          <SectionLabel>Current balance</SectionLabel>
          <CurrencyInput
            value={r.tradIra.balance}
            onChange={(v) => set({ tradIra: { ...r.tradIra, balance: v } })}
          />
        </AccountToggle>

        <AccountToggle
          label="Taxable brokerage"
          enabled={r.taxableBrokerage.enabled}
          onToggle={(on) => set({ taxableBrokerage: { ...r.taxableBrokerage, enabled: on } })}
        >
          <SectionLabel>Current balance</SectionLabel>
          <CurrencyInput
            value={r.taxableBrokerage.balance}
            onChange={(v) => set({ taxableBrokerage: { ...r.taxableBrokerage, balance: v } })}
          />
        </AccountToggle>

        <AccountToggle
          label="HSA"
          enabled={r.hsa.enabled}
          onToggle={(on) => set({ hsa: { ...r.hsa, enabled: on } })}
        >
          <SectionLabel>Current balance</SectionLabel>
          <CurrencyInput
            value={r.hsa.balance}
            onChange={(v) => set({ hsa: { ...r.hsa, balance: v } })}
          />
        </AccountToggle>
      </div>

      {projection != null && projection > 0 && (
        <AiNote>
          Rough math: future you at 65 could have around{' '}
          <strong className="text-[color:var(--color-text-primary)]">{fmt(projection)}</strong> in this 401(k),
          assuming 7%/yr. We&rsquo;ll refine this once we know your salary.
        </AiNote>
      )}
    </>
  )
}

// ─── Step 5 — Goals ───────────────────────────────────────────────────────────

const PRIORITIES = ['high', 'medium', 'low']

function StepGoals({ goals, monthlyAvailable, set }) {
  const used = new Set((goals || []).map(g => g.label))
  const atMax = (goals || []).length >= MAX_GOALS

  const addGoal = (label) => set(prev => {
    const cur = prev || []
    if (cur.length >= MAX_GOALS) return cur
    return [...cur, { id: uid(), label, target: 0, dueDate: '', priority: 'medium', monthlyNeeded: 0 }]
  })
  const patchGoal = (id, patch) => set(prev => (prev || []).map(g => {
    if (g.id !== id) return g
    const next = { ...g, ...patch }
    next.monthlyNeeded = Math.round(goalMonthly(next))
    return next
  }))
  const removeGoal = (id) => set(prev => (prev || []).filter(g => g.id !== id))

  const combinedMonthly = (goals || []).reduce((s, g) => s + goalMonthly(g), 0)
  const conflict = combinedMonthly > monthlyAvailable && monthlyAvailable >= 0

  return (
    <>
      <AiMessage>What&rsquo;s the money for, beyond bills?</AiMessage>

      <div className="flex flex-wrap gap-2">
        {GOAL_CHIPS.map(label => (
          <Chip
            key={label}
            active={used.has(label)}
            onClick={() => used.has(label)
              ? removeGoal((goals || []).find(g => g.label === label)?.id)
              : addGoal(label)}
          >
            {label}
          </Chip>
        ))}
        <button
          type="button"
          disabled={atMax}
          onClick={() => addGoal('Custom goal')}
          className="px-3.5 py-2 rounded-full text-sm font-medium transition-all duration-150 flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-secondary)' }}
        >
          <Plus size={13} /> Other
        </button>
      </div>

      {atMax && (
        <p className="text-xs text-[color:var(--color-text-tertiary)] mt-2">Max {MAX_GOALS} goals during setup — you can add more later.</p>
      )}

      {(goals || []).length > 0 && (
        <div className="mt-5 space-y-3">
          {goals.map(goal => (
            <div
              key={goal.id}
              className="rounded-xl p-3.5"
              style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
            >
              <div className="flex items-center gap-2 mb-2.5">
                <input
                  type="text"
                  value={goal.label}
                  onChange={(e) => patchGoal(goal.id, { label: e.target.value })}
                  className="glass-input flex-1 text-sm font-medium"
                />
                <button
                  type="button"
                  onClick={() => removeGoal(goal.id)}
                  className="p-1.5 rounded-md text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)] transition-colors"
                  aria-label="Remove goal"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <SectionLabel>Target amount</SectionLabel>
                  <CurrencyInput value={goal.target} onChange={(v) => patchGoal(goal.id, { target: v })} />
                </div>
                <div>
                  <SectionLabel>Target date</SectionLabel>
                  <input
                    type="date"
                    value={goal.dueDate || ''}
                    onChange={(e) => patchGoal(goal.id, { dueDate: e.target.value })}
                    className="glass-input w-full"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 mt-2.5">
                <div className="flex gap-1.5">
                  {PRIORITIES.map(p => (
                    <Chip key={p} active={goal.priority === p} onClick={() => patchGoal(goal.id, { priority: p })}>
                      {p}
                    </Chip>
                  ))}
                </div>
                {goal.dueDate
                  ? null
                  : <SkipLink onClick={() => patchGoal(goal.id, { dueDate: '' })}>no date</SkipLink>}
              </div>
            </div>
          ))}
        </div>
      )}

      {combinedMonthly > 0 && (
        <AiNote tone={conflict ? 'warn' : 'info'}>
          Your {(goals || []).length} goal{(goals || []).length === 1 ? '' : 's'} need{(goals || []).length === 1 ? 's' : ''}{' '}
          <strong className="text-[color:var(--color-text-primary)]">{fmt(combinedMonthly)}/month</strong> combined,
          {conflict
            ? <> but you have <strong className="text-[color:var(--color-text-primary)]">{fmt(monthlyAvailable)}/month</strong> available. We can stretch the timelines later.</>
            : <> and you have <strong className="text-[color:var(--color-text-primary)]">{fmt(monthlyAvailable)}/month</strong> available. That works.</>}
        </AiNote>
      )}
    </>
  )
}

// ─── Step 6 — Money Personality ─────────────────────────────────────────────

function StepPersonality({ personality, set }) {
  return (
    <>
      <AiMessage>Last thing — how do you like to handle money decisions?</AiMessage>

      <div className="space-y-6">
        {SLIDERS.map(s => (
          <div key={s.key}>
            <p className="text-sm font-medium text-[color:var(--color-text-primary)] mb-2">{s.label}</p>
            <input
              type="range"
              min="1" max="5" step="1"
              value={personality[s.key]}
              onChange={(e) => set({ [s.key]: Number(e.target.value) })}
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

      <div className="mt-6">
        <SectionLabel>Anything else FlowAI should know?</SectionLabel>
        <textarea
          value={personality.freeNote}
          onChange={(e) => set({ freeNote: e.target.value.slice(0, 500) })}
          maxLength={500}
          rows={3}
          placeholder="Optional — totally up to you."
          className="glass-input w-full resize-none"
        />
        <p className="text-xs text-[color:var(--color-text-tertiary)] text-right mt-1">
          {personality.freeNote.length}/500
        </p>
      </div>
    </>
  )
}

// ─── Completion ─────────────────────────────────────────────────────────────

function Completion({ summary, onOpen }) {
  return (
    <div className="text-center">
      <span
        className="inline-flex rounded-2xl p-3 mb-5"
        style={{ background: 'rgba(45,212,191,0.12)' }}
      >
        <Wand2 size={26} style={{ color: TEAL }} />
      </span>
      <h2 className="text-xl font-semibold text-[color:var(--color-text-primary)] mb-5">
        All set, {NAME}. Here&rsquo;s what we know:
      </h2>

      <ul className="text-left space-y-2.5 max-w-sm mx-auto mb-8">
        {[
          [`${fmt(summary.monthlyNet)} net take-home`, 'per month'],
          [`${fmt(summary.monthlyBills)} fixed bills`, 'per month'],
          [`${fmt(summary.leftover)} left`, 'for spending, saving, investing each month'],
          [`${summary.debtCount} debt${summary.debtCount === 1 ? '' : 's'}`, `totaling ${fmt(summary.debtTotal)}`],
          [`${summary.retirementCount} retirement account${summary.retirementCount === 1 ? '' : 's'}`, ''],
          [`${summary.goalCount} goal${summary.goalCount === 1 ? '' : 's'}`, ''],
        ].map(([primary, secondary], i) => (
          <li key={i} className="flex items-start gap-2.5 text-sm">
            <span className="mt-1.5 flex-shrink-0 rounded-full" style={{ width: 5, height: 5, background: TEAL }} />
            <span className="text-[color:var(--color-text-primary)]">
              <strong>{primary}</strong>
              {secondary && <span className="text-[color:var(--color-text-secondary)]"> {secondary}</span>}
            </span>
          </li>
        ))}
      </ul>

      <button onClick={onOpen} className="btn btn-teal w-full justify-center text-base py-3">
        Open Money Flow <ArrowRight size={16} />
      </button>
    </div>
  )
}

// ─── Validation per step ──────────────────────────────────────────────────────
// Anti-pattern #118 — no skipping. Next is disabled until required fields are
// filled. "I don't know" links apply a default (isAssumed=true) so the user can
// always proceed without leaving a hard-required field blank.

function canAdvance(step, d) {
  switch (step) {
    case 1:
      return totalAnnualNet(d.income) > 0
    case 2:
      // Need at least one bill, and every selected bill must have an amount.
      return (d.bills || []).length > 0 && d.bills.every(b => Number(b.amount) > 0)
    case 3:
      // Either explicitly "None", or every selected debt has a balance.
      if (d.none) return true
      return (d.debts || []).length > 0 && d.debts.every(x => Number(x.balance) > 0)
    case 4:
      // Optional step — long-term accounts are not mandatory.
      return true
    case 5:
      // Goals optional, but any added goal needs a target amount.
      return (d.goals || []).every(g => Number(g.target) > 0)
    case 6:
      return true
    default:
      return true
  }
}

// ─── Main component ─────────────────────────────────────────────────────────

export default function MoneyFlowOnboarding() {
  const navigate = useNavigate()
  const stored = useStoreSelector(s => s.moneyFlowOnboarding)
  const actions = useStoreActions()
  const { setMoneyFlowOnboarding } = actions

  // Local working copy — keeps typing snappy and lets us validate before
  // committing each step to the store. Seeded once from the persisted slice.
  const [draft, setDraft] = useState(() => ({
    income: { ...stored.income, additionalSources: [...(stored.income.additionalSources || [])] },
    bills: [...(stored.bills || [])],
    debts: [...(stored.debts || [])],
    // `none` is derived UI state: an explicit "None" selection on step 3.
    none: (stored.debts || []).length === 0 && !!stored.startedAt,
    retirement: structuredCloneSafe(stored.retirement),
    goals: [...(stored.goals || [])],
    personality: { ...stored.personality },
  }))
  const [step, setStep] = useState(() => stored.currentStep || 1)
  const [done, setDone] = useState(false)
  const [howOpen, setHowOpen] = useState(false)

  // Stamp startedAt the first time the wizard mounts for a fresh user.
  useEffect(() => {
    if (!stored.startedAt) {
      setMoneyFlowOnboarding({ startedAt: new Date().toISOString() })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const setIncome  = (patch) => setDraft(d => ({ ...d, income: { ...d.income, ...patch } }))
  const setBills   = (next)  => setDraft(d => ({ ...d, bills: typeof next === 'function' ? next(d.bills) : next }))
  const setDebts   = (next)  => setDraft(d => ({ ...d, debts: typeof next === 'function' ? next(d.debts) : next }))
  const setNone    = (v)     => setDraft(d => ({ ...d, none: v }))
  const setRetire  = (patch) => setDraft(d => ({ ...d, retirement: { ...d.retirement, ...patch } }))
  const setGoals   = (next)  => setDraft(d => ({ ...d, goals: typeof next === 'function' ? next(d.goals) : next }))
  const setPers    = (patch) => setDraft(d => ({ ...d, personality: { ...d.personality, ...patch } }))

  const annualNet = totalAnnualNet(draft.income)
  const monthlyNet = monthlyIncome(annualNet)
  const billsTotal = monthlyBills(draft.bills)
  const leftover = monthlyNet - billsTotal - monthlyDebtMins(draft.debts)

  // Persist the current draft slice (used on every step transition and finish).
  const commit = (extra = {}) => {
    setMoneyFlowOnboarding({
      income: draft.income,
      bills: draft.bills,
      debts: draft.none ? [] : draft.debts,
      retirement: draft.retirement,
      goals: draft.goals,
      personality: draft.personality,
      ...extra,
    })
  }

  const goNext = () => {
    if (step === TOTAL_STEPS) {
      finish()
      return
    }
    const next = step + 1
    commit({ currentStep: next })
    setStep(next)
  }

  const goBack = () => {
    const prev = Math.max(1, step - 1)
    commit({ currentStep: prev })
    setStep(prev)
  }

  const finish = () => {
    const completedAt = new Date().toISOString()
    commit({ completedAt, currentStep: TOTAL_STEPS })
    // Push onboarding data into module state slices (goals, invest accounts,
    // budget caps). Pass the draft directly so timing is deterministic —
    // no reliance on the React store selector having re-rendered yet.
    syncOnboardingToModules(
      { ...draft, debts: draft.none ? [] : draft.debts, completedAt, syncedToModulesAt: null },
      actions,
    )
    setDone(true)
  }

  const retirementCount = useMemo(() => {
    const r = draft.retirement
    return [r.fourOhOneK.enabled, r.rothIra.enabled, r.tradIra.enabled, r.taxableBrokerage.enabled, r.hsa.enabled]
      .filter(Boolean).length
  }, [draft.retirement])

  const debtTotal = (draft.none ? [] : draft.debts).reduce((s, d) => s + (Number(d.balance) || 0), 0)

  return (
    <>
    {howOpen && <HowItWorksModal onClose={() => setHowOpen(false)} />}
    <div className="flex flex-col min-h-full">
      {/* Page header — matches Flow Academy / Documents style */}
      <div className="px-6 pt-6 pb-1 flex-shrink-0">
        <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
          <Wallet size={20} className="text-teal-400" aria-hidden="true" /> Money Flow
        </h1>
      </div>

      {/* Card area — dots backdrop kept, centred in the page */}
      <div className="relative flex flex-1 items-start justify-center px-4 pt-6 pb-8 overflow-hidden">
        {/* Dotted canvas backdrop — kept per user request */}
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
          <div className="canvas-card in-view p-8" style={{ backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }}>
            {done ? (
              <Completion
                summary={{
                  monthlyNet,
                  monthlyBills: billsTotal,
                  leftover,
                  debtCount: (draft.none ? [] : draft.debts).length,
                  debtTotal,
                  retirementCount,
                  goalCount: (draft.goals || []).length,
                }}
                onOpen={() => navigate('/money-flow')}
              />
            ) : (
              <>
                {/* Progress dots + how it works button */}
                <div className="relative">
                  <ProgressDots current={step} />
                  <button
                    type="button"
                    onClick={() => setHowOpen(true)}
                    className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-1 text-[11px] transition-colors"
                    style={{ color: 'rgba(255,255,255,0.30)' }}
                    onMouseEnter={(e) => e.currentTarget.style.color = TEAL}
                    onMouseLeave={(e) => e.currentTarget.style.color = 'rgba(255,255,255,0.30)'}
                  >
                    <Info size={12} /> How it works
                  </button>
                </div>

                <div className="min-h-[280px]">
                  {step === 1 && <StepIncome income={draft.income} set={setIncome} />}
                  {step === 2 && <StepBills bills={draft.bills} monthly={monthlyNet} set={setBills} />}
                  {step === 3 && <StepDebt debts={draft.debts} none={draft.none} setNone={setNone} set={setDebts} />}
                  {step === 4 && <StepRetirement retirement={draft.retirement} set={setRetire} />}
                  {step === 5 && <StepGoals goals={draft.goals} monthlyAvailable={leftover} set={setGoals} />}
                  {step === 6 && <StepPersonality personality={draft.personality} set={setPers} />}
                </div>

                {/* Nav */}
                <div className="flex items-center justify-between mt-8 pt-5 border-t border-[color:var(--color-border-subtle)]">
                  {step > 1 ? (
                    <button onClick={goBack} className="btn">
                      <ArrowLeft size={15} /> Back
                    </button>
                  ) : <span />}
                  <button
                    onClick={goNext}
                    disabled={!canAdvance(step, draft)}
                    className="btn btn-teal disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {step === TOTAL_STEPS ? 'Finish' : 'Next'} <ArrowRight size={15} />
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
    </>
  )
}

// structuredClone isn't available in every target; fall back to JSON for the
// small, JSON-safe retirement object.
function structuredCloneSafe(obj) {
  try {
    return typeof structuredClone === 'function' ? structuredClone(obj) : JSON.parse(JSON.stringify(obj))
  } catch {
    return JSON.parse(JSON.stringify(obj))
  }
}

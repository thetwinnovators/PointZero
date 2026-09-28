// src/views/moneyFlow/v2/MoneyFinancePlan.jsx
//
// Finance Plan (Redesign Spec §8). Flow AI's monthly financial assessment
// (health score + key metrics + narrative), the REAL master-plan generator
// behind "Reanalyze" (redesign fix #5 — planGenerator was built, tested, and
// dead), a Monthly checklist, This Week events, and Long-Term projections.
//
// Two-column layout: left = Monthly analysis + Master plan; right = Monthly
// checklist + This week + Long-term. The "Open monthly review" button was
// removed: the MonthlyCheckIn flow only exists in the unrouted V1 tree, so the
// button could never do anything (and its "3 proposed adjustments" copy was
// fabricated).

import { useMemo, useState } from 'react'
import { CalendarDays, Check, RefreshCw } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import FlowRing from '../../../components/moneyFlow/v2/FlowRing.jsx'
import RailMessage from '../../../components/moneyFlow/v2/RailMessage.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import SampleBadge from '../../../components/moneyFlow/v2/SampleBadge.jsx'
import ScenariosPanel from '../../../components/moneyFlow/v2/ScenariosPanel.jsx'
import { useStoreSelector, useStoreActions, getState } from '../../../store/useStore.js'
import { computeFinanceHealth } from '../../../lib/money/financeHealth.js'
import { getPlaidNetWorth, getPlaidTransactions } from '../../../lib/money/plaidClient.js'
import { generatePlan } from '../../../lib/moneyFlow/planGenerator.js'
import { buildPlanInputsFromStore } from '../../../lib/moneyFlow/planInputs.js'
import { fmtDollarFull } from '../../../lib/money/format.js'

// Sample assessment — shown only when no bank is linked (badged as sample).
const ASSESSMENT = {
  score: 78,
  grade: 'Strong',
  stats: [
    { label: 'Savings rate', value: '28%', tone: 'positive' },
    { label: 'Emergency fund', value: '1.2 mo', sub: 'of 3–6 mo target', tone: 'caution' },
    { label: 'Total debt', value: '$25,800', sub: 'blended 8.1% APR', tone: 'default' },
    { label: 'Net worth', value: '+$2,140/mo', tone: 'positive' },
  ],
}
// Neutral sample narrative — no fabricated claims about the user's money.
const DEFAULT_NARRATIVE =
  'This is a sample assessment showing what your monthly analysis will look like. Link a bank or add your accounts, income, and bills, and Flow AI scores your real savings rate, emergency-fund runway, and debt picture — then keeps it updated as the numbers move.'
const STAT_TONE = { positive: '#2dd4bf', caution: '#c14a5c', default: '#ffffff' }
const MONTHS_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fmtMY = (d) => {
  const dt = new Date(d)
  return Number.isNaN(dt.getTime()) ? '' : `${MONTHS_ABBR[dt.getMonth()]} ${dt.getFullYear()}`
}
const fmtDMY = (d) => {
  const dt = new Date(d)
  return Number.isNaN(dt.getTime()) ? '' : `${MONTHS_ABBR[dt.getMonth()]} ${dt.getDate()}, ${dt.getFullYear()}`
}
const titleCase = (s) => String(s || '').replace(/\b\w/g, (c) => c.toUpperCase())

const CHECKLIST = [
  { id: 'save', label: 'Move $2,000 to savings', detail: '$1,560 of $2,000 so far', done: false },
  { id: 'debt', label: 'Pay $400 to the Chase card', detail: 'Auto-pay set for the 5th', done: true },
  { id: 'dining', label: 'Keep dining under $300', detail: '$126 spent — on track', done: false },
  { id: 'subs', label: 'Review subscriptions', detail: 'Flow AI flagged 2 unused', done: false },
  { id: 'k401', label: 'Confirm 401k contribution', detail: 'Still capturing the full match', done: true },
]
const WEEK = [
  { day: 'Mon', text: 'Bills due — $1,240' },
  { day: 'Wed', text: 'Payday — $2,600 in' },
  { day: 'Thu', text: 'Review streaming subs (Flow AI suggests cancelling 2)' },
  { day: 'Fri', text: 'Discretionary cap — $180 left' },
]
const LONG = ['Emergency fund full by Aug', 'Down payment by Mar 2027', 'Mortgage paid off Apr 2038']

const PHASE_LABEL = {
  1: 'Starter emergency fund',
  2: '401(k) match',
  3: 'Debt minimums',
  4: 'High-interest payoff',
  5: 'Remaining debt',
  6: 'Tax-advantaged investing',
  7: 'Goals',
}

export default function MoneyFinancePlan() {
  const [checked, setChecked] = useState({})

  // Live assessment from linked accounts + transactions; sample when unlinked.
  const live = useMemo(() => computeFinanceHealth(), [])
  const nwLinked = useMemo(() => getPlaidNetWorth().linked, [])
  const assessment = live || ASSESSMENT
  const narrative = live?.narrative || DEFAULT_NARRATIVE
  const gradeColor = assessment.score >= 62 ? '#5eead4' : assessment.score >= 42 ? '#fbbf24' : '#c14a5c'
  const storeGoals = useStoreSelector((s) => s.moneyFlowGoals) || []

  // ── Master plan — the real generator (redesign fix #5) ────────────────────
  const advisorPlan = useStoreSelector((s) => s.moneyFlowAdvisorPlan)
  const onboarding = useStoreSelector((s) => s.moneyFlowOnboarding)
  const billsSlice = useStoreSelector((s) => s.moneyFlowBills)
  const { setMoneyFlowAdvisorPlan } = useStoreActions()
  const planInputs = useMemo(
    () => buildPlanInputsFromStore({ moneyFlowOnboarding: onboarding, moneyFlowBills: billsSlice, moneyFlowGoals: storeGoals }),
    [onboarding, billsSlice, storeGoals],
  )
  const incomeMissing = planInputs.status === 'no_data'

  const reanalyze = () => {
    if (incomeMissing) return
    // Read the freshest state at click time; generatePlan is pure + synchronous.
    const inputs = buildPlanInputsFromStore(getState())
    if (inputs.status !== 'ok') return
    setMoneyFlowAdvisorPlan(generatePlan(inputs.profile, inputs.goals))
  }

  const longItems = useMemo(() => {
    const nw = getPlaidNetWorth()
    if (!nw.linked) return LONG
    const items = storeGoals.map(
      (g) => `${titleCase(g.label)}: ${fmtDollarFull(g.target)} target${g.targetDate ? ` by ${fmtMY(g.targetDate)}` : ''}`,
    )
    if (nw.debts > 0) items.push(`Pay down ${fmtDollarFull(nw.debts)} across ${nw.accounts.filter((a) => a.value < 0).length} debt accounts`)
    return items.length ? items : LONG
  }, [storeGoals])

  // Checklist + "this week" derived from real metrics when linked.
  const checklist = useMemo(() => {
    if (!live) return CHECKLIST
    const items = []
    if (live.efMonths < 3) items.push({ id: 'ef', label: 'Build emergency fund to 3 months', detail: `${live.efMonths.toFixed(1)} mo of runway now`, done: false })
    if (live.consumerDebt > 0) items.push({ id: 'debt', label: `Pay down ${fmtDollarFull(live.consumerDebt)} in card debt`, detail: 'Target the highest-rate card first', done: false })
    storeGoals.slice(0, 2).forEach((g) => items.push({ id: `goal_${g.id}`, label: `Save toward ${titleCase(g.label)}`, detail: `${fmtDollarFull(g.target)} target`, done: false }))
    if (live.savingsRate < 0.15) items.push({ id: 'rate', label: 'Lift your savings rate toward 15%', detail: `about ${Math.round(live.savingsRate * 100)}% now`, done: false })
    items.push({ id: 'subs', label: 'Review recurring subscriptions', detail: 'Trim anything you no longer use', done: false })
    return items
  }, [live, storeGoals])
  const taskDone = (item) => (item.id in checked ? checked[item.id] : item.done)
  const doneCount = checklist.filter(taskDone).length

  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const weekItems = useMemo(() => {
    if (!live) return WEEK
    const recent = getPlaidTransactions().slice(0, 4)
    if (!recent.length) return WEEK
    return recent.map((t) => {
      const d = new Date(t.date)
      const amt = Number(t.amount) || 0
      return { day: Number.isNaN(d.getTime()) ? '' : WD[d.getDay()], text: `${t.name} · ${amt > 0 ? '−' : '+'}${fmtDollarFull(Math.abs(amt))}` }
    })
  }, [live])
  const weekTitle = live ? 'Recent activity' : 'This week'
  const toggle = (item) => setChecked((c) => ({ ...c, [item.id]: !(item.id in c ? c[item.id] : item.done) }))

  const planItems = Array.isArray(advisorPlan?.items) ? advisorPlan.items : []

  return (
    <div className="space-y-8">
      <SectionHeader overline="Finance plan" title="Your plan" subtitle="Adapts as your numbers move." />

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        {/* Left column: monthly analysis + the real master plan */}
        <div className="space-y-6">
          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="meta-text flex items-center gap-2 uppercase tracking-wide">
                Monthly analysis
                {!live ? <SampleBadge /> : null}
              </p>
              <button
                type="button"
                onClick={reanalyze}
                disabled={incomeMissing}
                title={incomeMissing ? 'Add your income first — the plan only runs on numbers you entered.' : 'Run the plan generator on your current numbers'}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.24)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw size={14} />
                Reanalyze my finances
              </button>
            </div>
            <MoneyCard>
              <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
                <div className="flex items-center justify-center sm:shrink-0 sm:border-r sm:border-[rgba(255,255,255,0.08)] sm:pr-6">
                  <div className="relative shrink-0" style={{ width: 140, height: 140 }}>
                    <FlowRing value={assessment.score} variant="full" size="lg" color="teal" ariaLabel={`Health score ${assessment.score} of 100`} />
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="meta-text leading-none">Health score</span>
                      <span className="money mt-1 text-4xl font-semibold leading-none text-white">{assessment.score}</span>
                      <span className="mt-1.5 text-sm font-medium" style={{ color: gradeColor }}>{assessment.grade}</span>
                    </div>
                  </div>
                </div>
                <div className="grid flex-1 grid-cols-2 gap-x-6 gap-y-4">
                  {assessment.stats.map((s) => (
                    <div key={s.label}>
                      <p className="meta-text">{s.label}</p>
                      <p className="money mt-0.5 text-lg font-medium" style={{ color: STAT_TONE[s.tone] }}>
                        {s.value}
                      </p>
                      {s.sub ? <p className="meta-text">{s.sub}</p> : null}
                    </div>
                  ))}
                </div>
              </div>
              <RailMessage
                longform
                className="mt-5"
                onReply={() =>
                  window.dispatchEvent(new CustomEvent('mf2:reply-to-flowai', { detail: { text: 'my financial plan assessment' } }))
                }
              >
                {narrative}
              </RailMessage>
              <p className="meta-text mt-3">
                {live ? 'Computed from your live account data' : 'Illustrative sample — not your data'} · powered by Flow AI
              </p>
            </MoneyCard>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="meta-text uppercase tracking-wide">Master plan</p>
              {advisorPlan?.generatedAt ? (
                <p className="meta-text">Generated {fmtDMY(advisorPlan.generatedAt)}</p>
              ) : null}
            </div>
            <MoneyCard padding="p-0">
              {incomeMissing ? (
                <div className="px-5 py-6">
                  <p className="text-sm font-medium text-white">Add your income to build a plan</p>
                  <p className="meta-text mt-1">
                    The plan generator only runs on numbers you entered — no assumptions, no sample income.
                  </p>
                  <div className="px-0 pt-3">
                    <CoachNote reply={false}>
                      Set your take-home in onboarding (Settings → Restart setup) and I&apos;ll sequence your emergency fund,
                      debt payoff, and goals in priority order.
                    </CoachNote>
                  </div>
                </div>
              ) : planItems.length === 0 ? (
                <div className="px-5 py-6">
                  <p className="text-sm font-medium text-white">No plan yet</p>
                  <p className="meta-text mt-1">
                    Hit &quot;Reanalyze my finances&quot; and the generator sequences your money: starter emergency fund →
                    401(k) match → debt minimums → high-interest payoff → investing → goals.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[rgba(255,255,255,0.06)]">
                  {planItems.map((item) => (
                    <div key={item.id} className="flex items-start gap-3 px-5 py-3">
                      <span
                        className="mt-0.5 shrink-0 rounded-md bg-[rgba(168,85,247,0.16)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#c084fc]"
                        title={PHASE_LABEL[item._phase] || `Phase ${item._phase}`}
                      >
                        P{item._phase}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm ${item.status === 'done' ? 'text-[rgba(255,255,255,0.45)] line-through' : 'text-white'}`}>
                          {item.label}
                        </p>
                        <p className="meta-text">{item.rationale}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        {Number(item.dollars) > 0 ? (
                          <p className="money text-sm text-white">
                            {fmtDollarFull(item.dollars)}
                            {item.recurrence === 'monthly' ? <span className="text-[rgba(255,255,255,0.45)]">/mo</span> : null}
                          </p>
                        ) : null}
                        {item.dueDate ? <p className="meta-text">due {fmtDMY(item.dueDate)}</p> : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </MoneyCard>
          </div>
        </div>

        {/* Right column: checklist + this week + long-term */}
        <div className="space-y-6">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <p className="meta-text flex items-center gap-2 uppercase tracking-wide">
                Monthly checklist
                {!live ? <SampleBadge /> : null}
              </p>
              <p className="meta-text">
                {doneCount} of {checklist.length} done
              </p>
            </div>
            <MoneyCard padding="p-0">
              <div className="divide-y divide-[rgba(255,255,255,0.06)]">
                {checklist.map((item) => {
                  const done = taskDone(item)
                  return (
                    <button aria-label="Toggle"
                      key={item.id}
                      type="button"
                      onClick={() => toggle(item)}
                      className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[rgba(255,255,255,0.02)]"
                    >
                      <span
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors ${
                          done ? 'border-[#2dd4bf] bg-[rgba(45,212,191,0.18)]' : 'border-[rgba(255,255,255,0.22)]'
                        }`}
                      >
                        {done ? <Check size={13} className="text-[#2dd4bf]" /> : null}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm ${done ? 'text-[rgba(255,255,255,0.45)] line-through' : 'text-white'}`}>{item.label}</p>
                        <p className="meta-text">{item.detail}</p>
                      </div>
                    </button>
                  )
                })}
              </div>
            </MoneyCard>
          </div>

          <MoneyCard>
            <p className="meta-text mb-3 flex items-center gap-2 uppercase tracking-wide">
              {weekTitle}
              {!live ? <SampleBadge /> : null}
            </p>
            <ul className="space-y-3">
              {weekItems.map((w, i) => (
                <li key={i} className="flex gap-3 text-sm">
                  <span className="w-9 shrink-0 font-medium text-[#5eead4]">{w.day}</span>
                  <span className="text-[rgba(255,255,255,0.82)]">{w.text}</span>
                </li>
              ))}
            </ul>
          </MoneyCard>

          <MoneyCard>
            <p className="meta-text mb-3 flex items-center gap-2 uppercase tracking-wide">
              Long-term
              {!nwLinked ? <SampleBadge /> : null}
            </p>
            <ul className="space-y-3">
              {longItems.map((l) => (
                <li key={l} className="flex items-center gap-2 text-sm text-[rgba(255,255,255,0.82)]">
                  <CalendarDays size={14} className="shrink-0 text-[rgba(255,255,255,0.4)]" />
                  {l}
                </li>
              ))}
            </ul>
          </MoneyCard>
        </div>
      </div>

      {/* Cashflow scenario projector — deterministic month-by-month math on the
          same plan inputs; variants wired from the subscription audit. Gates on
          the SAME missing income as the Master Plan card above, so when income
          is absent we show one compact pointer instead of a duplicate
          "add your income" card on the same page. */}
      <div>
        <p className="meta-text mb-3 uppercase tracking-wide">Scenarios</p>
        {incomeMissing ? (
          <p className="meta-text">
            Unlocks with the Master Plan — set your income above and this section will
            project how cancelling subscriptions or extra debt payments move your dates.
          </p>
        ) : (
          <ScenariosPanel />
        )}
      </div>
    </div>
  )
}

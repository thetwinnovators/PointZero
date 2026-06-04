// src/views/moneyFlow/v2/MoneyFinancePlan.jsx
//
// Finance Plan (Redesign Spec §8). Flow AI's monthly financial assessment
// (health score + key metrics + narrative + reanalyze), a Monthly checklist,
// This Week events, Long-Term projections, and the monthly-review entry. Mock.
//
// Two-column layout: left = Monthly analysis + Monthly review; right = Monthly
// checklist + This week + Long-term.

import { useMemo, useState } from 'react'
import { CalendarDays, ArrowRight, Check, RefreshCw } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import FlowRing from '../../../components/moneyFlow/v2/FlowRing.jsx'
import RailMessage from '../../../components/moneyFlow/v2/RailMessage.jsx'
import { useStoreSelector } from '../../../store/useStore.js'
import { computeFinanceHealth } from '../../../lib/money/financeHealth.js'
import { getPlaidNetWorth, getPlaidTransactions } from '../../../lib/money/plaidClient.js'
import { fmtDollarFull } from '../../../lib/money/format.js'

// Sample assessment — shown only when no bank is linked.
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
const DEFAULT_NARRATIVE =
  "You're saving about 28% of income and net worth has climbed 8 months straight — both strong. The one gap is your emergency fund: 1.2 months of expenses against a 3–6 month target. Sweep this month's dining surplus and the weekly under-budget into it and you'd clear one month of runway by fall. Debt is manageable at ~8% blended APR — keep the Chase card first."
const STAT_TONE = { positive: '#2dd4bf', caution: '#c14a5c', default: '#ffffff' }
const MONTHS_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fmtMY = (d) => {
  const dt = new Date(d)
  return Number.isNaN(dt.getTime()) ? '' : `${MONTHS_ABBR[dt.getMonth()]} ${dt.getFullYear()}`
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

export default function MoneyFinancePlan() {
  const [checked, setChecked] = useState({})
  const [analyzing, setAnalyzing] = useState(false)
  const [lastRun, setLastRun] = useState('today')

  // Live assessment from linked accounts + transactions; sample when unlinked.
  const live = useMemo(() => computeFinanceHealth(), [])
  const assessment = live || ASSESSMENT
  const narrative = live?.narrative || DEFAULT_NARRATIVE
  const gradeColor = assessment.score >= 62 ? '#5eead4' : assessment.score >= 42 ? '#fbbf24' : '#c14a5c'
  const storeGoals = useStoreSelector((s) => s.moneyFlowGoals) || []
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
  const reanalyze = () => {
    if (analyzing) return
    setAnalyzing(true)
    setTimeout(() => {
      setAnalyzing(false)
      setLastRun('just now')
    }, 1300)
  }

  return (
    <div className="space-y-8">
      <SectionHeader overline="Finance plan" title="Your plan" subtitle="Updated today — adapts as your numbers move." />

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        {/* Left column: monthly analysis + the monthly-review entry */}
        <div className="space-y-6">
          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="meta-text uppercase tracking-wide">Monthly analysis</p>
              <button
                type="button"
                onClick={reanalyze}
                disabled={analyzing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.24)] disabled:opacity-60"
              >
                <RefreshCw size={14} className={analyzing ? 'animate-spin' : ''} />
                {analyzing ? 'Analyzing…' : 'Reanalyze my finances'}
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
              <p className="meta-text mt-3">Last analyzed {lastRun} · powered by Flow AI</p>
            </MoneyCard>
          </div>

          <MoneyCard tone="positive">
            <div className="flex w-full flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-white">Monthly review ready</p>
                <p className="meta-text mt-1">3 proposed adjustments — savings rate, a sub to cut, a 401k bump.</p>
              </div>
              <button
                type="button"
                className="btn-magenta inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium"
              >
                Open monthly review <ArrowRight size={15} />
              </button>
            </div>
          </MoneyCard>
        </div>

        {/* Right column: checklist + this week + long-term */}
        <div className="space-y-6">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <p className="meta-text uppercase tracking-wide">Monthly checklist</p>
              <p className="meta-text">
                {doneCount} of {checklist.length} done
              </p>
            </div>
            <MoneyCard padding="p-0">
              <div className="divide-y divide-[rgba(255,255,255,0.06)]">
                {checklist.map((item) => {
                  const done = taskDone(item)
                  return (
                    <button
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
            <p className="meta-text mb-3 uppercase tracking-wide">{weekTitle}</p>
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
            <p className="meta-text mb-3 uppercase tracking-wide">Long-term</p>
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
    </div>
  )
}

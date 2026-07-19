// src/views/moneyFlow/v2/MoneyDashboardV2.jsx
//
// Money Flow v2 Dashboard (Redesign Spec §3 + reference gallery). Hero
// safe-to-spend + net-worth, Top Goals, This-Month spend, Weekly spending.
// When a bank is linked via Plaid, net worth / breakdown / spend / weekly all
// run on live data (synced into the spend log on mount); otherwise the demo
// numbers are shown so the screen still looks alive before linking.

import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Upload, ScanLine, ChevronRight } from 'lucide-react'
import FlowRing from '../../../components/moneyFlow/v2/FlowRing.jsx'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import RoundGraph from '../../../components/moneyFlow/v2/RoundGraph.jsx'
import BarGraph from '../../../components/moneyFlow/v2/BarGraph.jsx'
import GradientLineGraph from '../../../components/moneyFlow/v2/GradientLineGraph.jsx'
import DeltaChip from '../../../components/moneyFlow/v2/DeltaChip.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import { fmtDollarFull } from '../../../lib/money/format.js'
import { useEntities } from '../../../lib/money/entities.js'
import { getSpendByCategory, getWeeklySpend } from '../../../lib/flowAI/tools/moneyFlow.js'
import { isPlaidConfigured, getPlaidCache, getPlaidTransactions, getPlaidNetWorth, getNetWorthMoM, getNetWorthSeries, syncPlaid } from '../../../lib/money/plaidClient.js'
import { useStore } from '../../../store/useStore.js'
import ImportModal from '../../../components/moneyFlow/v2/ImportModal.jsx'
import AccountActions from '../../../components/moneyFlow/v2/AccountActions.jsx'
import { getUserName } from '../../../lib/money/userName.js'
import SampleBadge from '../../../components/moneyFlow/v2/SampleBadge.jsx'

const NET_TREND = [98000, 101000, 104500, 110000, 112500, 118000, 121000, 124830]
const TREND_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fmtTrendDay = (key) => {
  const [, m, d] = String(key).split('-')
  return `${TREND_MONTHS[Number(m) - 1] || ''} ${Number(d)}`
}
const COLOR = { teal: '#2dd4bf', magenta: '#d946ef', purple: '#a855f7', lavender: '#a78bfa' }
const COLOR_KEYS = ['teal', 'magenta', 'purple', 'lavender']
const BREAKDOWN = [
  { label: 'Savings', value: 39430, color: 'teal' },
  { label: 'Brokerage', value: 23560, color: 'magenta' },
  { label: '401k', value: 24000, color: 'purple' },
  { label: 'Home equity', value: 15000, color: 'lavender' },
  { label: 'Roth IRA', value: 14440, color: 'magenta' },
  { label: 'Checking', value: 8400, color: 'teal' },
]
const GOALS = [
  { id: 'emergency', name: 'Emergency fund', current: 0, target: 10000, color: 'teal' },
  { id: 'vacation', name: 'Vacation', current: 1260, target: 3000, color: 'teal' },
  { id: 'down', name: 'Down payment', current: 9000, target: 50000, color: 'magenta' },
]
const SPEND = [
  { label: 'Housing', value: 1820 },
  { label: 'Food', value: 640 },
  { label: 'Transit', value: 320 },
  { label: 'Other', value: 280 },
]
const WEEKS = [
  { label: 'W-4', value: 920 },
  { label: 'W-3', value: 760 },
  { label: 'W-2', value: 1080 },
  { label: 'W-1', value: 820 },
  { label: 'This week', value: 540 },
]
const WEEKLY_BUDGET = 800

function Action({ icon: Icon, label, onClick, primary = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
        primary
          ? 'border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] text-white hover:bg-[rgba(168,85,247,0.24)]'
          : 'border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.04)] text-white hover:border-[rgba(255,255,255,0.2)]',
      ].join(' ')}
    >
      <Icon size={15} /> {label}
    </button>
  )
}

// Tertiary "drill into the full section" link used on each dashboard section.
function ViewDetails({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-[#5eead4] transition-colors hover:text-white"
    >
      View details <ChevronRight size={14} />
    </button>
  )
}

export default function MoneyDashboardV2() {
  const navigate = useNavigate()
  const { list, activeId } = useEntities()
  const activeEntity = (list.find((e) => e.id === activeId) || list[0])?.name || 'Personal'
  const [showAll, setShowAll] = useState(false)
  const [importMode, setImportMode] = useState(null) // 'statement' | 'receipt' | null
  const goQuickLog = () => navigate('/money-flow/transactions', { state: { action: 'quicklog' } })

  // Pull live bank data into the spend log on mount, so the dashboard reflects
  // real transactions. Deduped; no-ops when no bank is linked.
  const { importPlaidTransactions, moneyFlowGoals, moneyFlowManualAccounts } = useStore()
  const [, bump] = useState(0)
  useEffect(() => {
    let cancelled = false
    const reconcile = () => {
      if (cancelled) return
      importPlaidTransactions(getPlaidTransactions()) // replaces imported entries with the current set
      bump((n) => n + 1)
    }
    if (isPlaidConfigured()) {
      syncPlaid().then(reconcile).catch(reconcile) // sync; reconcile from cache even if the network sync fails
    } else {
      reconcile() // no linked bank → clears any stale imported entries
    }
    return () => { cancelled = true }
  }, [importPlaidTransactions])

  // ── Live data (Plaid + persisted manual accounts) with graceful fallback ──
  // Manual accounts count toward net worth so the dashboard, the Accounts
  // screen, and the getNetWorth AI tool all agree (redesign fix #4).
  const nw = getPlaidNetWorth()
  const manualAccts = Object.values(moneyFlowManualAccounts || {}).map((a) => ({
    label: a.name,
    value: Math.round(Number(a.balance_cents) || 0) / 100,
  }))
  const manualTotal = manualAccts.reduce((s, a) => s + a.value, 0)
  const live = nw.linked || manualAccts.length > 0
  const combinedAssets = nw.assets + manualAccts.reduce((s, a) => s + Math.max(0, a.value), 0)
  const combinedDebts = nw.debts + manualAccts.reduce((s, a) => s + Math.max(0, -a.value), 0)
  const netWorthVal = live ? nw.netWorth + manualTotal : 124830
  // 30-day daily net-worth trend, reconstructed from today's net worth + the
  // day-by-day income/expense flow (the snapshot history alone is too sparse).
  // Manual balances have no flow history, so they shift the series as a constant.
  const nwSeries = nw.linked ? getNetWorthSeries(30) : null
  const nwTrend = nwSeries && nwSeries.length >= 2 ? nwSeries.map((p) => p.v + manualTotal) : (live ? [netWorthVal, netWorthVal] : NET_TREND)
  const nwXLabels = nwSeries && nwSeries.length >= 2
    ? [fmtTrendDay(nwSeries[0].d), fmtTrendDay(nwSeries[Math.floor((nwSeries.length - 1) / 2)].d), 'Today']
    : (live ? undefined : ['Jun', 'Sep', 'Dec', 'Mar', 'now'])
  // Net-worth change over the window — prefer the reconstructed series (so it
  // agrees with the graph), falling back to the snapshot-based delta.
  const nwMoM = live
    ? (nwSeries && nwSeries.length >= 2 && nwSeries[0].v !== nwSeries[nwSeries.length - 1].v
        ? { pct: ((nwSeries[nwSeries.length - 1].v - nwSeries[0].v) / Math.abs(nwSeries[0].v || 1)) * 100, days: nwSeries.length - 1 }
        : getNetWorthMoM())
    : null
  // Hero leads with the primary checking balance (the daily "what can I spend" number);
  // net worth drops to a secondary line. Falls back to net worth when no checking is linked.
  const primaryChecking = live ? nw.accounts.find((a) => /checking/i.test(a.label)) : null
  const heroValue = primaryChecking ? primaryChecking.value : netWorthVal
  const heroLabel = primaryChecking ? 'Checking' : 'Net worth'
  // Top Goals use real store goals (so the dashboard matches the Goals page); the demo
  // set only shows until the first goal exists.
  const dashGoals = moneyFlowGoals && moneyFlowGoals.length
    ? moneyFlowGoals.slice(0, 3).map((g, i) => ({
        id: g.id,
        name: g.label ? g.label.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Goal',
        current: Number(g.current ?? g.saved ?? 0),
        target: Number(g.target) || 0,
        color: ['teal', 'magenta', 'lavender'][i % 3],
      }))
    : GOALS
  const breakdownData = live
    ? [...nw.accounts, ...manualAccts].filter((a) => a.value > 0).sort((a, b) => b.value - a.value).map((a, i) => ({ label: a.label, value: a.value, color: COLOR_KEYS[i % COLOR_KEYS.length] }))
    : BREAKDOWN
  const demoGoals = !(moneyFlowGoals && moneyFlowGoals.length)
  const liveCats = getSpendByCategory().categories
  const demoSpend = !liveCats.length
  const spendData = !demoSpend ? liveCats.slice(0, 5).map((c) => ({ label: c.category, value: c.amount })) : SPEND
  const wk = getWeeklySpend()
  const demoWeeks = wk.source !== 'spend_log'
  const weeksData = !demoWeeks ? wk.weeks : WEEKS
  const thisWeek = weeksData[weeksData.length - 1]?.value || 0
  const prevWeek = weeksData[weeksData.length - 2]?.value || 0
  const weekDelta = thisWeek - prevWeek
  const savedUnderBudget = WEEKLY_BUDGET - thisWeek

  const hour = new Date().getHours()
  const greetWord = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const greetName = getUserName() || (activeEntity !== 'Personal' ? activeEntity : '')
  const greeting = greetName ? `${greetWord}, ${greetName}` : greetWord
  const todayLabel = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-white sm:text-[28px]">{greeting}</h1>
          <p className="meta-text mt-1">{todayLabel}</p>
        </div>
        <AccountActions />
      </div>
      {/* Safe-to-Spend now lives in the Insights panel (advisor rail) — surfaced by
          the surplus_detected / bill_shortfall triggers. Removed from the dashboard. */}

      <section>
        <MoneyCard>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="meta-text flex items-center gap-2">{activeEntity} · {heroLabel} {!live ? <SampleBadge /> : null}</p>
              <div className="mt-1 flex flex-wrap items-end gap-3">
                <MoneyAmount value={heroValue} full size="xl" />
              </div>
              {primaryChecking ? (
                <p className="meta-text mt-1.5">
                  {primaryChecking.label} · Net worth{' '}
                  <span className="money text-[rgba(255,255,255,0.85)]">{fmtDollarFull(netWorthVal)}</span>
                  {nwMoM ? (
                    <span className={nwMoM.pct >= 0 ? 'text-[#5eead4]' : 'text-[#c14a5c]'}>{`  ${nwMoM.pct > 0 ? '+' : ''}${nwMoM.pct.toFixed(1)}% MoM`}</span>
                  ) : null}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Action icon={Plus} label="Quick log" primary onClick={goQuickLog} />
              <Action icon={Upload} label="Import statement" onClick={() => setImportMode('statement')} />
              <Action icon={ScanLine} label="Scan receipt" onClick={() => setImportMode('receipt')} />
              <ViewDetails onClick={() => navigate('/money-flow/accounts')} />
            </div>
          </div>
          <div className="mt-4 flex flex-col gap-6 lg:flex-row">
            <div className="min-w-0 flex-1">
              <GradientLineGraph
                data={nwTrend}
                color="teal"
                width={760}
                height={150}
                axis
                showEndpoints
                endMarker
                xLabels={nwXLabels}
                pointLabels={nwSeries && nwSeries.length >= 2 ? nwSeries.map((p) => fmtTrendDay(p.d)) : undefined}
                className="w-full"
              />
            </div>
            <div className="shrink-0 lg:w-[220px] lg:border-l lg:border-[rgba(255,255,255,0.06)] lg:pl-6">
              <p className="meta-text mb-2">Made up of</p>
              <div className="space-y-2">
                {breakdownData.slice(0, showAll ? breakdownData.length : 4).map((b) => (
                  <div key={b.label} className="flex items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: COLOR[b.color] }} />
                    <span className="flex-1 truncate text-xs text-[rgba(255,255,255,0.6)]">{b.label}</span>
                    <span className="money text-xs text-white">{fmtDollarFull(b.value)}</span>
                  </div>
                ))}
                {breakdownData.length > 4 ? (
                  <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-1 text-xs font-medium text-[#c084fc] transition-colors hover:text-white">
                    {showAll ? 'Show less' : `+${breakdownData.length - 4} more`}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
          <CoachNote tone={live ? 'positive' : 'default'} label={live ? 'Live.' : undefined} className="mt-3">
            {live
              ? `From your accounts: ${fmtDollarFull(combinedAssets)} in assets${combinedDebts > 0 ? ` minus ${fmtDollarFull(combinedDebts)} in debts` : ''}${manualAccts.length ? ` (${manualAccts.length} added manually)` : ''}.`
              : 'These are sample numbers. Link a bank or add an account and this becomes your real net worth.'}
          </CoachNote>
        </MoneyCard>
      </section>

      <section>
        <SectionHeader
          overline="Top goals"
          title="On track"
          action={
            <div className="flex items-center gap-3">
              {demoGoals ? <SampleBadge /> : null}
              <ViewDetails onClick={() => navigate('/money-flow/goals')} />
              <button
                type="button"
                onClick={() => navigate('/money-flow/goals')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.24)]"
              >
                <Plus size={15} /> Add goal
              </button>
            </div>
          }
        />
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {dashGoals.map((g) => {
            const pct = g.target ? Math.round((g.current / g.target) * 100) : 0
            return (
              <MoneyCard key={g.id}>
                <p className="font-medium text-white">{g.name}</p>
                <p className="mt-0.5 text-sm">
                  <MoneyAmount value={g.current} full size="sm" />
                  <span className="money text-[rgba(255,255,255,0.45)]"> of {fmtDollarFull(g.target)}</span>
                </p>
                <button
                  type="button"
                  onClick={() => navigate(`/money-flow/goals/${g.id}`)}
                  className="mt-3 inline-flex items-center gap-1 rounded-md border border-[rgba(45,212,191,0.35)] px-2.5 py-1 text-xs font-medium text-[#5eead4] transition-colors hover:bg-[rgba(45,212,191,0.12)]"
                >
                  <Plus size={12} /> Log
                </button>
                <FlowRing variant="corner" value={pct} size="lg" color={g.color} ariaLabel={`${g.name} ${pct}% funded`} />
              </MoneyCard>
            )
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
        <section>
          <SectionHeader
            overline="This month"
            title="Spend by category"
            action={
              <div className="flex items-center gap-3">
                <p className="meta-text hidden sm:block">Max 4 · rest rolls into Other</p>
                <ViewDetails onClick={() => navigate('/money-flow/transactions')} />
              </div>
            }
          />
          <MoneyCard className="mt-4">
            {demoSpend ? (
              <div className="mb-4 flex items-center gap-3">
                <DeltaChip value={-7} format="percent" goodDirection="down" label="vs last month" />
                <SampleBadge />
              </div>
            ) : null}
            <RoundGraph segments={spendData} hue="magenta" size={150} />
          </MoneyCard>
        </section>

        <section>
          <SectionHeader overline="Last 5 weeks" title="Weekly spending" action={<ViewDetails onClick={() => navigate('/money-flow/transactions')} />} />
          <MoneyCard className="mt-4">
            <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2">
              <DeltaChip value={weekDelta} format="dollar" goodDirection="down" label="vs last week" />
              {demoWeeks ? (
                <>
                  {savedUnderBudget > 0 ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="meta-text">Saved under budget</span>
                      <MoneyAmount value={savedUnderBudget} full size="xs" tone="positive" />
                    </span>
                  ) : null}
                  <SampleBadge />
                </>
              ) : null}
            </div>
            <BarGraph data={weeksData} color="teal" width={620} height={180} className="w-full" />
            {demoWeeks ? (
              <CoachNote className="mt-3">
                Sample weeks showing how spending tracks against a weekly budget. Log transactions or link a bank and this
                chart runs on your real numbers.
              </CoachNote>
            ) : (
              <CoachNote tone={weekDelta <= 0 ? 'positive' : 'caution'} className="mt-3">
                You&apos;ve spent {fmtDollarFull(thisWeek)} this week —{' '}
                {weekDelta === 0
                  ? 'level with last week.'
                  : weekDelta < 0
                    ? `${fmtDollarFull(Math.abs(weekDelta))} less than last week.`
                    : `${fmtDollarFull(weekDelta)} more than last week.`}
              </CoachNote>
            )}
          </MoneyCard>
        </section>
      </div>

      {importMode ? <ImportModal mode={importMode} onClose={() => setImportMode(null)} /> : null}
    </div>
  )
}

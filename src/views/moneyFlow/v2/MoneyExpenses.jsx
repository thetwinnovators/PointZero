// src/views/moneyFlow/v2/MoneyExpenses.jsx
//
// Expenses (Redesign Spec §6). Two sub-tabs: Bills + Subscriptions (each with an
// inline Add CTA), and Loans + Credit Cards (payoff-strategy toggle).
//
// Live data when a bank is linked: debts come straight from Plaid credit/loan
// accounts, the outflow chart from real monthly spending, and bills/subscriptions
// are inferred from recurring transactions (no bank hands you a clean bills list,
// so we detect merchants that charge you repeatedly). Falls back to a sample set
// when nothing's linked yet.

import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, X } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import PillRow from '../../../components/moneyFlow/v2/PillRow.jsx'
import BarGraph from '../../../components/moneyFlow/v2/BarGraph.jsx'
import RoundGraph from '../../../components/moneyFlow/v2/RoundGraph.jsx'
import DeltaChip from '../../../components/moneyFlow/v2/DeltaChip.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import { fmtDollarFull } from '../../../lib/money/format.js'
import { getPlaidTransactions, getPlaidNetWorth } from '../../../lib/money/plaidClient.js'
import { useStoreActions, useStoreSelector } from '../../../store/useStore.js'
import SampleBadge from '../../../components/moneyFlow/v2/SampleBadge.jsx'
import SubscriptionAuditPanel from '../../../components/moneyFlow/v2/SubscriptionAuditPanel.jsx'

const SUBTABS = [
  { value: 'bills', label: 'Bills + Subscriptions' },
  { value: 'debt', label: 'Loans + Credit Cards' },
]
const STRATEGIES = [
  { value: 'avalanche', label: 'Avalanche' },
  { value: 'snowball', label: 'Snowball' },
  { value: 'custom', label: 'Custom' },
]
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// ── sample fallbacks (only shown when no bank is linked) ──────────────────────
const INIT_BILLS = [
  { name: 'Rent', amount: 1450, due: 1, fixed: true },
  { name: 'Car insurance', amount: 140, due: 5, fixed: true },
  { name: 'Electric', amount: 95, due: 12, fixed: false },
  { name: 'Internet', amount: 70, due: 15, fixed: true },
]
const INIT_SUBS = [
  { name: 'Netflix', amount: 18 },
  { name: 'Spotify', amount: 11 },
  { name: 'ChatGPT', amount: 20 },
  { name: 'iCloud', amount: 3 },
]
const OUTFLOW = [
  { label: 'Dec', value: 1820 }, { label: 'Jan', value: 1790 }, { label: 'Feb', value: 1850 },
  { label: 'Mar', value: 1810 }, { label: 'Apr', value: 1880 }, { label: 'May', value: 1900 },
]
const DEBTS = [
  { name: 'Chase card', balance: 1800, apr: 22, min: 60 },
  { name: 'Auto loan', balance: 14200, apr: 6.5, min: 340 },
  { name: 'Student loan', balance: 9800, apr: 4.5, min: 120 },
]

// ── derive recurring bills/subs + monthly outflow from live transactions ──────
const titleCase = (s) => String(s).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
const median = (arr) => {
  const a = [...arr].sort((x, y) => x - y)
  const m = Math.floor(a.length / 2)
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}
// Plaid amounts are positive for outflow (money leaving the account). Skip
// transfers, income, and loan/card payments — those aren't recurring *expenses*
// (transfers move money you still own; loan payments live on the Debts tab).
const SKIP_CAT = /TRANSFER|INCOME|LOAN_PAYMENT|^PAYMENT$|BANK_FEES/i
const isExpense = (t) => (Number(t.amount) || 0) > 0 && !SKIP_CAT.test(String(t.category || ''))
function deriveRecurring(txns) {
  const groups = {}
  for (const t of txns) {
    if (!isExpense(t)) continue
    const amt = Number(t.amount) || 0
    const key = String(t.name || '').toUpperCase().replace(/[0-9#*]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (key.length < 3) continue
    ;(groups[key] = groups[key] || []).push(amt)
  }
  const recurring = Object.entries(groups)
    .filter(([, amts]) => amts.length >= 2)
    .map(([name, amts]) => ({ name: titleCase(name), amount: Math.round(median(amts)) }))
    .sort((a, b) => b.amount - a.amount)
  return {
    bills: recurring.filter((r) => r.amount >= 35).map((r) => ({ name: r.name, amount: r.amount, due: 1, fixed: true })),
    subs: recurring.filter((r) => r.amount < 35).map((r) => ({ name: r.name, amount: r.amount })),
  }
}
function monthlyOutflow(txns) {
  const byMonth = {}
  for (const t of txns) {
    if (!isExpense(t)) continue
    const amt = Number(t.amount) || 0
    const m = String(t.date || '').slice(0, 7)
    if (m) byMonth[m] = (byMonth[m] || 0) + amt
  }
  return Object.keys(byMonth).sort().slice(-6).map((m) => ({
    label: MONTH_ABBR[parseInt(m.slice(5, 7), 10) - 1] || m,
    value: Math.round(byMonth[m]),
  }))
}

function Row({ left, sub, right, alt = false }) {
  return (
    <div className={`flex items-center justify-between gap-3 px-5 py-3 ${alt ? 'bg-[rgba(255,255,255,0.04)]' : ''}`}>
      <div className="min-w-0">
        <p className="truncate text-sm text-white">{left}</p>
        {sub ? <p className="meta-text">{sub}</p> : null}
      </div>
      <span className="money shrink-0 text-sm text-white">{right}</span>
    </div>
  )
}

function AddRow({ kind, onAdd, onCancel }) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [due, setDue] = useState('')
  const [fixed, setFixed] = useState(true)
  const valid = name.trim() && Number(String(amount).replace(/[^0-9.]/g, '')) > 0
  const submit = () => {
    if (!valid) return
    onAdd({ name: name.trim(), amount: Number(String(amount).replace(/[^0-9.]/g, '')), due: Number(due) || 1, fixed })
  }
  return (
    <div className="flex flex-wrap items-center gap-2 bg-[rgba(255,255,255,0.02)] px-5 py-3">
      <input
        autoFocus
        placeholder={kind === 'bill' ? 'Bill name' : 'Subscription'}
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="glass-input min-w-[120px] flex-1 text-sm"
      />
      {kind === 'bill' ? (
        <input placeholder="Due day" value={due} onChange={(e) => setDue(e.target.value)} inputMode="numeric" className="glass-input w-20 text-sm" />
      ) : null}
      {kind === 'bill' ? (
        <button
          type="button"
          onClick={() => setFixed((f) => !f)}
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${fixed ? 'bg-[rgba(45,212,191,0.14)] text-[#5eead4]' : 'bg-[rgba(167,139,250,0.16)] text-[#c4b5fd]'}`}
        >
          {fixed ? 'Fixed' : 'Varies'}
        </button>
      ) : null}
      <input placeholder="$0" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="glass-input money w-24 text-sm" />
      <button
        type="button"
        onClick={submit}
        disabled={!valid}
        className="rounded-md bg-[#a855f7] px-3 py-1.5 text-sm font-medium text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
      >
        Add
      </button>
      <button type="button" onClick={onCancel} aria-label="Cancel" className="text-[rgba(255,255,255,0.4)] hover:text-white">
        <X size={16} />
      </button>
    </div>
  )
}

function AddButton({ onClick }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-xs font-medium text-[#c084fc] transition-colors hover:text-white">
      <Plus size={13} /> Add
    </button>
  )
}

export default function MoneyExpenses() {
  const navigate = useNavigate()
  const [tab, setTab] = useState('bills')
  const [strategy, setStrategy] = useState('avalanche')
  const [addKind, setAddKind] = useState(null) // 'bill' | 'sub' | null

  // User-added bills/subscriptions persist in the store (redesign fix #3) —
  // previously component state, wiped on unmount. Integer cents in the slice,
  // dollars in this screen.
  const { addMoneyFlowBill } = useStoreActions()
  const billsMap = useStoreSelector((s) => s.moneyFlowBills) || {}
  const storeRows = Object.values(billsMap)
  const extraBills = storeRows
    .filter((b) => b.kind !== 'subscription')
    .map((b) => ({ name: b.label, amount: Math.round(Number(b.amount_cents) || 0) / 100, due: b.dueDay || 1, fixed: b.fixed !== false }))
  const extraSubs = storeRows
    .filter((b) => b.kind === 'subscription')
    .map((b) => ({ name: b.label, amount: Math.round(Number(b.amount_cents) || 0) / 100 }))

  const nw = useMemo(() => getPlaidNetWorth(), [])
  const linked = nw.linked
  const txns = useMemo(() => getPlaidTransactions(), [])
  const derived = useMemo(() => deriveRecurring(txns), [txns])
  const liveOutflow = useMemo(() => monthlyOutflow(txns), [txns])

  // Sample rows only render while there is neither a linked bank nor any
  // user-added rows (demo-data honesty).
  const showSampleBills = !linked && storeRows.length === 0
  const bills = (linked ? derived.bills : showSampleBills ? INIT_BILLS : []).concat(extraBills)
  const subs = (linked ? derived.subs : showSampleBills ? INIT_SUBS : []).concat(extraSubs)
  const outflowData = liveOutflow.length >= 2 ? liveOutflow : OUTFLOW
  const outflowLabel = linked && liveOutflow.length >= 2
    ? `Monthly spending · last ${liveOutflow.length} months`
    : 'Monthly recurring · last 6 months'
  // Spending change vs the prior month (from the live outflow series).
  const spendMoM =
    liveOutflow.length >= 2 && liveOutflow[liveOutflow.length - 2].value
      ? ((liveOutflow[liveOutflow.length - 1].value - liveOutflow[liveOutflow.length - 2].value) / Math.abs(liveOutflow[liveOutflow.length - 2].value)) * 100
      : null

  const subsTotal = subs.reduce((a, s) => a + s.amount, 0)
  const billsTotal = bills.reduce((a, b) => a + b.amount, 0) + subsTotal

  // Debts — live from Plaid credit/loan accounts, else a sample set.
  const plaidDebts = useMemo(
    () =>
      nw.accounts
        .filter((a) => a.value < 0)
        .map((a) => ({ name: a.label, balance: Math.abs(a.value), type: a.type, institution: a.institution }))
        .sort((a, b) => b.balance - a.balance),
    [nw],
  )
  const isLiveDebt = plaidDebts.length > 0
  const debts = isLiveDebt ? plaidDebts : DEBTS
  const debtMix = debts.map((d) => ({ label: d.name, value: d.balance }))
  const debtTotal = debts.reduce((a, d) => a + d.balance, 0)
  const byBalance = [...debts].sort((a, b) => a.balance - b.balance)
  const smallest = byBalance[0]
  const largest = byBalance[byBalance.length - 1]
  const strategyText =
    strategy === 'snowball'
      ? `Smallest balance first — ${smallest?.name} (${fmtDollarFull(smallest?.balance || 0)}) clears first for an early win.`
      : strategy === 'custom'
        ? 'Set your own order below. The projection updates as you reorder.'
        : isLiveDebt
          ? `Highest-interest debt first saves the most. Add each debt's APR to rank precisely — until then, put extra payments toward ${largest?.name}.`
          : 'Highest APR first — this saves the most interest overall. These are sample debts; link a bank or add your own to get a real payoff timeline.'

  return (
    <div className="space-y-6">
      <SectionHeader overline="Expenses" title="Recurring outflow" subtitle="Fixed bills, subscriptions, and debt." />
      <PillRow options={SUBTABS} value={tab} onChange={setTab} />

      {tab === 'bills' ? (
        <div className="space-y-6">
          <SubscriptionAuditPanel
            onAddSubscription={() => setAddKind('sub')}
            onImport={() => navigate('/money-flow/transactions', { state: { action: 'import' } })}
            onLinkBank={() => navigate('/money-flow/accounts')}
          />
          <div className="grid gap-6 lg:grid-cols-3">
            <MoneyCard className="lg:col-span-2">
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="meta-text flex items-center gap-2">
                  {outflowLabel}
                  {!(linked && liveOutflow.length >= 2) ? <SampleBadge /> : null}
                </p>
                {spendMoM != null ? <DeltaChip value={spendMoM} format="percent" goodDirection="down" label="vs last month" /> : null}
              </div>
              <BarGraph data={outflowData} color="teal" width={540} height={140} className="w-full" />
            </MoneyCard>
            <MoneyCard tone="negative" className="flex flex-col justify-center">
              <p className="meta-text flex items-center gap-2">Total monthly {showSampleBills ? <SampleBadge /> : null}</p>
              <div className="mt-1">
                <MoneyAmount value={billsTotal} full size="lg" />
              </div>
              <p className="meta-text mt-2">{bills.length} bills · {subs.length} subscriptions</p>
              {subsTotal > 0 ? (
                <CoachNote tone="caution" className="mt-3">
                  Subscriptions add up to {fmtDollarFull(subsTotal)}/mo — {fmtDollarFull(subsTotal * 12)}/yr. Cancel the ones
                  you no longer use to free that up.
                </CoachNote>
              ) : null}
            </MoneyCard>
          </div>
          <div className="grid gap-6 sm:grid-cols-2">
            <MoneyCard padding="p-0">
              <div className="flex items-center justify-between px-5 pt-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-white">Bills {showSampleBills ? <SampleBadge /> : null}</p>
                <AddButton onClick={() => setAddKind((k) => (k === 'bill' ? null : 'bill'))} />
              </div>
              <div className="mt-2">
                {addKind === 'bill' ? (
                  <AddRow
                    kind="bill"
                    onAdd={(b) => {
                      addMoneyFlowBill({ label: b.name, amount_cents: Math.round(b.amount * 100), dueDay: b.due, kind: 'bill', fixed: b.fixed })
                      setAddKind(null)
                    }}
                    onCancel={() => setAddKind(null)}
                  />
                ) : null}
                {bills.length === 0 && addKind !== 'bill' ? (
                  <p className="px-5 py-4 text-sm text-[rgba(255,255,255,0.45)]">
                    No recurring bills detected yet — they&apos;ll appear as more transactions sync, or add one.
                  </p>
                ) : null}
                {bills.map((b, i) => (
                  <div key={`${b.name}-${i}`} className={`flex items-center justify-between gap-3 px-5 py-3 ${i % 2 === 1 ? 'bg-[rgba(255,255,255,0.04)]' : ''}`}>
                    <div className="min-w-0">
                      <p className="truncate text-sm text-white">{b.name}</p>
                      <p className="meta-text">{linked ? 'Recurring' : `Due day ${b.due}`}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] ${
                          b.fixed ? 'bg-[rgba(45,212,191,0.14)] text-[#5eead4]' : 'bg-[rgba(167,139,250,0.16)] text-[#c4b5fd]'
                        }`}
                      >
                        {b.fixed ? 'Fixed' : 'Varies'}
                      </span>
                      <span className="money text-sm text-white">
                        {b.fixed ? '' : '~'}
                        {fmtDollarFull(b.amount)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </MoneyCard>
            <MoneyCard padding="p-0">
              <div className="flex items-center justify-between px-5 pt-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-white">Subscriptions {showSampleBills ? <SampleBadge /> : null}</p>
                <AddButton onClick={() => setAddKind((k) => (k === 'sub' ? null : 'sub'))} />
              </div>
              <div className="mt-2">
                {addKind === 'sub' ? (
                  <AddRow
                    kind="sub"
                    onAdd={(s) => {
                      addMoneyFlowBill({ label: s.name, amount_cents: Math.round(s.amount * 100), kind: 'subscription' })
                      setAddKind(null)
                    }}
                    onCancel={() => setAddKind(null)}
                  />
                ) : null}
                {subs.length === 0 && addKind !== 'sub' ? (
                  <p className="px-5 py-4 text-sm text-[rgba(255,255,255,0.45)]">
                    No subscriptions detected yet — small recurring charges show up here.
                  </p>
                ) : null}
                {subs.map((s, i) => (
                  <Row key={`${s.name}-${i}`} alt={i % 2 === 1} left={s.name} sub="Monthly" right={fmtDollarFull(s.amount)} />
                ))}
              </div>
            </MoneyCard>
          </div>
          <CoachNote>
            {linked ? (
              <>
                These are inferred from merchants that charge you repeatedly.{' '}
                <span className="font-semibold text-[#5eead4]">Fixed</span> stays the same monthly — mark big variable ones as{' '}
                <span className="font-semibold text-[#c4b5fd]">Varies</span> so budgeting against the average keeps surprises small.
              </>
            ) : (
              <>
                <span className="font-semibold text-[#5eead4]">Fixed</span> bills stay the same every month;{' '}
                <span className="font-semibold text-[#c4b5fd]">Varies</span> ones fluctuate, so the amount shown is a recent average
                (~). Budgeting against the average keeps surprises small.
              </>
            )}
          </CoachNote>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-3">
            <MoneyCard className="lg:col-span-2">
              <p className="meta-text mb-3 flex items-center gap-2">Payoff strategy {!isLiveDebt ? <SampleBadge /> : null}</p>
              <PillRow options={STRATEGIES} value={strategy} onChange={setStrategy} />
              <p className="mt-4 text-sm leading-relaxed text-[rgba(255,255,255,0.82)]">{strategyText}</p>
            </MoneyCard>
            <MoneyCard className="flex flex-col">
              <p className="meta-text mb-3 flex items-center gap-2">Balance by debt {!isLiveDebt ? <SampleBadge /> : null}</p>
              <div className="grid flex-1 place-items-center">
                <RoundGraph segments={debtMix} hue="magenta" size={140} withLegend={false} />
              </div>
            </MoneyCard>
          </div>
          <MoneyCard padding="p-0">
            <div className="divide-y divide-[rgba(255,255,255,0.06)]">
              {debts.map((d) => (
                <Row
                  key={d.name}
                  left={d.name}
                  sub={d.apr != null ? `${d.apr}% APR · min ${fmtDollarFull(d.min)}` : `${titleCase(d.type || 'debt')} · ${d.institution || 'Linked'}`}
                  right={fmtDollarFull(d.balance)}
                />
              ))}
            </div>
          </MoneyCard>
          {isLiveDebt ? (
            <CoachNote>
              Total debt across {debts.length} accounts:{' '}
              <span className="font-semibold text-white">{fmtDollarFull(debtTotal)}</span>. These balances are live from your
              linked bank — add an APR to each to get an exact payoff timeline.
            </CoachNote>
          ) : null}
        </div>
      )}
    </div>
  )
}

// src/views/moneyFlow/v2/MoneyTax.jsx
//
// Tax (optional top-level section). Sub-tabs: Overview (running taxable tally by
// source + estimated tax + Flow AI advice), Taxable activity (the running ledger,
// with manual add), and Prep checklist (documents to gather, action items, and
// key deadlines so you're ready for tax season). Mock data for now.

import { useMemo, useState } from 'react'
import { Plus, Check, CalendarDays, Bot, X } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import PillRow from '../../../components/moneyFlow/v2/PillRow.jsx'
import RoundGraph from '../../../components/moneyFlow/v2/RoundGraph.jsx'
import FlowRing from '../../../components/moneyFlow/v2/FlowRing.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import Dropdown from '../../../components/moneyFlow/v2/Dropdown.jsx'
import InfoTip from '../../../components/moneyFlow/v2/InfoTip.jsx'
import { fmtDollarFull } from '../../../lib/money/format.js'
import { getTaxEstimate } from '../../../lib/flowAI/tools/moneyFlow.js'

const SUBTABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'activity', label: 'Taxable activity' },
  { value: 'checklist', label: 'Prep checklist' },
]
const TYPE_OPTIONS = [
  { value: 'Wages', label: 'W-2 Wages' },
  { value: '1099', label: '1099 / Freelance' },
  { value: 'Interest', label: 'Interest' },
  { value: 'Dividends', label: 'Dividends' },
  { value: 'Capital gain', label: 'Capital gain' },
  { value: 'Other', label: 'Other' },
]
// Running tally of taxable income YTD (per-source running totals).
const INIT_TAXABLE = [
  { id: 'w', date: '2026-05-29', desc: 'W-2 wages — Acme Corp (YTD)', type: 'Wages', amount: 78000 },
  { id: 'f', date: '2026-05-20', desc: 'Freelance 1099 (YTD)', type: '1099', amount: 9200 },
  { id: 'g', date: '2026-05-02', desc: 'Realized capital gains', type: 'Capital gain', amount: 2400 },
  { id: 'd', date: '2026-05-15', desc: 'Dividends — brokerage (YTD)', type: 'Dividends', amount: 1180 },
  { id: 'i', date: '2026-04-30', desc: 'Interest — savings (YTD)', type: 'Interest', amount: 640 },
]
// `use` explains, in plain language, what each form does on your return; `where`
// tells you who issues it and how to get a copy. Both surface in the row tooltip.
const INIT_DOCS = [
  // Income — reports what you earned
  { id: 'w2', label: 'W-2', from: 'Acme Corp', use: 'Reports your wages and the tax already withheld', where: 'Your employer — sent by Jan 31, often in the payroll portal.', got: true },
  { id: '1099nec', label: '1099-NEC', from: 'freelance clients', use: 'Self-employment income you have to report', where: 'Each client who paid you $600+ — mailed or emailed by Jan 31.', got: false },
  { id: '1099int', label: '1099-INT', from: 'Ally Bank', use: 'Interest earned on your savings', where: 'Your bank — download from online banking under tax documents.', got: true },
  { id: '1099div', label: '1099-DIV', from: 'Fidelity', use: 'Dividends from your investments', where: 'Your brokerage — in the tax documents section.', got: false },
  { id: '1099b', label: '1099-B', from: 'Fidelity', use: 'Investment sales — sets your capital gains or losses', where: 'Your brokerage — usually a consolidated 1099 by mid-February.', got: false },
  // Deductions & credits — lower what you owe
  { id: '1098', label: '1098', from: 'mortgage lender', use: 'Mortgage interest you can deduct', where: 'Your mortgage servicer — by Jan 31, in their online portal.', got: true },
  { id: '1095c', label: '1095-C', from: 'your employer', use: 'Proves you had health coverage this year', where: 'Your employer / HR — by early March.', got: false },
  { id: '1095a', label: '1095-A', from: 'Health Marketplace', use: 'Reconciles any premium tax credit you received', where: 'HealthCare.gov or your state Marketplace account.', got: false },
  { id: '1099sa', label: '1099-SA / 5498-SA', from: 'HSA administrator', use: 'Shows HSA money went to medical costs (kept tax-free)', where: 'Your HSA provider — online or by mail.', got: false },
  { id: '1098e', label: '1098-E', from: 'loan servicer', use: 'Deduct up to $2,500 of student-loan interest', where: 'Your loan servicer — download from their website.', got: false },
  { id: '1098t', label: '1098-T', from: 'your school', use: 'Claim education credits (AOTC / Lifetime Learning)', where: "Your school's bursar or student portal.", got: false },
  { id: 'childcare', label: 'Childcare statement', from: 'daycare provider', use: 'Claim the Child & Dependent Care Credit (Form 2441)', where: 'Ask your provider for a year-end receipt with their name & Tax ID.', got: false },
  { id: 'charity', label: 'Charitable receipts', from: 'charities you gave to', use: 'Back up charitable deductions if you itemize', where: 'Acknowledgment letters or emails from each charity.', got: true },
  { id: 'medical', label: 'Medical expense receipts', from: 'providers & pharmacies', use: 'Deduct medical costs above 7.5% of income', where: 'Bills and insurer EOBs from providers, pharmacies, and dentists.', got: false },
  { id: 'salt', label: 'Property / state tax records', from: 'county & state', use: 'Deduct state and local taxes (up to $10k)', where: 'Property-tax bills plus state tax withheld on your W-2 / 1099s.', got: false },
]
const INIT_ACTIONS = [
  { id: 'ira', label: 'Contribute to a Traditional IRA', detail: 'Up to $7,000 before Apr 15 — lowers taxable income', done: false },
  { id: 'hsa', label: 'Top off your HSA', detail: 'Triple tax-advantaged', done: false },
  { id: 'harvest', label: 'Harvest investment losses', detail: 'Offset the $2,400 in realized gains', done: false },
  { id: 'q4', label: 'Pay Q4 estimated tax', detail: 'Due Jan 15 — covers 1099 income', done: true },
]
const DEADLINES = [
  { date: 'Jan 15', text: 'Q4 estimated tax payment' },
  { date: 'Apr 15', text: 'File return · last day for IRA / HSA contributions' },
  { date: 'Oct 15', text: 'Extended filing deadline (if you filed an extension)' },
]
// Deduction candidates Flow AI spotted in the user's transactions (recommendations
// to review). Each can be added (claimed) or dismissed.
const INIT_WRITEOFFS = [
  { id: 'wo-soft', date: '2026-05-27', merchant: 'Adobe Creative Cloud', category: 'Software', amount: 660, why: 'Recurring tool you use for 1099 work — likely a business expense.' },
  { id: 'wo-office', date: '2026-05-18', merchant: 'WeWork — day passes', category: 'Home office', amount: 350, why: 'Workspace tied to your self-employment.' },
  { id: 'wo-mileage', date: '2026-05-10', merchant: '320 mi logged — client visits', category: 'Mileage', amount: 214, why: 'Deductible at the standard mileage rate.' },
  { id: 'wo-charity', date: '2026-05-04', merchant: 'American Red Cross', category: 'Charitable', amount: 250, why: 'Gift to a registered charity — itemizable.' },
  { id: 'wo-edu', date: '2026-04-22', merchant: 'Coursera — Python course', category: 'Education', amount: 180, why: 'Skill course related to your freelance work.' },
  { id: 'wo-health', date: '2026-04-12', merchant: 'Quest Diagnostics', category: 'Medical', amount: 420, why: 'Out-of-pocket medical — counts if you itemize.' },
]
const EFFECTIVE_RATE = 0.18
const WITHHELD = 13200
const CURRENT_TAX_YEAR = 2026
const TAX_YEAR_OPTIONS = [2026, 2025, 2024, 2023].map((y) => ({ value: String(y), label: y === CURRENT_TAX_YEAR ? `${y} · current` : String(y) }))
// Prior filed returns (mock). Positive = refund back to you, negative = balance you paid.
const PRIOR_RETURNS = {
  2025: { federal: 1240, state: -180 },
  2024: { federal: -320, state: 95 },
  2023: { federal: 760, state: 210 },
}
const num = (v) => Number(String(v).replace(/[^0-9.]/g, '')) || 0

function groupByType(items) {
  const m = new Map()
  items.forEach((i) => m.set(i.type, (m.get(i.type) || 0) + i.amount))
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
}

export default function MoneyTax() {
  // Real estimate when the household profile + income are on file; else illustrative.
  const taxEst = useMemo(() => getTaxEstimate(), [])
  const taxLive = !!(taxEst && taxEst.ok && taxEst.gross_household_income > 0)
  const effRate = taxLive ? taxEst.effective_federal_rate || EFFECTIVE_RATE : EFFECTIVE_RATE
  const [tab, setTab] = useState('overview')
  const [taxYear, setTaxYear] = useState(String(CURRENT_TAX_YEAR))
  const [items, setItems] = useState(() =>
    taxLive
      ? [{ id: 'wages', date: `${CURRENT_TAX_YEAR}-01-01`, desc: 'Wages — income on file (annual)', type: 'Wages', amount: Math.round(taxEst.gross_household_income) }]
      : INIT_TAXABLE,
  )
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ date: '2026-05-31', desc: '', type: 'Wages', amount: '' })
  const [docs, setDocs] = useState(() => Object.fromEntries(INIT_DOCS.map((d) => [d.id, d.got])))
  const [actions, setActions] = useState(() => Object.fromEntries(INIT_ACTIONS.map((a) => [a.id, a.done])))
  const [woStatus, setWoStatus] = useState(() => Object.fromEntries(INIT_WRITEOFFS.map((w) => [w.id, 'pending'])))
  const setWo = (id, status) => setWoStatus((s) => ({ ...s, [id]: status }))

  const taxableYTD = items.reduce((a, x) => a + x.amount, 0)
  const estTax = Math.round(taxableYTD * effRate)
  const withheld = taxLive ? 0 : WITHHELD
  const stillOwe = Math.max(0, estTax - withheld)
  const bySource = groupByType(items)
  const docsReady = Object.values(docs).filter(Boolean).length
  const docsPct = Math.round((docsReady / INIT_DOCS.length) * 100)
  const woVisible = INIT_WRITEOFFS.filter((w) => woStatus[w.id] !== 'dismissed')
  const writeoffTotal = woVisible.reduce((a, w) => a + w.amount, 0)
  const writeoffSaving = Math.round(writeoffTotal * EFFECTIVE_RATE)
  const yr = Number(taxYear)
  const isCurrentYear = yr === CURRENT_TAX_YEAR
  const priorYr = yr - 1
  const prior = PRIOR_RETURNS[priorYr]
  const priorTotal = prior ? prior.federal + prior.state : 0

  const canAdd = draft.desc.trim() && num(draft.amount) > 0
  const addItem = () => {
    if (!canAdd) return
    setItems((l) => [{ id: `x${l.length + 1}-${draft.desc}`, date: draft.date, desc: draft.desc.trim(), type: draft.type, amount: num(draft.amount) }, ...l])
    setDraft({ date: '2026-05-31', desc: '', type: 'Wages', amount: '' })
    setAdding(false)
  }
  const openAdd = () => {
    setTab('activity')
    setAdding(true)
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        overline="Tax"
        title="Tax center"
        subtitle="A running tally of what's taxable, and everything you need for tax season."
        action={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.24)]"
          >
            <Plus size={15} /> Log taxable income
          </button>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PillRow options={SUBTABS} value={tab} onChange={setTab} />
        <div className="flex items-center gap-2">
          <span className="meta-text whitespace-nowrap">Tax year</span>
          <div className="w-36">
            <Dropdown options={TAX_YEAR_OPTIONS} value={taxYear} onChange={setTaxYear} />
          </div>
        </div>
      </div>

      {tab === 'overview' ? (
        <div className="space-y-6">
          <div className="grid items-start gap-6 lg:grid-cols-3">
            <MoneyCard className="lg:col-span-2">
              <p className="meta-text">Taxable income · {isCurrentYear ? 'YTD' : yr}</p>
              <div className="mt-1">
                <MoneyAmount value={taxableYTD} full size="xl" />
              </div>
              <div className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
                <div>
                  <p className="meta-text">Estimated tax</p>
                  <MoneyAmount value={estTax} full size="sm" tone="negative" />
                </div>
                <div>
                  <p className="meta-text">Withheld / paid</p>
                  <MoneyAmount value={withheld} full size="sm" tone="positive" />
                </div>
                <div>
                  <p className="meta-text">Still set aside</p>
                  <MoneyAmount value={stillOwe} full size="sm" />
                </div>
                <div>
                  <p className="meta-text">{taxLive ? 'Effective rate (fed)' : 'Effective rate'}</p>
                  <p className="money text-base font-medium text-white">{Math.round(effRate * 100)}%</p>
                </div>
              </div>
              <CoachNote className="mt-4">
                {taxLive ? (
                  <>
                    Based on your income on file and filing profile, federal tax runs about {fmtDollarFull(estTax)} at a{' '}
                    {Math.round(effRate * 100)}% effective rate. Log other taxable income (interest, dividends, gains) and your actual
                    withholding so the set-aside number sharpens. Set aside about {fmtDollarFull(stillOwe)} to be safe.
                  </>
                ) : (
                  <>
                    Your $9,200 of 1099 income means quarterly estimated taxes apply — you&apos;re paid through Q4. You&apos;ve
                    realized $2,400 in gains; harvesting a few losers before year-end could trim the bill, and an IRA contribution
                    would lower taxable income further. Set aside about {fmtDollarFull(stillOwe)} to be safe.
                  </>
                )}
              </CoachNote>
            </MoneyCard>
            <MoneyCard>
              <p className="meta-text mb-4">By source</p>
              <RoundGraph segments={bySource} hue="teal" size={150} />
            </MoneyCard>
          </div>

          {/* Previous year's return — quick recap (Federal / State / total refund or payment) */}
          <MoneyCard className="lg:max-w-md">
            <div className="flex items-center justify-between gap-2">
              <p className="meta-text">{priorYr} return</p>
              <span className="rounded-md bg-[rgba(255,255,255,0.05)] px-2 py-0.5 text-xs text-[rgba(255,255,255,0.6)]">Filed</span>
            </div>
            {prior ? (
              <>
                <div className="mt-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-[rgba(255,255,255,0.72)]">Federal</span>
                    <span className="flex items-baseline gap-1.5">
                      <MoneyAmount value={Math.abs(prior.federal)} full size="sm" tone={prior.federal >= 0 ? 'positive' : 'negative'} />
                      <span className="meta-text">{prior.federal >= 0 ? 'refund' : 'owed'}</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-[rgba(255,255,255,0.72)]">State</span>
                    <span className="flex items-baseline gap-1.5">
                      <MoneyAmount value={Math.abs(prior.state)} full size="sm" tone={prior.state >= 0 ? 'positive' : 'negative'} />
                      <span className="meta-text">{prior.state >= 0 ? 'refund' : 'owed'}</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[rgba(255,255,255,0.08)] pt-2.5">
                    <span className="text-sm font-medium text-white">Total {priorTotal >= 0 ? 'refund' : 'paid'}</span>
                    <MoneyAmount value={Math.abs(priorTotal)} full size="sm" tone={priorTotal >= 0 ? 'positive' : 'negative'} />
                  </div>
                </div>
                <CoachNote className="mt-3">
                  {priorTotal >= 0
                    ? `Your ${priorYr} return came back about ${fmtDollarFull(Math.abs(priorTotal))} in refunds — money that sat with the IRS interest-free all year. We can right-size your withholding so more of it lands in your paychecks instead.`
                    : `You owed about ${fmtDollarFull(Math.abs(priorTotal))} on your ${priorYr} return. I'll keep an eye on this year's withholding and estimates so there's no surprise in April.`}
                </CoachNote>
              </>
            ) : (
              <p className="mt-3 text-sm text-[rgba(255,255,255,0.6)]">No {priorYr} return on file yet.</p>
            )}
          </MoneyCard>
        </div>
      ) : null}

      {tab === 'activity' ? (
        <div className="space-y-6">
          <MoneyCard className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="meta-text">{isCurrentYear ? 'Taxable so far this year' : `Taxable income · ${yr}`}</p>
              <div className="mt-1">
                <MoneyAmount value={taxableYTD} full size="xl" />
              </div>
              <p className="meta-text mt-1">Flow AI flags taxable items from your transactions automatically — add anything it missed.</p>
            </div>
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#a855f7] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[#9333ea]"
            >
              <Plus size={15} /> Add taxable item
            </button>
          </MoneyCard>

          {adding ? (
            <MoneyCard>
              <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="meta-text mb-1.5">Date</p>
                  <input type="date" value={draft.date} onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))} className="glass-input w-full text-sm" />
                </div>
                <div>
                  <p className="meta-text mb-1.5">Description</p>
                  <input type="text" placeholder="e.g. Sold TSLA" value={draft.desc} onChange={(e) => setDraft((d) => ({ ...d, desc: e.target.value }))} className="glass-input w-full text-sm" />
                </div>
                <div>
                  <p className="meta-text mb-1.5">Type</p>
                  <Dropdown options={TYPE_OPTIONS} value={draft.type} onChange={(v) => setDraft((d) => ({ ...d, type: v }))} />
                </div>
                <div>
                  <p className="meta-text mb-1.5">Amount</p>
                  <input inputMode="decimal" placeholder="$0" value={draft.amount} onChange={(e) => setDraft((d) => ({ ...d, amount: e.target.value }))} className="glass-input money w-full text-sm" />
                </div>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setAdding(false)} className="rounded-lg border border-[rgba(255,255,255,0.12)] px-3 py-1.5 text-sm text-[rgba(255,255,255,0.7)] hover:text-white">
                  Cancel
                </button>
                <button type="button" onClick={addItem} disabled={!canAdd} className="rounded-lg bg-[#a855f7] px-4 py-1.5 text-sm font-medium text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40">
                  Add
                </button>
              </div>
            </MoneyCard>
          ) : null}

          <MoneyCard padding="p-0">
            <div className="divide-y divide-[rgba(255,255,255,0.06)]">
              {items.map((t, i) => (
                <div key={`${t.id}-${i}`} className="flex items-center gap-4 px-5 py-3">
                  <span className="money w-24 shrink-0 text-xs text-[rgba(255,255,255,0.45)]">{t.date}</span>
                  <p className="flex-1 truncate text-sm text-white">{t.desc}</p>
                  <span className="rounded-md bg-[rgba(255,255,255,0.05)] px-2 py-0.5 text-xs text-[rgba(255,255,255,0.6)]">{t.type}</span>
                  <span className="money w-24 shrink-0 text-right text-sm text-white">{fmtDollarFull(t.amount)}</span>
                </div>
              ))}
            </div>
          </MoneyCard>

          {/* Potential write-offs — deduction candidates Flow AI spotted in transactions */}
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="meta-text flex items-center gap-1.5 uppercase tracking-wide">
                <Bot size={13} className="text-[#d946ef]" /> Potential write-offs
              </p>
              {woVisible.length > 0 ? (
                <p className="text-xs text-[rgba(255,255,255,0.6)]">
                  {fmtDollarFull(writeoffTotal)} in deductions · saves ~{fmtDollarFull(writeoffSaving)}
                </p>
              ) : null}
            </div>

            {woVisible.length > 0 ? (
              <>
                <MoneyCard padding="p-0">
                  <div className="divide-y divide-[rgba(255,255,255,0.06)]">
                    {woVisible.map((w) => {
                      const added = woStatus[w.id] === 'added'
                      return (
                        <div key={w.id} className="flex items-center gap-4 px-5 py-3">
                          <span className="money hidden w-24 shrink-0 text-xs text-[rgba(255,255,255,0.45)] sm:block">{w.date}</span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm text-white">{w.merchant}</p>
                            <p className="meta-text">{w.why}</p>
                          </div>
                          <span className="hidden shrink-0 rounded-md bg-[rgba(45,212,191,0.12)] px-2 py-0.5 text-xs text-[#5eead4] sm:inline">{w.category}</span>
                          <span className="money w-20 shrink-0 text-right text-sm text-white">{fmtDollarFull(w.amount)}</span>
                          <div className="flex w-[116px] shrink-0 items-center justify-end gap-2">
                            {added ? (
                              <>
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5eead4]">
                                  <Check size={13} /> Added
                                </span>
                                <button type="button" onClick={() => setWo(w.id, 'pending')} className="text-xs text-[rgba(255,255,255,0.4)] transition-colors hover:text-white">
                                  Undo
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setWo(w.id, 'added')}
                                  className="rounded-md bg-[#a855f7] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#9333ea]"
                                >
                                  Add
                                </button>
                                <button type="button" onClick={() => setWo(w.id, 'dismissed')} aria-label="Dismiss" className="text-[rgba(255,255,255,0.4)] transition-colors hover:text-white">
                                  <X size={15} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </MoneyCard>
                <CoachNote className="mt-3">
                  I scanned your transactions and flagged a few expenses that look deductible — about {fmtDollarFull(writeoffTotal)} that
                  could trim your tax by roughly {fmtDollarFull(writeoffSaving)}. Add the ones that apply and I&apos;ll keep them ready for
                  filing; tap the × on anything that isn&apos;t.
                </CoachNote>
              </>
            ) : (
              <MoneyCard>
                <p className="text-sm text-[rgba(255,255,255,0.6)]">All caught up — I&apos;ll surface new write-off candidates here as fresh transactions come in.</p>
              </MoneyCard>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'checklist' ? (
        <div className="space-y-6">
          <MoneyCard className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="meta-text">Documents gathered</p>
              <p className="money mt-1 text-2xl font-medium text-white">
                {docsReady} <span className="text-[rgba(255,255,255,0.45)]">of {INIT_DOCS.length}</span>
              </p>
            </div>
            <FlowRing value={docsPct} variant="full" size="md" color="teal" ariaLabel={`${docsPct}% of documents gathered`} />
          </MoneyCard>

          <div className="grid items-start gap-6 lg:grid-cols-2">
            <div>
              <p className="meta-text mb-3 uppercase tracking-wide">Documents to gather</p>
              <MoneyCard padding="p-0">
                <div className="divide-y divide-[rgba(255,255,255,0.06)]">
                  {INIT_DOCS.map((d) => {
                    const got = docs[d.id]
                    return (
                      <div key={d.id} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-[rgba(255,255,255,0.02)]">
                        <button
                          type="button"
                          aria-pressed={got}
                          onClick={() => setDocs((s) => ({ ...s, [d.id]: !s[d.id] }))}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <span
                            className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors ${
                              got ? 'border-[#2dd4bf] bg-[rgba(45,212,191,0.18)]' : 'border-[rgba(255,255,255,0.22)]'
                            }`}
                          >
                            {got ? <Check size={13} className="text-[#2dd4bf]" /> : null}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className={`text-sm ${got ? 'text-[rgba(255,255,255,0.55)]' : 'text-white'}`}>{d.label}</p>
                            <p className="meta-text">from {d.from}</p>
                          </div>
                        </button>
                        <span className={`shrink-0 text-xs ${got ? 'text-[#5eead4]' : 'text-[rgba(255,255,255,0.4)]'}`}>{got ? 'Ready' : 'Waiting'}</span>
                        <InfoTip label={`About ${d.label}`}>
                          <p className="font-medium text-white">{d.label}</p>
                          <p className="mt-0.5">{d.use}</p>
                          <p className="mt-1 text-[rgba(255,255,255,0.5)]">Where to get it: {d.where}</p>
                        </InfoTip>
                      </div>
                    )
                  })}
                </div>
              </MoneyCard>
            </div>

            <div>
              <p className="meta-text mb-3 uppercase tracking-wide">Before you file</p>
              <MoneyCard padding="p-0">
                <div className="divide-y divide-[rgba(255,255,255,0.06)]">
                  {INIT_ACTIONS.map((a) => {
                    const done = actions[a.id]
                    return (
                      <button aria-label="Confirm"
                        key={a.id}
                        type="button"
                        onClick={() => setActions((s) => ({ ...s, [a.id]: !s[a.id] }))}
                        className="flex w-full items-start gap-3 px-5 py-3 text-left transition-colors hover:bg-[rgba(255,255,255,0.02)]"
                      >
                        <span
                          className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors ${
                            done ? 'border-[#2dd4bf] bg-[rgba(45,212,191,0.18)]' : 'border-[rgba(255,255,255,0.22)]'
                          }`}
                        >
                          {done ? <Check size={13} className="text-[#2dd4bf]" /> : null}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm ${done ? 'text-[rgba(255,255,255,0.45)] line-through' : 'text-white'}`}>{a.label}</p>
                          <p className="meta-text">{a.detail}</p>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </MoneyCard>
            </div>
          </div>

          <MoneyCard>
            <p className="meta-text mb-3 uppercase tracking-wide">Key deadlines</p>
            <ul className="space-y-3">
              {DEADLINES.map((d) => (
                <li key={d.date} className="flex gap-3 text-sm">
                  <span className="flex w-16 shrink-0 items-center gap-1.5 font-medium text-[#5eead4]">
                    <CalendarDays size={14} /> {d.date}
                  </span>
                  <span className="text-[rgba(255,255,255,0.82)]">{d.text}</span>
                </li>
              ))}
            </ul>
            <CoachNote className="mt-4">
              I&apos;ll remind you before each deadline and pre-fill the numbers I&apos;ve been tracking, so filing is mostly
              review-and-confirm.
            </CoachNote>
          </MoneyCard>
        </div>
      ) : null}
    </div>
  )
}

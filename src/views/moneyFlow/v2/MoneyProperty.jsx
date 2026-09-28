// src/views/moneyFlow/v2/MoneyProperty.jsx
//
// Property Wealth (optional top-level section). Sub-tabs: Overview, Payoff
// calculator (2-col), Equity tracker, Value tracker. "Update property" opens an
// inline form so the user enters real values; equity, ownership, the payoff
// calculator, and the trackers all derive from it.

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Pencil, X, Plus, ChevronDown, Check } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import PillRow from '../../../components/moneyFlow/v2/PillRow.jsx'
import GradientLineGraph from '../../../components/moneyFlow/v2/GradientLineGraph.jsx'
import DeltaChip from '../../../components/moneyFlow/v2/DeltaChip.jsx'
import FlowRing from '../../../components/moneyFlow/v2/FlowRing.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import MoneyDial from '../../../components/moneyFlow/v2/MoneyDial.jsx'
import HowToApply from '../../../components/moneyFlow/v2/HowToApply.jsx'
import MoneyModal from '../../../components/moneyFlow/v2/MoneyModal.jsx'
import { getPlaidAccounts } from '../../../lib/money/plaidClient.js'

// Live mortgage balance from the linked bank, if present. Plaid exposes the loan
// balance but not the home's market value — the user supplies that.
const livePlaidMortgage = () => {
  const m = getPlaidAccounts().find((a) => a.type === 'loan' && /mortgage/i.test(`${a.subtype || ''} ${a.name || ''}`))
  return m ? Math.round(Number(m.current) || 0) : 0
}

const SUBTABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'payoff', label: 'Payoff calculator' },
  { value: 'equity', label: 'Equity tracker' },
  { value: 'value', label: 'Value tracker' },
]
const VALUE_HIST = [388000, 392000, 398000, 405000, 410000, 414000]
const EQUITY_HIST = [78000, 84000, 90000, 96000, 101000, 106000]
const TRACK_LABELS = ['Dec', 'Mar', 'Jun']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const INIT_PROPERTIES = [
  { address: '123 Maple Street', type: 'Single-family home · 30-yr fixed', value: 420000, mortgage: 310000, rate: 4.1, payment: 1498, original: 360000 },
]
const BLANK_PROPERTY = { address: '', type: '', value: '', mortgage: '', rate: '', payment: '', original: '' }

function amortize(balance, annualRate, payment) {
  const r = annualRate / 100 / 12
  if (payment <= balance * r) return { months: Infinity, interest: Infinity, series: [balance] }
  let bal = balance
  let months = 0
  let interest = 0
  const series = [balance]
  while (bal > 0 && months < 1200) {
    const i = bal * r
    interest += i
    bal = bal + i - payment
    months += 1
    if (months % 12 === 0 || bal <= 0) series.push(Math.max(0, Math.round(bal)))
  }
  return { months, interest, series }
}
const num = (v) => Number(String(v).replace(/[^0-9.]/g, '')) || 0

function Field({ label, value, onChange, prefix, suffix }) {
  return (
    <div>
      <p className="meta-text mb-1.5">{label}</p>
      <div className="glass-input flex items-center gap-1 text-sm">
        {prefix ? <span className="money text-[rgba(255,255,255,0.5)]">{prefix}</span> : null}
        <input value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" className="money w-full bg-transparent text-white outline-none" />
        {suffix ? <span className="money text-[rgba(255,255,255,0.5)]">{suffix}</span> : null}
      </div>
    </div>
  )
}

// Clickable property title that opens a menu to pick which property to review.
// Portaled to <body> so the menu escapes the header's clipping.
function PropertySelect({ properties, activeIdx, onSelect }) {
  const [open, setOpen] = useState(false)
  const [rect, setRect] = useState(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const active = properties[activeIdx] || properties[0]

  useEffect(() => {
    if (!open) return undefined
    const r = triggerRef.current?.getBoundingClientRect()
    if (r) setRect({ left: r.left, top: r.bottom + 6, width: Math.max(260, r.width) })
    const onDoc = (e) => {
      if (triggerRef.current?.contains(e.target)) return
      if (menuRef.current?.contains(e.target)) return
      setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <>
      <button aria-label="Expand"
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="group inline-flex max-w-full items-center gap-2"
      >
        <span className="h-section truncate">{active?.address}</span>
        <ChevronDown size={18} className={`shrink-0 text-[rgba(255,255,255,0.45)] transition-transform group-hover:text-white ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && rect
        ? createPortal(
            <div
              ref={menuRef}
              role="listbox"
              style={{ position: 'fixed', left: rect.left, top: rect.top, width: rect.width, zIndex: 60 }}
              className="rounded-lg border border-[rgba(255,255,255,0.12)] bg-[#0b0d18] py-1 shadow-xl"
            >
              <p className="px-3 pb-1 pt-1.5 text-[10px] uppercase tracking-wider text-[rgba(255,255,255,0.4)]">Review property</p>
              {properties.map((p, i) => {
                const isActive = i === activeIdx
                return (
                  <button
                    key={`${p.address}-${i}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onClick={() => {
                      onSelect(i)
                      setOpen(false)
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors ${
                      isActive ? 'text-[#5eead4]' : 'text-[rgba(255,255,255,0.82)] hover:bg-[rgba(255,255,255,0.06)]'
                    }`}
                  >
                    <span className="min-w-0 truncate">
                      {p.address}
                      {p.type ? <span className="text-[rgba(255,255,255,0.4)]"> · {p.type}</span> : null}
                    </span>
                    {isActive ? <Check size={14} className="shrink-0" /> : null}
                  </button>
                )
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

export default function MoneyProperty() {
  const [tab, setTab] = useState('overview')
  const mortgageLinked = livePlaidMortgage() > 0
  const [properties, setProperties] = useState(() => {
    const mort = livePlaidMortgage()
    return mort > 0
      ? [{ ...INIT_PROPERTIES[0], address: 'Your home', type: 'Linked mortgage · add your home value', mortgage: mort }]
      : INIT_PROPERTIES
  })
  const [activeIdx, setActiveIdx] = useState(0)
  const data = properties[activeIdx] || properties[0]
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(data)
  const [extra, setExtra] = useState(300)
  const [adding, setAdding] = useState(false)
  const [addDraft, setAddDraft] = useState(BLANK_PROPERTY)

  const equity = data.value - data.mortgage
  const ownership = data.value ? Math.round((equity / data.value) * 100) : 0
  const base = amortize(data.mortgage, data.rate, data.payment)
  const withExtra = amortize(data.mortgage, data.rate, data.payment + extra)
  const interestSaved = Math.max(0, base.interest - withExtra.interest)
  const yrsSaved = Math.max(0, (base.months - withExtra.months) / 12)
  const yrs = Math.floor(withExtra.months / 12)
  const mos = withExtra.months % 12
  const paidToDate = Math.max(0, data.original - data.mortgage)
  const interestThisMonth = Math.round((data.mortgage * data.rate) / 100 / 12)
  const principalThisMonth = Math.max(0, Math.round(data.payment - interestThisMonth))
  const payoffIdx = 2026 * 12 + 5 + (Number.isFinite(base.months) ? base.months : 0)
  const payoffLabel = `${MONTHS[payoffIdx % 12]} ${Math.floor(payoffIdx / 12)}`
  const valueSeries = [...VALUE_HIST, data.value]
  const equitySeries = [...EQUITY_HIST, equity]

  const openEdit = () => {
    setDraft(data)
    setEditing(true)
    setTab('overview')
  }
  const saveEdit = () => {
    setProperties((list) =>
      list.map((p, i) =>
        i === activeIdx
          ? { ...p, value: num(draft.value), mortgage: num(draft.mortgage), rate: num(draft.rate), payment: num(draft.payment), original: num(draft.original) }
          : p,
      ),
    )
    setEditing(false)
  }
  const setD = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }))
  const canAddProperty = addDraft.address.trim() && num(addDraft.value) > 0
  const addProperty = () => {
    if (!canAddProperty) return
    const p = {
      address: addDraft.address.trim(),
      type: addDraft.type.trim() || 'Property',
      value: num(addDraft.value),
      mortgage: num(addDraft.mortgage),
      rate: num(addDraft.rate),
      payment: num(addDraft.payment),
      original: num(addDraft.original) || num(addDraft.mortgage),
    }
    setActiveIdx(properties.length)
    setProperties((list) => [...list, p])
    setAddDraft(BLANK_PROPERTY)
    setAdding(false)
    setTab('overview')
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="meta-text mb-1 uppercase tracking-wide">Property Wealth</p>
          <PropertySelect properties={properties} activeIdx={activeIdx} onSelect={setActiveIdx} />
          <p className="body-text mt-1 text-sm leading-snug">{data.type}</p>
        </div>
        <div className="flex flex-shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setAddDraft(BLANK_PROPERTY)
              setAdding(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.04)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:border-[rgba(255,255,255,0.2)]"
          >
            <Plus size={14} /> Add a property
          </button>
          <button
            type="button"
            onClick={openEdit}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.24)]"
          >
            <Pencil size={14} /> Update property
          </button>
        </div>
      </div>
      <PillRow options={SUBTABS} value={tab} onChange={setTab} />

      {editing ? (
        <MoneyCard>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-semibold text-white">Update your property</p>
            <button type="button" onClick={() => setEditing(false)} aria-label="Close" className="text-[rgba(255,255,255,0.4)] hover:text-white">
              <X size={16} />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Home value" prefix="$" value={draft.value} onChange={setD('value')} />
            <Field label="Original loan" prefix="$" value={draft.original} onChange={setD('original')} />
            <Field label="Mortgage balance" prefix="$" value={draft.mortgage} onChange={setD('mortgage')} />
            <Field label="Interest rate" suffix="%" value={draft.rate} onChange={setD('rate')} />
            <Field label="Monthly payment" prefix="$" value={draft.payment} onChange={setD('payment')} />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(false)} className="rounded-lg border border-[rgba(255,255,255,0.12)] px-3 py-1.5 text-sm text-[rgba(255,255,255,0.7)] hover:text-white">
              Cancel
            </button>
            <button type="button" onClick={saveEdit} className="rounded-lg bg-[#a855f7] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#9333ea]">
              Save
            </button>
          </div>
        </MoneyCard>
      ) : null}

      {tab === 'overview' ? (
        <div className="space-y-6">
          {mortgageLinked ? (
            <CoachNote tone="caution">
              Your mortgage balance is live from the linked bank. Home value, rate, and payment are estimates — tap{' '}
              <span className="font-semibold text-white">Update property</span> to enter your real numbers for exact equity.
            </CoachNote>
          ) : null}
          <div className="grid gap-6 lg:grid-cols-3">
            <MoneyCard tone="positive" className="lg:col-span-2">
              <p className="meta-text">Home equity</p>
              <div className="mt-1">
                <MoneyAmount value={equity} full size="xl" />
              </div>
              <div className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
                <div>
                  <p className="meta-text">Market value</p>
                  <MoneyAmount value={data.value} full size="sm" />
                </div>
                <div>
                  <p className="meta-text">Mortgage balance</p>
                  <MoneyAmount value={data.mortgage} full size="sm" tone="negative" />
                </div>
                <div>
                  <p className="meta-text">Monthly payment</p>
                  <MoneyAmount value={data.payment} full size="sm" suffix="/mo" />
                </div>
              </div>
              <CoachNote tone="positive" label="Building fast." className="mt-4">
                Equity grows two ways at once — principal paydown plus rising value. Each payment now sends more to principal
                than interest, so it accelerates from here.
              </CoachNote>
            </MoneyCard>
            <MoneyCard className="flex flex-col items-center justify-center text-center">
              <p className="meta-text mb-3">You own</p>
              <FlowRing value={ownership} variant="full" size="lg" color="teal" />
              <p className="money mt-3 text-2xl font-medium text-white">{ownership}%</p>
              <p className="meta-text">of your home&apos;s value</p>
              {ownership >= 20 ? (
                <CoachNote tone="positive" className="mt-4 text-left">
                  You&apos;re past 20% equity — you can ask your lender to drop PMI. That&apos;s often $50–150/mo back in your
                  pocket.
                </CoachNote>
              ) : null}
            </MoneyCard>
          </div>
          <MoneyCard tone="negative">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="meta-text">Left to pay off</p>
                <div className="mt-1">
                  <MoneyAmount value={data.mortgage} full size="xl" tone="default" />
                </div>
                <p className="meta-text mt-1">of ${data.original.toLocaleString()} original loan · est. payoff {payoffLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setTab('payoff')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.24)]"
              >
                Open payoff calculator
              </button>
            </div>
            <div className="mt-4 grid gap-x-8 gap-y-3 border-t border-[rgba(255,255,255,0.06)] pt-4 sm:grid-cols-3">
              <div>
                <p className="meta-text">Paid to date</p>
                <MoneyAmount value={paidToDate} full size="sm" tone="positive" />
              </div>
              <div>
                <p className="meta-text">Principal this month</p>
                <MoneyAmount value={principalThisMonth} full size="sm" />
              </div>
              <div>
                <p className="meta-text">Interest this month</p>
                <MoneyAmount value={interestThisMonth} full size="sm" tone="negative" />
              </div>
            </div>
            <CoachNote tone="positive" className="mt-4">
              Extra principal is one of the highest guaranteed returns you can get — model how much faster you&apos;d be free in
              the calculator.
            </CoachNote>
          </MoneyCard>
        </div>
      ) : null}

      {tab === 'payoff' ? (
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          <MoneyCard>
            <p className="meta-text">Debt-free in</p>
            <p className="money mt-1 text-5xl font-medium text-white">
              {yrs} yr{mos ? ` ${mos} mo` : ''}
            </p>
            <p className="meta-text mt-1">
              paying ${data.payment.toLocaleString()} + an extra ${extra.toLocaleString()}/mo at {data.rate}% APR
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-10">
              <div>
                <p className="meta-text">Interest saved</p>
                <MoneyAmount value={Math.round(interestSaved)} full size="sm" tone="positive" />
              </div>
              <div>
                <p className="meta-text">Sooner by</p>
                <p className="money text-base font-medium text-[#2dd4bf]">{yrsSaved.toFixed(1)} yrs</p>
              </div>
            </div>
            <div className="mt-4">
              <GradientLineGraph data={withExtra.series} color="magenta" width={520} height={150} axis showEndpoints xLabels={['now', `${Math.round(yrs / 2)}y`, `${yrs}y`]} className="w-full" />
            </div>
          </MoneyCard>
          <div className="space-y-6">
            <MoneyCard className="flex flex-col justify-center">
            <p className="meta-text mb-2">Extra payment / month</p>
            <MoneyDial value={extra} onChange={setExtra} min={0} max={2000} />
            <CoachNote tone="positive" className="mt-4">
              Every extra dollar here goes straight to principal with no interest attached — at a {data.rate}% rate that&apos;s a
              guaranteed {data.rate}% return, better than most &ldquo;safe&rdquo; options.
            </CoachNote>
          </MoneyCard>
          <HowToApply
            steps={[
              `Set up an extra $${extra.toLocaleString()}/mo payment with your loan servicer and mark it "principal only."`,
              `Confirm the extra is applied to principal — not escrow or next month's payment — in your servicer's settings.`,
              `Keep the autopay running; consistency is what cuts the ${yrs}-year payoff and saves the interest.`,
              `If you refinance or rates change, re-run this with the new APR before committing extra cash.`,
            ]}
            askPrompt={`How do I pay off my mortgage in about ${yrs} years by adding $${extra.toLocaleString()}/mo at ${data.rate}% APR?`}
            />
          </div>
        </div>
      ) : null}

      {tab === 'equity' ? (
        <div className="space-y-6">
          <MoneyCard>
            <div className="flex items-baseline justify-between">
              <div>
                <p className="meta-text">Current equity</p>
                <div className="mt-1">
                  <MoneyAmount value={equity} full size="xl" />
                </div>
              </div>
              <DeltaChip value={32000} format="dollar" goodDirection="up" label="vs 6 mo ago" />
            </div>
            <div className="mt-4">
              <GradientLineGraph data={equitySeries} color="teal" width={560} height={150} axis showEndpoints xLabels={TRACK_LABELS} className="w-full" />
            </div>
          </MoneyCard>
          <CoachNote label="How this grows.">
            Equity climbs two ways at once — every payment chips at the principal while the home&apos;s value rises. An extra
            $200/mo toward principal would build equity faster and cut years off the loan.
          </CoachNote>
        </div>
      ) : null}

      {tab === 'value' ? (
        <div className="space-y-6">
          <MoneyCard>
            <div className="flex items-baseline justify-between">
              <div>
                <p className="meta-text">Estimated market value</p>
                <div className="mt-1">
                  <MoneyAmount value={data.value} full size="xl" />
                </div>
              </div>
              <DeltaChip value={8.2} format="percent" goodDirection="up" label="vs 6 mo ago" />
            </div>
            <div className="mt-4">
              <GradientLineGraph data={valueSeries} color="magenta" width={560} height={150} axis showEndpoints xLabels={TRACK_LABELS} className="w-full" />
            </div>
          </MoneyCard>
          <CoachNote>
            <span className="font-semibold text-[#2dd4bf]">+8.2% in 6 months</span> outpaces the ~4% national average — great,
            but treat fast gains as a bonus, not a plan. Update your estimate anytime with the button above.
          </CoachNote>
        </div>
      ) : null}

      <MoneyModal open={adding} onClose={() => setAdding(false)} title="Add a property" maxWidth="max-w-xl">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <p className="meta-text mb-1.5">Address / name</p>
            <input
              autoFocus
              value={addDraft.address}
              onChange={(e) => setAddDraft((d) => ({ ...d, address: e.target.value }))}
              placeholder="e.g. 12 Oak Ave"
              className="glass-input w-full text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <p className="meta-text mb-1.5">Type</p>
            <input
              value={addDraft.type}
              onChange={(e) => setAddDraft((d) => ({ ...d, type: e.target.value }))}
              placeholder="e.g. Rental condo · 15-yr fixed"
              className="glass-input w-full text-sm"
            />
          </div>
          <Field label="Home value" prefix="$" value={addDraft.value} onChange={(v) => setAddDraft((d) => ({ ...d, value: v }))} />
          <Field label="Original loan" prefix="$" value={addDraft.original} onChange={(v) => setAddDraft((d) => ({ ...d, original: v }))} />
          <Field label="Mortgage balance" prefix="$" value={addDraft.mortgage} onChange={(v) => setAddDraft((d) => ({ ...d, mortgage: v }))} />
          <Field label="Interest rate" suffix="%" value={addDraft.rate} onChange={(v) => setAddDraft((d) => ({ ...d, rate: v }))} />
          <Field label="Monthly payment" prefix="$" value={addDraft.payment} onChange={(v) => setAddDraft((d) => ({ ...d, payment: v }))} />
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setAdding(false)}
            className="rounded-lg border border-[rgba(255,255,255,0.12)] px-4 py-2 text-sm text-[rgba(255,255,255,0.75)] transition-colors hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={addProperty}
            disabled={!canAddProperty}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#a855f7] px-4 py-2 text-sm font-medium text-white transition-opacity hover:bg-[#9333ea] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus size={15} /> Add property
          </button>
        </div>
      </MoneyModal>
    </div>
  )
}

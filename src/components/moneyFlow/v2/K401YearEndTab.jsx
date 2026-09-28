// src/components/moneyFlow/v2/K401YearEndTab.jsx
//
// Year-end 401(k) checklist for the Money Flow v2 401k page — progress ring,
// the key IRS limits, an interactive (localStorage-persisted) checklist, and the
// following year's limit note. Data from the shared k401Content lib.

import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import MoneyCard from './MoneyCard.jsx'
import FlowRing from './FlowRing.jsx'
import CoachNote from './CoachNote.jsx'
import { YEAR_END_CHECKLIST, LIMITS_2026, NEXT_YEAR_NOTE } from '../../../lib/money/k401Content.js'

const KEY = 'mf2.k401YearEnd'
const fmt = (n) => `$${n.toLocaleString()}`

export default function K401YearEndTab() {
  const [checked, setChecked] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '{}')
    } catch {
      return {}
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(checked))
    } catch {
      /* ignore quota / private mode */
    }
  }, [checked])

  const done = YEAR_END_CHECKLIST.filter((i) => checked[i.id]).length
  const total = YEAR_END_CHECKLIST.length
  const pct = Math.round((done / total) * 100)
  const allDone = done === total

  return (
    <div className="space-y-6">
      <MoneyCard className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="meta-text">2026 year-end checklist</p>
          <p className="money mt-1 text-2xl font-medium text-white">
            {done} <span className="text-[rgba(255,255,255,0.45)]">of {total}</span>
          </p>
        </div>
        <FlowRing value={pct} variant="full" size="md" color={allDone ? 'teal' : 'purple'} ariaLabel={`${pct}% complete`} />
      </MoneyCard>

      <div className="rounded-lg px-4 py-2.5 text-xs" style={{ background: 'rgba(45,212,191,0.06)', border: '1px solid rgba(45,212,191,0.2)' }}>
        <span className="font-medium text-[#5eead4]">2026 key limits — </span>
        <span className="text-[rgba(255,255,255,0.7)]">
          Employee deferral {fmt(LIMITS_2026.deferral)} · Catch-up (50–59, 64+) {fmt(LIMITS_2026.catchUp)} · Super catch-up (60–63) {fmt(LIMITS_2026.superCatchUp)} · §415(c) total {fmt(LIMITS_2026.total)}
        </span>
      </div>

      <MoneyCard padding="p-0">
        <div className="divide-y divide-[rgba(255,255,255,0.06)]">
          {YEAR_END_CHECKLIST.map((item) => {
            const isDone = !!checked[item.id]
            return (
              <button aria-label="Confirm"
                key={item.id}
                type="button"
                onClick={() => setChecked((c) => ({ ...c, [item.id]: !c[item.id] }))}
                className="flex w-full items-start gap-3 px-5 py-3 text-left transition-colors hover:bg-[rgba(255,255,255,0.02)]"
              >
                <span
                  className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors ${
                    isDone ? 'border-[#2dd4bf] bg-[rgba(45,212,191,0.18)]' : 'border-[rgba(255,255,255,0.22)]'
                  }`}
                >
                  {isDone ? <Check size={13} className="text-[#2dd4bf]" /> : null}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm ${isDone ? 'text-[rgba(255,255,255,0.45)] line-through' : 'text-white'}`}>{item.text}</p>
                  <p className="meta-text mt-0.5">{item.detail}</p>
                </div>
              </button>
            )
          })}
        </div>
      </MoneyCard>

      <MoneyCard>
        <p className="meta-text uppercase tracking-wide">2027 limits</p>
        <p className="mt-2 text-sm leading-relaxed text-[rgba(255,255,255,0.72)]">{NEXT_YEAR_NOTE}</p>
      </MoneyCard>

      <CoachNote>
        I&apos;ll remind you before each year-end deadline and track your pacing so nothing slips. This is educational — confirm limits and plan rules with your administrator.
      </CoachNote>
    </div>
  )
}

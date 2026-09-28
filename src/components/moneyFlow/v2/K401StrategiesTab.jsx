// src/components/moneyFlow/v2/K401StrategiesTab.jsx
//
// 401(k) strategy library for the Money Flow v2 401k page — an accordion of
// strategy cards (def, worked example, when it applies / doesn't, tax forms,
// sources). v2-styled; data from the shared k401Content lib.

import { useState } from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import MoneyCard from './MoneyCard.jsx'
import { K401_STRATEGIES, LIMITS_2026 } from '../../../lib/money/k401Content.js'

const fmt = (n) => `$${n.toLocaleString()}`

function StrategyCard({ s }) {
  const [open, setOpen] = useState(false)
  return (
    <MoneyCard padding="p-0">
      <button aria-label="Expand" type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-5 py-4 text-left">
        <span className="money w-5 shrink-0 text-xs text-[rgba(255,255,255,0.4)]">{s.num}</span>
        <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px]" style={{ background: `${s.tagColor}1f`, color: s.tagColor, border: `1px solid ${s.tagColor}44` }}>
          {s.tag}
        </span>
        <span className="flex-1 text-sm font-semibold text-white">{s.title}</span>
        <ChevronDown size={15} className={`shrink-0 text-[rgba(255,255,255,0.5)] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open ? (
        <div className="flex flex-col gap-3 px-5 pb-5">
          <p className="text-sm leading-relaxed text-[rgba(255,255,255,0.72)]">{s.def}</p>
          <div className="rounded-lg p-3" style={{ background: 'rgba(45,212,191,0.06)', border: '1px solid rgba(45,212,191,0.15)' }}>
            <p className="mb-1 text-xs font-semibold text-[#5eead4]">Worked example</p>
            <p className="text-xs leading-relaxed text-[rgba(255,255,255,0.72)]">{s.example}</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-xs font-semibold text-[#4ade80]">When it applies</p>
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-[rgba(255,255,255,0.72)]">
                {s.applies.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold text-[#f87171]">When it doesn&apos;t</p>
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-[rgba(255,255,255,0.72)]">
                {s.doesNot.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          </div>
          <p className="text-xs text-[rgba(255,255,255,0.5)]">
            <span className="font-semibold text-[rgba(255,255,255,0.7)]">Tax forms: </span>
            {s.taxForms}
          </p>
          <p className="text-xs text-[rgba(255,255,255,0.5)]">
            <span className="font-semibold text-[rgba(255,255,255,0.7)]">Sources: </span>
            {s.sources.map((l, i) => (
              <span key={l.url}>
                {i > 0 ? ' · ' : ''}
                <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-[#5eead4] hover:text-white">
                  {l.label}
                  <ExternalLink size={10} aria-hidden="true" />
                </a>
              </span>
            ))}
          </p>
        </div>
      ) : null}
    </MoneyCard>
  )
}

export default function K401StrategiesTab() {
  return (
    <div className="space-y-3">
      <div className="rounded-lg px-4 py-2.5 text-xs" style={{ background: 'rgba(45,212,191,0.06)', border: '1px solid rgba(45,212,191,0.2)' }}>
        <span className="font-medium text-[#5eead4]">2026 IRS limits — </span>
        <span className="text-[rgba(255,255,255,0.7)]">
          Employee deferral {fmt(LIMITS_2026.deferral)} · Catch-up (50–59, 64+) {fmt(LIMITS_2026.catchUp)} · Super catch-up (60–63) {fmt(LIMITS_2026.superCatchUp)} · §415(c) total {fmt(LIMITS_2026.total)}
        </span>
      </div>
      {K401_STRATEGIES.map((s) => (
        <StrategyCard key={s.id} s={s} />
      ))}
      <p className="px-1 text-[11px] italic text-[rgba(255,255,255,0.4)]">
        Educational only. Confirm limits, plan rules, and conversion / distribution decisions with your plan administrator and a tax professional.
      </p>
    </div>
  )
}

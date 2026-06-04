// src/views/moneyFlow/v2/Money401k.jsx
//
// 401k (optional top-level section). Sub-tabs: Overview (your tracked numbers +
// advice) and a Retirement calculator (independent what-if). "Update 401k" opens
// an inline form so the user enters their real data, which drives the overview.

import { useState } from 'react'
import { CheckCircle2, Pencil, X } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import PillRow from '../../../components/moneyFlow/v2/PillRow.jsx'
import GradientLineGraph from '../../../components/moneyFlow/v2/GradientLineGraph.jsx'
import MoneyDial from '../../../components/moneyFlow/v2/MoneyDial.jsx'
import RailMessage from '../../../components/moneyFlow/v2/RailMessage.jsx'
import FlowRing from '../../../components/moneyFlow/v2/FlowRing.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import K401StrategiesTab from '../../../components/moneyFlow/v2/K401StrategiesTab.jsx'
import K401YearEndTab from '../../../components/moneyFlow/v2/K401YearEndTab.jsx'
import HowToApply from '../../../components/moneyFlow/v2/HowToApply.jsx'
import { fmtDollar } from '../../../lib/money/format.js'
import { getPlaidAccounts } from '../../../lib/money/plaidClient.js'

const SUBTABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'calc', label: 'Retirement calculator' },
  { value: 'strategies', label: 'Strategies' },
  { value: 'yearend', label: 'Year-End' },
]
const RETIRE_GOAL = 1200000
const INIT = { balance: 24000, monthly: 600, matchPct: 4, curAge: 32, retAge: 67, rate: 7 }
// Live 401k balance from the linked bank, if present (contribution/match/age stay
// user-entered — Plaid only exposes the balance).
const livePlaid401k = () => {
  const acct = getPlaidAccounts().find((a) => a.type === 'investment' && /401\s*k/i.test(`${a.subtype || ''} ${a.name || ''}`))
  return acct ? Math.round(Number(acct.current) || 0) : 0
}

function project(initial, monthly, years, rate) {
  const r = rate / 100 / 12
  const n = Math.round(years * 12)
  let bal = initial
  const series = [bal]
  for (let i = 0; i < n; i += 1) {
    bal = bal * (1 + r) + monthly
    if ((i + 1) % 12 === 0) series.push(bal)
  }
  return { final: bal, series }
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

export default function Money401k() {
  const liveBalance = livePlaid401k()
  const initData = liveBalance > 0 ? { ...INIT, balance: liveBalance } : INIT
  const [tab, setTab] = useState('overview')
  const [data, setData] = useState(initData)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(initData)
  // Independent what-if state for the calculator.
  const [cBal, setCBal] = useState(initData.balance)
  const [cMonthly, setCMonthly] = useState(INIT.monthly)
  const [cAge, setCAge] = useState(INIT.curAge)
  const [cRet, setCRet] = useState(INIT.retAge)
  const [cRate, setCRate] = useState(INIT.rate)

  const years = Math.max(1, data.retAge - data.curAge)
  const projection = project(data.balance, data.monthly, years, data.rate).final
  const onTrack = Math.round((projection / RETIRE_GOAL) * 100)
  const taxBack = Math.round(data.monthly * 0.22)

  const cYears = Math.max(1, cRet - cAge)
  const cProj = project(cBal, cMonthly, cYears, cRate)
  const xLabels = [`age ${cAge}`, `${Math.round((cAge + cRet) / 2)}`, `${cRet}`]

  const openEdit = () => {
    setDraft(data)
    setEditing(true)
    setTab('overview')
  }
  const saveEdit = () => {
    setData({ balance: num(draft.balance), monthly: num(draft.monthly), matchPct: num(draft.matchPct), curAge: num(draft.curAge), retAge: num(draft.retAge), rate: num(draft.rate) })
    setEditing(false)
  }
  const setD = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }))

  return (
    <div className="space-y-6">
      <SectionHeader
        overline="401k"
        title="Retirement"
        subtitle="Advice based on your finances."
        action={
          <button
            type="button"
            onClick={openEdit}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.24)]"
          >
            <Pencil size={14} /> Update 401k
          </button>
        }
      />
      <PillRow options={SUBTABS} value={tab} onChange={setTab} />

      {editing ? (
        <MoneyCard>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-semibold text-white">Update your 401k</p>
            <button type="button" onClick={() => setEditing(false)} aria-label="Close" className="text-[rgba(255,255,255,0.4)] hover:text-white">
              <X size={16} />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Current balance" prefix="$" value={draft.balance} onChange={setD('balance')} />
            <Field label="Monthly contribution" prefix="$" value={draft.monthly} onChange={setD('monthly')} />
            <Field label="Employer match" suffix="%" value={draft.matchPct} onChange={setD('matchPct')} />
            <Field label="Current age" value={draft.curAge} onChange={setD('curAge')} />
            <Field label="Retirement age" value={draft.retAge} onChange={setD('retAge')} />
            <Field label="Expected return" suffix="%" value={draft.rate} onChange={setD('rate')} />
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
          <div className="grid gap-6 sm:grid-cols-3">
            <MoneyCard tone="magenta">
              <p className="meta-text">Current balance</p>
              <div className="mt-1">
                <MoneyAmount value={data.balance} full size="lg" />
              </div>
              <CoachNote className="mt-3">Compounding stays quiet early and snowballs later — the balance does more of the work over time than your deposits.</CoachNote>
            </MoneyCard>
            <MoneyCard tone="positive">
              <p className="meta-text">Your contribution</p>
              <div className="mt-1">
                <MoneyAmount value={data.monthly} full size="lg" suffix="/mo" />
              </div>
              <p className="meta-text mt-1">pre-tax to your 401k</p>
              <CoachNote tone="positive" className="mt-3">
                Pretax, so about {fmtDollar(taxBack)}/mo of that comes back at the 22% bracket — you invest {fmtDollar(data.monthly)} for a
                net near {fmtDollar(data.monthly - taxBack)}.
              </CoachNote>
            </MoneyCard>
            <MoneyCard tone="positive">
              <p className="meta-text">Employer match</p>
              <p className="mt-1 flex items-center gap-1.5 text-lg font-semibold text-[#2dd4bf]">
                <CheckCircle2 size={18} /> {data.matchPct}% match
              </p>
              <p className="meta-text mt-1">Free money — always contribute enough to capture it all</p>
            </MoneyCard>
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <MoneyCard className="lg:col-span-2">
              <p className="meta-text">Projected balance at {data.retAge}</p>
              <div className="mt-1">
                <MoneyAmount value={Math.round(projection)} full size="xl" />
              </div>
              <p className="meta-text mt-1">at a {data.rate}% average annual return</p>
              <CoachNote className="mt-3">
                Inflation will trim what that buys decades out, but it&apos;s a real base. Your contribution rate is the fastest
                lever you control — small bumps compound hard.
              </CoachNote>
            </MoneyCard>
            <MoneyCard className="flex flex-col items-center justify-center text-center">
              <p className="meta-text mb-3">On track for your goal</p>
              <div className="relative grid place-items-center">
                <FlowRing value={Math.min(100, onTrack)} variant="full" size="lg" color="purple" />
                {onTrack > 100 ? (
                  <div className="absolute inset-0 grid place-items-center" style={{ transform: 'scale(1.2)' }}>
                    <FlowRing value={onTrack - 100} variant="full" size="md" color="magenta" ariaLabel={`${onTrack - 100}% over target`} />
                  </div>
                ) : null}
              </div>
              <p className="money mt-3 text-2xl font-medium text-white">{onTrack}%</p>
              <p className="meta-text">
                of your {fmtDollar(RETIRE_GOAL)} target
                {onTrack > 100 ? <span className="text-[#d946ef]"> · {onTrack - 100}% over</span> : null}
              </p>
            </MoneyCard>
          </div>
          <RailMessage>
            At your current pace you&apos;re on track for about {fmtDollar(projection)} by {data.retAge}. Capturing the full
            match is the big win; nudging your contribution up a point or two is the next.
          </RailMessage>
        </div>
      ) : null}

      {tab === 'calc' ? (
        <div className="space-y-6">
          <MoneyCard>
            <p className="meta-text">Projected at {cRet}</p>
            <div className="mt-1">
              <MoneyAmount value={Math.round(cProj.final)} full size="xl" />
            </div>
            <p className="meta-text mt-1">
              {cYears} years at {cRate}% annual return
            </p>
            <div className="mt-4">
              <GradientLineGraph data={cProj.series} color="purple" width={520} height={130} axis showEndpoints xLabels={xLabels} className="w-full" />
            </div>
            <HowToApply
              className="mt-4"
              steps={[
                `Raise your 401(k) contribution to about ${fmtDollar(cMonthly)}/mo in your employer's payroll portal — it's pre-tax and automatic.`,
                `Always contribute enough to capture the full employer match first — it's an instant guaranteed return on top of this projection.`,
                `Keep the money in low-cost index or target-date funds to track the ~${cRate}% assumed return.`,
                `Bump your contribution % with every raise, and revisit once a year.`,
              ]}
              askPrompt={`How do I reach about ${fmtDollar(cProj.final)} by age ${cRet} — contributing ${fmtDollar(cMonthly)}/mo at ${cRate}%?`}
            />
          </MoneyCard>
          <div className="grid gap-6 sm:grid-cols-2">
            <MoneyCard>
              <p className="meta-text mb-2">Current balance</p>
              <MoneyDial value={cBal} onChange={setCBal} min={0} max={500000} />
            </MoneyCard>
            <MoneyCard>
              <p className="meta-text mb-2">Monthly contribution</p>
              <MoneyDial value={cMonthly} onChange={setCMonthly} min={0} max={3000} />
            </MoneyCard>
            <MoneyCard>
              <p className="meta-text mb-2">Current age</p>
              <MoneyDial value={cAge} onChange={setCAge} min={18} max={70} prefix="" />
            </MoneyCard>
            <MoneyCard>
              <p className="meta-text mb-2">Retirement age</p>
              <MoneyDial value={cRet} onChange={setCRet} min={55} max={75} prefix="" />
            </MoneyCard>
            <MoneyCard className="sm:col-span-2">
              <p className="meta-text mb-2">Expected return</p>
              <MoneyDial value={cRate} onChange={setCRate} min={0} max={12} step={0.5} prefix="" suffix="%" />
            </MoneyCard>
          </div>
        </div>
      ) : null}

      {tab === 'strategies' ? <K401StrategiesTab /> : null}
      {tab === 'yearend' ? <K401YearEndTab /> : null}
    </div>
  )
}

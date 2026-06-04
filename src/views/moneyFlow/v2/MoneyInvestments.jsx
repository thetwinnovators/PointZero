// src/views/moneyFlow/v2/MoneyInvestments.jsx
//
// Investments (optional top-level section). Sub-tabs: Overview (value + mix +
// advice + holdings), Scenario calculator (growth projection), How it works.

import { useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import PillRow from '../../../components/moneyFlow/v2/PillRow.jsx'
import RoundGraph from '../../../components/moneyFlow/v2/RoundGraph.jsx'
import GradientLineGraph from '../../../components/moneyFlow/v2/GradientLineGraph.jsx'
import MoneyDial from '../../../components/moneyFlow/v2/MoneyDial.jsx'
import RailMessage from '../../../components/moneyFlow/v2/RailMessage.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import Dropdown from '../../../components/moneyFlow/v2/Dropdown.jsx'
import ConceptsLibrary from '../../../components/moneyFlow/v2/ConceptsLibrary.jsx'
import HowToApply from '../../../components/moneyFlow/v2/HowToApply.jsx'
import { fmtDollar, fmtDollarFull } from '../../../lib/money/format.js'
import { INVEST_ACCOUNT_TYPE_OPTIONS } from '../../../lib/money/presets.js'
import { getPlaidAccounts } from '../../../lib/money/plaidClient.js'

const titleCase = (s) => String(s || '').replace(/\b\w/g, (c) => c.toUpperCase())
// Plaid investment accounts (IRA, 401k, brokerage…) as the portfolio when linked.
const livePlaidInvest = () =>
  getPlaidAccounts()
    .filter((a) => a.type === 'investment')
    .map((a) => ({ name: a.name, type: a.subtype || 'investment', value: Number(a.current) || 0, institution: a.institution }))

const SUBTABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'scenario', label: 'Scenario calculator' },
  { value: 'concepts', label: 'Concepts' },
  { value: 'how', label: 'How it works' },
]
// Dollar-denominated so the donut center ties to the $38,000 portfolio value
// (62% / 18% / 12% / 8%).
const ALLOC = [
  { label: 'US stocks', value: 23560 },
  { label: 'Bonds', value: 6840 },
  { label: 'Cash', value: 4560 },
  { label: 'Intl stocks', value: 3040 },
]
const HOLDINGS = [
  { t: 'VTI', v: 18400, g: 12.4 },
  { t: 'VXUS', v: 7600, g: 6.1 },
  { t: 'BND', v: 6800, g: 2.2 },
  { t: 'AAPL', v: 5200, g: 18.9 },
]
const INIT_ACCOUNTS = [
  { name: 'Fidelity', type: 'brokerage', value: 23560 },
  { name: 'Vanguard', type: 'roth_ira', value: 14440 },
]
const TYPE_LABEL = Object.fromEntries(INVEST_ACCOUNT_TYPE_OPTIONS.map((o) => [o.value, o.label]))
const BLANK_ACCT = { name: '', type: 'brokerage', value: '' }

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

export default function MoneyInvestments() {
  const liveAccounts = useMemo(() => livePlaidInvest(), [])
  const linked = liveAccounts.length > 0
  const [tab, setTab] = useState('overview')
  const [initial, setInitial] = useState(() => {
    const p = livePlaidInvest().reduce((s, a) => s + a.value, 0)
    return p > 0 ? Math.round(p) : 38000
  })
  const [monthly, setMonthly] = useState(500)
  const [years, setYears] = useState(20)
  const [rate, setRate] = useState(7)
  const [extraAccounts, setExtraAccounts] = useState([])
  const [adding, setAdding] = useState(false)
  const [draftAcct, setDraftAcct] = useState(BLANK_ACCT)
  const accounts = (linked ? liveAccounts : INIT_ACCOUNTS).concat(extraAccounts)
  const portfolioValue = accounts.reduce((a, x) => a + x.value, 0)
  const allocation = linked ? accounts.filter((a) => a.value > 0).map((a) => ({ label: a.name, value: a.value })) : ALLOC
  const canAddAcct = draftAcct.name.trim() && Number(String(draftAcct.value).replace(/[^0-9.]/g, '')) > 0
  const addAccount = () => {
    if (!canAddAcct) return
    setExtraAccounts((l) => [...l, { name: draftAcct.name.trim(), type: draftAcct.type, value: Number(String(draftAcct.value).replace(/[^0-9.]/g, '')) }])
    setDraftAcct(BLANK_ACCT)
    setAdding(false)
  }
  const openAddAcct = () => {
    setTab('overview')
    setAdding(true)
  }
  const proj = project(initial, monthly, years, rate)
  const contributed = initial + monthly * years * 12
  const growth = Math.max(0, proj.final - contributed)
  const xLabels = ['now', `+${Math.round(years / 2)}y`, `+${years}y`]

  return (
    <div className="space-y-6">
      <SectionHeader
        overline="Investments"
        title="Portfolio"
        subtitle="Advice tuned to your financial standing."
        action={
          <button
            type="button"
            onClick={openAddAcct}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.24)]"
          >
            <Plus size={15} /> Add account
          </button>
        }
      />
      <PillRow options={SUBTABS} value={tab} onChange={setTab} />

      {tab === 'overview' ? (
        <div className="space-y-6">
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <div className="space-y-6">
              <MoneyCard tone="magenta">
                <p className="meta-text">Portfolio value</p>
                <div className="mt-1">
                  <MoneyAmount value={portfolioValue} full size="xl" />
                </div>
                {!linked ? (
                  <p className="mt-1 text-sm">
                    <MoneyAmount value={1580} signed size="xs" /> YTD
                  </p>
                ) : null}
                <CoachNote className="mt-3">
                  {linked ? (
                    <>
                      {fmtDollarFull(portfolioValue)} across {accounts.length} investment account{accounts.length === 1 ? '' : 's'},
                      live from your linked bank. Keeping costs low and contributions automatic does most of the long-term work.
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-[#2dd4bf]">+4.3% YTD</span> — about in step with the S&amp;P&apos;s ~5% this
                      year. Your bonds and cash give up a little upside in exchange for a smoother ride, which suits your timeline.
                    </>
                  )}
                </CoachNote>
              </MoneyCard>
              <MoneyCard padding="p-0">
                <div className="flex items-center justify-between px-5 pt-4">
                  <p className="text-sm font-semibold text-white">Accounts</p>
                  <button
                    type="button"
                    onClick={() => setAdding((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#c084fc] transition-colors hover:text-white"
                  >
                    <Plus size={13} /> Add
                  </button>
                </div>
                {adding ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 bg-[rgba(255,255,255,0.02)] px-5 py-3">
                    <input autoFocus placeholder="Brokerage (e.g. Schwab)" value={draftAcct.name} onChange={(e) => setDraftAcct((d) => ({ ...d, name: e.target.value }))} className="glass-input min-w-[140px] flex-1 text-sm" />
                    <div className="w-36 shrink-0">
                      <Dropdown options={INVEST_ACCOUNT_TYPE_OPTIONS} value={draftAcct.type} onChange={(v) => setDraftAcct((d) => ({ ...d, type: v }))} />
                    </div>
                    <input placeholder="$0" inputMode="decimal" value={draftAcct.value} onChange={(e) => setDraftAcct((d) => ({ ...d, value: e.target.value }))} className="glass-input money w-28 text-sm" />
                    <button type="button" onClick={addAccount} disabled={!canAddAcct} className="rounded-md bg-[#a855f7] px-3 py-1.5 text-sm font-medium text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40">
                      Add
                    </button>
                    <button type="button" onClick={() => setAdding(false)} aria-label="Cancel" className="text-[rgba(255,255,255,0.4)] hover:text-white">
                      <X size={16} />
                    </button>
                  </div>
                ) : null}
                <div className="mt-2 divide-y divide-[rgba(255,255,255,0.06)]">
                  {accounts.map((a, i) => (
                    <div key={`${a.name}-${i}`} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-white">{a.name}</p>
                        <p className="meta-text">{TYPE_LABEL[a.type] || titleCase(a.type)}{a.institution ? ` · ${a.institution}` : ''}</p>
                      </div>
                      <span className="money shrink-0 text-sm text-white">{fmtDollarFull(a.value)}</span>
                    </div>
                  ))}
                </div>
              </MoneyCard>
            </div>
            <div className="space-y-6">
              <MoneyCard>
                <p className="meta-text mb-4">Allocation{linked ? ' by account' : ''}</p>
                <RoundGraph segments={allocation} hue="teal" size={150} striped />
              </MoneyCard>
              {linked ? (
                <MoneyCard>
                  <p className="text-sm font-semibold text-white">Holdings</p>
                  <p className="mt-2 text-sm leading-relaxed text-[rgba(255,255,255,0.6)]">
                    Showing account balances. Security-level holdings (the individual funds inside each account) aren&apos;t available
                    from balances alone — they need Plaid&apos;s investments product, or add them manually.
                  </p>
                </MoneyCard>
              ) : (
                <MoneyCard padding="p-0">
                  <p className="px-5 pt-4 text-sm font-semibold text-white">Holdings</p>
                  <div className="mt-2 divide-y divide-[rgba(255,255,255,0.06)]">
                    {HOLDINGS.map((h) => (
                      <div key={h.t} className="flex items-center justify-between px-5 py-3">
                        <span className="text-sm font-medium text-white">{h.t}</span>
                        <div className="flex items-center gap-5">
                          <span className="money text-sm text-white">{fmtDollarFull(h.v)}</span>
                          <span className="money w-14 text-right text-sm" style={{ color: h.g >= 0 ? '#2dd4bf' : '#c14a5c' }}>
                            {h.g >= 0 ? '+' : ''}
                            {h.g}%
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </MoneyCard>
              )}
            </div>
          </div>
          <RailMessage>
            {linked
              ? `You have ${fmtDollarFull(portfolioValue)} invested across ${accounts.length} account${accounts.length === 1 ? '' : 's'}. Keep contributions automatic and fees low — that's what compounds. Use the scenario tab to model a contribution plan.`
              : 'Your stock allocation is 62% — solid for a long horizon. The 12% cash drag is a touch high; moving ~$6k into VTI would put you closer to target without adding much risk.'}
          </RailMessage>
        </div>
      ) : null}

      {tab === 'scenario' ? (
        <div className="space-y-6">
          <MoneyCard>
            <p className="meta-text">Projected in {years} years</p>
            <div className="mt-1">
              <MoneyAmount value={Math.round(proj.final)} full size="xl" />
            </div>
            <p className="meta-text mt-1">at {rate}% annual return</p>
            <div className="mt-4">
              <GradientLineGraph data={proj.series} color="teal" width={520} height={130} axis showEndpoints xLabels={xLabels} className="w-full" />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-8">
              <div>
                <p className="meta-text">You contribute</p>
                <MoneyAmount value={Math.round(contributed)} full size="sm" />
              </div>
              <div>
                <p className="meta-text">Growth earns</p>
                <MoneyAmount value={Math.round(growth)} full size="sm" tone="positive" />
              </div>
            </div>
            <CoachNote className="mt-3 max-w-xl">
              You only put in {fmtDollar(contributed)} of that — the other{' '}
              <span className="font-semibold text-[#2dd4bf]">{fmtDollar(growth)}</span> is compound growth doing the work.
              Time in the market matters more than timing it.
            </CoachNote>
            <HowToApply
              className="mt-4"
              steps={[
                `Automate a monthly transfer of ${fmtDollar(monthly)} into your brokerage so it invests without you thinking about it.`,
                `Hold low-cost, broadly diversified index funds to target the ~${rate}% assumed return — fees are the one lever you fully control.`,
                `Raise the monthly amount whenever you get a raise; small bumps compound hard over ${years} years.`,
                "Revisit once a year and rebalance — don't react to short-term market swings.",
              ]}
              askPrompt={`How should I apply this plan — investing ${fmtDollar(monthly)}/mo for ${years} years at ${rate}%?`}
            />
          </MoneyCard>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <MoneyCard>
              <p className="meta-text mb-2">Starting amount</p>
              <MoneyDial value={initial} onChange={setInitial} min={0} max={500000} />
            </MoneyCard>
            <MoneyCard>
              <p className="meta-text mb-2">Monthly contribution</p>
              <MoneyDial value={monthly} onChange={setMonthly} min={0} max={5000} />
            </MoneyCard>
            <MoneyCard>
              <p className="meta-text mb-2">Years</p>
              <MoneyDial value={years} onChange={setYears} min={1} max={40} prefix="" suffix="y" />
            </MoneyCard>
            <MoneyCard>
              <p className="meta-text mb-2">Expected return</p>
              <MoneyDial value={rate} onChange={setRate} min={0} max={15} step={0.5} prefix="" suffix="%" />
            </MoneyCard>
          </div>
        </div>
      ) : null}

      {tab === 'concepts' ? <ConceptsLibrary /> : null}

      {tab === 'how' ? (
        <div className="grid gap-6 sm:grid-cols-2">
          <MoneyCard>
            <p className="text-sm font-semibold text-white">What this is</p>
            <p className="mt-2 text-sm leading-relaxed text-[rgba(255,255,255,0.7)]">
              A read-only view of your investment accounts — linked through your bank or added manually. Flow AI uses the mix to
              tune advice, never to move money.
            </p>
          </MoneyCard>
          <MoneyCard>
            <p className="text-sm font-semibold text-white">Why allocation matters</p>
            <p className="mt-2 text-sm leading-relaxed text-[rgba(255,255,255,0.7)]">
              Stocks grow faster but swing harder; bonds and cash steady the ride. The scenario calculator shows how your mix
              and contributions compound over time.
            </p>
          </MoneyCard>
          <MoneyCard className="sm:col-span-2">
            <p className="text-sm font-semibold text-white">The cost of waiting</p>
            <p className="mt-2 text-sm leading-relaxed text-[rgba(255,255,255,0.7)]">
              Starting five years later isn&apos;t just five years of missed contributions — it&apos;s five years of missed
              compounding on everything that follows. At 7%, that delay can shave 30–40% off your final balance. The best time
              to start was years ago; the second best is today.
            </p>
          </MoneyCard>
        </div>
      ) : null}
    </div>
  )
}

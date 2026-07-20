// src/components/moneyFlow/v2/ScenariosPanel.jsx
//
// Cashflow scenario projector panel (Finance Plan). Baseline vs variants from
// the pure, deterministic projector (src/lib/moneyFlow/scenarioProjector.js) —
// months to starter EF, full EF (3 months of bills), debt-free date, and a
// 12-month net-position curve. Deltas are phrased deterministically from the
// math; the ONLY LLM involvement is the optional one-paragraph narration,
// clearly labeled AI, which shows its error when Ollama fails (no stub).
//
// no_data income → the same "add your income" state the Master plan shows;
// the projector never runs on income the user didn't enter.

import { useMemo, useState } from 'react'
import { GitBranch, Loader2, Sparkles } from 'lucide-react'
import MoneyCard from './MoneyCard.jsx'
import CoachNote from './CoachNote.jsx'
import PillRow from './PillRow.jsx'
import GradientLineGraph from './GradientLineGraph.jsx'
import { fmtDollarFull } from '../../../lib/money/format.js'
import { buildPlanInputsFromStore } from '../../../lib/moneyFlow/planInputs.js'
import {
  projectScenarios,
  cancelFlaggedSubsVariant,
  cutVariableSpendVariant,
  extraToDebtVariant,
} from '../../../lib/moneyFlow/scenarioProjector.js'
import { auditSubscriptions } from '../../../lib/money/subscriptionAudit.js'
import { getPlaidTransactions } from '../../../lib/money/plaidClient.js'
import { generateResponse } from '../../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../../lib/llm/ollamaConfig.js'
import { useStoreSelector } from '../../../store/useStore.js'

const $c = (cents) => fmtDollarFull(Math.round(cents / 100))
const MONTHS_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const fmtMonths = (m) => (m == null ? '—' : m === 0 ? 'done' : `${m} mo`)
const fmtDate = (iso) => {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : `${MONTHS_ABBR[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

/** Deterministic delta phrase, built only from projector output. */
function deltaPhrase(v) {
  const d = v.delta
  const parts = []
  const soonerBit = (n, label) => {
    if (n == null || n === 0) return
    parts.push(`${label} ${Math.abs(n)} mo ${n > 0 ? 'sooner' : 'later'}`)
  }
  soonerBit(d.fullEFMonthsSooner, 'full EF')
  soonerBit(d.debtFreeMonthsSooner, 'debt-free')
  if (d.twelveMoNetDelta_cents !== 0) {
    parts.push(`${d.twelveMoNetDelta_cents > 0 ? '+' : '−'}${$c(Math.abs(d.twelveMoNetDelta_cents))} after 12 months`)
  }
  if (v.annualValue_cents) parts.push(`worth ${$c(v.annualValue_cents)}/yr if cancelled`)
  return parts.length ? parts.join(' · ') : 'No measurable change within 12 months'
}

export default function ScenariosPanel() {
  const onboarding = useStoreSelector((s) => s.moneyFlowOnboarding)
  const billsSlice = useStoreSelector((s) => s.moneyFlowBills)
  const storeGoals = useStoreSelector((s) => s.moneyFlowGoals) || []
  const spendLog = useStoreSelector((s) => s.moneyFlowSpendLog) || []
  const [selected, setSelected] = useState('baseline')
  const [ai, setAi] = useState({ status: 'idle' }) // idle | loading | done | error

  const planInputs = useMemo(
    () => buildPlanInputsFromStore({ moneyFlowOnboarding: onboarding, moneyFlowBills: billsSlice, moneyFlowGoals: storeGoals }),
    [onboarding, billsSlice, storeGoals],
  )

  // Audit-flagged subs feed the "cancel" variant (Feature 2 → Feature 3 wiring).
  const audit = useMemo(
    () => auditSubscriptions({ transactions: getPlaidTransactions(), bills: Object.values(billsSlice || {}), spendLog }),
    [billsSlice, spendLog],
  )

  const result = useMemo(() => {
    if (planInputs.status !== 'ok') return { status: 'no_data', reason: planInputs.reason }
    const monthlyVariableSpend = Number(onboarding?.monthlyVariableSpend) || 0
    const cancelVariant = audit.status === 'ok' ? cancelFlaggedSubsVariant(audit.flagged) : null
    const variants = [
      cancelVariant,
      cutVariableSpendVariant(monthlyVariableSpend),
      extraToDebtVariant(planInputs.profile.debts, 100),
    ].filter(Boolean)
    const out = projectScenarios(planInputs, {
      monthlyVariableSpend,
      // Baseline must actually carry the flagged Plaid-detected subs as outflow
      // so cancelling them measures a real delta, not an invented one.
      extraMonthlyOutflow_cents: cancelVariant ? cancelVariant.flaggedFromTxns_cents : 0,
      variants,
    })
    if (out.status === 'ok' && cancelVariant) {
      const v = out.variants.find((x) => x.id === 'cancel_flagged_subs')
      if (v) v.annualValue_cents = cancelVariant.flaggedMonthly_cents * 12
    }
    return out
  }, [planInputs, audit, onboarding?.monthlyVariableSpend])

  if (result.status === 'no_data') {
    return (
      <MoneyCard>
        <p className="mb-1 flex items-center gap-2 text-sm font-semibold text-white">
          <GitBranch size={15} className="text-[#c084fc]" /> Scenarios
        </p>
        <p className="text-sm font-medium text-white">Add your income to project scenarios</p>
        <p className="meta-text mt-1">
          The projector only runs on numbers you entered — no assumptions, no sample income.
        </p>
        <div className="pt-3">
          <CoachNote reply={false}>
            Set your take-home in onboarding (Settings → Restart setup) and I&apos;ll show how cancelling
            subscriptions, trimming variable spend, or extra debt payments move your emergency fund and debt-free date.
          </CoachNote>
        </div>
      </MoneyCard>
    )
  }

  const scenarios = [
    { id: 'baseline', label: 'Current plan', projection: result.baseline, delta: null },
    ...result.variants,
  ]
  const active = scenarios.find((s) => s.id === selected) || scenarios[0]
  const curveData = active.projection.curve.map((p) => ({ label: `M${p.m}`, value: Math.round(p.net_cents / 100) }))

  const narrate = async () => {
    setAi({ status: 'loading' })
    const lines = scenarios.map((s) => {
      const pr = s.projection
      return `${s.label}: starter EF ${fmtMonths(pr.monthsToStarterEF)}, full EF ${fmtMonths(pr.monthsToFullEF)}, debt-free ${fmtDate(pr.debtFreeDate)}, 12-mo net ${$c(pr.curve[pr.curve.length - 1]?.net_cents || 0)}${s.delta ? ` (${deltaPhrase(s)})` : ''}`
    })
    const prompt = `You are a careful personal-finance coach. In ONE short paragraph (max 90 words, plain text, second person), summarize what these deterministic cashflow projections mean for the user. Use ONLY the numbers below — do not invent any number, rate, or date not listed. No advice disclaimers, no headers.\n\n${lines.join('\n')}`
    try {
      const text = await generateResponse(prompt, { temperature: 0.3 })
      if (!text) {
        setAi({ status: 'error', error: `Ollama didn't respond (model: ${OLLAMA_CONFIG.model}). Is the container running?` })
        return
      }
      setAi({ status: 'done', text })
    } catch (err) {
      setAi({ status: 'error', error: err?.message || 'Narration failed.' })
    }
  }

  return (
    <MoneyCard>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-white">
          <GitBranch size={15} className="text-[#c084fc]" /> Scenarios
        </p>
        <p className="meta-text">Deterministic projection — no AI in the math</p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[rgba(255,255,255,0.08)]">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left">
              <th className="meta-text px-4 py-2.5 font-normal">Scenario</th>
              <th className="meta-text px-3 py-2.5 font-normal">Starter EF</th>
              <th className="meta-text px-3 py-2.5 font-normal">Full EF (3 mo bills)</th>
              <th className="meta-text px-3 py-2.5 font-normal">Debt-free</th>
              <th className="meta-text px-3 py-2.5 text-right font-normal">12-mo net</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(255,255,255,0.06)]">
            {scenarios.map((s) => {
              const pr = s.projection
              const net = pr.curve[pr.curve.length - 1]?.net_cents || 0
              return (
                <tr
                  key={s.id}
                  onClick={() => setSelected(s.id)}
                  className={`cursor-pointer transition-colors ${selected === s.id ? 'bg-[rgba(168,85,247,0.08)]' : 'hover:bg-[rgba(255,255,255,0.02)]'}`}
                >
                  <td className="px-4 py-3">
                    <p className="text-white">{s.label}</p>
                    {s.delta ? <p className="meta-text mt-0.5">{deltaPhrase(s)}</p> : <p className="meta-text mt-0.5">Your plan inputs as they stand</p>}
                  </td>
                  <td className="money px-3 py-3 text-[rgba(255,255,255,0.85)]" title={pr.monthsToStarterEF == null ? 'Not reached at this rate' : undefined}>{fmtMonths(pr.monthsToStarterEF)}</td>
                  <td className="money px-3 py-3 text-[rgba(255,255,255,0.85)]" title={pr.monthsToFullEF == null ? 'Not reached at this rate' : undefined}>{fmtMonths(pr.monthsToFullEF)}</td>
                  <td className="money px-3 py-3 text-[rgba(255,255,255,0.85)]">{fmtDate(pr.debtFreeDate)}</td>
                  <td className="money px-3 py-3 text-right text-white">{$c(net)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="meta-text">12-month net position · {active.label}</p>
          {scenarios.length > 1 ? (
            <PillRow
              options={scenarios.map((s) => ({ value: s.id, label: s.label }))}
              value={active.id}
              onChange={setSelected}
            />
          ) : null}
        </div>
        <GradientLineGraph
          data={curveData}
          width={640}
          height={120}
          color={active.id === 'baseline' ? 'teal' : 'purple'}
          axis
          xLabels={['M1', 'M6', 'M12']}
          pointLabels={curveData.map((d) => d.label)}
          className="w-full"
        />
      </div>

      <p className="meta-text mt-3">
        Income only counts when you entered it; variants appear only when your data supports them
        (audit-flagged subs, variable spend on file, an open debt). &quot;—&quot; means the target isn&apos;t
        reached at the current rate.
      </p>

      <div className="mt-4 border-t border-[rgba(255,255,255,0.06)] pt-3">
        {ai.status === 'idle' || ai.status === 'loading' ? (
          <button
            type="button"
            onClick={narrate}
            disabled={ai.status === 'loading'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.12)] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.2)] disabled:cursor-wait disabled:opacity-60"
          >
            {ai.status === 'loading' ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            {ai.status === 'loading' ? 'Narrating locally…' : 'Narrate with AI (optional)'}
          </button>
        ) : null}
        {ai.status === 'error' ? (
          <div>
            <p className="text-xs text-[#e8798c]">{ai.error}</p>
            <button type="button" onClick={narrate} className="mt-1 text-xs font-medium text-[#c084fc] hover:text-white">Try again</button>
          </div>
        ) : null}
        {ai.status === 'done' ? (
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#c084fc]">AI narration — phrasing only, numbers from the table</p>
            <p className="mt-1 text-sm leading-relaxed text-[rgba(255,255,255,0.82)]">{ai.text}</p>
          </div>
        ) : null}
      </div>
    </MoneyCard>
  )
}

// src/components/moneyFlow/v2/SubscriptionAuditPanel.jsx
//
// Subscription & price-creep auditor panel (Expenses → above Bills + Subs).
// Findings come from the pure auditor (src/lib/money/subscriptionAudit.js)
// running on REAL data only — linked Plaid transactions, persisted bills, and
// the spend log. When none of those exist the panel shows an honest empty
// state (no sample findings, ever). Each finding offers "Draft cancellation /
// negotiation": the local Ollama drafts a short message into a copyable box;
// on failure the error is shown — no stub text.

import { useMemo, useState } from 'react'
import { SearchCheck, TrendingUp, HelpCircle, Copy, Check, Loader2, PenLine } from 'lucide-react'
import MoneyCard from './MoneyCard.jsx'
import CoachNote from './CoachNote.jsx'
import { fmtDollarFull } from '../../../lib/money/format.js'
import { auditSubscriptions } from '../../../lib/money/subscriptionAudit.js'
import { getPlaidTransactions } from '../../../lib/money/plaidClient.js'
import { generateResponse } from '../../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../../lib/llm/ollamaConfig.js'
import { useStoreSelector } from '../../../store/useStore.js'

const $ = (cents) => fmtDollarFull(Math.round(cents / 100))

const TYPE_META = {
  price_creep: { icon: TrendingUp, label: 'Price creep', tone: '#fbbf24', action: 'Draft negotiation' },
  unused_sub: { icon: HelpCircle, label: 'No usage signal', tone: '#c4b5fd', action: 'Draft cancellation' },
  duplicate_category: { icon: SearchCheck, label: 'Category overlap', tone: '#5eead4', action: 'Draft cancellation' },
}

function findingTitle(f) {
  if (f.type === 'price_creep') {
    return `${f.merchant}: ${$(f.old_cents)} → ${$(f.new_cents)} (+${$(f.annualizedDelta_cents)}/yr)`
  }
  if (f.type === 'unused_sub') {
    return `Still using ${f.merchant}? ${$(f.monthly_cents)}/mo — ${$(f.annualized_cents)}/yr if cancelled`
  }
  return `${f.members.length} ${f.category} subscriptions — overlap ${$(f.overlapAnnual_cents)}/yr if trimmed to one`
}

function draftPrompt(f) {
  if (f.type === 'price_creep') {
    return `Write a short, polite price-negotiation message (under 110 words, plain text, first person) to ${f.merchant}. Facts you MUST use exactly: my recurring charge rose from ${$(f.old_cents)} to ${$(f.new_cents)}, which adds about ${$(f.annualizedDelta_cents)} per year. Ask them to restore the previous rate or offer a retention discount, and mention I'm otherwise considering cancelling. Sign off with [Your name]. Output only the message.`
  }
  if (f.type === 'unused_sub') {
    return `Write a short, polite cancellation request (under 90 words, plain text, first person) for my ${f.merchant} subscription, which charges about ${$(f.monthly_cents)} per month. Ask them to cancel at the end of the current billing period and confirm by email. Sign off with [Your name]. Output only the message.`
  }
  const cheapest = f.members[f.members.length - 1]
  return `Write a short, polite cancellation request (under 90 words, plain text, first person) for my ${cheapest.merchant} subscription (${$(cheapest.monthly_cents)} per month). I'm consolidating overlapping ${f.category} services. Ask them to cancel at the end of the current billing period and confirm by email. Sign off with [Your name]. Output only the message.`
}

function DraftBox({ finding }) {
  const [state, setState] = useState({ status: 'idle' }) // idle | loading | done | error
  const [copied, setCopied] = useState(false)

  const run = async () => {
    setState({ status: 'loading' })
    try {
      const text = await generateResponse(draftPrompt(finding), { temperature: 0.4 })
      if (!text) {
        setState({
          status: 'error',
          error: `Ollama didn't respond (model: ${OLLAMA_CONFIG.model}). Is the container running? No stub message is shown in its place.`,
        })
        return
      }
      setState({ status: 'done', text })
    } catch (err) {
      setState({ status: 'error', error: err?.message || 'Draft failed.' })
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(state.text || '')
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch { /* clipboard unavailable — user can select the textarea */ }
  }

  const meta = TYPE_META[finding.type]
  return (
    <div className="mt-2">
      {state.status === 'idle' || state.status === 'loading' ? (
        <button
          type="button"
          onClick={run}
          disabled={state.status === 'loading'}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.12)] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.2)] disabled:cursor-wait disabled:opacity-60"
        >
          {state.status === 'loading' ? <Loader2 size={13} className="animate-spin" /> : <PenLine size={13} />}
          {state.status === 'loading' ? 'Drafting locally…' : meta.action}
        </button>
      ) : null}
      {state.status === 'error' ? (
        <div>
          <p className="text-xs text-[#e8798c]">{state.error}</p>
          <button type="button" onClick={run} className="mt-1 text-xs font-medium text-[#c084fc] hover:text-white">
            Try again
          </button>
        </div>
      ) : null}
      {state.status === 'done' ? (
        <div className="rounded-lg border border-[rgba(255,255,255,0.1)] bg-[rgba(0,0,0,0.25)] p-2">
          <textarea
            readOnly
            value={state.text}
            rows={Math.min(8, Math.max(3, state.text.split('\n').length + 1))}
            className="w-full resize-y bg-transparent text-xs leading-relaxed text-[rgba(255,255,255,0.85)] outline-none"
          />
          <div className="mt-1 flex items-center justify-between">
            <p className="meta-text">Drafted by the local model ({OLLAMA_CONFIG.model}) — read before sending.</p>
            <button
              type="button"
              onClick={copy}
              className="inline-flex items-center gap-1 rounded-md bg-[rgba(255,255,255,0.08)] px-2 py-1 text-xs text-white transition-colors hover:bg-[rgba(255,255,255,0.14)]"
            >
              {copied ? <Check size={12} className="text-[#2dd4bf]" /> : <Copy size={12} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export default function SubscriptionAuditPanel({ onAddSubscription, onImport, onLinkBank }) {
  const billsMap = useStoreSelector((s) => s.moneyFlowBills) || {}
  const spendLog = useStoreSelector((s) => s.moneyFlowSpendLog) || []
  const txns = useMemo(() => getPlaidTransactions(), [])
  const audit = useMemo(
    () => auditSubscriptions({ transactions: txns, bills: Object.values(billsMap), spendLog }),
    [txns, billsMap, spendLog],
  )

  if (audit.status === 'no_data') {
    const actionCls =
      'rounded-lg border border-[rgba(192,132,252,0.35)] bg-[rgba(192,132,252,0.10)] px-3 py-1.5 text-xs font-medium text-[#c084fc] transition-colors hover:bg-[rgba(192,132,252,0.18)]'
    return (
      <MoneyCard>
        <p className="mb-1 flex items-center gap-2 text-sm font-semibold text-white">
          <SearchCheck size={15} className="text-[#c084fc]" /> Subscription audit
        </p>
        <p className="meta-text">
          Nothing to audit yet. The audit runs on your real charges only — no sample findings are shown. Feed it one
          of these and I&apos;ll check for price creep, unused subscriptions, and overlapping services:
        </p>
        {/* Paired actions — the exact three inputs the audit runs on, one click
            each, instead of prose pointing at controls elsewhere on the page. */}
        <div className="mt-3 flex flex-wrap gap-2">
          {onLinkBank && (
            <button type="button" onClick={onLinkBank} className={actionCls}>Link a bank</button>
          )}
          {onImport && (
            <button type="button" onClick={onImport} className={actionCls}>Import a statement</button>
          )}
          {onAddSubscription && (
            <button type="button" onClick={onAddSubscription} className={actionCls}>Add a subscription</button>
          )}
        </div>
      </MoneyCard>
    )
  }

  const t = audit.totals
  return (
    <MoneyCard>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-white">
          <SearchCheck size={15} className="text-[#c084fc]" /> Subscription audit
        </p>
        <p className="meta-text">
          {audit.counts.recurring} recurring · computed from your data
        </p>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div>
          <p className="meta-text">Monthly recurring</p>
          <p className="money mt-0.5 text-lg font-medium text-white">{$(t.monthlyRecurring_cents)}<span className="text-sm text-[rgba(255,255,255,0.45)]">/mo</span></p>
        </div>
        <div>
          <p className="meta-text">Annualized price creep</p>
          <p className="money mt-0.5 text-lg font-medium" style={{ color: t.annualizedCreep_cents > 0 ? '#fbbf24' : '#ffffff' }}>
            {$(t.annualizedCreep_cents)}<span className="text-sm text-[rgba(255,255,255,0.45)]">/yr</span>
          </p>
        </div>
        <div>
          <p className="meta-text">Potential savings (if cancelled)</p>
          <p className="money mt-0.5 text-lg font-medium" style={{ color: t.potentialAnnualSavings_cents > 0 ? '#5eead4' : '#ffffff' }}>
            {$(t.potentialAnnualSavings_cents)}<span className="text-sm text-[rgba(255,255,255,0.45)]">/yr</span>
          </p>
        </div>
      </div>

      {audit.findings.length === 0 ? (
        <CoachNote>
          No price creep, unused-looking subscriptions, or category overlap across your {audit.counts.recurring} recurring
          charge{audit.counts.recurring === 1 ? '' : 's'}. I&apos;ll keep checking as new transactions arrive.
        </CoachNote>
      ) : (
        <div className="divide-y divide-[rgba(255,255,255,0.06)] rounded-xl border border-[rgba(255,255,255,0.08)]">
          {audit.findings.map((f) => {
            const meta = TYPE_META[f.type]
            const Icon = meta.icon
            return (
              <div key={f.id} className="px-4 py-3">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md" style={{ background: `${meta.tone}22` }}>
                    <Icon size={13} style={{ color: meta.tone }} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: meta.tone }}>{meta.label}</p>
                    <p className="mt-0.5 text-sm text-white">{findingTitle(f)}</p>
                    <p className="meta-text mt-0.5">{f.evidence}</p>
                    {f.type === 'duplicate_category' ? (
                      <p className="meta-text mt-0.5">
                        {f.members.map((m) => `${m.merchant} ${$(m.monthly_cents)}/mo`).join(' · ')}
                      </p>
                    ) : null}
                    <DraftBox finding={f} />
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
      <p className="meta-text mt-3">
        Savings are labeled &quot;if cancelled&quot; — bank data can&apos;t prove whether you use a service, so treat
        the no-usage flags as questions, not verdicts.
      </p>
    </MoneyCard>
  )
}

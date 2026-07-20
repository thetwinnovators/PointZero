// src/lib/flowAI/insights/triggers.js
//
// Rules-based insight triggers (Closing-the-Gap §5). Each trigger reads the §3
// tool registry, decides if it should fire (deterministic), and produces a
// proposed insight from a template that uses ONLY snapshot numbers — so the §5
// validator's hallucinated-number guard always passes. When §4 (Ollama) lands,
// generate() can be swapped for an LLM reasoner; the contract stays the same.
//
// Trigger: { id, ttl_days, pin, evaluate() -> {payload, snapshot, dedupe_key,
// memoryPatch} | null, generate(payload, snapshot) -> proposed }

import {
  computeSafeToSpend,
  getRecurringBills,
  getGoalProgress,
  getTransactions,
  getSpendByCategory,
  getSubscriptionAudit,
} from '../tools/moneyFlow.js'
import { fmtDollarFull } from '../../money/format.js'
import { getMemory } from './store.js'
import { LARGE_TXN_THRESHOLD, SURPLUS_THRESHOLD } from './constants.js'

const MAX_SEEN = 300 // cap on remembered transaction ids

function thisMonth() {
  return new Date().toISOString().slice(0, 7)
}
function lastMonth() {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - 1)
  return d.toISOString().slice(0, 7)
}

const surplusDetected = {
  id: 'surplus_detected',
  ttl_days: 7,
  pin: true,
  evaluate() {
    const sts = computeSafeToSpend()
    if (sts.source === 'no_data' || sts.amount <= SURPLUS_THRESHOLD) return null
    const month = thisMonth()
    if (getMemory().surplus_month === month) return null
    return {
      payload: { amount: sts.amount, month },
      snapshot: { safe_to_spend: sts, goals: getGoalProgress() },
      dedupe_key: `surplus:${month}`,
      memoryPatch: { surplus_month: month },
    }
  },
  generate(payload, snapshot) {
    const top = snapshot.goals?.goals?.[0]
    const goalBit = top ? ` Want to move some toward ${top.label}?` : ''
    return {
      insight: `You have ${fmtDollarFull(payload.amount)} safe to spend this month after bills, goal contributions, and your buffer.${goalBit}`,
      suggested_action: top ? { type: 'open_view', params: { view: 'goals' } } : { type: 'none' },
      confidence: 0.9,
      reasoning: `safe_to_spend.amount=${payload.amount} (income ${snapshot.safe_to_spend.components.monthly_income} minus bills ${snapshot.safe_to_spend.components.upcoming_bills}, goal reserves ${snapshot.safe_to_spend.components.goal_reserves}, buffer ${snapshot.safe_to_spend.components.protected_buffer}).`,
    }
  },
}

const billShortfall = {
  id: 'bill_shortfall',
  ttl_days: 3,
  pin: true,
  evaluate() {
    const bills = getRecurringBills({ days: 3 })
    const sts = computeSafeToSpend()
    if (sts.source === 'no_data') return null
    const risky = bills.bills.find((b) => sts.amount < b.amount)
    if (!risky) return null
    return {
      payload: { bill: risky, safe: sts.amount },
      snapshot: { upcoming_bills: bills, safe_to_spend: sts },
      dedupe_key: `bill_shortfall:${risky.id}`,
    }
  },
  generate(payload) {
    const when = payload.bill.daysUntil <= 0 ? 'today' : `in ${payload.bill.daysUntil} day${payload.bill.daysUntil === 1 ? '' : 's'}`
    return {
      insight: `${payload.bill.label} (${fmtDollarFull(payload.bill.amount)}) is due ${when}, but only ${fmtDollarFull(payload.safe)} is safe to spend right now. Hold off on extras until it clears.`,
      suggested_action: { type: 'open_view', params: { view: 'transactions' } },
      confidence: 0.9,
      reasoning: `bill.amount=${payload.bill.amount} exceeds safe_to_spend=${payload.safe}; due in ${payload.bill.daysUntil} day(s).`,
    }
  },
}

const goalMilestone = {
  id: 'goal_milestone',
  ttl_days: 14,
  pin: false,
  evaluate() {
    const goals = getGoalProgress()
    const seen = getMemory().goal_pct || {}
    const marks = [25, 50, 75, 100]
    for (const g of goals.goals || []) {
      if (g.pct == null) continue
      const prev = seen[g.id] ?? 0
      const crossed = marks.filter((m) => g.pct >= m && prev < m)
      if (crossed.length) {
        const milestone = Math.max(...crossed)
        return {
          payload: { goal: g, milestone },
          snapshot: { goal: g },
          dedupe_key: `goal_milestone:${g.id}:${milestone}`,
          memoryPatch: { goal_pct: { ...seen, [g.id]: g.pct } },
        }
      }
    }
    return null
  },
  generate(payload) {
    const g = payload.goal
    return {
      insight: `${g.label} just hit ${payload.milestone}%: ${fmtDollarFull(g.saved)} of ${fmtDollarFull(g.target)}. Nice pace, keep it going.`,
      suggested_action: { type: 'open_view', params: { view: 'goals' } },
      confidence: 0.95,
      reasoning: `goal.saved=${g.saved} / target=${g.target} = ${g.pct}% crossed ${payload.milestone}%.`,
    }
  },
}

const largeTransaction = {
  id: 'large_transaction',
  ttl_days: 1,
  pin: true,
  evaluate() {
    const txns = getTransactions({ days: 7 })
    const seen = getMemory().seen_txn || []
    // Dedupe by a merchant+amount signature, not the raw id — so the same recurring
    // charge (e.g. monthly rent) is flagged at most once instead of every month.
    // Income entries (type 'income', negative amount = money in) are never "charges".
    const sig = (t) => `${String(t.merchant || '').toLowerCase().trim()}|${Math.round(Math.abs(t.amount))}`
    const big = txns.transactions.find((t) => t.type !== 'income' && t.amount >= LARGE_TXN_THRESHOLD && t.id && !seen.includes(sig(t)))
    if (!big) return null
    return {
      payload: { txn: big, amount: Math.abs(big.amount) },
      snapshot: { transaction: big, amount_abs: Math.abs(big.amount) },
      dedupe_key: `large_txn:${sig(big)}`,
      memoryPatch: { seen_txn: [sig(big), ...seen].slice(0, MAX_SEEN) },
    }
  },
  generate(payload) {
    const t = payload.txn
    const at = t.merchant ? ` at ${t.merchant}` : ''
    return {
      insight: `Heads up: a ${fmtDollarFull(payload.amount)} charge${at} posted in ${t.category}. Want to log it against a goal or budget?`,
      suggested_action: { type: 'open_view', params: { view: 'transactions' } },
      confidence: 0.9,
      reasoning: `transaction amount ${payload.amount} is at or above the ${LARGE_TXN_THRESHOLD} threshold.`,
    }
  },
}

const monthlyClose = {
  id: 'monthly_close',
  ttl_days: 30,
  pin: true,
  evaluate() {
    if (new Date().getDate() !== 1) return null
    const month = lastMonth()
    const spend = getSpendByCategory({ month })
    if (spend.source === 'no_data') return null
    if (getMemory().monthly_close === month) return null
    return {
      payload: { month, total: Math.abs(spend.total) },
      snapshot: { spend, total_abs: Math.abs(spend.total) },
      dedupe_key: `monthly_close:${month}`,
      memoryPatch: { monthly_close: month },
    }
  },
  generate(payload, snapshot) {
    const top = snapshot.spend.categories?.[0]
    const topBit = top ? `, most on ${top.category}` : ''
    return {
      insight: `Last month you spent ${fmtDollarFull(payload.total)}${topBit}. Want a quick breakdown and a plan for this month?`,
      suggested_action: { type: 'open_view', params: { view: 'finance-plan' } },
      confidence: 0.9,
      reasoning: `sum of spend_log for ${payload.month} = ${payload.total}.`,
    }
  },
}

// ISO-8601 week key (e.g. "2026-W29") — weekly dedupe for the audit trigger.
export function isoWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day) // nearest Thursday defines the ISO week-year
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

const SAVINGS_THRESHOLD = 50 // $/yr — below this the audit isn't worth an insight

const subscriptionAudit = {
  id: 'subscription_audit',
  ttl_days: 7,
  pin: false,
  evaluate() {
    const audit = getSubscriptionAudit()
    if (audit.source === 'no_data') return null // real data only — never fires on samples
    const savings = audit.totals.potential_annual_savings
    if (savings < SAVINGS_THRESHOLD) return null
    const week = isoWeekKey()
    if (getMemory().subscription_audit_week === week) return null // weekly dedupe
    return {
      payload: {
        savings,
        monthly: audit.totals.monthly_recurring,
        findingCount: audit.findings.length,
        week,
      },
      // Snapshot carries the EXACT numbers the template prints, so the §5
      // validator's hallucinated-number guard can trace every dollar amount.
      snapshot: {
        audit_totals: audit.totals,
        findings: audit.findings.map((f) => ({
          type: f.type, merchant: f.merchant, category: f.category,
          old: f.old, new: f.new, monthly: f.monthly, annualized: f.annualized,
        })),
        flagged: audit.flagged,
      },
      dedupe_key: `subscription_audit:${week}`,
      memoryPatch: { subscription_audit_week: week },
    }
  },
  generate(payload) {
    const n = payload.findingCount
    return {
      insight: `Your recurring charges total ${fmtDollarFull(payload.monthly)}/mo, and ${n} of them ${n === 1 ? 'looks' : 'look'} worth a second look — about ${fmtDollarFull(payload.savings)}/yr if you cancelled the flagged ones. Want to review the audit?`,
      suggested_action: { type: 'open_view', params: { view: 'expenses' } },
      confidence: 0.9,
      reasoning: `subscription audit: potential_annual_savings=${payload.savings} >= ${SAVINGS_THRESHOLD}; monthly_recurring=${payload.monthly}; findings=${payload.findingCount}.`,
    }
  },
}

export const TRIGGERS = [surplusDetected, billShortfall, goalMilestone, largeTransaction, monthlyClose, subscriptionAudit]

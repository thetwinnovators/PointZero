// src/lib/money/financeHealth.js
//
// Computes a financial-health assessment (score + key metrics + narrative) from
// live Plaid data: net worth, debts, income vs spending, and emergency-fund
// runway. Returns null when no bank is linked so callers fall back to a sample.
//
// Scoring note: Plaid reports mortgage/loan *liabilities* but not the offsetting
// assets (your home isn't a bank account), so the score weights emergency-fund
// runway, savings rate, *consumer* (credit-card) debt, and retirement saving —
// not raw net worth, which would look unfairly negative with a mortgage on file.

import { getPlaidNetWorth, getPlaidTransactions } from './plaidClient.js'
import { fmtDollarFull } from './format.js'

const SKIP_SPEND = /TRANSFER|LOAN_PAYMENT|^PAYMENT$|BANK_FEES/i

export function computeFinanceHealth() {
  const nw = getPlaidNetWorth()
  if (!nw.linked) return null
  const txns = getPlaidTransactions()

  // Monthly income (inflows) and spending (outflows, minus transfers/loan pmts).
  const incomeByMonth = {}
  const spendByMonth = {}
  for (const t of txns) {
    const amt = Number(t.amount) || 0
    const m = String(t.date || '').slice(0, 7)
    if (!m) continue
    if (amt < 0) incomeByMonth[m] = (incomeByMonth[m] || 0) + -amt
    else if (amt > 0 && !SKIP_SPEND.test(String(t.category || ''))) spendByMonth[m] = (spendByMonth[m] || 0) + amt
  }
  const months = [...new Set([...Object.keys(incomeByMonth), ...Object.keys(spendByMonth)])]
  const n = Math.max(months.length, 1)
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0)
  const avgIncome = sum(incomeByMonth) / n
  const avgSpend = sum(spendByMonth) / n
  const savingsRate = avgIncome > 0 ? Math.max(0, Math.min(1, (avgIncome - avgSpend) / avgIncome)) : 0

  // Liquid = depository balances; investments = IRA/401k/etc.
  const liquid = nw.accounts.filter((a) => a.kind === 'liquid' && a.value > 0).reduce((s, a) => s + a.value, 0)
  const investments = nw.accounts.filter((a) => a.kind === 'locked' && a.value > 0).reduce((s, a) => s + a.value, 0)
  const consumerDebt = nw.accounts.filter((a) => a.type === 'credit').reduce((s, a) => s + Math.abs(Math.min(a.value, 0)), 0)
  const debtCount = nw.accounts.filter((a) => a.value < 0).length

  const efMonths = avgSpend > 0 ? liquid / avgSpend : liquid > 0 ? 6 : 0
  const consumerRatio = liquid > 0 ? consumerDebt / liquid : consumerDebt > 0 ? 1 : 0
  const hist = nw.history || []
  const nwTrend = hist.length >= 2 ? hist[hist.length - 1].v - hist[0].v : 0

  // Weighted score out of 100.
  const sEF = Math.min(30, (efMonths / 6) * 30)
  const sSavings = Math.min(25, (savingsRate / 0.2) * 25)
  const sDebt = consumerDebt === 0 ? 25 : Math.min(25, Math.max(0, 25 - consumerRatio * 25))
  const sInvest = investments > 0 ? 20 : savingsRate > 0 ? 10 : 0
  const score = Math.max(1, Math.min(100, Math.round(sEF + sSavings + sDebt + sInvest)))
  const grade = score >= 80 ? 'Strong' : score >= 62 ? 'Solid' : score >= 42 ? 'Fair' : 'Needs work'

  const stats = [
    { label: 'Savings rate', value: `${Math.round(savingsRate * 100)}%`, tone: savingsRate >= 0.15 ? 'positive' : 'caution' },
    { label: 'Emergency fund', value: `${efMonths.toFixed(1)} mo`, sub: 'of 3–6 mo target', tone: efMonths >= 3 ? 'positive' : 'caution' },
    { label: 'Total debt', value: fmtDollarFull(nw.debts), sub: `${debtCount} account${debtCount === 1 ? '' : 's'}`, tone: 'default' },
    { label: 'Net worth', value: fmtDollarFull(nw.netWorth), tone: nw.netWorth >= 0 ? 'positive' : 'caution' },
  ]

  // Narrative assembled from the same numbers.
  const efClause =
    efMonths >= 3
      ? `your emergency fund covers ${efMonths.toFixed(1)} months of spending — comfortably past the 3–6 month target`
      : `the gap to watch is your emergency fund: ${efMonths.toFixed(1)} months of spending against a 3–6 month target`
  const saveClause = savingsRate > 0 ? `You're saving about ${Math.round(savingsRate * 100)}% of what comes in, and ` : 'Across the synced period, '
  const debtClause =
    consumerDebt > 0
      ? ` Credit-card debt sits at ${fmtDollarFull(consumerDebt)} — clearing the highest-rate card first frees the most.`
      : nw.debts > 0
        ? ` Your ${fmtDollarFull(nw.debts)} of debt is structured (loans/mortgage) rather than high-interest cards — steady as it goes.`
        : ' You have no debt on record — excellent.'
  const narrative = `${saveClause}${efClause}.${debtClause}`

  return { score, grade, stats, narrative, avgIncome, avgSpend, efMonths, savingsRate, liquid, investments, consumerDebt }
}

// subscriptionAudit — pure unit tests. Hand-computed cents math; deterministic
// `now` so "active"/60-day windows never drift with the clock.

import { describe, it, expect } from 'vitest'
import {
  auditSubscriptions,
  detectRecurringSeries,
  normalizeMerchant,
  subscriptionCategory,
} from './subscriptionAudit.js'

const NOW = new Date('2026-05-01T12:00:00Z').getTime()

// Plaid-shaped txn helper (dollars, positive = money out).
const txn = (date, amount, name, category = 'ENTERTAINMENT') => ({ id: `${name}-${date}`, date, amount, name, category })

const monthlySeries = (name, months, amount) =>
  months.map((m) => txn(`2026-${m}-15`, amount, name))

describe('normalizeMerchant / subscriptionCategory', () => {
  it('strips digits, punctuation, and corporate suffixes', () => {
    expect(normalizeMerchant('NETFLIX.COM')).toBe('NETFLIX')
    expect(normalizeMerchant('Netflix')).toBe('NETFLIX')
    expect(normalizeMerchant('SQ *BLUE BOTTLE 0421')).toBe('SQ BLUE BOTTLE')
    expect(normalizeMerchant('SPOTIFY USA INC')).toBe('SPOTIFY USA')
  })

  it('maps merchants to normalized categories', () => {
    expect(subscriptionCategory('Netflix')).toBe('streaming video')
    expect(subscriptionCategory('HULU 877-8244858')).toBe('streaming video')
    expect(subscriptionCategory('Spotify')).toBe('music')
    expect(subscriptionCategory('OpenAI ChatGPT Subscr')).toBe('ai tools')
    expect(subscriptionCategory('Whole Foods')).toBeNull()
  })
})

describe('detectRecurringSeries', () => {
  it('finds a stable monthly series and computes its monthly equivalent', () => {
    const charges = [
      { date: '2026-01-15', amount_cents: 1299, merchant: 'NETFLIX.COM' },
      { date: '2026-02-15', amount_cents: 1299, merchant: 'NETFLIX.COM' },
      { date: '2026-03-15', amount_cents: 1299, merchant: 'NETFLIX.COM' },
    ]
    const series = detectRecurringSeries(charges, NOW)
    expect(series).toHaveLength(1)
    expect(series[0].key).toBe('NETFLIX')
    expect(series[0].cadence).toBe('monthly')
    expect(series[0].monthly_cents).toBe(1299)
    expect(series[0].active).toBe(true)
  })

  it('rejects variable-spend merchants (groceries are not a subscription)', () => {
    const charges = [
      { date: '2026-01-03', amount_cents: 8420, merchant: 'WHOLE FOODS' },
      { date: '2026-02-10', amount_cents: 2310, merchant: 'WHOLE FOODS' },
      { date: '2026-03-21', amount_cents: 15060, merchant: 'WHOLE FOODS' },
      { date: '2026-04-02', amount_cents: 610, merchant: 'WHOLE FOODS' },
    ]
    expect(detectRecurringSeries(charges, NOW)).toHaveLength(0)
  })

  it('marks a long-stopped series inactive', () => {
    const charges = [
      { date: '2025-08-15', amount_cents: 999, merchant: 'HULU' },
      { date: '2025-09-15', amount_cents: 999, merchant: 'HULU' },
      { date: '2025-10-15', amount_cents: 999, merchant: 'HULU' },
    ]
    const series = detectRecurringSeries(charges, NOW) // now = 2026-05-01
    expect(series).toHaveLength(1)
    expect(series[0].active).toBe(false)
  })
})

describe('price_creep — 5% and $1 floors', () => {
  it('flags a creep that clears both floors, reporting old→new and annualized delta', () => {
    // 12.99 ×3 then 15.49: prior median 1299, delta 250 (≥100 and ≥5%).
    const transactions = [
      ...monthlySeries('NETFLIX.COM', ['01', '02', '03'], 12.99),
      txn('2026-04-15', 15.49, 'NETFLIX.COM'),
    ]
    const out = auditSubscriptions({ transactions, now: NOW })
    const creep = out.findings.find((f) => f.type === 'price_creep')
    expect(creep).toBeTruthy()
    expect(creep.merchant).toBe('Netflix')
    expect(creep.old_cents).toBe(1299)
    expect(creep.new_cents).toBe(1549)
    expect(creep.delta_cents).toBe(250)
    expect(creep.annualizedDelta_cents).toBe(3000) // 250 × 12
    expect(out.totals.annualizedCreep_cents).toBe(3000)
  })

  it('does NOT flag a ≥5% rise smaller than $1', () => {
    // $10.00 → $10.50: 5% but delta 50 < 100 cents.
    const transactions = [
      ...monthlySeries('PANDORA', ['01', '02', '03'], 10.0),
      txn('2026-04-15', 10.5, 'PANDORA'),
    ]
    const out = auditSubscriptions({ transactions, now: NOW })
    expect(out.findings.filter((f) => f.type === 'price_creep')).toHaveLength(0)
  })

  it('does NOT flag a ≥$1 rise smaller than 5%', () => {
    // $40.00 → $41.00: $1 but only 2.5%.
    const transactions = [
      ...monthlySeries('PELOTON', ['01', '02', '03'], 40.0),
      txn('2026-04-15', 41.0, 'PELOTON'),
    ]
    const out = auditSubscriptions({ transactions, now: NOW })
    expect(out.findings.filter((f) => f.type === 'price_creep')).toHaveLength(0)
  })

  it('flags exactly 5% when it also clears $1 (boundary is inclusive)', () => {
    // $20.00 → $21.00: delta 100 = both floors exactly.
    const transactions = [
      ...monthlySeries('EQUINOX', ['01', '02', '03'], 20.0),
      txn('2026-04-15', 21.0, 'EQUINOX'),
    ]
    const out = auditSubscriptions({ transactions, now: NOW })
    const creep = out.findings.find((f) => f.type === 'price_creep')
    expect(creep).toBeTruthy()
    expect(creep.delta_cents).toBe(100)
  })
})

describe('unused_sub — no-activity heuristic, honest phrasing', () => {
  it('flags a recurring charge with no other merchant activity, phrased as a question', () => {
    const transactions = monthlySeries('SPOTIFY', ['01', '02', '03', '04'], 9.99)
    const out = auditSubscriptions({ transactions, now: NOW })
    const unused = out.findings.find((f) => f.type === 'unused_sub')
    expect(unused).toBeTruthy()
    expect(unused.merchant).toBe('Spotify')
    expect(unused.monthly_cents).toBe(999)
    expect(unused.annualized_cents).toBe(11988)
    expect(unused.evidence).toMatch(/can't show whether you use it/i)
    expect(unused.evidence).toMatch(/\?$/) // question, not accusation
  })

  it('does not flag when a non-recurring charge at the same merchant lands within 60 days', () => {
    const transactions = [
      ...monthlySeries('PELOTON', ['01', '02', '03', '04'], 44.0),
      txn('2026-04-20', 120.0, 'PELOTON'), // gear purchase = activity signal
    ]
    const out = auditSubscriptions({ transactions, now: NOW })
    expect(out.findings.filter((f) => f.type === 'unused_sub')).toHaveLength(0)
  })

  it('does not flag an inactive (already-stopped) series', () => {
    const transactions = [
      txn('2025-08-15', 9.99, 'HULU'),
      txn('2025-09-15', 9.99, 'HULU'),
      txn('2025-10-15', 9.99, 'HULU'),
    ]
    const out = auditSubscriptions({ transactions, now: NOW })
    expect(out.findings.filter((f) => f.type === 'unused_sub')).toHaveLength(0)
  })
})

describe('duplicate_category', () => {
  it('groups ≥2 active subs in one normalized category from persisted bills', () => {
    const bills = [
      { id: 'b1', label: 'Netflix', amount_cents: 1549, kind: 'subscription' },
      { id: 'b2', label: 'Hulu', amount_cents: 799, kind: 'subscription' },
    ]
    const out = auditSubscriptions({ bills, now: NOW })
    const dup = out.findings.find((f) => f.type === 'duplicate_category')
    expect(dup).toBeTruthy()
    expect(dup.category).toBe('streaming video')
    expect(dup.members.map((m) => m.merchant)).toEqual(['Netflix', 'Hulu']) // sorted by cost desc
    expect(dup.monthlyTotal_cents).toBe(2348)
    expect(dup.overlapMonthly_cents).toBe(799) // total − most expensive keeper
    expect(dup.overlapAnnual_cents).toBe(9588)
  })

  it('mixes detected series and bills into one category group', () => {
    const transactions = monthlySeries('NETFLIX.COM', ['02', '03', '04'], 15.49)
    const bills = [{ id: 'b1', label: 'Disney+', amount_cents: 1399, kind: 'subscription' }]
    const out = auditSubscriptions({ transactions, bills, now: NOW })
    const dup = out.findings.find((f) => f.type === 'duplicate_category')
    expect(dup).toBeTruthy()
    expect(dup.members).toHaveLength(2)
  })
})

describe('merchant dedupe + totals math', () => {
  it('counts a merchant once when it exists as both a detected series and a stored bill', () => {
    const transactions = monthlySeries('SPOTIFY', ['02', '03', '04'], 9.99)
    const bills = [{ id: 'b1', label: 'Spotify', amount_cents: 999, kind: 'subscription' }]
    const out = auditSubscriptions({ transactions, bills, now: NOW })
    // monthlyRecurring counts Spotify once (from real charges), not twice.
    expect(out.totals.monthlyRecurring_cents).toBe(999)
    expect(out.findings.filter((f) => f.type === 'unused_sub')).toHaveLength(1)
    expect(out.recurring.filter((r) => r.key === 'SPOTIFY')).toHaveLength(1)
    expect(out.recurring.find((r) => r.key === 'SPOTIFY').source).toBe('transactions')
  })

  it('sums totals exactly and never double-counts a merchant in potentialAnnualSavings', () => {
    // Spotify: unused (999/mo). Netflix + Hulu bills: streaming duplicates —
    // Hulu (799/mo, the cheaper) is the cancellable overlap.
    const transactions = monthlySeries('SPOTIFY', ['02', '03', '04'], 9.99)
    const bills = [
      { id: 'b1', label: 'Netflix', amount_cents: 1549, kind: 'subscription' },
      { id: 'b2', label: 'Hulu', amount_cents: 799, kind: 'subscription' },
    ]
    const out = auditSubscriptions({ transactions, bills, now: NOW })
    // monthlyRecurring = 999 + 1549 + 799
    expect(out.totals.monthlyRecurring_cents).toBe(3347)
    // Savings: Spotify 999×12 + Hulu 799×12 = 11988 + 9588 = 21576.
    expect(out.totals.potentialAnnualSavings_cents).toBe(21576)
    const flaggedKeys = out.flagged.map((f) => f.key).sort()
    expect(flaggedKeys).toEqual(['HULU', 'SPOTIFY'])
    // Spotify is ALSO in the music category alone (no duplicate) — one entry only.
    expect(out.flagged.filter((f) => f.key === 'SPOTIFY')).toHaveLength(1)
  })

  it('skips Plaid-mirrored spend-log entries so charges are not doubled', () => {
    const transactions = monthlySeries('SPOTIFY', ['02', '03', '04'], 9.99)
    const spendLog = transactions.map((t) => ({
      date: t.date, amount: t.amount, merchant: t.name, _source: 'plaid',
    }))
    const out = auditSubscriptions({ transactions, spendLog, now: NOW })
    expect(out.counts.charges).toBe(3)
  })

  it('reads ocr_import / quicklog spend-log entries as real charges', () => {
    const spendLog = [
      { date: '2026-02-10', amount: 12.99, merchant: 'Netflix', _source: 'ocr_import' },
      { date: '2026-03-10', amount: 12.99, merchant: 'Netflix', _source: 'ocr_import' },
      { date: '2026-04-10', amount: 12.99, merchant: 'Netflix', _source: 'quicklog' },
    ]
    const out = auditSubscriptions({ spendLog, now: NOW })
    expect(out.status).toBe('ok')
    expect(out.recurring.find((r) => r.key === 'NETFLIX')).toBeTruthy()
    expect(out.totals.monthlyRecurring_cents).toBe(1299)
  })
})

describe('honest empty state', () => {
  it('returns no_data when there is nothing to audit', () => {
    const out = auditSubscriptions({ transactions: [], bills: [], spendLog: [], now: NOW })
    expect(out.status).toBe('no_data')
    expect(out.findings).toHaveLength(0)
    expect(out.totals.potentialAnnualSavings_cents).toBe(0)
  })

  it('income and transfer rows are never charges', () => {
    const transactions = [
      txn('2026-04-01', 2600, 'EMPLOYER PAYROLL', 'INCOME'),
      txn('2026-04-02', 500, 'VENMO CASHOUT', 'TRANSFER_OUT'),
    ]
    const spendLog = [{ date: '2026-04-03', amount: -2600, merchant: 'Payroll', type: 'income' }]
    const out = auditSubscriptions({ transactions, spendLog, now: NOW })
    expect(out.status).toBe('no_data')
  })
})

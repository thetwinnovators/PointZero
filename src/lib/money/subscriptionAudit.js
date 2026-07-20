// src/lib/money/subscriptionAudit.js
//
// Subscription & price-creep auditor. Pure computation — no React, no store,
// no network. All money math in INTEGER CENTS (spec §3.1). Inputs are real
// data only (Plaid transactions, persisted moneyFlowBills rows, the spend
// log); when there is nothing to audit the result is an honest 'no_data'.
//
// Findings:
//   price_creep        — a recurring merchant's latest charge exceeds the
//                        median of its PRIOR charges by ≥5% AND ≥ $1.
//   unused_sub         — a recurring charge (≥3 occurrences, still active)
//                        whose merchant shows NO other activity signal in the
//                        last 60 days (no non-recurring charge at the same
//                        merchant). Bank data cannot prove usage, so this is
//                        phrased as a question, never an accusation.
//   duplicate_category — ≥2 active subscriptions in the same normalized
//                        category (streaming, storage, AI tools, …) via a
//                        small keyword map.
//
// Totals: monthlyRecurring_cents, annualizedCreep_cents, and
// potentialAnnualSavings_cents (sum of flagged items, labeled "if cancelled").

export const AUDIT_VERSION = '1.0'

const DAY_MS = 86_400_000
const ACTIVITY_WINDOW_DAYS = 60

// Small keyword map for duplicate-category detection. Lowercase substring match.
export const SUBSCRIPTION_CATEGORIES = {
  'streaming video': ['netflix', 'hulu', 'disney', 'hbo', 'max.com', 'paramount', 'peacock', 'apple tv', 'youtube premium', 'prime video', 'crunchyroll'],
  music: ['spotify', 'apple music', 'tidal', 'pandora', 'deezer', 'youtube music', 'amazon music'],
  'cloud storage': ['icloud', 'google one', 'google storage', 'dropbox', 'onedrive', 'box.com'],
  'ai tools': ['openai', 'chatgpt', 'claude', 'anthropic', 'midjourney', 'copilot', 'gemini', 'perplexity', 'cursor'],
  fitness: ['peloton', 'planet fitness', 'equinox', 'la fitness', 'crunch fitness', 'orangetheory', 'strava', 'whoop', 'fitbit'],
  news: ['nytimes', 'new york times', 'wall street journal', 'wsj', 'washington post', 'economist', 'the athletic', 'substack'],
  gaming: ['playstation', 'xbox', 'nintendo', 'game pass', 'ea play', 'steam'],
}

// Same transfer/income/payment exclusions the Expenses screen applies to Plaid
// categories — those aren't recurring *expenses*.
const SKIP_CAT = /TRANSFER|INCOME|LOAN_PAYMENT|^PAYMENT$|BANK_FEES/i

/** Normalize a merchant string to a stable grouping key. */
export function normalizeMerchant(name) {
  const tokens = String(name || '')
    .toUpperCase()
    .replace(/[^A-Z]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t && !['COM', 'WWW', 'INC', 'LLC', 'CO', 'CORP', 'LTD'].includes(t))
  return tokens.join(' ')
}

/** Keyword-map category for a merchant/bill label, or null. */
export function subscriptionCategory(name) {
  const lower = ` ${String(name || '').toLowerCase()} `
  for (const [cat, words] of Object.entries(SUBSCRIPTION_CATEGORIES)) {
    if (words.some((w) => lower.includes(w))) return cat
  }
  return null
}

const toCents = (dollars) => Math.round((Number(dollars) || 0) * 100)

function median(nums) {
  if (!nums.length) return 0
  const a = [...nums].sort((x, y) => x - y)
  const m = Math.floor(a.length / 2)
  return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2)
}

function dayNum(iso) {
  const t = new Date(String(iso || '').slice(0, 10)).getTime()
  return Number.isNaN(t) ? null : Math.floor(t / DAY_MS)
}

// Cadence from the median gap (days) between consecutive charges.
function cadenceOf(medGapDays) {
  if (medGapDays <= 10) return { cadence: 'weekly', perYear: 52 }
  if (medGapDays <= 45) return { cadence: 'monthly', perYear: 12 }
  if (medGapDays <= 135) return { cadence: 'quarterly', perYear: 4 }
  return { cadence: 'yearly', perYear: 1 }
}

/**
 * Detect recurring charge series from normalized charges.
 * A series needs ≥3 charges, ≥2 distinct calendar months, and reasonably
 * stable amounts (median absolute deviation ≤ max(30% of median, $5)) — so
 * grocery/one-off merchants don't read as subscriptions.
 *
 * @param {Array<{date:string, amount_cents:number, merchant:string}>} charges
 * @param {number} nowMs
 */
export function detectRecurringSeries(charges, nowMs = Date.now()) {
  const groups = new Map()
  for (const c of charges) {
    const key = normalizeMerchant(c.merchant)
    if (key.length < 3) continue
    if (!groups.has(key)) groups.set(key, { key, label: c.merchant, charges: [] })
    groups.get(key).charges.push(c)
  }

  const series = []
  for (const g of groups.values()) {
    const sorted = g.charges
      .map((c) => ({ ...c, _day: dayNum(c.date) }))
      .filter((c) => c._day != null)
      .sort((a, b) => a._day - b._day)
    if (sorted.length < 3) continue
    const months = new Set(sorted.map((c) => String(c.date).slice(0, 7)))
    if (months.size < 2) continue

    const amounts = sorted.map((c) => c.amount_cents)
    const med = median(amounts)
    if (med <= 0) continue
    const tolerance = Math.max(Math.round(med * 0.3), 500)
    const inBand = sorted.filter((c) => Math.abs(c.amount_cents - med) <= tolerance)
    const outOfBand = sorted.filter((c) => Math.abs(c.amount_cents - med) > tolerance)
    if (inBand.length < 3) continue
    const mad = median(amounts.map((a) => Math.abs(a - med)))
    if (mad > tolerance) continue

    const gaps = []
    for (let i = 1; i < inBand.length; i += 1) gaps.push(inBand[i]._day - inBand[i - 1]._day)
    const medGap = median(gaps) || 30
    const { cadence, perYear } = cadenceOf(medGap)
    const last = inBand[inBand.length - 1]
    const nowDay = Math.floor(nowMs / DAY_MS)
    // "Active" = the last recurring charge landed within ~2 cadence gaps of now
    // (a sub the user already cancelled shouldn't be re-flagged).
    const active = nowDay - last._day <= Math.max(medGap * 2, 45)

    series.push({
      key: g.key,
      label: titleCase(g.key),
      charges: inBand.map((c) => ({ date: c.date, amount_cents: c.amount_cents, merchant: c.merchant })),
      otherCharges: outOfBand.map((c) => ({ date: c.date, amount_cents: c.amount_cents, merchant: c.merchant })),
      occurrences: inBand.length,
      median_cents: med,
      latest_cents: last.amount_cents,
      lastDate: String(last.date).slice(0, 10),
      cadence,
      perYear,
      monthly_cents: Math.round((med * perYear) / 12),
      active,
      source: 'transactions',
    })
  }
  return series.sort((a, b) => b.monthly_cents - a.monthly_cents)
}

function titleCase(s) {
  return String(s || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
}

/** Normalize the three input sources into outflow charges (integer cents). */
function collectCharges({ transactions = [], spendLog = [] }) {
  const charges = []
  for (const t of transactions) {
    const amt = Number(t?.amount) || 0 // Plaid: positive = money out
    if (amt <= 0) continue
    if (SKIP_CAT.test(String(t.category || ''))) continue
    const merchant = t.name || t.merchant || ''
    if (!merchant) continue
    charges.push({ date: String(t.date || '').slice(0, 10), amount_cents: toCents(amt), merchant })
  }
  for (const e of spendLog) {
    if (e?._source === 'plaid') continue // mirrors of the transactions input — never double count
    if (e?.type === 'income') continue
    const amt = Number(e?.amount) || 0 // spend log: positive = money out
    if (amt <= 0) continue
    const merchant = e.merchant || e.label || ''
    if (!merchant) continue
    const date = String(e.date || (e.createdAt ? new Date(e.createdAt).toISOString() : '')).slice(0, 10)
    if (!date) continue
    charges.push({ date, amount_cents: toCents(amt), merchant })
  }
  return charges
}

/**
 * Run the audit.
 * @param {object} input
 * @param {Array}  input.transactions — Plaid txns ({ date, amount, name, category }, dollars, +=out)
 * @param {Array}  input.bills — moneyFlowBills rows ({ label, amount_cents, kind, cadence })
 * @param {Array}  input.spendLog — spend log entries ({ date, amount, merchant, type, _source }, dollars, +=out)
 * @param {number} [input.now] — epoch ms, for deterministic tests
 */
export function auditSubscriptions({ transactions = [], bills = [], spendLog = [], now = Date.now() } = {}) {
  const charges = collectCharges({ transactions, spendLog })
  const billRows = (Array.isArray(bills) ? bills : []).filter((b) => b && (Number(b.amount_cents) || 0) > 0)

  if (!charges.length && !billRows.length) {
    return {
      status: 'no_data',
      findings: [],
      flagged: [],
      recurring: [],
      totals: { monthlyRecurring_cents: 0, annualizedCreep_cents: 0, potentialAnnualSavings_cents: 0 },
      counts: { charges: 0, recurring: 0 },
      version: AUDIT_VERSION,
    }
  }

  const series = detectRecurringSeries(charges, now)

  // ── Recurring map, deduped by merchant key. Detected series (real charges)
  //    win; persisted bills fill in merchants with no transaction history. ──
  const recurring = new Map()
  for (const s of series) recurring.set(s.key, s)
  for (const b of billRows) {
    const key = normalizeMerchant(b.label)
    if (!key || recurring.has(key)) continue // dedupe: same merchant counted once
    recurring.set(key, {
      key,
      label: b.label,
      occurrences: null,
      median_cents: Math.round(Number(b.amount_cents) || 0),
      latest_cents: Math.round(Number(b.amount_cents) || 0),
      lastDate: null,
      cadence: b.cadence || 'monthly',
      perYear: 12,
      monthly_cents: Math.round(Number(b.amount_cents) || 0),
      active: true,
      isSubscription: b.kind === 'subscription',
      source: 'bills',
    })
  }

  const findings = []

  // ── price_creep — latest > median(prior) by ≥5% AND ≥ $1 ──────────────────
  for (const s of series) {
    if (s.occurrences < 3) continue
    const priors = s.charges.slice(0, -1).map((c) => c.amount_cents)
    const priorMedian = median(priors)
    if (priorMedian <= 0) continue
    const delta = s.latest_cents - priorMedian
    // ≥5%: delta*20 ≥ median (integer-safe) AND ≥ $1: delta ≥ 100 cents.
    if (delta >= 100 && delta * 20 >= priorMedian) {
      const annualized = delta * s.perYear
      findings.push({
        id: `creep:${s.key}`,
        type: 'price_creep',
        merchant: s.label,
        old_cents: priorMedian,
        new_cents: s.latest_cents,
        delta_cents: delta,
        annualizedDelta_cents: annualized,
        cadence: s.cadence,
        occurrences: s.occurrences,
        lastDate: s.lastDate,
        evidence: `Latest charge ${fmtC(s.latest_cents)} vs a prior median of ${fmtC(priorMedian)} across ${s.occurrences - 1} earlier charges (+${pct(delta, priorMedian)}%).`,
      })
    }
  }

  // ── unused_sub — ≥3 occurrences, active, no non-recurring activity in 60d ──
  const activityCutoffDay = Math.floor(now / DAY_MS) - ACTIVITY_WINDOW_DAYS
  for (const s of series) {
    if (s.occurrences < 3 || !s.active) continue
    const recentActivity = s.otherCharges.some((c) => {
      const d = dayNum(c.date)
      return d != null && d >= activityCutoffDay
    })
    if (recentActivity) continue
    findings.push({
      id: `unused:${s.key}`,
      type: 'unused_sub',
      merchant: s.label,
      monthly_cents: s.monthly_cents,
      annualized_cents: s.monthly_cents * 12,
      occurrences: s.occurrences,
      cadence: s.cadence,
      lastDate: s.lastDate,
      // Honest framing: bank data can't prove usage — question, not accusation.
      evidence: `${s.occurrences} recurring charges (~${fmtC(s.monthly_cents)}/mo) and no other ${s.label} activity in your data for ${ACTIVITY_WINDOW_DAYS} days. Bank data can't show whether you use it — worth asking yourself?`,
    })
  }

  // ── duplicate_category — ≥2 active subscriptions in one keyword category ──
  const byCategory = new Map()
  for (const r of recurring.values()) {
    if (!r.active) continue
    const cat = subscriptionCategory(r.label) || subscriptionCategory(r.key)
    if (!cat) continue
    if (!byCategory.has(cat)) byCategory.set(cat, [])
    byCategory.get(cat).push(r)
  }
  for (const [cat, members] of byCategory.entries()) {
    if (members.length < 2) continue
    const sortedMembers = [...members].sort((a, b) => b.monthly_cents - a.monthly_cents)
    const monthlyTotal = sortedMembers.reduce((s, m) => s + m.monthly_cents, 0)
    const keepCost = sortedMembers[0].monthly_cents
    findings.push({
      id: `dup:${cat}`,
      type: 'duplicate_category',
      category: cat,
      members: sortedMembers.map((m) => ({ merchant: m.label, key: m.key, monthly_cents: m.monthly_cents, source: m.source })),
      monthlyTotal_cents: monthlyTotal,
      overlapMonthly_cents: monthlyTotal - keepCost,
      overlapAnnual_cents: (monthlyTotal - keepCost) * 12,
      evidence: `${sortedMembers.length} active ${cat} subscriptions totalling ${fmtC(monthlyTotal)}/mo — keeping one would free ${fmtC(monthlyTotal - keepCost)}/mo.`,
    })
  }

  // ── totals ────────────────────────────────────────────────────────────────
  const monthlyRecurring = [...recurring.values()].filter((r) => r.active).reduce((s, r) => s + r.monthly_cents, 0)
  const annualizedCreep = findings
    .filter((f) => f.type === 'price_creep')
    .reduce((s, f) => s + f.annualizedDelta_cents, 0)

  // Per-merchant savings ledger ("if cancelled") — each merchant counted once
  // even when it appears in both an unused_sub and a duplicate group.
  const savingsByKey = new Map()
  for (const f of findings) {
    if (f.type === 'unused_sub') {
      const key = normalizeMerchant(f.merchant)
      if (!savingsByKey.has(key)) {
        savingsByKey.set(key, { merchant: f.merchant, key, monthly_cents: f.monthly_cents, annual_cents: f.annualized_cents, reason: 'unused_sub', source: recurring.get(key)?.source || 'transactions' })
      }
    }
    if (f.type === 'duplicate_category') {
      for (const m of f.members.slice(1)) { // all but the most expensive (the keeper)
        if (!savingsByKey.has(m.key)) {
          savingsByKey.set(m.key, { merchant: m.merchant, key: m.key, monthly_cents: m.monthly_cents, annual_cents: m.monthly_cents * 12, reason: 'duplicate_category', source: m.source })
        }
      }
    }
  }
  const flagged = [...savingsByKey.values()]
  const potentialAnnualSavings = flagged.reduce((s, f) => s + f.annual_cents, 0)

  return {
    status: 'ok',
    findings,
    flagged, // per-merchant "if cancelled" components (sums to potentialAnnualSavings)
    recurring: [...recurring.values()],
    totals: {
      monthlyRecurring_cents: monthlyRecurring,
      annualizedCreep_cents: annualizedCreep,
      potentialAnnualSavings_cents: potentialAnnualSavings,
    },
    counts: { charges: charges.length, recurring: recurring.size },
    version: AUDIT_VERSION,
  }
}

function fmtC(cents) {
  const d = cents / 100
  return Number.isInteger(d) ? `$${d}` : `$${d.toFixed(2)}`
}
function pct(delta, base) {
  return base ? Math.round((delta / base) * 100) : 0
}

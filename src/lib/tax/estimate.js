// src/lib/tax/estimate.js
//
// Pure federal + state income-tax estimator (Closing-the-Gap §2 tax hooks).
// No store reads inside — caller passes the profile and an annual income.
// This is an ESTIMATE for planning / safe-to-spend, not tax advice.
//
// Bracket + standard-deduction figures use the 2025 IRS schedule as the 2026
// base (the 2026 inflation adjustments are not finalized at build time).
// Update TAX_YEAR + the two tables below when the IRS publishes 2026 numbers.

export const TAX_YEAR = 2026

// 2025 IRS standard deduction (2026 base). Update when finalized.
export const STANDARD_DEDUCTION = {
  single: 15000,
  mfj: 30000,
  mfs: 15000,
  hoh: 22500,
}

// 2025 IRS federal brackets (2026 base): [marginalRate, upToTaxableIncome].
// The final tuple's ceiling is Infinity.
const BRACKETS = {
  single: [
    [0.1, 11925], [0.12, 48475], [0.22, 103350], [0.24, 197300],
    [0.32, 250525], [0.35, 626350], [0.37, Infinity],
  ],
  mfj: [
    [0.1, 23850], [0.12, 96950], [0.22, 206700], [0.24, 394600],
    [0.32, 501050], [0.35, 751600], [0.37, Infinity],
  ],
  mfs: [
    [0.1, 11925], [0.12, 48475], [0.22, 103350], [0.24, 197300],
    [0.32, 250525], [0.35, 375800], [0.37, Infinity],
  ],
  hoh: [
    [0.1, 17000], [0.12, 64850], [0.22, 103350], [0.24, 197300],
    [0.32, 250500], [0.35, 626350], [0.37, Infinity],
  ],
}

// States with no broad personal income tax → flat 0. Other states are returned
// as `null` ("not modeled") rather than a wrong guess.
const NO_INCOME_TAX = new Set(['FL', 'TX', 'WA', 'NV', 'SD', 'WY', 'AK', 'TN', 'NH'])

const CTC_PER_CHILD = 2000 // child tax credit, qualifying child under 17
const ODC_PER_OTHER = 500 // credit for other dependents

/** Progressive federal tax on a taxable-income figure for a filing status. */
function federalTax(taxable, filingStatus) {
  const brackets = BRACKETS[filingStatus] || BRACKETS.single
  let owed = 0
  let lower = 0
  for (const [rate, ceiling] of brackets) {
    if (taxable <= lower) break
    const slice = Math.min(taxable, ceiling) - lower
    owed += slice * rate
    lower = ceiling
  }
  return owed
}

/**
 * Split dependents into CTC-eligible children (under 17 at year end) and
 * other dependents. Missing relationship defaults to 'child'; missing DOB
 * counts as a child (the common case for this tool).
 */
function classifyDependents(dependents = [], year = TAX_YEAR) {
  let children = 0
  let others = 0
  for (const d of dependents) {
    if (d?.relationship === 'other') {
      others += 1
      continue
    }
    if (!d?.dob) {
      children += 1
      continue
    }
    const dob = new Date(d.dob)
    if (Number.isNaN(dob.getTime())) {
      children += 1
      continue
    }
    // Age at the end of the tax year (Dec 31).
    const age = year - dob.getFullYear()
    if (age < 17) children += 1
    else others += 1
  }
  return { children, others }
}

/**
 * Estimate annual federal + state income tax for a household.
 * @param {object} args
 * @param {object} args.profile   profileStore shape (filing_status, state, dependents, spouse_income_annual)
 * @param {number} args.annualIncome  the user's own gross annual income
 * @returns {object} estimate, or { ok:false, reason, missing } when profile is incomplete
 */
export function estimateTax({ profile, annualIncome = 0 } = {}) {
  const fs = profile?.filing_status
  const stateCode = String(profile?.state || '').toUpperCase()
  const missing = []
  if (!fs) missing.push('filing_status')
  if (!stateCode) missing.push('state')
  if (missing.length) return { ok: false, reason: 'incomplete_profile', missing }

  const stdDeduction = STANDARD_DEDUCTION[fs] ?? STANDARD_DEDUCTION.single
  const spouse = fs === 'mfj' || fs === 'mfs' ? Number(profile.spouse_income_annual) || 0 : 0
  const grossHousehold = (Number(annualIncome) || 0) + spouse
  const taxable = Math.max(0, grossHousehold - stdDeduction)

  const federalBeforeCredits = federalTax(taxable, fs)
  const { children, others } = classifyDependents(profile.dependents)
  const childCredit = children * CTC_PER_CHILD
  const otherCredit = others * ODC_PER_OTHER
  const federal = Math.max(0, federalBeforeCredits - childCredit - otherCredit)

  const stateModeled = NO_INCOME_TAX.has(stateCode)
  const stateEstimate = stateModeled ? 0 : null // null = state not modeled yet

  const effectiveRate = grossHousehold > 0 ? federal / grossHousehold : 0

  return {
    ok: true,
    tax_year: TAX_YEAR,
    filing_status: fs,
    state: stateCode,
    standard_deduction: stdDeduction,
    gross_household_income: Math.round(grossHousehold),
    taxable_income: Math.round(taxable),
    federal_before_credits: Math.round(federalBeforeCredits),
    child_tax_credit: childCredit,
    other_dependent_credit: otherCredit,
    federal_estimate: Math.round(federal),
    state_estimate: stateEstimate, // 0 for no-tax states, null = not modeled
    state_modeled: stateModeled,
    total_estimate: Math.round(federal) + (stateEstimate || 0),
    effective_federal_rate: Math.round(effectiveRate * 1000) / 1000,
    children,
    other_dependents: others,
  }
}

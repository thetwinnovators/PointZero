// src/lib/moneyFlow/rules401k.js
// Pure rules engine for 401(k) recommendations — no React, no UI imports.
// Input:  onboarding (moneyFlowOnboarding state slice) + limits (from irsLimits.currentLimits())
// Output: array of recommendation objects ordered by impactDollars desc.

import { annualizeIncome } from '../money/onboardingDefaults.js'

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Parse matchFormula strings like "100% up to 3%" or "50% up to 6%".
 * Returns { matchRate, matchCapPct } where both are 0-100 numbers.
 * Falls back to { matchRate: 100, matchCapPct: 3 } (BLS median) if unparseable.
 */
export function parseMatchFormula(formula) {
  if (!formula || typeof formula !== 'string') {
    return { matchRate: 100, matchCapPct: 3 }
  }
  // Match "X% up to Y%" or "X% on Y%"
  const m = formula.match(/(\d+(?:\.\d+)?)\s*%.*?(\d+(?:\.\d+)?)\s*%/)
  if (!m) return { matchRate: 100, matchCapPct: 3 }
  return {
    matchRate:   parseFloat(m[1]),
    matchCapPct: parseFloat(m[2]),
  }
}

/**
 * Compute annual employer match given the match formula, annual salary, and
 * the employee's actual contribution percent.
 */
export function computeAnnualMatch(matchFormula, annualSalary, contribPct) {
  const { matchRate, matchCapPct } = parseMatchFormula(matchFormula)
  const effectiveContribPct = Math.min(contribPct, matchCapPct)
  return (annualSalary * (effectiveContribPct / 100)) * (matchRate / 100)
}

/** Safe dollar formatter for display within rule strings. */
function fmt(n) {
  if (!isFinite(n) || n == null) return '$0'
  const abs = Math.abs(Math.round(n))
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`
  if (abs >= 1_000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

// ── Rule implementations ──────────────────────────────────────────────────────

function ruleCaptureMatch(annualSalary, contribPct, matchFormula) {
  const { matchRate, matchCapPct } = parseMatchFormula(matchFormula)
  if (contribPct >= matchCapPct) return null

  const currentMatchAnnual = computeAnnualMatch(matchFormula, annualSalary, contribPct)
  const fullMatchAnnual    = (annualSalary * (matchCapPct / 100)) * (matchRate / 100)
  const leavingOnTable     = fullMatchAnnual - currentMatchAnnual

  if (leavingOnTable <= 0) return null

  return {
    id: 'capture_match',
    rule: 'Capture full match',
    ask: `Bump from ${contribPct}% to ${matchCapPct}% — that's ${fmt(leavingOnTable)}/year in free money`,
    math: `Salary ${fmt(annualSalary)} × ${matchCapPct}% employee × ${matchRate}% employer = ${fmt(fullMatchAnnual)}/year full match. Currently capturing ${fmt(currentMatchAnnual)} at ${contribPct}%.`,
    actionLabel: `Apply: bump to ${matchCapPct}%`,
    priority: 1,
    impactDollars: Math.round(leavingOnTable),
  }
}

function ruleRothVsTrad(annualSalary, contribPct, riskComfort, matchFormula) {
  if (contribPct <= 0) return null  // no contribution → Roth vs Trad comparison is premature
  const { matchCapPct } = parseMatchFormula(matchFormula)
  if (riskComfort < 4 && contribPct <= matchCapPct) return null
  const annualBenefit = annualSalary * (contribPct / 100) * 0.03 // rough tax-free growth benefit

  return {
    id: 'roth_vs_trad',
    rule: 'Roth vs Traditional',
    ask: `At your bracket, Roth 401(k) beats Traditional — future withdrawals are tax-free`,
    math: `With risk comfort ${riskComfort}/5 and ${contribPct}% contribution, Roth grows tax-free. Estimated lifetime benefit: ${fmt(annualBenefit * 20)} over 20 years vs Traditional.`,
    actionLabel: 'Explore: switch to Roth 401(k)',
    priority: 3,
    impactDollars: Math.round(annualBenefit),
  }
}

function ruleRothIraFirst(annualSalary, contribPct, matchFormula, rothIraYtd, rothIraLimit) {
  const { matchCapPct } = parseMatchFormula(matchFormula)
  const contribAboveMatch = contribPct > matchCapPct
  if (!contribAboveMatch) return null
  if (rothIraYtd >= rothIraLimit) return null

  const remaining = rothIraLimit - rothIraYtd
  const monthlyRemaining = remaining / 12

  return {
    id: 'roth_ira_first',
    rule: 'Roth IRA before extra 401(k)',
    ask: `After capturing the match, your next ${fmt(remaining)} belongs in Roth IRA (${fmt(monthlyRemaining)}/mo)`,
    math: `Roth IRA limit: ${fmt(rothIraLimit)}/year. YTD contributed: ${fmt(rothIraYtd)}. Remaining room: ${fmt(remaining)}. Roth IRA has no RMDs and more flexible withdrawals than 401(k).`,
    actionLabel: 'Explore: open/fund Roth IRA',
    priority: 2,
    impactDollars: Math.round(remaining * 0.07), // rough growth value
  }
}

function ruleMegaBackdoor(annualSalary, contribPct, limits, matchFormula) {
  // After-tax 401(k) capacity = §415 limit - employee deferral - employer match
  const deferralLimit    = limits.employeeDeferral401k ?? 23500
  const totalLimit       = limits.totalAnnualAdditions ?? 69000
  const annualIncome     = annualSalary || 60000
  const employeeDeferral = Math.min(annualIncome * (contribPct / 100), deferralLimit)
  const employerMatch    = computeAnnualMatch(matchFormula, annualIncome, contribPct)
  const afterTaxCapacity = totalLimit - employeeDeferral - employerMatch

  if (afterTaxCapacity <= 0) return null

  return {
    id: 'mega_backdoor',
    rule: 'Mega Backdoor Roth',
    ask: `Your plan may allow after-tax + in-service rollover — up to ${fmt(afterTaxCapacity)} more in Roth`,
    math: `§415(c) limit ${fmt(totalLimit)} − employee deferral ${fmt(employeeDeferral)} − employer match ${fmt(employerMatch)} = ${fmt(afterTaxCapacity)} after-tax capacity. Check if your plan allows in-service distributions.`,
    actionLabel: 'Explore: mega backdoor Roth',
    priority: 5,
    impactDollars: Math.round(afterTaxCapacity * 0.07),
  }
}

function ruleCatchup(age, contribPct, annualSalary, limits) {
  if (age < 50) return null
  const deferralLimit = limits.employeeDeferral401k ?? 23500
  const catchupLimit  = limits.catchUp50Plus ?? 7500
  const currentAnnual = annualSalary * (contribPct / 100)
  if (currentAnnual >= deferralLimit + catchupLimit) return null

  const additionalRoom = (deferralLimit + catchupLimit) - currentAnnual

  return {
    id: 'catchup',
    rule: 'Age 50+ catch-up contribution',
    ask: `You qualify for catch-up. Bump by ${fmt(catchupLimit)}/year to max it out`,
    math: `Age ${age} ≥ 50 unlocks ${fmt(catchupLimit)} extra. Base limit ${fmt(deferralLimit)} + catch-up ${fmt(catchupLimit)} = ${fmt(deferralLimit + catchupLimit)} total. You currently contribute ${fmt(currentAnnual)}/year — ${fmt(additionalRoom)} of room remaining.`,
    actionLabel: `Apply: add catch-up contributions`,
    priority: 4,
    impactDollars: Math.round(catchupLimit),
  }
}

function ruleSuperCatchup(age, contribPct, annualSalary, limits) {
  if (age < 60 || age > 63) return null
  const deferralLimit     = limits.employeeDeferral401k ?? 23500
  const superCatchupLimit = limits.superCatchUp60to63 ?? 11250
  const currentAnnual     = annualSalary * (contribPct / 100)
  if (currentAnnual >= deferralLimit + superCatchupLimit) return null

  const additionalRoom = (deferralLimit + superCatchupLimit) - currentAnnual

  return {
    id: 'super_catchup',
    rule: 'SECURE 2.0 super catch-up (60-63)',
    ask: `Special window — you can add up to ${fmt(superCatchupLimit)} extra (SECURE 2.0)`,
    math: `Ages 60-63 get an enhanced catch-up of ${fmt(superCatchupLimit)} under SECURE 2.0 §109. That's ${fmt(deferralLimit + superCatchupLimit)} total limit. Currently at ${fmt(currentAnnual)}/year — ${fmt(additionalRoom)} of room.`,
    actionLabel: `Apply: use SECURE 2.0 super catch-up`,
    priority: 4,
    impactDollars: Math.round(superCatchupLimit),
  }
}

function ruleVestingCliff(annualSalary, matchFormula, vesting) {
  const { matchRate, matchCapPct } = parseMatchFormula(matchFormula)
  const fullMatchAnnual = (annualSalary * (matchCapPct / 100)) * (matchRate / 100)

  // Determine vesting status
  if (!vesting || vesting === 'immediate' || vesting === '') return null

  // Try to parse vesting schedule. If it says "3yr cliff", "3 year", or is unknown — assume 3yr cliff
  let cliffYears = 3
  const cliffMatch = String(vesting).match(/(\d+)/)
  if (cliffMatch) cliffYears = parseInt(cliffMatch[1], 10)

  const unvestedAnnual = fullMatchAnnual // all of the match is at risk pre-cliff
  const monthsToLockIn = cliffYears * 12

  return {
    id: 'vesting_cliff',
    rule: 'Vesting cliff awareness',
    ask: `${fmt(fullMatchAnnual)}/year is unvested. Staying ${monthsToLockIn} more months locks it in`,
    math: `Vesting schedule: ${vesting}. Employer match: ${fmt(fullMatchAnnual)}/year. Under a cliff schedule, all of this is forfeited if you leave before the cliff. ${cliffYears}-year cliff = ${monthsToLockIn} months to fully vest.`,
    actionLabel: 'Review: check vesting schedule',
    priority: 6,
    impactDollars: Math.round(fullMatchAnnual * cliffYears),
  }
}

// ── Main export ──────────────────────────────────────────────────────────────

/**
 * Run all 401(k) rules against the onboarding profile.
 *
 * @param {object} onboarding - moneyFlowOnboarding state slice
 * @param {object} limits     - from irsLimits.currentLimits()
 * @returns {Array<{id, rule, ask, math, actionLabel, priority, impactDollars}>}
 *          sorted by impactDollars descending
 */
export function runRules401k(onboarding, limits) {
  const results = []

  // Guard: if no onboarding or 401k not enabled, return empty
  const fourOhOneK = onboarding?.retirement?.fourOhOneK
  if (!fourOhOneK?.enabled) return results

  // Extract fields with safe defaults
  const net           = Number(onboarding?.income?.net ?? 0)
  const frequency     = onboarding?.income?.frequency ?? 'biweekly'
  const age           = Number(onboarding?.income?.age ?? 0)
  const riskComfort   = Number(onboarding?.personality?.riskComfort ?? 3)

  const balance       = Number(fourOhOneK.balance ?? 0)
  const contribPct    = Number(fourOhOneK.contribPct ?? 0)
  const matchFormula  = fourOhOneK.matchFormula ?? ''
  const vesting       = fourOhOneK.vesting ?? 'immediate'

  const rothIra       = onboarding?.retirement?.rothIra ?? {}
  const rothIraYtd    = Number(rothIra.ytdContrib ?? 0)
  const rothIraLimit  = Number(limits?.iraContribution ?? 7000)

  // Annualize income using shared helper (frequency-aware)
  const annualSalary = annualizeIncome(net, frequency)

  // Guard: if salary is zero and no balance, rules that need salary produce nothing useful
  // but we still run them — fmt(0) just shows $0, no throws.

  // Run each rule
  const r1 = ruleCaptureMatch(annualSalary, contribPct, matchFormula)
  if (r1) results.push(r1)

  const r2 = ruleRothVsTrad(annualSalary, contribPct, riskComfort, matchFormula)
  if (r2) results.push(r2)

  const r3 = ruleRothIraFirst(annualSalary, contribPct, matchFormula, rothIraYtd, rothIraLimit)
  if (r3) results.push(r3)

  const r4 = ruleMegaBackdoor(annualSalary, contribPct, limits, matchFormula)
  if (r4) results.push(r4)

  const r5 = ruleCatchup(age, contribPct, annualSalary, limits)
  if (r5) results.push(r5)

  const r6 = ruleSuperCatchup(age, contribPct, annualSalary, limits)
  if (r6) results.push(r6)

  const r7 = ruleVestingCliff(annualSalary, matchFormula, vesting)
  if (r7) results.push(r7)

  // Sort by impactDollars descending
  results.sort((a, b) => (b.impactDollars ?? 0) - (a.impactDollars ?? 0))

  return results
}

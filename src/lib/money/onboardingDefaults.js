// Money Flow onboarding — defaults engine (M2).
//
// Provides the "I don't know" / "Skip" fallback values the wizard applies when a
// user opts out of entering an exact figure. Anything filled from these tables is
// flagged isAssumed=true on the stored record so downstream surfaces can show a
// `~` (approximate) hint and nudge the user to confirm later.

// Default APRs when user says "I don't know" on a debt's interest rate.
export const DEFAULT_APR = {
  'credit-card': 22,
  'student-loan': 7,
  'auto-loan': 7,
  'personal-loan': 12,
  'medical': 0,
  'other': 15,
}

// US median bill amounts (used when user adds a bill chip but skips the amount).
export const MEDIAN_BILLS = {
  'Rent': 1500,
  'Mortgage': 2000,
  'Car payment': 550,
  'Insurance': 150,
  'Phone': 90,
  'Internet': 80,
  'Streaming': 30,
  'Utilities': 130,
  'Gym': 45,
}

// Most common employer match formula (per BLS data).
export const DEFAULT_MATCH_FORMULA = '100% up to 3%'

export function annualizeIncome(amount, frequency) {
  const multipliers = {
    'weekly':     52,
    'biweekly':   26,
    'semimonthly':24,
    'monthly':    12,
    'annual':     1,
  }
  return amount * (multipliers[frequency] ?? 26)
}

export function monthlyIncome(annual) {
  return annual / 12
}

export function project401kAt65(currentBalance, annualContrib, employerMatch, years = 25, rate = 0.07) {
  // Simple future value of lump sum + annual contributions
  const fvLump = currentBalance * Math.pow(1 + rate, years)
  const fvContrib = (annualContrib + employerMatch) * ((Math.pow(1 + rate, years) - 1) / rate)
  return fvLump + fvContrib
}

// Median household salary used for retirement projections when actual salary is unknown
export const ASSUMED_MEDIAN_SALARY = 60_000

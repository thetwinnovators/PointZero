// IRS contribution limits — keyed by year.
// Sources:
//   IRS Rev. Proc. 2024-25 (2025 COLA adjustments)
//   IRS Rev. Proc. 2025-xx  (2026 COLA adjustments — projected)
//   SECURE 2.0 Act §109 (super catch-up for ages 60-63)

export const IRS_LIMITS = {
  2025: {
    employeeDeferral401k:        23500,
    catchUp50Plus:                7500,
    superCatchUp60to63:          11250,   // SECURE 2.0 §109 — higher catch-up for ages 60-63, effective 2025 (IRS IR-2024-285)
    totalAnnualAdditions:        69000,   // IRC §415(c) limit
    iraContribution:              7000,
    catchUpIRA:                   1000,
    hsaIndividual:                4300,
    hsaFamily:                    8550,
    fsaLimit:                     3300,
    dependentCareFSA:             5000,
    rothIRAPhaseoutMFJ_start:   236000,
    rothIRAPhaseoutMFJ_end:     246000,
    rothIRAPhaseoutSingle_start: 150000,
    rothIRAPhaseoutSingle_end:   165000,
  },
  2026: {
    employeeDeferral401k:        23500,
    catchUp50Plus:                7500,
    superCatchUp60to63:          11250,   // SECURE 2.0 enhanced catch-up for ages 60-63
    totalAnnualAdditions:        70000,   // IRC §415(c) limit
    iraContribution:              7000,
    catchUpIRA:                   1000,
    hsaIndividual:                4400,
    hsaFamily:                    8750,
    fsaLimit:                     3300,
    dependentCareFSA:             5000,
    rothIRAPhaseoutMFJ_start:   236000,
    rothIRAPhaseoutMFJ_end:     246000,
    rothIRAPhaseoutSingle_start: 150000,
    rothIRAPhaseoutSingle_end:   165000,
  },
}

export default IRS_LIMITS

/**
 * Return limits for a given year, falling back to 2026 if not found.
 * @param {number} year
 * @returns {typeof IRS_LIMITS[2026]}
 */
export function getLimits(year) {
  return IRS_LIMITS[year] ?? IRS_LIMITS[2026]
}

/**
 * Return limits for the current calendar year.
 * @returns {typeof IRS_LIMITS[2026]}
 */
export function currentLimits() {
  return getLimits(new Date().getFullYear())
}

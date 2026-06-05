// src/lib/flowAI/tools/profile.js
//
// Household profile tools (§3). Reads the reactive profileStore (§2).

import {
  getProfile as readProfile,
  getHouseholdSize as readHouseholdSize,
  isProfileComplete,
} from '../../money/profileStore.js'

export function getProfile() {
  const p = readProfile()
  return {
    ...p,
    household_size: readHouseholdSize(),
    is_complete: isProfileComplete(),
    missing: [!p.filing_status && 'filing_status', !p.state && 'state'].filter(Boolean),
  }
}

export function getHouseholdSize() {
  const p = readProfile()
  const adults = p.filing_status === 'mfj' || p.filing_status === 'mfs' ? 2 : 1
  return { size: readHouseholdSize(), adults, dependents: p.dependents?.length || 0 }
}

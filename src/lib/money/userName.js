// src/lib/money/userName.js
//
// Best-effort current user's first name for greetings. Reads the FlowAgent
// store via the real getState export (useStore is a hook and has no .getState —
// App-Wide Audit small-bug fix). Prefers the Money Flow onboarding firstName;
// returns '' when nothing is set so callers can fall back to a nameless
// greeting. Guarded + tiny so Money Flow stays decoupled.

import { getState } from '../../store/useStore.js'

export function getUserName() {
  try {
    const s = typeof getState === 'function' ? getState() : null
    const n = s?.moneyFlowOnboarding?.firstName ?? s?.firstName ?? s?.profile?.firstName ?? ''
    return String(n || '').trim()
  } catch {
    return ''
  }
}

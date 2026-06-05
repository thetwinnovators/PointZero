// src/lib/flowAI/insights/constants.js
//
// Insights engine constants (Closing-the-Gap §5/§6).

// Below this, an insight is dropped as low-confidence (§5 validator).
export const CONFIDENCE_THRESHOLD = 0.85

// Triggers whose facts move fast enough that a >20% data drift should
// regenerate rather than just mark stale (§6 auto-invalidation).
export const HIGH_STAKES_TRIGGERS = ['safe_to_spend', 'bill_shortfall', 'surplus_detected', 'large_transaction']

// Single transaction at or above this is "large" (user-configurable later, §5).
export const LARGE_TXN_THRESHOLD = 500

// Surplus floor for the surplus_detected trigger.
export const SURPLUS_THRESHOLD = 500

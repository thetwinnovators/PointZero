// src/lib/flowAI/insights/engine.js
//
// Insights reasoning loop (Closing-the-Gap §5). For each trigger: evaluate
// (deterministic), generate a proposed insight, run it through the validator
// (trust gate), and store it if it passes. Dropped insights log in DEV with the
// reason, matching the spec's acceptance checks.

import { TRIGGERS } from './triggers.js'
import { validate } from './validator.js'
import { add, setMemory } from './store.js'
import { dispatchInsight } from './dispatch.js'

function makeId() {
  return `ins_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/** Generate + validate + store a single trigger's insight. Returns it or null. */
export function runTrigger(trigger, evalResult) {
  const snapshot = evalResult.snapshot || {}
  let proposed
  try {
    proposed = trigger.generate(evalResult.payload, snapshot)
  } catch {
    return null
  }

  const result = validate(proposed, snapshot)
  if (!result.valid) {
    if (import.meta.env?.DEV) console.warn('[insights] dropped:', result.reason, proposed?.insight)
    return null
  }

  // Mark memory so the trigger does not re-fire for the same fact.
  if (evalResult.memoryPatch) setMemory(evalResult.memoryPatch)

  const now = Date.now()
  const insight = {
    id: makeId(),
    created_at: new Date(now).toISOString(),
    expires_at: new Date(now + trigger.ttl_days * 86400000).toISOString(),
    trigger: trigger.id,
    trigger_payload: evalResult.payload,
    snapshot,
    dedupe_key: evalResult.dedupe_key,
    insight: proposed.insight,
    suggested_action: proposed.suggested_action,
    confidence: proposed.confidence,
    reasoning: proposed.reasoning,
    pin_to_finance_plan: Boolean(trigger.pin),
    status: 'active',
  }
  if (add(insight)) {
    dispatchInsight(insight) // §8: route to channels per prefs / quiet hours
    return insight
  }
  return null
}

/** Run every trigger once. Returns the insights newly added this pass. */
export function evaluateAll() {
  const added = []
  for (const trigger of TRIGGERS) {
    try {
      const evalResult = trigger.evaluate()
      if (evalResult) {
        const insight = runTrigger(trigger, evalResult)
        if (insight) added.push(insight)
      }
    } catch (e) {
      if (import.meta.env?.DEV) console.warn('[insights] trigger error:', trigger.id, e)
    }
  }
  return added
}

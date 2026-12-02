// src/pointzero/core/clientFlow.js — the one next step of a client project
// (Client Discovery update CD-2), from the intake and the hypothesis
// register. Computed by code; Copilot does not choose it. Pure.

import { trackerSummary } from './clientDiscovery.js'
import { register, isPending } from './hypotheses.js'

/**
 * { id, label, reason, phase, field?, onScreen? } or null when nothing is
 * next. `onScreen` names the phase whose screen has its own button for the
 * step, so the header can give only the reason there (PZ-UX-011).
 */
export function nextClientAction(item) {
  if (!String(item?.clientProfile?.problemYours ?? '').trim()) {
    return { id: 'problem', label: 'Describe the problem', reason: 'PointZero needs the problem for every hypothesis.', phase: 'frame', field: 'problemYours' }
  }
  const hs = register(item)
  if (!hs.length) {
    return { id: 'draft', label: 'Draft hypotheses', reason: 'The problem is set: PointZero can draft hypotheses to check with the client.', phase: 'validate', onScreen: 'validate' }
  }
  const pending = hs.filter(isPending).length
  if (pending) {
    return { id: 'review-drafts', label: `Review ${pending} drafted ${pending === 1 ? 'hypothesis' : 'hypotheses'}`, reason: 'Drafts add no confidence until you accept them.', phase: 'validate', onScreen: 'validate' }
  }
  const t = trackerSummary(item)
  const first = t.worthFindingOut[0]
  if (first) return { id: 'find', label: `Add: ${first.label}`, reason: `${t.completeness}% of what matters is known. This is the most useful fact to add next.`, phase: 'frame', field: first.key }
  return null
}

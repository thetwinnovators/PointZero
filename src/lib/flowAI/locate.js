// src/lib/flowAI/locate.js
//
// "Where is X?" — answered by going there, not by describing the way.
//
// ── Why this does not ask the model ──────────────────────────────────────────
//
// The feature list is already known exactly: every entry has a name and a
// route. Matching a name in a sentence is something a regular expression does
// correctly and instantly, and a local model does slowly and sometimes wrongly.
// A question that resolves here never reaches the model at all, so the answer
// arrives before it could have finished reading the prompt.
//
// ── What gets highlighted ────────────────────────────────────────────────────
//
// The left rail entry the feature lives under. That is the thing somebody was
// hunting for: not just the page, but where in the app it hangs, so the next
// time they know without asking. The rail already marks each entry with
// `data-fm-entity-id`, so there is nothing to add to the markup.

import { FEATURES, featureFromQuery } from './flowAgentKnowledgeBase.js'
import { landmarkFromQuery } from './landmarks.js'

/**
 * Asking where something is, rather than what it is.
 *
 * "Where is Token Flow", "how do I find Flow Reports", "take me to Venture
 * Flow", "show me Flow Academy". Deliberately not "what is" — that is a
 * question about the thing, and it deserves prose rather than a page.
 */
const WHERE = /\b(where(?:'s| is| are| can i (?:find|see))?|how do i (?:find|get to|open|reach)|take me to|navigate to|go to|open|show me (?:the )?(?:where|page|screen)?)\b/i

/** "what is" beats "where" when both appear: "what is Token Flow and where is
 *  it" is first a question about the thing. */
const DEFINITION = /\bwhat(?:'s| is| are|s)\b/i

export function isLocationQuestion(query) {
  const text = String(query || '')
  if (!text.trim()) return false
  if (DEFINITION.test(text)) return false
  return WHERE.test(text)
}

/**
 * The feature a location question is about, and where it lives.
 *
 * Returns null when the question is not a location question, names no feature,
 * or names one with no route to open — a feature without a route cannot be
 * navigated to, and saying "it is at nowhere" is worse than saying nothing.
 */
export function locateFromQuery(query) {
  if (!isLocationQuestion(query)) return null

  // Landmarks first. Their phrases are the more specific of the two — "Flow
  // Trade strategies" contains "Flow Trade" — and sending somebody to the Flow
  // Trade dashboard when they asked for strategies is the failure this exists
  // to fix. Same for "restart the daemon", whose answer is a panel on the
  // System page rather than a page of its own.
  const landmark = landmarkFromQuery(query)
  if (landmark) {
    return {
      kind: 'landmark',
      landmark,
      route: landmark.route,
      selector: landmark.selector,
      name: landmark.name,
      what: landmark.what,
    }
  }

  const feature = featureFromQuery(query)
  if (!feature?.location?.route) return null
  return {
    kind: 'feature',
    feature,
    route: feature.location.route,
    railLabel: feature.location.leftRailLabel ?? feature.name,
    name: feature.name,
  }
}

/** What Flow AI says while it takes you there. Short: the navigation is the
 *  answer, and a paragraph explaining it would be read after arriving. */
export function locationReply(located) {
  if (located.kind === 'landmark') {
    return `${located.name} — ${located.what} Opening it and lighting it up now.`
  }
  return `${located.name} is under ${located.railLabel} in the left rail — opening it now.`
}

/** Every route the app can be sent to, derived from the feature list.
 *
 *  Derived rather than written down a second time. The hand-kept map this
 *  replaces had drifted: Token Flow, Flow Reports, Agent Watch and POSCHI
 *  Reports had all shipped and none of them could be opened by asking. */
export function routeMapFromFeatures() {
  const map = {}
  for (const f of FEATURES) {
    if (!f.location?.route) continue
    map[f.name.toLowerCase()] = f.location.route
    map[f.key.replace(/-/g, ' ')] = f.location.route
    if (f.location.leftRailLabel) map[f.location.leftRailLabel.toLowerCase()] = f.location.route
  }
  return map
}

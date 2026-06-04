// src/lib/flowAI/jokeSession.js
//
// Session-scoped state for the Flow.AI humor layer. Realizes the store slice the
// universal-jokes spec §3 describes (lastJokeContext / lastJokeAt /
// jokeCountThisSession / laughVolleyDepth) plus the hybrid spec §5 ceiling of one
// joke per session. "Session" = one page load; this is a module singleton so
// every surface (QuickChatLauncher idle bubble, AdvisorRail chat, empty states)
// shares ONE joke budget and ONE laugh-volley counter.
//
// Reconciliation note: the §5 QA says "clear lastJokeContext after the reaction
// is delivered," but §3 also wants a volley of up to 2. Clearing after the first
// reaction would cap the volley at 1 (the !lastJokeAt guard would suppress the
// second laugh). We keep the joke context alive through the volley and clear it
// only once the volley reaches its cap, which honors both rules.

const MAX_JOKES_PER_SESSION = 1
const VOLLEY_CAP = 2

const state = {
  lastJokeContext: null,      // 'greeting' | 'loading' | … set when a joke is shown
  lastJokeAt: null,           // epoch ms
  jokeCountThisSession: 0,    // hard ceiling of 1 in production
  laughVolleyDepth: 0,        // back-to-back laughs; cap at 2 then stop reacting
  offTopicStreak: 0,          // consecutive off-topic messages (drives the pivot escalation)
}

// ── Jokes ──────────────────────────────────────────────────────────────────

export function canTellJoke() {
  return state.jokeCountThisSession < MAX_JOKES_PER_SESSION
}

export function noteJokeShown(context) {
  state.lastJokeContext = context
  state.lastJokeAt = Date.now()
  state.jokeCountThisSession += 1
}

export function getLastJokeContext() {
  return state.lastJokeContext
}

export function getLastJokeAt() {
  return state.lastJokeAt
}

export function clearJokeContext() {
  state.lastJokeContext = null
  state.lastJokeAt = null
}

// ── Laugh volley ─────────────────────────────────────────────────────────────

export function getVolleyDepth() {
  return state.laughVolleyDepth
}

export function registerLaughVolley() {
  state.laughVolleyDepth += 1
  if (state.laughVolleyDepth >= VOLLEY_CAP) clearJokeContext()
  return state.laughVolleyDepth
}

export function resetVolley() {
  state.laughVolleyDepth = 0
}

// ── Off-topic pivot escalation ───────────────────────────────────────────────

export function bumpOffTopic() {
  state.offTopicStreak += 1
  return state.offTopicStreak
}

export function resetOffTopic() {
  state.offTopicStreak = 0
}

export { VOLLEY_CAP }

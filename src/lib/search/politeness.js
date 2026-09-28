// src/lib/search/politeness.js
//
// Not asking a source that has told us to stop.
//
// ── What this is for ─────────────────────────────────────────────────────────
//
// FlowAgent's search fans out: four article sources plus two video sources per
// query, and `fetchAll` expands to three more queries when the first lane looks
// thin — so one search can be eighteen requests. Every one of those was retried
// on the next search, and the next, with nothing noticing that a source had
// already refused.
//
// The bill arrives as reputation. Measured on this machine: Jina answers 401
// with "blocked from performing anonymous queries due to bad network
// reputation", and a self-hosted SearXNG reports brave "Suspended: too many
// requests" and duckduckgo "CAPTCHA". Those are not transient; they are what
// being an impolite client looks like from the other side, and they get worse
// the longer the hammering continues.
//
// ── The rule ─────────────────────────────────────────────────────────────────
//
// A source that signals refusal is benched, and the bench lengthens each time
// it refuses again. A source that answers has its record cleared. Nothing here
// makes search better on a good day; it stops a bad day becoming a permanent
// one.
//
// ── Benches survive a reload ─────────────────────────────────────────────────
//
// Kept in localStorage, because the reputation being protected belongs to the
// network rather than to the tab. A bench that reset every refresh would be no
// bench at all — a reload is exactly what somebody does when search looks
// broken.

const KEY = 'flowagent.search.benched'

/** How long a source sits out, by how many times running it has refused. */
const BACKOFF_MS = [
  2 * 60 * 1000,        // 2 minutes — a blip
  15 * 60 * 1000,       // 15 minutes
  60 * 60 * 1000,       // an hour
  6 * 60 * 60 * 1000,   // six hours
  24 * 60 * 60 * 1000,  // a day, and no longer
]

/** The least time between two calls to the same source, whatever is going on.
 *  Eighteen requests in a burst is what a scraper looks like; spacing them is
 *  most of what separates a client from one. */
export const MIN_INTERVAL_MS = 1200

/** Signals that mean "stop asking", as opposed to "that failed, try later". */
const REFUSAL_STATUS = new Set([401, 403, 407, 429, 451])

function read() {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function write(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // A full or unavailable store must not break search. The bench is then
    // per-session, which is worse than persistent and much better than none.
  }
}

/** In-memory mirror, so a burst of parallel calls sees the same answer without
 *  re-reading the store six times. */
let cache = null
const lastCallAt = new Map()

function state() {
  if (!cache) cache = read()
  return cache
}

/**
 * Whether this source may be called right now.
 *
 * Returns a reason when it may not, because a caller that knows why can say so
 * instead of showing an empty list that looks like an empty subject.
 */
export function mayCall(source) {
  const entry = state()[source]
  if (!entry) return { ok: true }
  if (Date.now() >= entry.until) return { ok: true }
  return {
    ok: false,
    until: entry.until,
    reason: entry.reason || 'this source refused recent requests',
    strikes: entry.strikes || 1,
  }
}

/** Bench a source. `reason` is shown to a person, so it is written for one. */
export function noteRefusal(source, reason = 'refused the request') {
  const s = state()
  const strikes = Math.min((s[source]?.strikes ?? 0) + 1, BACKOFF_MS.length)
  s[source] = {
    strikes,
    until: Date.now() + BACKOFF_MS[strikes - 1],
    reason,
  }
  cache = s
  write(s)
}

/** A source answered. Its record goes, so one bad afternoon does not follow it
 *  around for a week. */
export function noteSuccess(source) {
  const s = state()
  if (!s[source]) return
  delete s[source]
  cache = s
  write(s)
}

/**
 * Classify a response and record it.
 *
 * A refusal benches. A server error does not — a 502 is the source having a bad
 * moment, and treating that as hostility would bench half the web on a bad
 * afternoon.
 */
export function noteResponse(source, res) {
  if (!res) return
  if (REFUSAL_STATUS.has(res.status)) {
    noteRefusal(source, `it answered ${res.status}, which means stop asking`)
    return
  }
  if (res.ok) noteSuccess(source)
}

/**
 * Wait, if this source was called moments ago.
 *
 * Spacing calls to the same source is the difference between a client and a
 * scraper, and it costs a fraction of a second on a path that already waits on
 * the network.
 */
export async function spaceOut(source) {
  const last = lastCallAt.get(source) ?? 0
  const wait = last + MIN_INTERVAL_MS - Date.now()
  lastCallAt.set(source, Date.now() + Math.max(wait, 0))
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
}

/**
 * Run `fn` for `source` unless it is benched.
 *
 * Returns `[]` when benched, which is what every adapter already returns when
 * it cannot answer — so a caller that knows nothing about this file behaves
 * correctly through it.
 */
export async function politely(source, fn) {
  const permission = mayCall(source)
  if (!permission.ok) return []
  await spaceOut(source)
  try {
    const out = await fn()
    // An adapter that swallows its own errors returns []. That is not a refusal
    // and must not bench it, or one quiet afternoon would take a working source
    // off the board for a day.
    noteSuccess(source)
    return out
  } catch (e) {
    const status = e?.status ?? e?.response?.status
    if (status && REFUSAL_STATUS.has(status)) {
      noteRefusal(source, `it answered ${status}, which means stop asking`)
    }
    throw e
  }
}

/** Everything currently benched, for a panel that wants to explain itself. */
export function benched() {
  const now = Date.now()
  return Object.entries(state())
    .filter(([, v]) => v.until > now)
    .map(([source, v]) => ({ source, until: v.until, reason: v.reason, strikes: v.strikes }))
}

/** Clear every bench. For a person who has changed network or fixed a key and
 *  wants to try again now rather than waiting out a backoff they understand. */
export function clearBenches() {
  cache = {}
  write({})
}

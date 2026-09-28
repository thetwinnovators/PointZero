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

import { signal } from '../telemetry/signals.js'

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

/**
 * How many search requests may be in flight at once, across every source.
 *
 * ── The shape of the traffic is what gets noticed ────────────────────────────
 *
 * Nothing in this app intends to hammer anybody, and it did anyway. The topics
 * page resolves a cover per topic with four workers running at once; each cover
 * is a `fetchAll`; each `fetchAll` is four to six HTTP calls. Twenty topics on a
 * first visit is roughly a hundred requests in a burst, and a burst is what a
 * rate limiter is built to catch — it cannot tell an enthusiastic page from a
 * scraper, and it does not try.
 *
 * Three at a time turns that hundred into a queue. It arrives a little later
 * and it arrives looking like a person.
 */
export const MAX_CONCURRENT = 3

/**
 * The most requests one source may receive in an hour.
 *
 * A ceiling on sustained use rather than on bursts, which the concurrency gate
 * already handles. Nothing a person does by hand approaches this; a loop that
 * has got away from itself passes it in minutes, which is exactly the case
 * worth stopping before a source stops us.
 */
export const HOURLY_BUDGET = 120

/** Jitter, as a fraction of the interval. A perfectly regular request every
 *  1200ms is itself a signature; a person's timing is uneven. */
export const JITTER = 0.4

/** The shortest gap jitter can produce. Exported so a test can assert the
 *  real floor rather than a number copied from it — the copy drifts, and the
 *  failure looks like a spacing bug rather than an out-of-date expectation. */
export const MIN_GAP_MS = MIN_INTERVAL_MS * (1 - JITTER / 2)

/** When each source was called, within the last hour. */
const recentCalls = new Map()

let inFlight = 0
const waiting = []

/** Take a slot, waiting if three are already in use. */
async function acquireSlot() {
  if (inFlight < MAX_CONCURRENT) { inFlight += 1; return }
  await new Promise((resolve) => waiting.push(resolve))
  inFlight += 1
}

function releaseSlot() {
  inFlight = Math.max(0, inFlight - 1)
  const next = waiting.shift()
  if (next) next()
}

/** Calls to a source in the last hour, pruning as it counts. */
function callsThisHour(source) {
  const cutoff = Date.now() - 60 * 60 * 1000
  const times = (recentCalls.get(source) ?? []).filter((t) => t > cutoff)
  recentCalls.set(source, times)
  return times.length
}

/** Whether this source has budget left. Exported so a caller can explain a
 *  quiet result rather than showing an empty list. */
export function withinBudget(source) {
  return callsThisHour(source) < HOURLY_BUDGET
}

/** What is left, for a panel that wants to show it. */
export function budgetRemaining(source) {
  return Math.max(0, HOURLY_BUDGET - callsThisHour(source))
}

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
  const until = Date.now() + BACKOFF_MS[strikes - 1]
  s[source] = { strikes, until, reason }
  cache = s
  write(s)

  // Benching is the moment search quietly gets worse: from here on this source
  // returns [] without a request being made, which is indistinguishable from an
  // empty subject unless somebody is told. Reported as `degraded` rather than
  // `refused` because the refusal was already reported by whoever called this —
  // this is the consequence, not the event.
  signal({
    level: 'degraded',
    source: `search:${source}`,
    title: `Paused ${source} for ${Math.round(BACKOFF_MS[strikes - 1] / 60000)} min`,
    detail: `${reason} · strike ${strikes} of ${BACKOFF_MS.length}`,
    meta: { until, strikes },
  })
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
  // Uneven on purpose: a request exactly every 1200ms is a signature of its own.
  const interval = MIN_INTERVAL_MS * (1 + (Math.random() - 0.5) * JITTER)
  const wait = last + interval - Date.now()
  lastCallAt.set(source, Date.now() + Math.max(wait, 0))
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
}

/**
 * Everything that has to be true before a source is called, and the slot held
 * while it is.
 *
 * Returns null when the call must not happen — benched, or out of budget — and
 * otherwise a function to call when the request is done. A caller that forgets
 * to release would leak a slot, so callers use `politely` where possible.
 */
export async function reserve(source) {
  if (!mayCall(source).ok) return null
  if (!withinBudget(source)) return null
  await acquireSlot()
  try {
    await spaceOut(source)
  } catch {
    releaseSlot()
    return null
  }
  const times = recentCalls.get(source) ?? []
  times.push(Date.now())
  recentCalls.set(source, times)
  let released = false
  return () => {
    if (released) return
    released = true
    releaseSlot()
  }
}

/**
 * Run `fn` for `source` unless it is benched.
 *
 * Returns `[]` when benched, which is what every adapter already returns when
 * it cannot answer — so a caller that knows nothing about this file behaves
 * correctly through it.
 */
export async function politely(source, fn) {
  const release = await reserve(source)
  if (!release) return []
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
  } finally {
    release()
  }
}

/** Everything currently benched, for a panel that wants to explain itself. */
export function benched() {
  const now = Date.now()
  return Object.entries(state())
    .filter(([, v]) => v.until > now)
    .map(([source, v]) => ({ source, until: v.until, reason: v.reason, strikes: v.strikes }))
}

/** Record a call against the hourly budget without making one. For tests, which
 *  otherwise would have to wait out the spacing a hundred and twenty times. */
export function recordCallForTest(source) {
  const times = recentCalls.get(source) ?? []
  times.push(Date.now())
  recentCalls.set(source, times)
}

/** Clear every bench. For a person who has changed network or fixed a key and
 *  wants to try again now rather than waiting out a backoff they understand. */
export function clearBenches() {
  cache = {}
  write({})
}

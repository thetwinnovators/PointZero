// src/lib/telemetry/signals.js
//
// Nothing fails quietly.
//
// ── What this is for ─────────────────────────────────────────────────────────
//
// FlowAgent's failures do not look like failures. Collected over one afternoon
// of finding them, every one of these answered success and did nothing:
//
//   · The map tiles returned HTTP 200 with a valid PNG — blank, with "API KEY
//     REQUIRED" printed across it. 2,049 bytes where a real tile is 17,616.
//   · The flight feed answered 403, and Live Sky rendered "No relevant flights
//     yet" over a checklist telling the user to add data they had already added.
//   · SearXNG answered 200 with zero results and five engines listed as
//     unresponsive, which no caller read.
//   · Jina answered 401 "bad network reputation", and search returned [].
//   · An `engines=` filter was accepted, ignored, and looked like it worked.
//   · Every bodyless POST to the daemon was rejected by Fastify before the route
//     ran, so the Retry and Advance buttons on a blocked task did nothing.
//
// The shape is always the same: a subsystem decided it could not do something,
// and the only record was a console warning nobody was looking at, or nothing
// at all. This is the place that record goes instead.
//
// ── What it deliberately is not ──────────────────────────────────────────────
//
// Not a toast for every 502. Something that interrupts on every transient
// failure is something a person learns to dismiss without reading, and then the
// one that mattered is dismissed with the rest. This keeps a stream and a count;
// the page decides what is worth showing, and nothing here steals focus.
//
// ── Repeats collapse ─────────────────────────────────────────────────────────
//
// A retry loop that reported forty times would push everything else off the
// list, which is a different way of hiding the same thing. Identical signals
// fold into one row with a count and the time it last happened.

const KEY = 'flowagent.signals'
const MAX = 200

/** How serious, and — more usefully — what kind of thing happened.
 *
 *  `refused` exists separately from `error` because the two ask for different
 *  responses and the difference was invisible for months: a 500 is worth
 *  retrying, a 401 or a CAPTCHA is worth stopping. Folding them together is how
 *  a client earns a reputation. */
export const LEVELS = ['error', 'refused', 'degraded', 'info']

const RANK = { error: 0, refused: 1, degraded: 2, info: 3 }

let signals = []
const listeners = new Set()

function persist() {
  try {
    // Only the most recent, and only what a reload needs to stay honest.
    localStorage.setItem(KEY, JSON.stringify(signals.slice(0, 60)))
  } catch {
    // A full or unavailable store must not break the thing reporting a failure.
    // Losing the history on reload is worse than losing it entirely is not.
  }
}

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

signals = load()

function emit() {
  for (const fn of listeners) {
    try { fn(signals) } catch { /* a bad listener must not stop the others */ }
  }
}

/** What makes two signals the same event happening again. Deliberately not the
 *  detail: "engine refused" and "engine refused (attempt 7)" are one thing. */
const keyOf = (s) => `${s.level}|${s.source}|${s.title}`

/**
 * Record something that did not work.
 *
 * @param {object} s
 * @param {'error'|'refused'|'degraded'|'info'} s.level
 * @param {string} s.source  Which part of FlowAgent — 'search:searxng', 'daemon', 'live-sky'.
 * @param {string} s.title   One line, written for a person, not a status code.
 * @param {string} [s.detail] The evidence: the status, the URL, what came back.
 * @param {object} [s.meta]  Anything a panel might want to show or act on.
 */
export function signal(s) {
  if (!s?.title || !s?.source) return null
  const level = LEVELS.includes(s.level) ? s.level : 'info'
  const now = Date.now()
  const next = {
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    at: now,
    lastAt: now,
    count: 1,
    level,
    source: String(s.source),
    title: String(s.title),
    detail: s.detail ? String(s.detail).slice(0, 600) : null,
    meta: s.meta ?? null,
    seen: false,
  }

  // Fold into the most recent identical one rather than pushing a duplicate.
  const k = keyOf(next)
  const existing = signals.find((x) => keyOf(x) === k)
  if (existing) {
    existing.count += 1
    existing.lastAt = now
    existing.detail = next.detail ?? existing.detail
    existing.seen = false
    // Moved to the front: the newest thing should be at the top even when it is
    // something that has happened before.
    signals = [existing, ...signals.filter((x) => x !== existing)]
  } else {
    signals = [next, ...signals].slice(0, MAX)
  }

  persist()
  emit()
  return existing ?? next
}

/** Everything recorded, newest first. */
export function listSignals() {
  return signals
}

/** How many unread, and how many of each kind — what a badge needs without
 *  making the badge walk the list itself. */
export function signalCounts() {
  const unseen = signals.filter((s) => !s.seen)
  const worst = unseen.reduce(
    (acc, s) => (RANK[s.level] < RANK[acc] ? s.level : acc),
    'info',
  )
  return {
    unseen: unseen.length,
    total: signals.length,
    worst: unseen.length > 0 ? worst : null,
    byLevel: LEVELS.reduce((m, l) => ({ ...m, [l]: unseen.filter((s) => s.level === l).length }), {}),
  }
}

/** Mark everything read. Called when the panel is opened, not when a signal
 *  scrolls past — "seen" should mean somebody looked. */
export function markSeen() {
  let changed = false
  for (const s of signals) if (!s.seen) { s.seen = true; changed = true }
  if (changed) { persist(); emit() }
}

export function clearSignals() {
  signals = []
  persist()
  emit()
}

/** Subscribe. Returns the unsubscribe. */
export function onSignals(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// ── Helpers that make reporting cheaper than not reporting ───────────────────
//
// The reason failures go unrecorded is almost never that somebody decided not
// to record them. It is that recording took six lines at a point in the code
// where returning [] took one. These make the honest path the short one.

/** An HTTP response that is not OK, classified the way the rest of FlowAgent
 *  classifies it: 401/403/407/429/451 mean stop asking, everything else means
 *  something went wrong. */
export function signalResponse(source, res, what) {
  if (!res || res.ok) return null
  const refused = [401, 403, 407, 429, 451].includes(res.status)
  return signal({
    level: refused ? 'refused' : 'error',
    source,
    title: refused
      ? `${what} refused the request`
      : `${what} answered ${res.status}`,
    detail: `HTTP ${res.status}${res.url ? ` · ${String(res.url).slice(0, 200)}` : ''}`,
    meta: { status: res.status },
  })
}

/** A call that answered successfully and gave nothing back, where nothing back
 *  is not a normal answer. This is the category every one of the six failures
 *  above belonged to, and the one with no natural place to be noticed. */
export function signalEmpty(source, what, detail, meta) {
  return signal({ level: 'degraded', source, title: `${what} answered with nothing`, detail, meta })
}

/** For tests, which need a clean slate without touching the store. */
export function __resetForTest() {
  signals = []
  listeners.clear()
}

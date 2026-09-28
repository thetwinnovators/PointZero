// Which search engines are answering, and which are not, and why.
//
// ── The question this exists to answer ───────────────────────────────────────
//
// When search goes quiet there is no way to tell, from inside FlowAgent, which
// of three very different things happened: the engines are fine and the subject
// is obscure; the engines are refusing us; or our own instance has benched them.
// They look identical — an empty list — and they call for opposite responses.
//
// ── Suspended is not the same as blocked, and this is the difference ─────────
//
// SearXNG has its own circuit breaker. When an engine errors, SearXNG stops
// asking it for a while and reports "Suspended: too many requests". That is our
// instance's decision, not Brave's verdict on us, and it lifts by itself —
// usually in three minutes. Restarting the container clears it instantly.
//
// A CAPTCHA is the other kind. That one is the engine's answer to this IP, and
// restarting only makes us ask again sooner and earn the suspension back. The
// distinction decides whether there is anything useful to do, so it is the thing
// this file is built to report.
//
// ── It costs nothing ────────────────────────────────────────────────────────
//
// Read from `/stats/errors`, which SearXNG keeps from traffic that already
// happened. A health check that issued a search to find out whether search
// works would be adding to exactly the load that causes the problem.

import { SEARCH_CONFIG } from './searchConfig.js'

/** What an engine's most telling error means, in the order we prefer to report
 *  it. A CAPTCHA matters more than a timeout, and both are worth more than a
 *  parse failure, so an engine reporting several is described by the worst. */
const SIGNS = [
  {
    state: 'captcha',
    label: 'CAPTCHA',
    match: (e) => /captcha/i.test(e.exception_classname ?? ''),
    // Named as the engine's answer to this network, because that is what
    // decides whether anything can be done about it.
    detail: 'This engine is challenging our IP. Waiting is the only thing that clears it.',
  },
  {
    state: 'rate_limited',
    label: 'Rate limited',
    match: (e) => /toomanyrequests/i.test(e.exception_classname ?? ''),
    detail: 'Asked too often. The instance has stopped asking for now.',
  },
  {
    state: 'access_denied',
    label: 'Access denied',
    match: (e) => /accessdenied|forbidden/i.test(e.exception_classname ?? ''),
    detail: 'This engine refuses this kind of client. Turning it off in SearXNG stops it '
      + 'making the lane look dead.',
  },
  {
    state: 'timeout',
    label: 'Timing out',
    match: (e) => /timeout/i.test(e.exception_classname ?? ''),
    detail: 'The engine is slow or unreachable, not refusing.',
  },
  {
    state: 'error',
    label: 'Erroring',
    match: () => true,
    detail: 'The engine returned something the instance could not read.',
  },
]

/** Seconds SearXNG has benched this engine for, from its own log line, or null.
 *  Null is the honest answer when the message does not carry one — a guessed
 *  countdown that runs out while the engine is still suspended is worse than
 *  no countdown. */
export function suspendedSeconds(entry) {
  for (const p of (entry?.log_parameters ?? [])) {
    const m = /suspended_time=(\d+)/.exec(String(p ?? ''))
    if (m) {
      const n = Number(m[1])
      // `suspended_time=0` means "use the instance default", not "not
      // suspended". Reporting zero would say it is already clear.
      return n > 0 ? n : null
    }
  }
  return null
}

/**
 * One engine's state, from its error list.
 *
 * `percentage` is the share of recent requests that hit this error, and it is
 * what separates a live problem from a line left in the log. An engine whose
 * only entries sit at 0% is working: something went wrong once and has not
 * since, and colouring it red would make the panel cry wolf.
 */
export function classifyEngine(entries) {
  const list = Array.isArray(entries) ? entries : []
  const live = list.filter((e) => Number(e?.percentage) > 0)
  if (live.length === 0) {
    return { state: 'ok', label: 'Answering', detail: null, suspendedSeconds: null, share: 0 }
  }

  // The worst sign present, not the first or the commonest. An engine serving a
  // CAPTCHA on half its requests and timing out on the rest has a CAPTCHA
  // problem; saying "timing out" would send somebody to check their network.
  const sign = SIGNS.find((s) => live.some((e) => s.match(e))) ?? SIGNS[SIGNS.length - 1]
  const entry = live.find((e) => sign.match(e))

  return {
    state: sign.state,
    label: sign.label,
    detail: sign.detail,
    suspendedSeconds: suspendedSeconds(entry),
    share: Math.max(...live.map((e) => Number(e.percentage) || 0)),
  }
}

/** The whole picture, sorted worst first so the panel does not bury the
 *  answer under a list of engines that are fine. */
export function classifyAll(statsErrors) {
  const byEngine = statsErrors && typeof statsErrors === 'object' ? statsErrors : {}
  const rank = { captcha: 0, access_denied: 1, rate_limited: 2, error: 3, timeout: 4, ok: 5 }
  return Object.entries(byEngine)
    .map(([engine, entries]) => ({ engine, ...classifyEngine(entries) }))
    .sort((a, b) => rank[a.state] - rank[b.state] || a.engine.localeCompare(b.engine))
}

/** A one-line verdict for the card, and whether anything is worth doing.
 *
 *  `restartWouldHelp` is the point of the whole file. A restart clears the
 *  instance's own suspensions; it does nothing about a CAPTCHA except earn the
 *  suspension back sooner. So it is true only when something is suspended and
 *  nothing is being challenged. */
export function summarise(rows) {
  const list = Array.isArray(rows) ? rows : []
  const down = list.filter((r) => r.state !== 'ok')
  const suspended = down.filter((r) => r.state === 'rate_limited')
  const challenged = down.filter((r) => r.state === 'captcha' || r.state === 'access_denied')

  return {
    total: list.length,
    answering: list.length - down.length,
    down: down.length,
    suspendedCount: suspended.length,
    challengedCount: challenged.length,
    restartWouldHelp: suspended.length > 0 && challenged.length === 0,
    // The longest bench anybody is serving, so the panel can say "clears in"
    // rather than "try again later".
    clearsInSeconds: suspended
      .map((r) => r.suspendedSeconds)
      .filter((n) => typeof n === 'number')
      .reduce((a, b) => Math.max(a, b), 0) || null,
  }
}

/**
 * Ask the instance what it knows. Never throws — a health panel that breaks the
 * page it is reporting on has failed at its one job.
 */
export async function fetchEngineHealth(signal) {
  if (!SEARCH_CONFIG.searxngEnabled) {
    return { ok: false, reason: 'SearXNG is switched off in the search settings.', rows: [] }
  }
  try {
    const res = await fetch(`${SEARCH_CONFIG.searxngBaseUrl}/stats/errors?format=json`, {
      signal, headers: { Accept: 'application/json' },
    })
    if (!res.ok) {
      return { ok: false, reason: `The instance answered ${res.status}.`, rows: [] }
    }
    const json = await res.json()
    const rows = classifyAll(json)
    return { ok: true, reason: null, rows, summary: summarise(rows) }
  } catch (e) {
    if (signal?.aborted) return { ok: false, reason: null, rows: [] }
    // The ordinary case on a machine where the container is not running, and
    // worth saying in those words rather than as a network error.
    return {
      ok: false,
      reason: 'The SearXNG instance could not be reached — it is probably not running.',
      rows: [],
    }
  }
}

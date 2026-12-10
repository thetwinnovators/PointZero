// src/pointzero/core/freshness.js
//
// How old a source is, and whether a piece of evidence counts toward BUILD
// (PRD research update §3.4). Pure functions; no imports.
//
// Freshness is derived, never stored: it depends on today's date, so a
// stored "fresh" would quietly become wrong. Every reader computes it from
// `publishedDate` and `now`.
//
//   fresh    published on or after now − freshMonths   (default 24)
//   aging    published on or after now − agingMonths   (default 60)
//   stale    older than that
//   undated  no usable date (missing, unparseable, or more than two days in
//            the future, which is a parsing error rather than a scoop)
//
// What counts toward the BUILD threshold (RS-12, RS-14, and open questions 2
// and 5 as decided):
//   - `user_discovery` evidence: the user's own interviews, surveys, signups.
//     Counts, as it always has; it is the user's record, not a retrieved page.
//   - `web` evidence: only once the user has confirmed it (`confirmedAt`), and
//     only when it is fresh or aging, or carries an `evergreen` or `override`
//     record with a written reason.
//   - `llm` evidence, unconfirmed drafts, and anything else: never.
//   - Anything rejected (`rejectedAt`): never, and it is left out of every
//     count. Rejected items are kept on the sprint as a record, not deleted.

export const DEFAULT_FRESHNESS = Object.freeze({ freshMonths: 24, agingMonths: 60 })

const DAY = 24 * 3600 * 1000

/** A Date for an ISO-ish string, or null. "2023-08-09T11:32:16" has no zone and is read as UTC. */
export function parseDate(value) {
  if (value == null || value === '') return null
  const s = String(value).trim()
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s) ? `${s}Z` : s
  const t = Date.parse(iso)
  return Number.isFinite(t) ? new Date(t) : null
}

/** `date` moved back by `months` calendar months (day clamped to the month's end). */
export function monthsBefore(date, months) {
  const d = new Date(date.getTime())
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - months)
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, last))
  return d
}

function thresholdsOf(t) {
  const fresh = Number(t?.freshMonths), aging = Number(t?.agingMonths)
  return {
    freshMonths: Number.isFinite(fresh) && fresh > 0 ? fresh : DEFAULT_FRESHNESS.freshMonths,
    agingMonths: Number.isFinite(aging) && aging > 0 ? aging : DEFAULT_FRESHNESS.agingMonths,
  }
}

/** 'fresh' | 'aging' | 'stale' | 'undated' */
export function classifyFreshness(publishedDate, now = new Date(), thresholds = DEFAULT_FRESHNESS) {
  const d = parseDate(publishedDate)
  if (!d) return 'undated'
  if (d.getTime() > now.getTime() + 2 * DAY) return 'undated'
  const t = thresholdsOf(thresholds)
  // Boundaries are whole calendar days: anything published on the cutoff day
  // is inside the window, whatever the time of day now.
  const cutoff = (months) => {
    const c = monthsBefore(now, months)
    return new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate()))
  }
  if (d >= cutoff(t.freshMonths)) return 'fresh'
  if (d >= cutoff(t.agingMonths)) return 'aging'
  return 'stale'
}

const hasReason = (r) => Boolean(r && typeof r === 'object' && String(r.reason ?? '').trim())

/** Whether one evidence item counts toward the BUILD evidence threshold. */
export function evidenceQualifies(e, now = new Date(), thresholds = DEFAULT_FRESHNESS) {
  // Unticked by a person (excludedAt, user 2026-12-10): kept as a record, never counted.
  if (!e || typeof e !== 'object' || e.rejectedAt || e.excludedAt) return false
  if (e.source === 'user_discovery') return true
  if (e.source !== 'web' || !e.confirmedAt) return false
  if (hasReason(e.evergreen) || hasReason(e.override)) return true
  const f = classifyFreshness(e.publishedDate, now, thresholds)
  return f === 'fresh' || f === 'aging'
}

/**
 * Why a confirmed web item does not count, or null when it does or is not a
 * confirmed web item: 'stale' | 'undated'.
 */
export function blockedReason(e, now = new Date(), thresholds = DEFAULT_FRESHNESS) {
  if (!e || e.rejectedAt || e.source !== 'web' || !e.confirmedAt) return null
  if (evidenceQualifies(e, now, thresholds)) return null
  const f = classifyFreshness(e.publishedDate, now, thresholds)
  return f === 'stale' || f === 'undated' ? f : null
}

/**
 * The freshness picture for one pillar's evidence (RS-13): counts per class
 * over web items, the oldest dated web source, and how many items qualify.
 */
export function summariseEvidence(evidence, now = new Date(), thresholds = DEFAULT_FRESHNESS) {
  const out = { fresh: 0, aging: 0, stale: 0, undated: 0, oldest: null, qualifying: 0, drafts: 0 }
  for (const e of Array.isArray(evidence) ? evidence : []) {
    if (!e || e.rejectedAt) continue
    if (evidenceQualifies(e, now, thresholds)) out.qualifying++
    if (e?.source === 'llm' || (e?.source === 'web' && !e?.confirmedAt)) out.drafts++
    if (e?.url == null && e?.source !== 'web' && e?.source !== 'llm') continue
    const f = classifyFreshness(e?.publishedDate, now, thresholds)
    out[f]++
    const d = parseDate(e?.publishedDate)
    if (d && f !== 'undated' && (!out.oldest || d < parseDate(out.oldest))) out.oldest = d.toISOString()
  }
  return out
}

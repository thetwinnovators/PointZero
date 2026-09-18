// daemon/src/integrations/poschi/ingest/errorSchema.ts
//
// The inbound gate for error digests.
//
// ── This payload is more dangerous than the metrics one ──────────────────────
//
// A weekly metrics report is aggregates by construction: rates, counts and
// period summaries. An error report is the opposite by construction. It is
// produced at the moment something broke, by code whose job is to capture
// everything that might explain it, and the things that explain a bug are
// exactly the things that identify a person:
//
//   The route carries the record. `/admin/users/6a07e444-5433-…` is one
//   customer's page, and a list of those is a record list wearing a column
//   heading. Same rule as the surfaces in the metrics schema, same check.
//
//   The user agent is a fingerprint. "Mozilla/5.0 (Linux; Android 16;
//   SM-S918U Build/BP4A.251205.006)" plus a viewport of 384x742 identifies a
//   handset, and across a week it identifies a person. There is no field for
//   it here at all — a coarse platform bucket is accepted instead, and a
//   string that looks like a UA is refused rather than truncated, because a
//   truncated UA is still a fingerprint and looks harmless.
//
//   The message and the stack are free text written by whatever threw. A
//   query that failed with the parameter in it, an assertion that printed a
//   record, an email in a validation error — all of them arrive here as
//   `message`. Every one is scanned.
//
// ── A count of null is not a count of zero ───────────────────────────────────
//
// The same rule the funnel is built on. A sender that does not count sessions
// sends null, and the report says "not counted" rather than drawing a group
// that affected nobody. Those two render identically the moment either becomes
// a 0, and they mean opposite things.

import {
  looksLikeIdentifierSegment,
  REQUIRED_PRIVACY_LEVEL,
  type IngestRejection,
} from './schema.js'
import { scanValue } from '../pii.js'

export const SUPPORTED_ERROR_SCHEMA_VERSIONS: readonly string[] = ['1.0'] as const
export const ERROR_REPORT_TYPE = 'poschi_error_digest' as const

export const MAX_ERROR_BYTES = 512 * 1024
export const MAX_ERROR_EVENTS = 200
export const MAX_FRAMES_PER_EVENT = 40

/** Where the failure happened, as far as the sender can tell. */
export type ErrorSurface = 'client' | 'server' | 'scheduled' | 'unknown'
export const ERROR_SURFACES: readonly ErrorSurface[] = ['client', 'server', 'scheduled', 'unknown']

/** Coarse enough to be a segment rather than a fingerprint. */
export type ErrorPlatform = 'web_desktop' | 'web_mobile' | 'server' | 'unknown'
export const ERROR_PLATFORMS: readonly ErrorPlatform[] = ['web_desktop', 'web_mobile', 'server', 'unknown']

export interface PoschiStackFrameInput {
  /** As the sender names it. A hashed bundle name is kept exactly as it came:
   *  rewriting it would make an unreadable frame look readable. */
  file: string
  line: number | null
  column: number | null
  /** The function or component, when one survived minification. Null is the
   *  normal case for a production bundle without sourcemaps, and it is the
   *  reason a group can be counted but not acted on. */
  symbol: string | null
}

export interface PoschiErrorEventInput {
  /** The sender's own grouping key. Null is fine — one is derived downstream
   *  from what the event does carry, and which it was is recorded. */
  fingerprint: string | null
  /** `TypeError`, `SupabaseHttp400`, `CronHttpFailure` — whatever the sender
   *  calls this class of failure. */
  name: string
  message: string
  /** A route PATTERN. A concrete identifier in it is refused. */
  route: string
  /** The role that hit it. A role, never a user. */
  role: string
  surface: ErrorSurface
  platform: ErrorPlatform
  /** Occurrences in the window. Null when the sender does not count, which is
   *  a different fact from none. */
  count: number | null
  /** Distinct sessions affected. Null when not counted. */
  affectedSessions: number | null
  firstSeen: string | null
  lastSeen: string | null
  stack: PoschiStackFrameInput[]
  /** True only when the sender states these frames came through a sourcemap.
   *  Everything downstream that says "this is actionable" depends on it. */
  symbolicated: boolean
  note: string
}

/**
 * How much traffic a route saw, so a failure count can become a failure RATE.
 *
 * ── Without this, the counts cannot be ranked ────────────────────────────────
 *
 * "Ten errors on /search" and "a thousand on /admin/users" put the admin one at
 * the top of every list ordered by count. Ten out of forty requests is a
 * quarter of everyone who tried; a thousand out of four million is noise. The
 * ranking is wrong in exactly the cases that matter most, and nothing in the
 * events themselves can tell you.
 *
 * This is an aggregate — a route pattern and a request count — so it belongs in
 * the digest rather than behind a credential FlowAgent holds. Whoever produces
 * the digest already has it: it is one query against the edge analytics that
 * sit in front of this product.
 *
 * Optional, and its absence is stated on the page rather than filled in. A rate
 * computed against a denominator nobody supplied is a rate somebody invented.
 */
export interface PoschiRouteTrafficInput {
  /** The same route pattern the events use, so the two can be joined. */
  route: string
  /** Requests to it in the window. Null is not zero. */
  requests: number | null
}

/**
 * One screen of the product, so the report can show where errors sit.
 *
 * ── What this adds that the events cannot ────────────────────────────────────
 *
 * The events say which screens broke. They cannot say which screens did not,
 * because a screen with no errors and a screen nobody has ever instrumented
 * produce exactly the same thing here: nothing. A map drawn from the events
 * alone is a map with only the broken parts on it, which reads as though the
 * rest of the product does not exist.
 *
 * With the routes supplied, the quiet screens can be drawn as quiet — and the
 * report can be explicit that quiet is not the same as working.
 *
 * Route patterns, like everything else here. `/client/stylist/:stylistId` is a
 * surface; the concrete form is one provider's page.
 */
export interface PoschiSiteRouteInput {
  route: string
  /** What a person calls this screen. Falls back to the route. */
  name: string
  /** The area it belongs to, when the sender groups them. Null groups by the
   *  first path segment instead. */
  section: string | null
}

export interface PoschiErrorReportInput {
  schemaVersion: string
  reportType: string
  reportId: string
  generatedAt: string
  period: { from: string; to: string; timezone: string }
  privacyLevel: string
  sourceSystem: string
  events: PoschiErrorEventInput[]
  /** Empty when the sender supplied none, which the report says outright. */
  traffic: PoschiRouteTrafficInput[]
  /** The product's own screens. Empty when none were sent — the map is then
   *  drawn from the routes that failed, and says that is all it can show. */
  sitemap: PoschiSiteRouteInput[]
  /**
   * Where each event's `role` came from.
   *
   * The triage ranks by REACH, and reach is the role. A source that carries no
   * role — the agent error feed does not — leaves that ordering unavailable,
   * and the best available substitute is what the route makes unambiguous.
   * That is weaker, and the report has to say so rather than presenting an
   * inference as a fact somebody supplied.
   */
  roleBasis: 'supplied' | 'inferred_from_route'
}

export type ErrorSchemaCheck =
  | { ok: true; report: PoschiErrorReportInput; rejections: [] }
  | { ok: false; report: null; rejections: IngestRejection[] }

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function optionalCount(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null
}

/**
 * Whether a string is a browser user-agent.
 *
 * Refused outright rather than trimmed. A UA plus a viewport identifies a
 * handset, and over a week of digests it identifies the person holding it —
 * and a truncated one is no less identifying while looking as though the
 * problem was dealt with.
 */
export function looksLikeUserAgent(s: string): boolean {
  const v = String(s ?? '')
  return /Mozilla\/\d/.test(v)
    || /AppleWebKit\/\d/.test(v)
    || /\b(Android|iPhone|Windows NT|Macintosh|CrOS)\b/.test(v)
}

/**
 * The route, as a surface rather than as a record.
 *
 * The same check the metrics schema applies to `pages[].path`, for the same
 * reason and with the same wording: one door for this rule, so a change to
 * what counts as an identifier cannot apply to one kind of upload and not the
 * other.
 */
function checkRoute(raw: unknown, at: string, out: IngestRejection[]): string | null {
  const route = String(raw ?? '').trim()
  if (!route) {
    out.push({ code: 'missing_field', path: at, detail: 'every error needs the route it happened on' })
    return null
  }
  // A cron identifier is not a URL and has no segments to check.
  if (/^cron:/i.test(route)) return route

  const offending = route.split(/[/?]/).find(looksLikeIdentifierSegment)
  if (offending) {
    out.push({
      code: 'personal_field', path: at,
      detail: `"${route}" names one record, not a surface — send the route pattern (".../:id") so the `
        + 'group is about a page rather than about whoever was on it when it broke',
    })
    return null
  }
  return route
}

function checkFrames(raw: unknown, at: string, out: IngestRejection[]): PoschiStackFrameInput[] {
  if (!Array.isArray(raw)) return []
  if (raw.length > MAX_FRAMES_PER_EVENT) {
    out.push({
      code: 'too_many_records', path: `${at}.stack`,
      detail: `${raw.length} frames, over the ${MAX_FRAMES_PER_EVENT} limit`,
    })
    return []
  }
  const frames: PoschiStackFrameInput[] = []
  for (const [i, f] of raw.entries()) {
    if (!isPlainObject(f)) continue
    const file = String(f.file ?? '').trim()
    if (!file) continue
    // A frame's file is a URL on a deployed bundle, and a URL can carry a
    // query. Scanned like any other free text rather than trusted for being
    // machine-written: the machine wrote it from whatever was in scope.
    for (const hit of scanValue(file)) {
      out.push({
        code: 'personal_field', path: `${at}.stack[${i}].file`,
        detail: `contains what looks like ${hit.label}`,
      })
    }
    frames.push({
      file,
      line: optionalCount(f.line),
      column: optionalCount(f.column),
      symbol: f.symbol === null || f.symbol === undefined ? null : String(f.symbol).trim() || null,
    })
  }
  return frames
}

function checkEvent(raw: unknown, i: number, out: IngestRejection[]): PoschiErrorEventInput | null {
  const at = `events[${i}]`
  if (!isPlainObject(raw)) {
    out.push({ code: 'bad_metric', path: at, detail: 'each event must be an object' })
    return null
  }

  const name = String(raw.name ?? '').trim()
  const message = String(raw.message ?? '').trim()
  if (!name) out.push({ code: 'missing_field', path: `${at}.name`, detail: 'an error needs a name' })
  if (!message) out.push({ code: 'missing_field', path: `${at}.message`, detail: 'an error needs a message' })

  // The message is written by whatever threw, out of whatever was in scope.
  // A failed query with its parameters, an assertion that printed a record, a
  // validation error quoting the address it rejected — all arrive here.
  for (const [field, text] of [['message', message], ['note', String(raw.note ?? '')]] as const) {
    for (const hit of scanValue(text)) {
      out.push({
        code: 'personal_field', path: `${at}.${field}`,
        detail: `contains what looks like ${hit.label}. An error digest is aggregate-only, and the `
          + 'message is the field most likely to have captured whatever was in scope when it threw',
      })
    }
  }

  // There is no user-agent field. A sender that puts one somewhere else is
  // told, rather than having it quietly dropped into a report.
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && looksLikeUserAgent(value)) {
      out.push({
        code: 'personal_field', path: `${at}.${key}`,
        detail: 'this looks like a user-agent string. A user agent and a viewport together identify a '
          + 'handset, and across a week of digests they identify the person holding it — send '
          + '`platform` as one of web_desktop, web_mobile, server or unknown instead',
      })
    }
  }

  const route = checkRoute(raw.route, `${at}.route`, out)

  const surface = ERROR_SURFACES.includes(raw.surface as ErrorSurface)
    ? (raw.surface as ErrorSurface) : 'unknown'
  const platform = ERROR_PLATFORMS.includes(raw.platform as ErrorPlatform)
    ? (raw.platform as ErrorPlatform) : 'unknown'

  if (route === null || !name || !message) return null

  return {
    fingerprint: raw.fingerprint === null || raw.fingerprint === undefined
      ? null : String(raw.fingerprint).trim() || null,
    name,
    message,
    route,
    // A role, and only ever a role. Anything long enough to be a name or an
    // address is refused by the scan above; this caps the rest.
    role: String(raw.role ?? 'unknown').trim().slice(0, 40) || 'unknown',
    surface,
    platform,
    count: optionalCount(raw.count),
    affectedSessions: optionalCount(raw.affected_sessions),
    firstSeen: typeof raw.first_seen === 'string' ? raw.first_seen : null,
    lastSeen: typeof raw.last_seen === 'string' ? raw.last_seen : null,
    stack: checkFrames(raw.stack, at, out),
    symbolicated: raw.symbolicated === true,
    note: String(raw.note ?? ''),
  }
}

/**
 * The whole digest, or nothing.
 *
 * One refused event refuses the upload. A digest that silently dropped the
 * three events carrying personal data and imported the rest would produce a
 * report that looked complete and was not, and the reader would have no way to
 * tell which is which.
 */
export function checkErrorReportInput(raw: unknown, rawBytes?: number): ErrorSchemaCheck {
  const out: IngestRejection[] = []

  if (rawBytes !== undefined && rawBytes > MAX_ERROR_BYTES) {
    out.push({
      code: 'too_large', path: '',
      detail: `${rawBytes} bytes, over the ${MAX_ERROR_BYTES} limit — a digest this large is carrying `
        + 'individual events rather than groups of them',
    })
    return { ok: false, report: null, rejections: out }
  }

  if (!isPlainObject(raw)) {
    out.push({ code: 'not_an_object', path: '', detail: 'an error digest must be a JSON object' })
    return { ok: false, report: null, rejections: out }
  }

  const schemaVersion = String(raw.schema_version ?? '')
  if (!SUPPORTED_ERROR_SCHEMA_VERSIONS.includes(schemaVersion)) {
    out.push({
      code: 'unsupported_schema_version', path: 'schema_version',
      detail: `"${schemaVersion}" is not one of ${SUPPORTED_ERROR_SCHEMA_VERSIONS.join(', ')}`,
    })
  }

  const reportType = String(raw.report_type ?? '')
  if (reportType !== ERROR_REPORT_TYPE) {
    out.push({
      code: 'unsupported_report_type', path: 'report_type',
      detail: `"${reportType}" is not "${ERROR_REPORT_TYPE}"`,
    })
  }

  const privacyLevel = String(raw.privacy_level ?? '')
  if (privacyLevel !== REQUIRED_PRIVACY_LEVEL) {
    out.push({
      code: 'bad_privacy_level', path: 'privacy_level',
      detail: `"${privacyLevel}" is not "${REQUIRED_PRIVACY_LEVEL}". An error digest carries groups of `
        + 'failures, never the sessions they happened in',
    })
  }

  const period = isPlainObject(raw.period) ? raw.period : {}
  for (const k of ['from', 'to'] as const) {
    if (!ISO_DAY.test(String(period[k] ?? ''))) {
      out.push({ code: 'bad_period', path: `period.${k}`, detail: 'expected YYYY-MM-DD' })
    }
  }

  const rawEvents = Array.isArray(raw.events) ? raw.events : null
  if (!rawEvents) {
    out.push({ code: 'missing_field', path: 'events', detail: 'an error digest needs an events array' })
  } else if (rawEvents.length > MAX_ERROR_EVENTS) {
    out.push({
      code: 'too_many_records', path: 'events',
      detail: `${rawEvents.length} events, over the ${MAX_ERROR_EVENTS} limit — send groups, not `
        + 'occurrences',
    })
  }

  const events: PoschiErrorEventInput[] = []
  for (const [i, e] of (rawEvents ?? []).slice(0, MAX_ERROR_EVENTS).entries()) {
    const checked = checkEvent(e, i, out)
    if (checked) events.push(checked)
  }

  // Traffic goes through the same route check as the events. A denominator
  // keyed by a concrete id would reintroduce through the back door exactly what
  // the events are checked for at the front.
  // The sitemap goes through the same route check. A screen list keyed by
  // concrete ids would be a record list wearing the word "sitemap".
  const sitemap: PoschiSiteRouteInput[] = []
  for (const [i, m] of (Array.isArray(raw.sitemap) ? raw.sitemap : []).entries()) {
    if (!isPlainObject(m)) continue
    const route = checkRoute(m.route, `sitemap[${i}].route`, out)
    if (route === null) continue
    const name = String(m.name ?? '').trim()
    for (const hit of scanValue(name)) {
      out.push({
        code: 'personal_field', path: `sitemap[${i}].name`,
        detail: `contains what looks like ${hit.label}`,
      })
    }
    sitemap.push({
      route,
      name: name || route,
      section: m.section === null || m.section === undefined ? null : String(m.section).trim() || null,
    })
  }

  const traffic: PoschiRouteTrafficInput[] = []
  for (const [i, t] of (Array.isArray(raw.traffic) ? raw.traffic : []).entries()) {
    if (!isPlainObject(t)) continue
    const route = checkRoute(t.route, `traffic[${i}].route`, out)
    if (route === null) continue
    traffic.push({ route, requests: optionalCount(t.requests) })
  }

  if (out.length > 0) return { ok: false, report: null, rejections: out }

  return {
    ok: true,
    rejections: [],
    report: {
      schemaVersion,
      reportType,
      reportId: String(raw.report_id ?? ''),
      generatedAt: String(raw.generated_at ?? ''),
      period: {
        from: String((period as any).from ?? ''),
        to: String((period as any).to ?? ''),
        timezone: String((period as any).timezone ?? 'UTC'),
      },
      privacyLevel,
      sourceSystem: String(raw.source_system ?? 'poschi'),
      events,
      traffic,
      sitemap,
      roleBasis: raw.role_basis === 'inferred_from_route' ? 'inferred_from_route' : 'supplied',
    },
  }
}

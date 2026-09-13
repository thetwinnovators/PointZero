// daemon/src/integrations/poschi/reports/payload.ts
//
// What may leave FlowAgent as a published report.
//
// ── Why this exists when redaction already runs ─────────────────────────────
//
// The connector strips personal fields on the way in, so a report should never
// contain any. This checks again on the way out, and the duplication is the
// point: the two guards fail for different reasons. The inbound redactor can be
// bypassed by a report assembled from somewhere other than the connector — a
// pasted figure, a hand-written summary, a future code path nobody has written
// yet. This one sits at the boundary where data actually leaves, and does not
// care how it got there.
//
// ── It rejects rather than redacts ──────────────────────────────────────────
//
// Quietly stripping a customer's email from a report and publishing the rest
// would mean the report that was reviewed and the report that was published are
// different documents. So a payload carrying personal data is refused entirely,
// and the refusal names the field. Someone then has to decide what the report
// should say, which is the correct place for that decision.

import {
  POSCHI_SCOPE,
  type PoschiIntelligenceReport, type PoschiScope,
  type ReportClassification, type PrivacyLevel,
  type ReportObservation, type ReportRecommendation,
} from './types.js'
import { looksLikePhoneNumber } from '../pii.js'

export interface PoschiAdminReportPublication {
  reportId: string
  reportVersion: number
  title: string
  period: { start: string; end: string; timezone: string }
  classification: ReportClassification
  privacyLevel: PrivacyLevel
  executiveSummary: string
  observations: ReportObservation[]
  recommendations: ReportRecommendation[]
  limitations: string[]
  possibleConfounders: string[]
  source: { system: 'flowagent'; agentId: string; domainScope: PoschiScope }
  approval: { approvalRequestId: string; actionFingerprint: string; approvedAt: string }
  publishedAt: string
}

export type PayloadRejectionCode =
  | 'personal_field'
  | 'personal_value'
  | 'credential'
  | 'wrong_scope'
  | 'unknown_field'
  | 'missing_field'
  | 'too_large'

export interface PayloadRejection {
  code: PayloadRejectionCode
  /** Where it was found. A dotted path, so a rejection can be acted on without
   *  searching the document. */
  path: string
  detail: string
}

export type PayloadCheck =
  | { ok: true; payload: PoschiAdminReportPublication }
  | { ok: false; rejections: PayloadRejection[] }

/** Field names that carry personal data. Matched on the key, at any depth.
 *
 *  Kept as the outbound list and checked against the shared one in `pii.ts` by
 *  test, rather than imported outright: the two directions are allowed to
 *  diverge deliberately, and a test that fails when they do is what makes the
 *  divergence a decision instead of an accident. */
const FORBIDDEN_KEYS = [
  'email', 'e_mail', 'phone', 'mobile', 'telephone', 'address', 'street',
  'postcode', 'zip', 'firstname', 'first_name', 'lastname', 'last_name',
  'fullname', 'full_name', 'displayname', 'display_name', 'customername',
  'customer_name', 'providername', 'provider_name', 'contact', 'avatar',
  'dob', 'birthdate', 'birth_date', 'ssn', 'passport',
  'message', 'messages', 'intake', 'intake_form', 'agreement', 'agreements',
  'card', 'card_number', 'last4', 'iban', 'account_number', 'routing', 'cvv',
  'payment', 'payments', 'payout', 'payouts',
  'booking', 'bookings', 'raw', 'rows', 'records',
  'token', 'secret', 'password', 'api_key', 'apikey', 'credential', 'credentials',
  'authorization', 'auth',
]

/**
 * Values that are personal whatever the field is called.
 *
 * Field-name matching misses a customer's email pasted into an executive
 * summary, which is exactly how one would actually get here — a human or a
 * model writing prose, not a mis-keyed export.
 */
/**
 * A written phone number.
 *
 * Not a regular expression, because the two failure directions pull apart.
 * Loose enough to catch "+44 7700 900123" and it also catches "2026-09-04";
 * tight enough to spare ISO dates and it misses the numbers people actually
 * paste. So this finds digit runs, strips the punctuation and judges what is
 * left: a phone number is 7 to 15 digits carrying a separator or a country
 * code, and a date is neither.
 */
// Imported rather than kept as a second copy. The duplicate carried a bug the
// outbound tests never reached — see the ISO_DATE note in pii.ts — and a value
// detector that exists twice is a detector that is wrong in one place.
// Re-exported as well as imported, because this module is where callers already
// get it from and a bare `export … from` would not bind it here.
export { looksLikePhoneNumber }

type ValueRule =
  | { code: PayloadRejectionCode; label: string; re: RegExp }
  | { code: PayloadRejectionCode; label: string; test: (text: string) => boolean }

const PERSONAL_VALUE_PATTERNS: ValueRule[] = [
  { code: 'personal_value', label: 'an email address', re: /\b[\w.+-]+@[\w-]+\.[\w.-]{2,}\b/ },
  { code: 'personal_value', label: 'a phone number', test: looksLikePhoneNumber },
  { code: 'personal_value', label: 'a payment card number', re: /\b(?:\d[ -]?){13,19}\b/ },
  { code: 'personal_value', label: 'an IBAN', re: /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/ },
  { code: 'credential', label: 'a bearer token', re: /\bBearer\s+[\w.\-]{16,}/i },
  { code: 'credential', label: 'an API key', re: /\b(?:sk|pk|api)[-_](?:live|test)?[-_]?[A-Za-z0-9]{16,}\b/ },
  { code: 'credential', label: 'a JSON web token', re: /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}\b/ },
]

/** Free-text fields, where a value scan is worth running. Scanning numbers and
 *  enums would only produce false positives. */
const TEXT_PATHS = ['title', 'executiveSummary', 'limitations', 'possibleConfounders']

const MAX_PAYLOAD_BYTES = 512 * 1024

function walkKeys(value: unknown, path: string, out: PayloadRejection[], depth = 0): void {
  if (depth > 16 || !value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    value.forEach((v, i) => walkKeys(v, `${path}[${i}]`, out, depth + 1))
    return
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const here = path ? `${path}.${k}` : k
    const key = k.toLowerCase()
    const segments = key.split(/[_\-.]/).filter(Boolean)
    if (FORBIDDEN_KEYS.some((f) => key === f || segments.includes(f))) {
      out.push({
        code: FORBIDDEN_KEYS.indexOf(key) >= 0 && /token|secret|password|key|credential|auth/.test(key)
          ? 'credential' : 'personal_field',
        path: here,
        detail: `"${k}" is not publishable — a report carries aggregates, never the records behind them.`,
      })
      continue
    }
    walkKeys(v, here, out, depth + 1)
  }
}

function scanText(text: string, path: string, out: PayloadRejection[]): void {
  for (const rule of PERSONAL_VALUE_PATTERNS) {
    const { code, label } = rule
    if ('re' in rule ? rule.re.test(text) : rule.test(text)) {
      out.push({
        code,
        path,
        detail: `contains what looks like ${label}. A published report holds aggregates only.`,
      })
    }
  }
}

/**
 * Check a publication payload before it leaves.
 *
 * Every rejection is collected rather than stopping at the first, because the
 * person fixing a report wants the whole list, not one field at a time.
 */
export function checkPublicationPayload(raw: unknown): PayloadCheck {
  const rejections: PayloadRejection[] = []
  const p = raw as Partial<PoschiAdminReportPublication>

  if (!p || typeof p !== 'object') {
    return { ok: false, rejections: [{ code: 'missing_field', path: '', detail: 'payload is not an object' }] }
  }

  for (const field of [
    'reportId', 'reportVersion', 'title', 'period', 'classification', 'privacyLevel',
    'executiveSummary', 'observations', 'recommendations', 'source', 'approval', 'publishedAt',
  ] as const) {
    if (p[field] === undefined || p[field] === null) {
      rejections.push({ code: 'missing_field', path: field, detail: `${field} is required` })
    }
  }

  // Scope is checked rather than assumed. A publication carrying anything but
  // the Poschi scope is a cross-domain write wearing a report's clothes.
  if (p.source && p.source.domainScope !== POSCHI_SCOPE) {
    rejections.push({
      code: 'wrong_scope',
      path: 'source.domainScope',
      detail: `must be "${POSCHI_SCOPE}" — got "${p.source.domainScope}"`,
    })
  }
  if (p.classification && p.classification !== 'internal_business_intelligence') {
    rejections.push({
      code: 'unknown_field',
      path: 'classification',
      detail: `must be "internal_business_intelligence" — got "${p.classification}"`,
    })
  }

  walkKeys(p, '', rejections)

  for (const path of TEXT_PATHS) {
    const v = (p as any)[path]
    if (typeof v === 'string') scanText(v, path, rejections)
    else if (Array.isArray(v)) v.forEach((s, i) => typeof s === 'string' && scanText(s, `${path}[${i}]`, rejections))
  }
  for (const [i, o] of (p.observations ?? []).entries()) {
    scanText(String(o?.title ?? ''), `observations[${i}].title`, rejections)
    scanText(String(o?.summary ?? ''), `observations[${i}].summary`, rejections)
  }
  for (const [i, r] of (p.recommendations ?? []).entries()) {
    scanText(String(r?.action ?? ''), `recommendations[${i}].action`, rejections)
  }

  const size = JSON.stringify(p ?? {}).length
  if (size > MAX_PAYLOAD_BYTES) {
    rejections.push({
      code: 'too_large',
      path: '',
      detail: `${size} bytes, over the ${MAX_PAYLOAD_BYTES} limit — a report this size is carrying rows, not findings.`,
    })
  }

  return rejections.length
    ? { ok: false, rejections }
    : { ok: true, payload: p as PoschiAdminReportPublication }
}

/**
 * Build the publication from a report and its approval.
 *
 * Copies named fields only. A spread would carry whatever the report happened
 * to gain since this was written straight out to the client's system, which is
 * the kind of leak nobody notices until it has already happened.
 */
export function buildPublication(
  report: PoschiIntelligenceReport,
  approval: { approvalRequestId: string; actionFingerprint: string; approvedAt: string },
  now: Date = new Date(),
): PoschiAdminReportPublication {
  return {
    reportId: report.id,
    reportVersion: report.version,
    title: report.title,
    period: { start: report.period.start, end: report.period.end, timezone: report.period.timezone },
    classification: report.classification,
    privacyLevel: report.privacyLevel,
    executiveSummary: report.executiveSummary,
    observations: report.observations.map((o) => ({
      title: o.title,
      summary: o.summary,
      confidence: o.confidence,
      evidenceLevel: o.evidenceLevel,
      metric: o.metric,
      currentValue: o.currentValue,
      comparisonValue: o.comparisonValue,
      trend: o.trend,
      sampleSize: o.sampleSize,
    })),
    recommendations: report.recommendations.map((r) => ({
      action: r.action, priority: r.priority, requiresApproval: r.requiresApproval,
    })),
    limitations: [...report.limitations],
    possibleConfounders: [...report.possibleConfounders],
    source: { system: 'flowagent', agentId: report.createdByAgentId, domainScope: POSCHI_SCOPE },
    approval: { ...approval },
    publishedAt: now.toISOString(),
  }
}

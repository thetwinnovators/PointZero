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

/** Field names that carry personal data. Matched on the key, at any depth. */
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
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/g

/**
 * A bare digit run that is shaped like a North American number.
 *
 * An unformatted run carries no punctuation to give it away, so the only thing
 * left is its shape. North American area codes never begin with 0 or 1, and
 * that single rule does most of the work: a ten-digit Unix timestamp in seconds
 * begins with 1 for the next two centuries, so it falls out on its own rather
 * than needing to be special-cased.
 *
 * The exchange rule — that the second group also cannot begin with 0 or 1 — is
 * deliberately NOT applied. It would reject 555-123-4567, which is the number
 * everybody writes when they mean "a phone number", and a guard that misses the
 * commonest example is worse than one that occasionally over-reaches.
 */
function isNanpShaped(digits: string): boolean {
  if (digits.length === 11 && digits.startsWith('1')) return /^[2-9]/.test(digits.slice(1))
  if (digits.length === 10) return /^[2-9]/.test(digits)
  return false
}

export function looksLikePhoneNumber(text: string): boolean {
  const withoutDates = String(text ?? '').replace(ISO_DATE, ' ')
  const candidates = withoutDates.match(/\+?\d[\d\s().-]{5,24}\d/g) ?? []
  for (const raw of candidates) {
    const trimmed = raw.trim()
    const digits = trimmed.replace(/\D/g, '')
    if (digits.length < 7 || digits.length > 15) continue
    // Punctuation or a country code is what makes a digit run something
    // somebody wrote down to be called rather than a figure.
    if (/^\+/.test(trimmed) || /[\s().-]/.test(trimmed)) return true
    // Otherwise it has to earn it on shape alone.
    if (isNanpShaped(digits)) return true
  }
  return false
}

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

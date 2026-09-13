// daemon/src/integrations/poschi/pii.ts
//
// What counts as personal, in one place.
//
// ── Why this is shared rather than written twice ─────────────────────────────
//
// Poschi data crosses two boundaries in opposite directions. Inbound, a report
// arrives by email and must be refused if it carries raw records. Outbound, a
// finished report is published and must be refused for the same reason. Two
// separate implementations of "is this personal" drift within a month, and the
// drift is silent: the inbound gate starts accepting a field the outbound gate
// still rejects, so data enters the store that can never legally leave it, and
// nothing errors until somebody tries to publish.
//
// So both directions import these. A pattern added here tightens both at once,
// which is the only way the two can be guaranteed to agree.
//
// ── Names and values are different problems ──────────────────────────────────
//
// A key match catches `customer_email` however it is filled. A value scan
// catches an address somebody typed into a summary, where the key is innocent.
// Neither finds what the other does, so both run.

/**
 * A date or a timestamp, removed before digit-run analysis.
 *
 * 2026-09-04 is punctuated digits and so is a phone number; stripping dates
 * first is what lets the phone rule stay loose enough to be useful.
 *
 * The optional time part is not decoration. This was `/\b\d{4}-\d{2}-\d{2}\b/`,
 * and the trailing \b silently broke it for every ISO timestamp: after "13" in
 * "2026-09-13T02:00" comes "T", and digit-to-letter is not a word boundary, so
 * the match failed and the date survived into the digit-run scan — where
 * "2026-09-13" is eight digits carrying separators, which is exactly the shape
 * of a phone number. Every `generated_at` in a Poschi report was being refused
 * as personal data.
 *
 * A trailing \b requires the stem to END the word, which is the same mistake
 * that once left four of the Ask panel's advertised questions unanswerable.
 */
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?/g

/**
 * A bare digit run shaped like a North American number.
 *
 * An unformatted run carries no punctuation to give it away, so shape is all
 * that is left. North American area codes never begin with 0 or 1, and that one
 * rule does most of the work: a ten-digit Unix timestamp in seconds begins with
 * 1 for the next two centuries, so it falls out without being special-cased.
 *
 * The exchange rule — that the second group also cannot begin 0 or 1 — is
 * deliberately NOT applied. It would reject 555-123-4567, the number everybody
 * writes when they mean "a phone number", and a guard that misses the commonest
 * example is worse than one that occasionally over-reaches.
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

export type PiiKind = 'personal_value' | 'credential'

export interface PiiHit {
  kind: PiiKind
  /** What was found, in words a person can act on. */
  label: string
}

type ValueRule =
  | { kind: PiiKind; label: string; re: RegExp }
  | { kind: PiiKind; label: string; test: (text: string) => boolean }

const VALUE_RULES: ValueRule[] = [
  { kind: 'personal_value', label: 'an email address', re: /\b[\w.+-]+@[\w-]+\.[\w.-]{2,}\b/ },
  { kind: 'personal_value', label: 'a phone number', test: looksLikePhoneNumber },
  { kind: 'personal_value', label: 'a payment card number', re: /\b(?:\d[ -]?){13,19}\b/ },
  { kind: 'personal_value', label: 'an IBAN', re: /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/ },
  { kind: 'credential', label: 'a bearer token', re: /\bBearer\s+[\w.\-]{16,}/i },
  { kind: 'credential', label: 'an API key', re: /\b(?:sk|pk|api)[-_](?:live|test)?[-_]?[A-Za-z0-9]{16,}\b/ },
  { kind: 'credential', label: 'a JSON web token', re: /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}\b/ },
]

/** Everything personal-looking in a string. Returns all hits rather than the
 *  first, so a person fixing a payload gets the whole list. */
export function scanValue(text: string): PiiHit[] {
  const s = String(text ?? '')
  const hits: PiiHit[] = []
  for (const rule of VALUE_RULES) {
    if ('re' in rule ? rule.re.test(s) : rule.test(s)) hits.push({ kind: rule.kind, label: rule.label })
  }
  return hits
}

/**
 * Keys that are personal whatever they hold.
 *
 * `email: "a@b.example"` is a leak and so is `email: [...]`. No value shape
 * makes a field called `ssn` acceptable, so these refuse on the name alone.
 *
 * A name match rather than a value scan, because the two miss different things:
 * scanning values would also flag a support-ticket body quoting an address, and
 * would miss a field called `contact` holding a phone number.
 */
export const PERSONAL_KEYS: readonly string[] = [
  'email', 'e_mail', 'phone', 'mobile', 'telephone', 'address', 'street',
  'postcode', 'zip', 'firstname', 'first_name', 'lastname', 'last_name',
  'fullname', 'full_name', 'displayname', 'display_name', 'customername',
  'customer_name', 'providername', 'provider_name', 'contact', 'avatar',
  'dob', 'birthdate', 'birth_date', 'ssn', 'passport',
  'message', 'messages', 'intake', 'intake_form', 'agreement', 'agreements',
  'card', 'card_number', 'last4', 'iban', 'account_number', 'routing', 'cvv',
  'token', 'secret', 'password', 'api_key', 'apikey', 'credential', 'credentials',
  'authorization', 'auth',
] as const

/**
 * Names of populations, dangerous only when they actually hold one.
 *
 * `providers: [...]` is a list of people. `providers_created: 318` is a count
 * of them, and a report full of counts is exactly what this pipeline is FOR.
 *
 * The first version refused both, by matching the word anywhere in the key, and
 * it turned away a real report on `providers_created` within minutes. The fix
 * is not a longer list of permitted suffixes — `_created`, `_activated`,
 * `_retained`, `_returning` and the rest are unbounded, and every one missed is
 * a legitimate report refused. What separates them is the SHAPE OF THE VALUE: a
 * number cannot be a list of people, an array can. So these refuse only when
 * the value could carry records.
 *
 * A guard that rejects ordinary reporting is a guard that gets switched off.
 */
export const COLLECTION_KEYS: readonly string[] = [
  'payment', 'payments', 'payout', 'payouts',
  'booking', 'bookings', 'raw', 'rows', 'records',
  'provider', 'providers', 'customer', 'customers', 'client', 'clients',
  'user', 'users', 'member', 'members', 'staff', 'employee', 'employees',
  'appointment', 'appointments', 'invoice', 'invoices', 'transaction', 'transactions',
] as const

/** Both, for callers that only need to know a name is watched at all. */
export const FORBIDDEN_KEYS: readonly string[] = [...PERSONAL_KEYS, ...COLLECTION_KEYS] as const

/** Keys naming a credential rather than a person. The two want different words
 *  in the refusal: one is a privacy failure, the other a leak. */
const CREDENTIAL_KEY = /token|secret|password|key|credential|auth/

function matches(key: string, list: readonly string[]): boolean {
  const k = key.toLowerCase()
  const segments = k.split(/[_\-.]/).filter(Boolean)
  return list.some((f) => k === f || segments.includes(f))
}

/** Whether a value could hold records. An array can; so can an object. A
 *  number, string or boolean is a measurement. */
function couldHoldRecords(value: unknown): boolean {
  if (Array.isArray(value)) return true
  return !!value && typeof value === 'object'
}

/**
 * Whether a key may not enter or leave.
 *
 * `value` is optional and its absence is treated as the dangerous case, so a
 * caller that cannot supply it gets the strict answer rather than a quiet pass.
 */
export function isForbiddenKey(key: string, value?: unknown): boolean {
  const k = String(key ?? '').toLowerCase()
  if (matches(k, PERSONAL_KEYS)) return true
  if (!matches(k, COLLECTION_KEYS)) return false
  // A population name over a scalar is a count of that population.
  return value === undefined ? true : couldHoldRecords(value)
}

export function keyKind(key: string): PiiKind {
  return CREDENTIAL_KEY.test(String(key ?? '').toLowerCase()) ? 'credential' : 'personal_value'
}

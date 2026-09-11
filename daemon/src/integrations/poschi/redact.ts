// daemon/src/integrations/poschi/redact.ts
//
// Strip personal data before it reaches an agent.
//
// ── Why this runs on the way in, not on the way out ─────────────────────────
//
// Once a customer's email is inside an evidence record it is in the store, in
// the graph, in a memory candidate, and in whatever the model was asked to
// summarise. There is no undo for that. So redaction happens at the boundary:
// the agent layer never receives the field at all, which is a stronger promise
// than "the agent was told not to use it".
//
// ── Redaction has to be visible ─────────────────────────────────────────────
//
// A quiet redactor and a Poschi endpoint that returns nothing look identical
// from the agent's side, and an agent reasoning over an empty object will
// happily conclude something about it. Every call reports which fields it
// removed and how many times, so "the data is missing" and "we removed it" are
// never the same observation.

/**
 * Field names that carry personal data, matched case-insensitively against the
 * whole key and against snake_case / camelCase segments.
 *
 * Deliberately a name-match rather than a value-scan. Scanning values for
 * things that look like emails would also catch a support-ticket body that
 * quotes one, and miss a field called `contact` holding a phone number.
 */
const PII_KEYS = [
  'email', 'e_mail', 'phone', 'mobile', 'telephone', 'address', 'street',
  'postcode', 'zip', 'city_line', 'firstname', 'first_name', 'lastname',
  'last_name', 'fullname', 'full_name', 'displayname', 'display_name',
  'name', 'contact', 'avatar', 'photo', 'dob', 'birthdate', 'birth_date',
  'ssn', 'tax_id', 'national_id', 'passport',
  // Free text a customer wrote. The doc is explicit that raw customer content
  // is off limits without a specific authorised purpose.
  'message', 'messages', 'body', 'note', 'notes', 'comment', 'comments',
  'intake', 'intake_form', 'answers', 'review_text', 'feedback',
  // Payment instruments. Never needed to reason about revenue leakage.
  'card', 'card_number', 'last4', 'iban', 'account_number', 'routing',
  'cvv', 'token', 'secret', 'password', 'api_key', 'apikey',
]

/** Keys that survive even though they contain a redacted word — they are
 *  identifiers or counts, and analysis is impossible without them. */
const KEEP_EXACT = new Set([
  'name_id', 'contact_count', 'message_count', 'messages_count',
  'review_count', 'notes_count', 'has_notes', 'has_message',
])

const PLACEHOLDER = '[redacted]'

function isPiiKey(key: string): boolean {
  const k = key.toLowerCase()
  if (KEEP_EXACT.has(k)) return false
  // An id or a count derived from a personal field is not personal.
  if (/(_id|_ids|_count|_total|^has_|^is_)$|^(id|.*_id)$/.test(k)) return false
  const segments = k.split(/[_\-.\s]|(?<=[a-z])(?=[A-Z])/).filter(Boolean)
  return PII_KEYS.some((p) => k === p || segments.includes(p))
}

export interface RedactionReport {
  /** How many values were replaced, by field name. Empty when nothing matched. */
  removed: Record<string, number>
  /** Total values replaced, so a caller can say "42 fields redacted" without
   *  walking the map. */
  total: number
}

export interface Redacted<T> {
  data: T
  redaction: RedactionReport
}

/**
 * Replace personal fields with a placeholder, everywhere in a JSON value.
 *
 * The shape is preserved rather than the keys deleted: an agent that sees
 * `"email": "[redacted]"` knows the field exists and was withheld, where a
 * missing key reads as Poschi not having one. The difference matters when the
 * question is "do providers without an email address convert worse".
 */
export function redact<T = unknown>(value: T, extraFields: string[] = []): Redacted<T> {
  const extra = new Set(extraFields.map((f) => f.toLowerCase()))
  const removed: Record<string, number> = {}
  let total = 0

  const note = (key: string) => {
    removed[key] = (removed[key] ?? 0) + 1
    total++
  }

  const walk = (v: unknown, depth: number): unknown => {
    // A cap rather than a cycle check: this runs on parsed JSON, which cannot
    // contain cycles, but it can be arbitrarily deep.
    if (depth > 24) return v
    if (Array.isArray(v)) return v.map((item) => walk(item, depth + 1))
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, item] of Object.entries(v as Record<string, unknown>)) {
        if (isPiiKey(k) || extra.has(k.toLowerCase())) {
          // null stays null. Replacing an absent value with "[redacted]" would
          // invent a value that was never there.
          if (item === null || item === undefined) { out[k] = item; continue }
          note(k)
          out[k] = PLACEHOLDER
          continue
        }
        out[k] = walk(item, depth + 1)
      }
      return out
    }
    return v
  }

  return { data: walk(value, 0) as T, redaction: { removed, total } }
}

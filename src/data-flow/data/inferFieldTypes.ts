// src/data-flow/data/inferFieldTypes.ts
//
// What each column is, read from what is in it.
//
// ── Inference is a guess, and says so ────────────────────────────────────────
//
// Every field records how it was decided — `system`, `user` or `ai` — so a
// reader can tell a detected type from a chosen one, and so a person
// overriding the guess is not silently overwritten the next time this runs.
//
// ── An identifier is not a number ────────────────────────────────────────────
//
// The most expensive mistake this file can make is calling an order number or a
// postcode a measure, because the next thing that happens is somebody sums it.
// A column of integers that are mostly unique, or whose name says id, is an
// identifier no matter how numeric it looks.

export type DataFieldType =
  | 'string' | 'number' | 'currency' | 'percentage'
  | 'date' | 'boolean' | 'category' | 'identifier'

export type DataFieldRole =
  | 'dimension' | 'measure' | 'category' | 'time' | 'identifier' | 'unknown'

export interface DataField {
  id: string
  name: string
  originalName: string
  type: DataFieldType
  role: DataFieldRole
  nullable: boolean
  uniqueCount?: number
  sampleValues?: Array<string | number | boolean | null>
  inferredBy: 'system' | 'user' | 'ai'
}

const BLANK = /^\s*$/

/** Words that name an identifier rather than a quantity.
 *
 *  Matched against the name split into words rather than with `\b`, because
 *  `\b` does not fire between an underscore and a letter — `customer_id` and
 *  `id_customer` both slipped through a word-boundary pattern and were reported
 *  as measures, which is the one mistake this file exists to prevent. */
const ID_WORDS = new Set([
  'id', 'ids', 'uuid', 'guid', 'key', 'code', 'sku', 'ref', 'reference',
  'number', 'no', 'num', 'zip', 'postcode', 'postal', 'phone', 'isbn', 'ean',
])

/** Words that suggest an identifier only when the values agree — an "order"
 *  column of unique integers is an order number, but "orders" could be a count,
 *  so neither signal decides alone. */
const WEAK_ID_WORDS = new Set(['order', 'invoice', 'account', 'ticket', 'case', 'record'])

/** Words that name a quantity, and are the counter-signal the uniqueness rule
 *  below needs.
 *
 *  Without this, a column of five thousand distinct whole-pound amounts called
 *  `invoice_amount` reads as an identifier and cannot be summed — the exact
 *  opposite of the mistake the uniqueness rule exists to prevent, and just as
 *  wrong. A quantity is allowed to be unique: money usually is.
 *
 *  Strong `ID_WORDS` still win, so `price_id` is an identifier while `price` is
 *  a measure. */
const MEASURE_WORDS = new Set([
  'amount', 'revenue', 'total', 'sum', 'price', 'cost', 'spend', 'sales',
  'profit', 'loss', 'balance', 'salary', 'wage', 'fee', 'tax', 'value',
  'count', 'qty', 'quantity', 'units', 'score', 'rate', 'weight', 'height',
  'duration', 'age', 'temperature', 'distance', 'volume', 'population',
])

const words = (name: string): string[] =>
  name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
const CURRENCY = /^\s*[-(]?\s*[$£€¥₦]\s*[\d,]+(?:\.\d+)?\s*\)?\s*$|^\s*[-(]?\s*[\d,]+(?:\.\d+)?\s*[$£€¥₦]\s*\)?\s*$/
const PERCENT = /^\s*-?[\d,]+(?:\.\d+)?\s*%\s*$/
const NUMBER = /^\s*[-(]?\s*[\d,]+(?:\.\d+)?\s*\)?\s*$/
const BOOLEAN = /^\s*(?:true|false|yes|no|y|n|0|1)\s*$/i

/** Currency, percentage and thousands separators removed. Returns null when
 *  what is left is not a number, so a caller never gets NaN by surprise. */
export function toNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (typeof raw !== 'string') return null
  const s = raw.trim()
  if (!s || BLANK.test(s)) return null
  // Accounting negatives: (1,234) means -1234.
  const negative = /^\(.*\)$/.test(s) || s.startsWith('-')
  const cleaned = s.replace(/[()$£€¥₦%,\s-]/g, '')
  if (cleaned === '' || !/^\d*\.?\d+$/.test(cleaned)) return null
  const n = Number(cleaned)
  if (!Number.isFinite(n)) return null
  return negative ? -n : n
}

/** A date, or null. Deliberately narrow: `new Date('1')` is a valid date in
 *  JavaScript and is never what somebody meant. */
export function toDate(raw: unknown): Date | null {
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw
  if (typeof raw !== 'string') return null
  const s = raw.trim()
  if (s.length < 6) return null
  if (NUMBER.test(s)) return null
  const t = Date.parse(s)
  if (Number.isNaN(t)) return null
  return new Date(t)
}

const matches = (values: string[], re: RegExp): number =>
  values.filter((v) => re.test(v)).length

/**
 * One column's type and role.
 *
 * `values` are the non-blank raw strings. The thresholds are deliberately high:
 * a column is only a number if nearly all of it is, because one stray "n/a"
 * should not demote a measure, and one stray number should not promote a label.
 */
export function inferField(name: string, values: string[], rowCount: number): DataField {
  const nonBlank = values.filter((v) => !BLANK.test(v))
  const unique = new Set(nonBlank).size
  const n = nonBlank.length
  const share = (count: number) => (n === 0 ? 0 : count / n)

  const base = {
    id: name.trim().toLowerCase().replace(/\s+/g, '_') || 'field',
    name: name.trim() || '(unnamed)',
    originalName: name,
    nullable: nonBlank.length < rowCount,
    uniqueCount: unique,
    sampleValues: nonBlank.slice(0, 5),
    inferredBy: 'system' as const,
  }

  if (n === 0) return { ...base, type: 'string', role: 'unknown' }

  const numeric = share(matches(nonBlank, NUMBER))
  const nameWords = words(name)
  const allUniqueIntegers = unique === n
    && nonBlank.every((v) => /^\s*\d+\s*$/.test(v))

  // A name that says "quantity" outranks every signal except a name that says
  // "identifier" outright, because uniqueness is not evidence against a measure:
  // amounts of money are usually all different.
  const namesAQuantity = nameWords.some((w) => MEASURE_WORDS.has(w))

  const looksLikeId =
    // The name says so outright. Beats a quantity word, so `price_id` is a
    // reference and `price` is money.
    nameWords.some((w) => ID_WORDS.has(w))
    // The name hints and the values agree. Neither is enough alone: "order"
    // could be a count, and unique integers could be a measure — together on a
    // small table they are an order number.
    || (!namesAQuantity && nameWords.some((w) => WEAK_ID_WORDS.has(w)) && allUniqueIntegers)
    // Mostly-unique whole numbers across enough rows for uniqueness to mean
    // something: an identifier wearing a measure's clothes. Summing it produces
    // a number that means nothing, which is worse than refusing to plot it.
    || (!namesAQuantity && numeric > 0.95 && unique / n > 0.9 && n >= 8
        && nonBlank.every((v) => /^\s*\d+\s*$/.test(v)))
  if (looksLikeId) return { ...base, type: 'identifier', role: 'identifier' }

  // >= throughout, for the reason given at the numeric threshold below: eight
  // of ten values is exactly 0.8, and a strict > silently refuses to type a
  // column that is plainly currency because two cells say "n/a".
  if (share(matches(nonBlank, CURRENCY)) >= 0.8) {
    return { ...base, type: 'currency', role: 'measure' }
  }
  if (share(matches(nonBlank, PERCENT)) >= 0.8) {
    return { ...base, type: 'percentage', role: 'measure' }
  }
  // >= rather than >: nine numbers and one "n/a" is exactly 0.9, and a single
  // stray value must not demote a measure to a label.
  if (numeric >= 0.9) return { ...base, type: 'number', role: 'measure' }

  if (share(nonBlank.filter((v) => toDate(v) !== null).length) >= 0.8) {
    return { ...base, type: 'date', role: 'time' }
  }
  if (share(matches(nonBlank, BOOLEAN)) >= 0.9 && unique <= 3) {
    return { ...base, type: 'boolean', role: 'dimension' }
  }

  // Few distinct values relative to rows: something to group by rather than a
  // free-text label.
  const categorical = unique <= Math.max(2, Math.min(50, n * 0.5))
  return categorical
    ? { ...base, type: 'category', role: 'category' }
    : { ...base, type: 'string', role: 'dimension' }
}

/** Every column of a parsed table. */
export function inferFields(headers: string[], rows: string[][]): DataField[] {
  return headers.map((h, i) =>
    inferField(h, rows.map((r) => r[i] ?? ''), rows.length))
}

// src/pointzero/core/requirementMatch.js — pain points and solutions matched to
// the BRD and PRD by their words (user, 2026-12-09: "Mapped the solution to the
// BRD and PRD if possible"; chose a word match over a model). Pure.
//
// A match is the passage of the document that shares the most words with the
// card, shown only when it shares at least MIN_SHARED of them. It is a word
// match, said so wherever it shows: nobody checked that the passage covers the
// card, and nothing here writes to the project.

/** Which uploaded files are a BRD or a PRD, from their names. */
export function requirementDoc(name) {
  const n = String(name ?? '').toLowerCase().replace(/[-_.]+/g, ' ')
  if (/\bbrd\b|business requirements?/.test(n)) return 'BRD'
  if (/\bprd\b|product requirements?/.test(n)) return 'PRD'
  return null
}

const STOP = new Set(('about above after again against also among because been before being below between both brief could does doing down during each from further have having here into just like more most much must need needs only other over same should some such than that their them then there these they this those through under until very want were what when where which while will with within without would your yours across along make makes made many using used uses use per via the and for are was not but all any can its our out who how why get gets has had one two three one'
  + ' current currently every within around based able also into onto').split(/\s+/))

/** A word's plain form, so "shipments" meets "shipment" and "scheduling" meets "schedule". */
function stem(w) {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3).replace(/(.)\1$/, '$1')
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`
  if (w.length > 4 && w.endsWith('es') && /(ss|sh|ch|x)es$/.test(w)) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  if (w.length > 5 && w.endsWith('ed')) return w.slice(0, -2)
  return w
}

/** The distinct words of a text that can carry a match: four letters or more, no common words. */
export function words(text) {
  const out = new Set()
  for (const w of String(text ?? '').toLowerCase().match(/[a-z][a-z'-]{3,}/g) ?? []) {
    const plain = w.replace(/'s$/, '').replace(/['-]/g, '')
    if (plain.length < 4 || STOP.has(plain)) continue
    // A final e goes too, so "schedule" and "scheduling" are the same word.
    out.add(stem(plain).replace(/e$/, ''))
  }
  return out
}

export const MIN_SHARED = 3

// A requirement's own number in the passage, when it has one: BR-3, FR 12, REQ-4.1, NFR-2.
const REF = /\b(?:BR|BRQ|FR|NFR|UR|SR|REQ|R|US|PR|BUS|FUNC)[-\s]?\d+(?:\.\d+)*\b/

/**
 * The passage of `passages` that best matches `text`, or null when none shares
 * MIN_SHARED words. { n, shared, ref } — n counts from 0, `shared` lists the
 * words in common, `ref` is the requirement's number when the passage has one.
 */
export function bestPassage(text, passages) {
  const want = words(text)
  if (want.size < MIN_SHARED) return null
  let best = null
  ;(Array.isArray(passages) ? passages : []).forEach((p, n) => {
    const have = words(p)
    const shared = [...want].filter((w) => have.has(w))
    if (shared.length >= MIN_SHARED && (!best || shared.length > best.shared.length)) best = { n, shared, ref: String(p).match(REF)?.[0]?.replace(/\s+/, '-') ?? null }
  })
  return best
}

/** The text a card is matched on. */
export const cardText = (c) => [c?.title, c?.description, c?.pitch, c?.mechanism, Array.isArray(c?.v1Scope) ? c.v1Scope.join(' ') : c?.v1Scope].filter(Boolean).join(' ')

/**
 * A card's matches in each requirement document: [{ doc, id, name, n, shared, ref }],
 * BRD before PRD. `docs` is [{ doc, id, name, passages }].
 */
export function requirementLinks(card, docs) {
  const text = cardText(card)
  return (Array.isArray(docs) ? docs : [])
    .map((d) => { const m = bestPassage(text, d.passages); return m ? { doc: d.doc, id: d.id, name: d.name, ...m } : null })
    .filter(Boolean)
    .sort((a, b) => a.doc.localeCompare(b.doc))
}

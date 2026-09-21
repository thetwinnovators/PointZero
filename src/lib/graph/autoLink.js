// Relating documents to topics nobody filed them under.
//
// ── The problem this solves ──────────────────────────────────────────────────
//
// A document joins the graph with an explicit `topics` array, and almost none
// of them have one: measured on a real knowledge base, 411 of 427 documents had
// no edge at all. The graph drew them as a field of unconnected dots around a
// small lit core, which is an accurate picture of the data and a useless one of
// the subject — the connections exist in the text, nobody had written them down.
//
// ── Matched on the topic's own name, never on its words ──────────────────────
//
// The obvious approach is to split a topic label into words and look for any of
// them. It does not survive contact with real titles. "AI Agents" would split to
// "ai", and "Boost Insurance Profitability with AI & Cloud Solutions" contains
// "AI" — so an insurance briefing gets filed under agentic AI, confidently and
// wrongly.
//
// So a topic matches on phrases it actually is: the whole label, each segment of
// it when the label is punctuated ("MCP — Model Context Protocol" gives "MCP"
// and "Model Context Protocol"), and any acronym written in capitals. A
// single-word topic like "Claude" matches the word Claude, which is correct,
// and a two-word topic never matches on half of itself.
//
// ── Whole words, because of what substring matching did ──────────────────────
//
// Every match is anchored at word boundaries. A substring test elsewhere in this
// codebase matched `Da` inside `Data` and pointed a report at a name nobody had
// written; the same mistake here would file every document mentioning "grapples"
// under a topic called "grapple".
//
// ── The link says what it is ─────────────────────────────────────────────────
//
// Inferred edges carry `kind: 'suggested'` and a lower weight than a curated
// one. A reader looking at the graph should be able to tell what somebody
// decided from what a string match guessed, and a renderer that wants to draw
// them differently has the flag to do it.

/** Punctuation a topic label uses to separate its own alternative names. */
const SEGMENT = /[—–|/:]|\s-\s/

/**
 * The phrases that mean this topic.
 *
 * Deliberately not its individual words. See the note above: splitting "AI
 * Agents" into "ai" is how an insurance document ends up filed under it.
 */
export function topicTerms(label) {
  const terms = new Set()
  const whole = String(label || '').trim()
  if (whole.length >= 3) terms.add(whole.toLowerCase())

  for (const seg of whole.split(SEGMENT)) {
    const s = seg.trim()
    // Three characters is the floor for a phrase; an acronym gets in below it
    // through the rule underneath, where the capitals are the evidence.
    if (s.length >= 3) terms.add(s.toLowerCase())

    // An acronym counts only when it is a whole segment — a name the topic goes
    // by on its own. "MCP — Model Context Protocol" gives MCP, and a topic
    // called simply "AI" gives AI.
    //
    // It must not be lifted out of a phrase. The first version scanned every
    // capitalised token and pulled "AI" out of "AI Agents", which immediately
    // filed "Boost Insurance Profitability with AI & Cloud Solutions" under
    // agentic AI — the exact failure this module was written to avoid, produced
    // by the module itself.
    if (s.length >= 2 && s.length <= 6 && !/\s/.test(s)
      && s === s.toUpperCase() && /[A-Z]/.test(s)) {
      terms.add(s.toLowerCase())
    }
  }
  return [...terms]
}

const ESCAPE = /[.*+?^${}()|[\]\\]/g

/** Whole-word, case-insensitive. `grapple` must not match `grapples`. */
function mentions(haystack, term) {
  if (!haystack) return false
  const safe = term.replace(ESCAPE, '\\$&')
  return new RegExp(`(^|[^\\w])${safe}($|[^\\w])`, 'i').test(haystack)
}

/**
 * How strongly this document belongs to this topic.
 *
 * A title is what the document is about; an excerpt is what it happens to
 * mention. So a title match alone is enough, and an excerpt match has to be a
 * phrase long enough that coincidence is unlikely.
 */
function score(doc, terms) {
  const title = String(doc.label || '')
  const body = String(doc.summary || '')
  let best = 0
  for (const term of terms) {
    if (mentions(title, term)) best = Math.max(best, 2)
    else if (term.length >= 5 && mentions(body, term)) best = Math.max(best, 1)
  }
  return best
}

/** At most this many topics per document. A document about everything is a
 *  document about nothing, and the graph stops being readable long before ten
 *  edges leave one node. */
const MAX_PER_DOC = 3

/**
 * Suggest edges from documents nothing connects to, towards topics they name.
 *
 * Only orphans are considered. A document somebody has already filed keeps
 * exactly the relations they gave it — this fills silence, it does not argue
 * with a decision.
 */
export function suggestTopicLinks(nodes, edges) {
  const degree = new Map()
  for (const e of edges) {
    degree.set(e.from, (degree.get(e.from) || 0) + 1)
    degree.set(e.to, (degree.get(e.to) || 0) + 1)
  }

  const topics = nodes
    .filter((n) => n.type === 'topic')
    .map((t) => ({ id: t.id, terms: topicTerms(t.label) }))
    .filter((t) => t.terms.length > 0)
  if (topics.length === 0) return []

  const out = []
  for (const n of nodes) {
    if (n.type !== 'document' && n.type !== 'article') continue
    if ((degree.get(n.id) || 0) > 0) continue

    const hits = []
    for (const t of topics) {
      const s = score(n, t.terms)
      if (s > 0) hits.push({ id: t.id, s })
    }
    if (hits.length === 0) continue

    hits.sort((a, b) => b.s - a.s)
    for (const h of hits.slice(0, MAX_PER_DOC)) {
      out.push({
        from: n.id,
        to: h.id,
        kind: 'suggested',
        // Below any curated relation, and a title match above an excerpt one.
        weight: h.s === 2 ? 0.34 : 0.22,
        evidence: [n.id],
        lastReinforced: null,
        suggested: true,
      })
    }
  }
  return out
}

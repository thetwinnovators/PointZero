// src/pointzero/core/copilot/pageIntent.js — a request typed to .0 that the
// page's own .0 button can carry out (user, 2026-12-09: "I need ask.0 to
// understand my request so that it can properly execute the task"). Asked
// to "add the questions to the Questions to ask page", .0 had written a
// list in the chat that nothing could save, offered to add it, and answered
// "yes" with a greeting.
//
// Code decides, not the model: a request that asks for something to be made
// (add, create, draft, generate, write...) is matched by its words against
// the page's .0 actions and the page's name. One clear match runs that
// action, exactly as a click on the page's .0 button would; the action keeps
// its own rules (drafts to review, never over what you wrote or confirmed).

// Every verb that asks for something to be made counts as one word.
const MAKE = new Set(['add', 'create', 'write', 'draft', 'generate', 'regenerate', 'make', 'produce', 'fill', 'put', 'prepare', 'build', 'redo', 'rewrite', 'suggest', 'propose', 'run', 'start', 'populate'])
// Words that say nothing about what to make.
const STOP = new Set(['the', 'a', 'an', 'to', 'for', 'of', 'on', 'in', 'into', 'at', 'this', 'that', 'these', 'those', 'my', 'me', 'our', 'us', 'some', 'them', 'it', 'its', 'page', 'project', 'with', 'from', 'and', 'or', 'please', 'can', 'could', 'would', 'will', 'you', 'i', 'we', 'need', 'want', 'like', 'up', 'your', 'all', 'more', 'new', 'tab', 'section', 'now', 'then', 'just', 'here', 'there', 'be', 'is', 'are', 'do', 'get', 'have', 'go', 'ahead', 'let', 'list', 'one', 'few', 'out', '0', 'by', 'again', 'what', 'which', 'how', 'should', 'yes'])

// Singular and plural meet: "hypotheses" and "hypothesis" both become "hypothes".
const stem = (w) => (w.length < 5 ? w : /ies$/.test(w) ? w.replace(/ies$/, 'y') : /(sis|ses)$/.test(w) ? w.slice(0, -2) : w.replace(/([^s])s$/, '$1'))

/** The words that carry meaning, MAKE for any making verb. */
export function intentWords(text) {
  const raw = String(text ?? '').toLowerCase().replace(/follow[\s-]?ups?/g, 'followup').match(/[a-z0-9]+/g) ?? []
  return raw.map((w) => (MAKE.has(w) ? 'MAKE' : stem(w))).filter((w) => !STOP.has(w))
}

// "I need follow-up questions", "we want personas": asking for a thing, not to know something.
const WANT_RE = /^(i|we)\s+(need|want|would like|'d like)\s+(?!to\s+(know|understand|see|find|learn|check|ask|talk))/i

/** Does the message ask for something to be made or done? */
export const asksToMake = (text) => intentWords(text).includes('MAKE') || WANT_RE.test(String(text ?? '').trim())

const bare = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * The page action a request asks for.
 * @param {string} text
 * @param {{ id: string, label: string, title?: string|null, disabled?: boolean }[]} actions
 * @param {string} [pageName]  the page's title, which every action on it shares
 * @returns {null | { action: object } | { several: object[] }}
 */
export function matchPageAction(text, actions = [], pageName = '') {
  if (!actions.length) return null
  // The button's own words ("guess the rest") run it, whatever the verb.
  const said = bare(text).replace(/^please /, '')
  const exact = actions.filter((a) => bare(a.label) === said)
  if (exact.length === 1) return { action: exact[0] }
  if (!asksToMake(text)) return null
  const want = new Set(intentWords(text).filter((w) => w !== 'MAKE'))
  if (!want.size) return null
  const page = intentWords(pageName).filter((w) => w !== 'MAKE')
  // "Add a hypothesis about pricing" names its own subject: a button that drafts
  // a whole set from Define is not that, so it only counts when its label says so.
  const specific = /\b(about|regarding|concerning|on the topic of|related to)\b/i.test(String(text))
  const scored = actions.map((a) => {
    // An action is matched by what its label names. A label that names nothing
    // ("Draft with .0") acts on the page itself, so the page's title stands in.
    // Tooltips are left out: they give reasons ("Describe the problem in Define
    // first"), not what the action makes.
    // Words after "from" name the source, not what is made ("Draft from Define").
    const own = intentWords(String(a.label ?? '').split(/\bfrom\b/i)[0]).filter((w) => w !== 'MAKE')
    const have = new Set(own.length ? own : specific ? [] : page)
    return { a, score: [...want].filter((w) => have.has(w)).length }
  }).filter((x) => x.score > 0)
  if (!scored.length) return null
  const top = Math.max(...scored.map((x) => x.score))
  const best = scored.filter((x) => x.score === top).map((x) => x.a)
  if (best.length === 1) return { action: best[0] }
  // Several equally good: the ones that can run now, if only one can.
  const live = best.filter((a) => !a.disabled)
  return live.length === 1 ? { action: live[0] } : { several: best }
}

/** "yes", "sure", "go ahead": agreeing to what .0 last offered. */
const AFFIRM_RE = /^(yes|yeah|yep|yup|y|sure|please|please do|yes please|ok|okay|ok do it|okay do it|do it|go ahead|go for it|sounds good|that works|correct|right|absolutely|of course)[\s!.,)]*$/i
export const isAffirm = (text) => AFFIRM_RE.test(String(text ?? '').trim())

/** "no", "not now": turning down what .0 last offered. */
export const isDecline = (text) => /^(no|nope|nah|no thanks|no thank you|not now|not yet|cancel|stop|don'?t)[\s!.,)]*$/i.test(String(text ?? '').trim())

/** Did this reply end by asking the person something? */
export const endsWithQuestion = (text) => /\?\s*$/.test(String(text ?? '').trim())

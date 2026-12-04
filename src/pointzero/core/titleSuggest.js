// src/pointzero/core/titleSuggest.js — the project name Agent .0 proposes on
// the start (user, 2026-12-04: "Let Agent .0 generate a more contextual
// title" instead of the first words of the problem, cut off). Pure; no React.
// Until the model answers, or when it cannot, the start keeps the name made
// by code (proposeTitle, clientProjectTitle).

import { maskClient } from './clientDiscovery.js'

export const TITLE_MAX = 60
/** The model is asked only once the problem says enough to name. */
export const TITLE_MIN_STATEMENT = 30

/**
 * What PointZero asks the model. `client` projects are named
 * "Who: what", with the alias in place of the name when Anonymize is on.
 */
export function titleMessages({ statement, client = false, clientName = '', anonymize = null }) {
  const anon = !!anonymize?.enabled
  const alias = String(anonymize?.alias ?? '').trim() || 'The client'
  const text = anon ? maskClient(String(statement ?? ''), { clientProfile: { clientName }, anonymize }) : String(statement ?? '')
  const system = [
    `Name a project from the problem below. Answer with a title of 3 to 8 words and at most ${TITLE_MAX} characters.`,
    'Make it specific: say who has the problem and what goes wrong, in plain words. Name the problem, never a solution, a product or a cause the text does not state.',
    'Use sentence case: a capital only for the first word and for names. Use figures only if they are the point.',
    client
      ? (anon ? `Write it as "${alias}: what the problem is about". Never name the organisation; call it ${alias}.` : 'Write it as "Organisation: what the problem is about", using the organisation named in the problem if there is one.')
      : 'Do not start with "How to", "Project" or "Idea".',
    'No quotation marks and no full stop at the end. Answer with JSON only: {"title":"..."}',
  ].join('\n')
  return [
    { role: 'system', content: system },
    { role: 'user', content: `<data>\n${text.slice(0, 1500)}\n</data>` },
  ]
}

/**
 * Sentence case that keeps names: a word written with a capital in the
 * problem (or the alias) keeps it, and the first letter is a capital. Told to
 * use sentence case, the model lowercased names too (tested, 2026-12-04).
 */
export function fixCase(title, source = '') {
  const named = new Map()
  for (const w of String(source).match(/[A-Za-z][\w'’-]*/g) ?? []) if (/^[A-Z]/.test(w)) named.set(w.toLowerCase(), w)
  // A name keeps its capitals. In a title written in Title Case (most words capitalised), a
  // Capitalised word that is not a name in the problem is lowercased. Acronyms (NHS, UK) are left alone.
  const words = String(title).match(/[A-Za-z][\w'’-]{3,}/g) ?? []
  const titleCase = words.length > 1 && words.filter((w) => /^[A-Z]/.test(w)).length / words.length >= 0.6
  const out = String(title).replace(/[A-Za-z][\w'’-]*/g, (w) => {
    const low = w.toLowerCase()
    if (named.has(low)) return named.get(low)
    return titleCase && /^[A-Z][a-z'’-]+$/.test(w) ? low : w
  })
  return out.charAt(0).toUpperCase() + out.slice(1)
}

/** The model's title, tidied; '' when it is not a usable one. Masked when Anonymize is on. */
export function parseTitle(raw, { clientName = '', anonymize = null, statement = '' } = {}) {
  let said
  try { said = JSON.parse(String(raw ?? '').slice(String(raw).indexOf('{'), String(raw).lastIndexOf('}') + 1))?.title } catch { said = '' }
  let t = String(said ?? '').replace(/\s+/g, ' ').replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, '').replace(/[.!]+$/, '').trim()
  if (anonymize?.enabled) t = maskClient(t, { clientProfile: { clientName }, anonymize })
  t = fixCase(t, `${anonymize?.enabled ? '' : `${statement} ${clientName}`} ${anonymize?.alias ?? ''}`)
  if (t.length < 4 || t.length > TITLE_MAX + 20 || t.split(' ').length > 12) return ''
  if (t.length > TITLE_MAX) t = `${t.slice(0, TITLE_MAX).replace(/\s+\S*$/, '')}…`
  return t
}

// src/pointzero/core/improveText.js — what "Improve with .0" asks the local
// model for a text box (user, 2026-12-10: "If there's a dictate button then
// there should also be an Improve with .0"). The result is only a draft: you
// read it under the box and select Apply, so nothing you wrote changes unless
// you choose it. Every fact, name and number must survive; nothing is added.

/** How much of a box is sent: about 2,000 tokens, leaving the model room to answer. */
export const IMPROVE_READS = 8000
/** Shorter than this, there is nothing to improve yet. */
export const IMPROVE_MIN = 10

export const canImprove = (text) => String(text ?? '').trim().length >= IMPROVE_MIN

/** The chat messages for one box. `label` names the box, so the model knows what the text is for. */
export function improveMessages(text, label = '') {
  const what = label ? ` It is the "${String(label).slice(0, 80)}" text in a project workspace.` : ''
  return [
    {
      role: 'system',
      content: [
        `Improve this text so it is clear, specific and easy to scan.${what}`,
        'Keep every fact, name, number and date it states, and keep its meaning. Add no new facts, numbers, names or claims.',
        'Keep its structure (paragraphs, lists, headings) and about its length; shorten only where it repeats itself.',
        'Use plain English, sentence case, no em dashes and no emojis. Output only the improved text, with no preamble.',
      ].join(' '),
    },
    { role: 'user', content: `<data>\n${String(text ?? '').slice(0, IMPROVE_READS)}\n</data>` },
  ]
}

/** Room for an answer about as long as the text, within limits. */
export const improveBudget = (text) => Math.min(1500, Math.max(200, Math.round(String(text ?? '').length / 3) + 150))

/** The model's answer as a draft: no wrapping quotes, data tags or "Here is" lead-in. */
export function cleanDraft(raw) {
  return String(raw ?? '')
    .replace(/<\/?data>/g, '')
    .replace(/^\s*(here is|here's)[^\n:]*:\s*\n?/i, '')
    .trim()
    .replace(/^["“](.*)["”]$/s, '$1')
    .trim()
}

/** Said under the draft when the box was longer than the model could read. */
export const cutNote = (text) => {
  const n = String(text ?? '').length
  return n > IMPROVE_READS
    ? `The text is long, so .0 read the first ${IMPROVE_READS.toLocaleString('en-GB')} characters of ${n.toLocaleString('en-GB')}. Check nothing you need from the rest is lost.`
    : ''
}

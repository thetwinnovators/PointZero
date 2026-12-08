// src/pointzero/core/questionRewrite.js — every item in the questionnaire
// as a coherent question (user, 2026-12-07). A local model sometimes writes
// labels ("Rounding Method Definition:"), statements and next steps among
// the questions; each one is rewritten as one open interview question, 20
// per call, keeping its meaning, so none are lost and all can be answered.
import { notQuestions, withRewrites } from './interviewAnswers.js'

export const REWRITE_BATCH = 20

const SYSTEM = [
  'You turn research notes into interview questions for the target user.',
  'For each numbered item, write one complete, open interview question that a researcher would ask to learn about it, ending with "?".',
  'Keep the item\'s meaning and any names, numbers or codes it has. Plain words; no labels, no bold, no preamble.',
  'Reply with the same numbers, one question per line, as "1. question". Nothing else.',
].join('\n')

const clean = (s) => String(s ?? '').replace(/\?{2,}/g, '?').replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim()

/** True when some items are not questions yet. */
export const needsRewrite = (text) => notQuestions(text).length > 0

/**
 * The text with every non-question item rewritten as a question.
 * `chat(messages, opts)` streams the model's reply. Items the model did not
 * turn into a question stay as they were.
 */
export async function rewriteAsQuestions(text, { chat, signal, size = REWRITE_BATCH, problem = '', onProgress } = {}) {
  const todo = notQuestions(text)
  const out = new Map()
  for (let s = 0; s < todo.length; s += size) {
    if (signal?.aborted) break
    const batch = todo.slice(s, s + size)
    const list = batch.map((x, k) => `${k + 1}. ${clean(x.text)}`).join('\n')
    const user = `${problem ? `The problem being researched:\n${String(problem).slice(0, 800)}\n\n` : ''}Rewrite each of these ${batch.length} items as one interview question:\n${list}`
    let raw = ''
    for await (const c of chat([{ role: 'system', content: SYSTEM }, { role: 'user', content: user }], { signal, temperature: 0.2, num_predict: 70 * batch.length + 120 })) raw += c
    for (const m of raw.matchAll(/^\s*(?:Q)?(\d+)\s*[.):]\s*(.+?)\s*$/gm)) {
      const x = batch[Number(m[1]) - 1]
      const q = clean(m[2])
      if (x && q.includes('?') && q.length > 8) out.set(x.i, q)
    }
    onProgress?.({ done: Math.min(s + size, todo.length), total: todo.length })
  }
  return { text: out.size ? withRewrites(text, out) : text, rewritten: out.size, total: todo.length }
}

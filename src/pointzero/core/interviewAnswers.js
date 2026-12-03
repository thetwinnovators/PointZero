// src/pointzero/core/interviewAnswers.js — what people said in live
// interviews, one answer per follow-up question (user, 2026-12-02). The
// questions are read from the Follow-up questions text; each answer is stored
// with the question it answers, so reordering the questions keeps them, and
// an answer whose question was changed or removed is kept and listed, never
// dropped. Pure; no React.

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const key = (q) => clean(q).toLowerCase()

/**
 * The questions in the Follow-up questions text: numbered ("1." "2)") or
 * bulleted ("-" "*" "•") lines; a line that does not start a new question
 * continues the one before. Plain lines with no list at all are one question each.
 */
export function parseQuestions(text) {
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const start = /^(?:\d+[.)]|[-*•])\s+/
  const listed = lines.some((l) => start.test(l))
  const out = []
  for (const l of lines) {
    if (!listed || start.test(l)) out.push(l.replace(start, ''))
    else if (out.length) out[out.length - 1] += ` ${l}`
  }
  return out.map(clean).filter((q) => q.length > 2 && !/^#+\s/.test(q)).map((q, i) => ({ n: i + 1, text: q.replace(/^\*\*(.+?)\*\*/, '$1') }))
}

export const answerList = (item) => (Array.isArray(item?.interviewAnswers) ? item.interviewAnswers : [])

/** Each question with its answer, how many are answered, and answers whose question is gone. */
export function interviewView(item) {
  const qs = parseQuestions(item?.followUpQuestions)
  const byKey = new Map(answerList(item).map((a) => [key(a.question), a]))
  const rows = qs.map((q) => ({ ...q, answer: byKey.get(key(q.text))?.answer ?? '' }))
  const asked = new Set(qs.map((q) => key(q.text)))
  const orphans = answerList(item).filter((a) => !asked.has(key(a.question)) && clean(a.answer))
  return { rows, answered: rows.filter((r) => clean(r.answer)).length, orphans }
}

/**
 * True when someone answered at least one question in a live interview
 * (an answer kept after its question changed counts too). Live answers count
 * for unlocking the analysis like the simulated ones (user, 2026-12-02).
 */
export function hasLiveAnswers(item) {
  const v = interviewView(item)
  return v.answered > 0 || v.orphans.length > 0
}

/** The live answers as text for the model: "Q: … / A: …", in question order, then the kept ones. */
export function liveAnswersText(item) {
  const v = interviewView(item)
  return [...v.rows.filter((r) => clean(r.answer)).map((r) => ({ q: r.text, a: r.answer })), ...v.orphans.map((o) => ({ q: o.question, a: o.answer }))]
    .map(({ q, a }) => `Q: ${clean(q)}\nA: ${String(a).trim()}`).join('\n\n')
}

/** The answer list with `question`'s answer set (or removed when empty). */
export function setAnswer(list, question, answer, { at = new Date().toISOString() } = {}) {
  const k = key(question)
  const rest = (Array.isArray(list) ? list : []).filter((a) => key(a.question) !== k)
  const text = String(answer ?? '').slice(0, 4000)
  return text.trim() ? [...rest, { question: clean(question), answer: text, at }] : rest
}

/**
 * The Follow-up questions text without question `n` (1-based, as parseQuestions
 * counts), for the trash button on each card (user, 2026-12-03). The lines it
 * spans go; numbered lines are renumbered. Its answer, if any, stays in the
 * answer list and shows under "Answers to questions that changed".
 */
export function removeQuestion(text, n) {
  const lines = String(text ?? '').split(/\r?\n/)
  const start = /^\s*(?:\d+[.)]|[-*•])\s+/
  const listed = lines.some((l) => start.test(l))
  const owner = []   // which question (1-based) each line belongs to; 0 for none
  let q = 0
  for (const l of lines) {
    const t = l.trim()
    if (!t) { owner.push(0); continue }
    if (!listed || start.test(l)) {
      const body = clean(t.replace(start, ''))
      if (body.length > 2 && !/^#+\s/.test(body)) { q += 1; owner.push(q) } else owner.push(0)
      continue
    }
    owner.push(q)
  }
  let num = 0
  return lines.filter((_, i) => owner[i] !== n)
    .map((l) => l.replace(/^(\s*)\d+([.)])(\s+)/, (_, a, p, b) => `${a}${++num}${p}${b}`))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * "WHO: What …" → { topic: 'Who', question: 'What …' }, so the topic sits
 * above the question in sentence case, not capitals (user, 2026-12-03). A
 * question with no capitalised topic comes back whole.
 */
export function splitTopic(text) {
  const m = /^\s*([A-Z][A-Z /&-]{1,30}):\s*(.+)$/s.exec(text ?? '')
  if (!m) return { topic: null, question: text }
  const t = m[1].trim().toLowerCase()
  return { topic: t.charAt(0).toUpperCase() + t.slice(1), question: m[2].trim() }
}

// src/pointzero/core/interviewAnswers.js — what people said in live
// interviews, one answer per follow-up question (user, 2026-12-02). The
// questions are read from the Follow-up questions text; each answer is stored
// with the question it answers, so reordering the questions keeps them, and
// an answer whose question was changed or removed is kept and listed, never
// dropped. Pure; no React.

const clean = (s) => String(s ?? '').replace(/\?{2,}/g, '?').replace(/\s+/g, ' ').trim()
const key = (q) => clean(q).toLowerCase()

const START = /^\s*(?:\d+[.)]|[-*•])\s+/
// An open prompt an interviewer may write without a question mark.
const PROMPT = /^(?:tell|describe|walk|explain|show|talk|share|list|give|take)\b/i
const strip = (q) => q.replace(/\*\*|__/g, '')

/**
 * The text split into list items: numbered ("1." "2)") or bulleted ("-" "*"
 * "•") lines, a line that does not start an item continuing the one before;
 * plain lines with no list at all are one item each. `owner[i]` is the
 * 1-based question line i belongs to, 0 for none.
 *
 * Only questions are kept (user, 2026-12-07): when the text asks anything,
 * an item that is not a question (a heading, a "Topic:" label, a framing
 * note, a next step the model added) is not one. A text with no question
 * marks at all keeps every item, as before.
 */
function listItems(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  const listed = lines.some((l) => START.test(l))
  const raw = []
  const own = []
  for (const l of lines) {
    const t = l.trim()
    if (!t) { own.push(-1); continue }
    // A markdown heading ends the item before it; it is never a question.
    if (!listed || START.test(l) || /^#{1,6}\s/.test(t)) { raw.push(t.replace(START, '')); own.push(raw.length - 1) }
    else if (raw.length) { raw[raw.length - 1] += ` ${t}`; own.push(raw.length - 1) }
    else own.push(-1)
  }
  const texts = raw.map(clean)
  const real = texts.map((q) => q.length > 2 && !/^#+\s/.test(q))
  const asks = texts.some((q, i) => real[i] && q.includes('?'))
  let n = 0
  const num = texts.map((q, i) => (real[i] && (!asks || q.includes('?') || PROMPT.test(strip(q))) ? ++n : 0))
  return {
    lines,
    owner: own.map((o) => (o < 0 ? 0 : num[o])),
    questions: texts.map((q, i) => ({ n: num[i], text: q.replace(/^\*\*(.+?)\*\*/, '$1') })).filter((q) => q.n),
    // Every real item, question or not, and which lines it spans (first line first).
    items: texts.map((q, i) => ({ i, text: q, question: q.includes('?') || PROMPT.test(strip(q)), lines: own.flatMap((o, li) => (o === i ? [li] : [])) })).filter((x) => real[x.i]),
  }
}

/**
 * The items in the questions text that are not questions yet (labels,
 * statements, next steps the model wrote), each with its lines, for
 * rewriting as questions (user, 2026-12-07: "answer all 58").
 */
export function notQuestions(text) {
  return listItems(text).items.filter((x) => !x.question)
}

/**
 * The text with each item in `rewrites` (Map item index → question) put in
 * as that question: the item's first line keeps its indent and list mark,
 * its other lines go.
 */
export function withRewrites(text, rewrites) {
  const { lines, items } = listItems(text)
  const drop = new Set()
  const put = new Map()
  for (const x of items) {
    const q = rewrites.get(x.i)
    if (!q || !x.lines.length) continue
    const [first, ...rest] = x.lines
    const mark = /^(\s*(?:\d+[.)]|[-*•])\s+)/.exec(lines[first])?.[1] ?? ''
    put.set(first, `${mark}${q}`)
    rest.forEach((l) => drop.add(l))
  }
  return lines.map((l, i) => (put.has(i) ? put.get(i) : l)).filter((_, i) => !drop.has(i)).join('\n')
}

/** The questions in the Follow-up questions text, numbered from 1. */
export function parseQuestions(text) {
  return listItems(text).questions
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
  const { lines, owner } = listItems(text)
  let num = 0
  return lines.filter((_, i) => owner[i] !== n)
    .map((l) => l.replace(/^(\s*)\d+([.)])(\s+)/, (_, a, p, b) => `${a}${++num}${p}${b}`))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * "WHO: What …" → { topic: 'Who', question: 'What …' }, so the topic sits
 * above the question in sentence case, not capitals (user, 2026-12-03). A
 * short label before a question ("Session Termination: How are …?") is a
 * topic too (user, 2026-12-07). Bold marks are dropped. A question with no
 * topic comes back whole.
 */
export function splitTopic(text) {
  const t = strip(String(text ?? ''))
  const caps = /^\s*([A-Z][A-Z /&-]{1,30}):\s*(.+)$/s.exec(t)
  if (caps) {
    const w = caps[1].trim().toLowerCase()
    return { topic: w.charAt(0).toUpperCase() + w.slice(1), question: caps[2].trim() }
  }
  const label = /^\s*([A-Z][^:?]{1,60}):\s*(.+\?.*)$/s.exec(t)
  if (label && label[1].trim().split(/\s+/).length <= 7) {
    const words = label[1].trim().split(/\s+/)
    const topic = words.map((w, i) => (i > 0 && /^[A-Z][a-z]/.test(w) ? w.toLowerCase() : w)).join(' ')
    return { topic, question: label[2].trim() }
  }
  return { topic: null, question: t }
}

// src/pointzero/views/client/draftQuestions.js — "Draft with Agent .0" for
// Questions to ask (questions-to-ask/PLAN.md). Code finds the gaps; the local
// model words one question per gap, one call per audience; code checks every
// question. What is sent is masked when Anonymize is on. Every question is a
// draft until you accept it. A failed or cut call is said so and adds nothing.

import { callModel } from '../../lib/llm/callModel.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { maskClient } from '../../core/clientDiscovery.js'
import { hypothesisRefs } from '../../core/hypotheses.js'
import {
  AUDIENCES, PER_AUDIENCE, TOTAL_CAP, openGaps, resolveLink, checkDrafts, addQuestionDrafts, reuseResearchQuestions, questionsOf, peopleIn, audienceLabel,
} from '../../core/questions.js'
import { GAPS_PER_CALL, questionsMessages, questionsSchema } from '../../core/questionsPrompt.js'

/** The gaps as the model reads them: masked, with their links named. */
function forModel(item, gaps) {
  const refs = hypothesisRefs(item)
  return gaps.map((g) => ({ ...g, about: maskClient(g.about, item), labels: g.supports.map((l) => resolveLink(item, l, refs)).filter(Boolean).map((l) => maskClient(l.kind === 'hypothesis' ? l.ref : l.label, item)) }))
}

/**
 * One audience's call. Returns { accepted, refused, problem }. `chat` is the
 * transport (tests replace it).
 */
export async function draftForAudience(item, audience, { gaps, limit = PER_AUDIENCE, perGap = 1, followUps = false, signal, chat } = {}) {
  const sent = forModel(item, gaps.slice(0, followUps ? 1 : GAPS_PER_CALL))
  const messages = questionsMessages({
    audience, gaps: sent, followUps,
    people: peopleIn(item).map((p) => maskClient(p, item)),
    existing: questionsOf(item).map((q) => maskClient(q.text, item)),
  })
  try {
    // The schema lets the model answer every gap sent (a longer reply is not
    // thrown away); checkDrafts then keeps one per gap and at most `limit`.
    const r = await callModel({ messages, schema: questionsSchema(followUps ? PER_AUDIENCE : Math.max(sent.length, limit)), label: `Questions for ${audienceLabel(audience)}`, temperature: 0.2, signal, chat })
    const checked = checkDrafts(item, r.data, { gaps: sent.map((g, i) => gaps[i]), limit, perGap })
    return { ...checked, problem: r.contextTight ? 'The prompt was close to the model\'s limit; some gaps may have been left out.' : null, raw: r.text }
  } catch (e) {
    if (signal?.aborted) return { accepted: [], refused: [], problem: null, stopped: true }
    return { accepted: [], refused: [], problem: String(e?.message ?? e), raw: String(e?.text ?? '') }
  }
}

/**
 * Draft for every audience with gaps, or for one ("Draft more": 5 more).
 * Research-plan questions are reused first, as they are. Saves once.
 * Returns { added, reused, refused, problems, empty, stopped }.
 */
export async function draftQuestions(s, { audience = null, signal, chat } = {}) {
  let item = s.latest.current
  const reuse = reuseResearchQuestions(item)
  item = reuse.item
  const audiences = audience ? [audience] : AUDIENCES.map((a) => a.value)
  const drafts = [], refused = [], problems = [], empty = [], raws = []
  for (const a of audiences) {
    if (signal?.aborted) break
    const gaps = openGaps(item, { audience: a })
    if (!gaps.length) { empty.push(a); continue }
    const room = Math.min(PER_AUDIENCE, TOTAL_CAP - drafts.length)
    if (room <= 0) break
    const r = await draftForAudience(item, a, { gaps, limit: room, signal, chat })
    if (r.stopped) break
    drafts.push(...r.accepted)
    refused.push(...r.refused.map((x) => ({ ...x, audience: a })))
    if (r.problem) problems.push(`${audienceLabel(a)}: ${r.problem}`)
    if (r.raw) raws.push(`[${a}] ${r.raw}`)
  }
  if (signal?.aborted) return { added: [], reused: [], refused: [], problems: [], empty: [], stopped: true }
  const run = { count: drafts.length, refused: refused.slice(0, 40), problems, raw: raws.join('\n').slice(0, 12000) }
  // Onto the project as it is now, not as it was before the model calls: what
  // you changed meanwhile is kept (user, 2026-12-09).
  const now = reuseResearchQuestions(s.latest.current).item
  const out = addQuestionDrafts(now, drafts, { model: OLLAMA_CONFIG.model, run })
  await s.save(out.item)
  return { added: out.added, reused: reuse.added, refused, problems, empty, stopped: false }
}

/** After an answer: up to 2 follow-up questions for it, as drafts. */
export async function draftFollowUps(s, questionId, { signal, chat } = {}) {
  const item = s.latest.current
  const gap = openGaps(item).find((g) => g.key === `followup:${questionId}`)
  if (!gap) return { added: [], problem: 'There is no answer to follow up on.' }
  const r = await draftForAudience(item, gap.audience, { gaps: [gap], limit: 2, perGap: 2, followUps: true, signal, chat })
  if (r.stopped) return { added: [], stopped: true }
  if (!r.accepted.length) return { added: [], problem: r.problem ?? (r.refused.length ? `Every follow-up Agent .0 wrote was refused: ${r.refused[0].reason}` : 'Agent .0 suggested no follow-up.') }
  const out = addQuestionDrafts(s.latest.current, r.accepted.map((q) => ({ ...q, type: 'follow-up' })), { model: OLLAMA_CONFIG.model, followUpOf: questionId })
  await s.save(out.item)
  return { added: out.added, problem: null }
}

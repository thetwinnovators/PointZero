// src/pointzero/core/prd.js
//
// A product requirements document for an idea that earned one.
//
// ── The gate is the feature ──────────────────────────────────────────────────
//
// A PRD is a build instruction. It says "this is worth your weeks", and once it
// exists as a PDF it travels — it gets reread, shared, and acted on long after
// the reasoning behind it is out of view. Producing one for an idea that scored
// 43 would be handing over a confident-looking document about something the
// system does not believe in, and the document would win, because it is the
// artefact that survives.
//
// So `PRD_MIN_SCORE` is a refusal, not a warning label. Below it there is no
// PRD, and the reason is returned instead: the score, what was missing, and
// what would have to change. The line is the one a BUILD verdict needs, 70
// (user, 2026-12-04: it was 80, so a project could get BUILD and still be
// refused a PRD) — enforced where it cannot be forgotten.
//
// ── What the document must never do ──────────────────────────────────────────
//
// It is built ENTIRELY from what PointZero recorded. Nothing here invents a
// requirement, a metric or a user that the stages did not produce. A PRD that
// pads a thin analysis with plausible-sounding sections reads as more certain
// than the work behind it, which is the same failure as a summary that borrows
// a preview line — a shape filled in to look complete.
//
// Where a section has nothing behind it, it says so and names the stage that
// would have supplied it. An absent section is information: it tells you which
// part of the evaluation to go back and finish.

import { ideaName } from './buildKit.js'
import { originOf } from './provenance.js'

/** A PRD is for an idea PointZero scored at least this: the score a BUILD verdict needs (core/shared.js). */
export const PRD_MIN_SCORE = 70

/**
 * Whether this idea has earned a PRD.
 *
 * Three ways to fail, and they are different problems: not evaluated at all,
 * evaluated and scored too low, or evaluated with no solution to specify.
 * Collapsing them into "not ready" would leave you guessing which.
 */
export function prdReadiness(item) {
  const score = item?.compositeScore
  if (typeof score !== 'number') {
    return {
      ok: false,
      code: 'not_scored',
      reason: 'This idea has not been through PointZero, so there is no score to judge it by. '
        + 'Run the evaluation first.',
    }
  }
  if (score < PRD_MIN_SCORE) {
    return {
      ok: false,
      code: 'below_threshold',
      score,
      reason: `Scored ${score}/100. A PRD is only produced at ${PRD_MIN_SCORE} or more, the score a BUILD verdict needs, because it is a `
        + 'build instruction and it outlives the reasoning behind it. Strengthen the weakest pillar '
        + 'or take the idea back to research.',
    }
  }
  const solutions = Array.isArray(item?.stage3) ? item.stage3.filter((s) => s?.title) : []
  if (solutions.length === 0) {
    return {
      ok: false,
      code: 'no_solution',
      score,
      reason: `Scored ${score}/100, but stage 3 produced no solution concept — there is nothing to `
        + 'specify. A PRD needs something to build, not only a problem worth solving.',
    }
  }
  return { ok: true, score }
}

const list = (arr) => (Array.isArray(arr) ? arr.filter(Boolean) : [])

/** A section with nothing behind it says which stage would have filled it. */
function missing(stage) {
  return `_Not recorded. PointZero's ${stage} did not produce this, so it is missing rather than empty._`
}

/**
 * The document.
 *
 * Ordered the way it will be read by someone deciding whether to start: what it
 * is, who it is for, why it is believed, what to build, how you will know it
 * worked, and what would prove it wrong. Scope-out sits directly under scope-in
 * on purpose — a v1 that only lists what is in it grows until it is a v3.
 */
export function buildPrdMarkdown(item, { now = new Date() } = {}) {
  const ready = prdReadiness(item)
  if (!ready.ok) return { ok: false, ...ready }

  const name = ideaName(item)
  const solutions = list(item?.stage3).filter((s) => s?.title)
  const lead = solutions[0]
  const L = []

  L.push(`# ${name}`, '', '**Product Requirements Document**', '')
  L.push(`PointZero score: **${ready.score}/100** · produced ${now.toISOString().slice(0, 10)}`, '')
  L.push('> Built only from what PointZero recorded. Sections with nothing behind them say so '
    + 'rather than being filled in — an empty section names the part of the evaluation still to do.', '')

  L.push('## 1. What it is', '')
  L.push(lead?.pitch || lead?.title || missing('stage 3'), '')

  L.push('## 2. The problem', '')
  L.push(item?.problemStatement || missing('stage 1'), '')
  const pains = list(item?.stage2).filter((p) => p?.title)
  if (pains.length) {
    L.push('### Pain points', '')
    for (const p of pains) L.push(`- **${p.title}**${p.severity ? ` (${p.severity})` : ''}${p.description ? `: ${p.description}` : ''}`)
    L.push('')
  }

  L.push('## 3. Who has it', '')
  // stage1.who is { primary, adjacent } from the analysis; older records hold a string.
  const who1 = item?.stage1?.who
  const who = item?.stage2?.targetUser || item?.targetUser || (typeof who1 === 'string' ? who1 : who1?.primary)
  L.push(who || missing('stage 2'), '')

  L.push('## 4. Why we believe it', '')
  const evidence = list(item?.stage1?.evidence)
  if (evidence.length) {
    for (const e of evidence) {
      const claim = typeof e === 'string' ? e : (e?.claim ?? '')
      const src = typeof e === 'object' && e?.source ? ` — source: ${e.source}` : ''
      if (claim) L.push(`- ${claim}${src}`)
    }
  } else {
    L.push(missing('stage 1 evidence'))
  }
  L.push('')

  L.push('## 5. v1 scope', '')
  L.push(lead?.v1Scope || missing('stage 3 v1 scope'), '')

  L.push('### Not in v1', '')
  // Named explicitly, because a scope that only lists what is in it grows.
  const outOfScope = list(item?.stage3?.[0]?.outOfScope ?? item?.nonGoals)
  if (outOfScope.length) for (const o of outOfScope) L.push(`- ${o}`)
  else {
    L.push('_Nothing was recorded as out of scope. Decide this before building: a v1 with no stated '
      + 'exclusions is a v1 that grows until it is a v3._')
  }
  L.push('')

  if (solutions.length > 1) {
    L.push('## 6. Alternatives considered', '')
    for (const s of solutions.slice(1)) L.push(`- **${s.title}**${s.pitch ? ` — ${s.pitch}` : ''}`)
    L.push('')
  }

  L.push('## 7. How we will know it worked', '')
  const metrics = list(item?.stage6?.successMetrics ?? item?.successMetrics)
  if (!metrics.length && lead?.successSignal) metrics.push(lead.successSignal)
  if (metrics.length) for (const m of metrics) L.push(`- ${m}`)
  else L.push(missing('stage 6 success metrics'))
  L.push('')

  L.push('## 8. Riskiest assumptions', '')
  const assumptions = list(item?.stage6?.assumptions).length
    ? list(item.stage6.assumptions)
    : list(item?.assumptions)
  if (assumptions.length) for (const a of assumptions) L.push(`- ${a}`)
  else L.push(missing('stage 6 assumptions'))
  L.push('')

  L.push('## 9. What would disprove this', '')
  // The section a PRD normally lacks and most needs. An idea you cannot
  // imagine being wrong is one you will keep building after it is.
  const kill = list(item?.stage6?.killCriteria ?? item?.killCriteria)
  if (kill.length) for (const k of kill) L.push(`- ${k}`)
  else {
    L.push('_Not recorded. Before building, write down what result would make you stop — an idea '
      + 'nobody can imagine being wrong is one that gets built past the evidence._')
  }
  L.push('')

  L.push('## 10. First 30 days', '')
  const next = list(item?.stage6?.next30Days)
  if (next.length) next.forEach((s, i) => L.push(`${i + 1}. ${s}`))
  else L.push(missing('stage 6 plan'))
  L.push('')

  // Documents written on the Build page, labelled with who wrote them, so a
  // model's draft is never read as part of the record.
  const ORIGIN = { ai: 'drafted by the model, not edited', 'ai-edited': 'drafted by the model and edited by you', you: 'written by you' }
  const docs = [['techSpecNotes', 'Technical approach'], ['prdNotes', 'Product notes']]
  let n = 11
  for (const [key, title] of docs) {
    const text = typeof item?.[key] === 'string' ? item[key].trim() : ''
    if (!text) continue
    const by = ORIGIN[originOf(item, key)?.by] ?? 'origin not recorded'
    L.push(`## ${n++}. ${title}`, '', `_From the Build page, ${by}._`, '', text, '')
  }

  L.push('---', '')
  L.push(`Generated by PointZero. The score above is this system's own evaluation, `
    + 'not a market fact — every number in it rests on the evidence in section 4.')

  return { ok: true, score: ready.score, name, markdown: L.join('\n') }
}

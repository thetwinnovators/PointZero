// src/pointzero/core/prompts.js
//
// Per-stage message builders for the PointZero 6-stage analysis.
//
// Each stage gets its own focused Ollama call instead of one monolithic
// 6-stage call.  Smaller output per call = much more reliable JSON
// generation on smaller models (llama3.2:3b etc.).
//
// buildStageMessages(n, item, priorData)
//   n         — stage number 1-6
//   item      — SprintItem (title + problemStatement needed)
//   priorData — { stage1, stage2, ..., stage{n-1} } — parsed data objects

import { SCORE_ANCHOR_PROMPT } from './shared.js'
import { discoveryContextBlock } from './intentDiscovery.js'
import { liveAnswersText } from './interviewAnswers.js'
import { clientFacts, isClientProject, maskItem, maskClient } from './clientDiscovery.js'
import { fileKnowledgeFacts } from './fileKnowledge.js'
import { checkedFacts } from './clientIdea.js'

// ── Shared ────────────────────────────────────────────────────────────────────

const BASE_SYSTEM = `You are a venture analyst completing one focused analysis step.
Output ONLY the raw JSON requested — no explanation, no prose, no markdown fences.
Your JSON must be valid and parseable. Think carefully before writing each value.
When a "Problem Discovery" section is provided, treat the target-user's answers as
primary evidence: derive your output from the concrete specifics, numbers, and
frustrations they describe — never from generic assumptions that ignore them.`

// Which file each part came from (user, 2026-12-10): the notes are numbered
// [F1], [F2] (fileKnowledgeFacts numbered), and sourceFiles keeps only numbers sent.
const FILES_RULE = `"files": the bracketed numbers of the project's files this item draws on, for example ["F2"].
Use [] when it does not come from a file. Never name a number that is not listed.`

/** Compact summary of stage1 for use as context in later stages */
function ctx1(s1) {
  if (!s1) return ''
  return `\nPrimary user: ${s1.who?.primary ?? '—'}\nCore problem: ${s1.what ?? '—'}`
}

/** Compact summary of stage2 pain points */
function ctx2(s2) {
  if (!Array.isArray(s2) || !s2.length) return ''
  return `\nPain points identified:\n${s2.map((p) => `  ${p.id}: ${p.title}`).join('\n')}`
}

/** Compact summary of stage3 solutions */
function ctx3(s3) {
  if (!Array.isArray(s3) || !s3.length) return ''
  return `\nSolution concepts:\n${s3.map((s) => `  ${s.id}: ${s.title} — ${s.pitch}`).join('\n')}`
}

/** Compact summary of stage4 feasibility */
function ctx4(s4) {
  if (!Array.isArray(s4) || !s4.length) return ''
  return `\nFeasibility scores (out of 10):\n${s4.map((r) => `  ${r.name}: ${r.modelScore ?? '?'}`).join('\n')}`
}

/** Compact summary of stage5 scorecard */
function ctx5(s5) {
  if (!s5) return ''
  const pillars = Object.entries(s5.pillars ?? {}).map(([k, v]) => `  ${k}: ${v.score}`).join('\n')
  return `\nScorecard composite: ${s5.compositeScore}\nPillar scores:\n${pillars}`
}

/**
 * Every stage's opening context.
 *
 * When intent-driven discovery has been run, its output leads — the whole
 * point of that framework is that the recorded problem statement is a proposed
 * SOLUTION that survived a pressure-test only in reframed form. Stages are told
 * explicitly that the reframed request and the guardrails outrank the original
 * wording, so the sprint scopes what discovery concluded rather than what was
 * first typed in. With no discovery on file this is unchanged.
 */
function problemContext(raw, notesChars = 2500) {
  // A client project (user, 2026-12-06): the client's facts and what has been checked so far, masked.
  const item = isClientProject(raw) ? maskItem(raw) : raw
  const client = isClientProject(raw) ? `\n\n=== the client ===\n${clientFacts(raw)}\n\n${checkedFacts(raw)}\n=== end the client ===` : ''
  // What the project's files say, from .0's notes (user, 2026-12-07): evidence, cut shorter in later stages.
  const notes = fileKnowledgeFacts(raw?.id, { chars: notesChars, focus: raw?.problemStatement, numbered: true })
  const files = notes ? `\n\n=== the project's files ===\n${isClientProject(raw) ? maskClient(notes, raw) : notes}\nTreat these notes as evidence the person supplied: use their specifics, and do not contradict them without saying so.\n=== end the project's files ===` : ''
  const base = `Problem Title: ${item.title}\nProblem Statement: ${item.problemStatement}${client}${files}`
  const discovery = discoveryContextBlock(item)
  if (!discovery) return base
  return `${base}\n\n${discovery}\n\nWhen the discovery block above conflicts with the original problem statement, follow the discovery. Never propose anything that breaches a listed anti-goal; if the strongest idea would, say so and name the guardrail it hits.\n=== end discovery ===`
}

/**
 * Discovery context — the user's follow-up research questions plus the
 * target-user's lived-experience answers. This is the richest grounding
 * signal in the whole sprint: every stage should reason from these specifics
 * rather than generic assumptions.
 *
 * `answerCap` truncates the (potentially long) answers for later stages,
 * where prior-stage summaries already carry the discovery-derived insight and
 * the context window (num_ctx) is tight. Pass 0 for the full text.
 */
function discoveryContext(item, answerCap = 0) {
  const questions = (item?.followUpQuestions ?? '').trim()
  let answers     = (item?.problemDiscovery  ?? '').trim()
  let live        = liveAnswersText(item)
  if (!questions && !answers && !live) return ''
  if (answerCap && answers.length > answerCap) answers = `${answers.slice(0, answerCap)}…`
  if (answerCap && live.length > answerCap) live = `${live.slice(0, answerCap)}…`
  let out = '\n\n--- Problem Discovery (PRIMARY EVIDENCE — ground every judgement in these specifics) ---'
  if (questions) out += `\nResearch questions:\n${questions}`
  // Live interview answers are what real people said: they outweigh the simulated ones (user, 2026-12-02).
  if (live)      out += `\nInterview answers (what real people said — field evidence; where they disagree with the target-user answers, follow these):\n${live}`
  if (answers)   out += `\nTarget-user answers (lived experience):\n${answers}`
  return `${out}\n--- end discovery ---`
}

// ── Stage builders ────────────────────────────────────────────────────────────

function stage1Messages(item) {
  return [
    { role: 'system', content: `${BASE_SYSTEM}

Produce a JSON object with exactly this shape:
{
  "who": { "primary": "specific v1 user — 1-2 sentences", "adjacent": ["other related users, not v1"] },
  "what": "2-4 sentences: observable behavior + measurable consequence",
  "when": "frequency (daily/weekly/monthly) and trigger conditions",
  "where": "physical or digital context where friction occurs",
  "whyHow": {
    "rootCause": "underlying structural reason this problem exists",
    "fiveWhys": ["Why #1 surface symptom","Why #2","Why #3","Why #4","Why #5 root cause"]
  },
  "evidence": [{ "claim": "evidence at scale", "source": "optional community or study" }],
  "files": ["F1"]
}
${FILES_RULE}` },
    { role: 'user', content: `${problemContext(item)}${discoveryContext(item, 1500)}` },
  ]
}

function stage2Messages(item, prior) {
  return [
    { role: 'system', content: `${BASE_SYSTEM}

Produce a JSON array of 6-10 pain point objects. Each object:
{
  "id": "pp_1",
  "title": "4-8 word sticky-note headline",
  "description": "1-2 sentences",
  "severity": "critical | significant | minor",
  "category": "financial | emotional | time | risk | social | productivity",
  "affectedPersona": "which part of the v1 segment",
  "files": ["F1"]
}

Rules: 6-10 items. severity must be exactly one of the three values. category exactly one of the six values. No duplicates.
${FILES_RULE}` },
    { role: 'user', content: `${problemContext(item)}${discoveryContext(item, 1500)}${ctx1(prior.stage1)}` },
  ]
}

function stage3Messages(item, prior) {
  const ppList = Array.isArray(prior.stage2)
    ? prior.stage2.map((p) => p.id).join(', ')
    : 'pp_1, pp_2, pp_3'
  return [
    { role: 'system', content: `${BASE_SYSTEM}

Produce a JSON array of 3-5 solution concept objects. Each:
{
  "id": "sc_1",
  "title": "ProductNameOrConcept",
  "pitch": "1 sentence — what it does for the v1 user",
  "addressesPainIds": ["pp_1", "pp_2"],
  "mechanism": "2-3 sentences on core mechanic",
  "v1Scope": "3 or fewer capabilities for v1",
  "successSignal": "specific measurable threshold proving it works",
  "files": ["F1"]
}

Valid pain IDs to reference: ${ppList}
${FILES_RULE}` },
    { role: 'user', content: `${problemContext(item)}${discoveryContext(item, 1500)}${ctx1(prior.stage1)}${ctx2(prior.stage2)}` },
  ]
}

function stage4Messages(item, prior) {
  return [
    { role: 'system', content: `${BASE_SYSTEM}

Produce a JSON array of EXACTLY these 9 feasibility factors in this order:
"Ease of build", "Cost to build", "Cost to maintain", "Integration complexity",
"Compliance burden", "GTM difficulty", "Willingness to pay", "Competitive pressure", "Problem severity"

Each object:
{
  "name": "factor name",
  "weightPct": <number from list below>,
  "modelScore": <integer 1-10, varied — do NOT assign the same score to every row>,
  "userScore": null,
  "rationale": "1 sentence honest assessment"
}

Weights (must use exactly): Ease of build=15, Cost to build=10, Cost to maintain=10, Integration complexity=10, Compliance burden=10, GTM difficulty=10, Willingness to pay=10, Competitive pressure=10, Problem severity=15

Score every factor against this anchored 1-10 scale:
${SCORE_ANCHOR_PROMPT}` },
    { role: 'user', content: `${problemContext(item, 1500)}${discoveryContext(item, 800)}${ctx1(prior.stage1)}${ctx2(prior.stage2)}${ctx3(prior.stage3)}` },
  ]
}

function stage5Messages(item, prior) {
  return [
    { role: 'system', content: `${BASE_SYSTEM}

Produce a JSON scorecard object:
{
  "pillars": {
    "Desirability":   { "weight": 25, "score": <1-10>, "subFactors": [{"name":"Pain severity","score":<1-10>},{"name":"Adoption likelihood","score":<1-10>},{"name":"Frequency of need","score":<1-10>}] },
    "Feasibility":    { "weight": 25, "score": <1-10>, "subFactors": [{"name":"Build effort","score":<1-10>},{"name":"Integration count","score":<1-10>},{"name":"Technical maturity","score":<1-10>}] },
    "Viability":      { "weight": 20, "score": <1-10>, "subFactors": [{"name":"Willingness to pay","score":<1-10>},{"name":"GTM accessibility","score":<1-10>},{"name":"Path to break-even","score":<1-10>}] },
    "Defensibility":  { "weight": 15, "score": <1-10>, "subFactors": [{"name":"Moat strength","score":<1-10>},{"name":"Network/data effects","score":<1-10>},{"name":"Switching cost","score":<1-10>}] },
    "Responsibility": { "weight": 15, "score": <1-10>, "subFactors": [{"name":"Compliance burden","score":<1-10>},{"name":"Ethical risk","score":<1-10>},{"name":"External harm potential","score":<1-10>}] }
  },
  "compositeScore": <integer 0-100 — output ONLY a plain number, never a formula>,
  "drivers": [
    { "label": "3-6 word headline", "detail": "1 specific sentence on why this lifts the score" },
    { "label": "3-6 word headline", "detail": "1 specific sentence" },
    { "label": "3-6 word headline", "detail": "1 specific sentence" }
  ],
  "detractors": [
    { "label": "3-6 word headline", "detail": "1 specific sentence on why this lowers the score" },
    { "label": "3-6 word headline", "detail": "1 specific sentence" }
  ],
  "scoreAudit": {
    "topScore":      { "name": "Pillar.SubFactor", "value": <n>, "reason": "why highest" },
    "lowestScore":   { "name": "Pillar.SubFactor", "value": <n>, "reason": "why lowest" },
    "mostUncertain": { "name": "Pillar.SubFactor", "whatWouldResolveIt": "one action" }
  }
}

Rules: all scores 1-10, varied within each pillar. Score every value against this anchored scale:
${SCORE_ANCHOR_PROMPT}
The app recomputes compositeScore from your pillar scores and weights, so focus on honest pillar values. compositeScore must be a plain integer — never a formula.` },
    { role: 'user', content: `${problemContext(item, 1500)}${discoveryContext(item, 800)}${ctx1(prior.stage1)}${ctx2(prior.stage2)}${ctx3(prior.stage3)}${ctx4(prior.stage4)}` },
  ]
}

function stage6Messages(item, prior) {
  return [
    { role: 'system', content: `${BASE_SYSTEM}

Produce a JSON report object for an executive leadership audience:
{
  "conceptTitle": "product name or working title",
  "shortSummary": "1-2 sentence description — what it does for who, the core differentiator",
  "executiveSummary": "2-3 sentences for a senior leader: the opportunity, who it serves, and why it matters to the business now",
  "businessImpact": "1-2 sentences on the expected effect on cost, revenue, risk or customers; use only figures from the input",
  "recommendation": "1-2 sentences: what you recommend (build, validate first, park or stop) and the main reason",
  "decisionNeeded": "one sentence: what leadership is asked to approve or decide now",
  "keyRisks": ["the main risk to the case, and its consequence", "risk 2"],
  "next30Days": [
    "Validate [specific assumption] by [specific action] — success = [measurable outcome]",
    "Build [specific capability] to test [specific hypothesis]",
    "Measure [specific metric] via [specific method]"
  ],
  "assumptions": [
    "assumption 1 that must be true for this to work",
    "assumption 2"
  ],
  "wedge": "ONE_ALL_CAPS_TAG from: PERSONAL_FINANCE, LOGISTICS_OPS, CREATOR_ECONOMY, B2B_SAAS, HEALTH_WELLNESS, LEGAL_COMPLIANCE, HR_PRODUCTIVITY, REAL_ESTATE, EDTECH, ECOMMERCE"
}

next30Days must have exactly 3 concrete measurable actions. wedge must be a single ALL_CAPS tag.
Write for executives: lead with the business outcome, use plain business language, no technical jargon or tool names unless essential, short confident sentences. keyRisks has 2 or 3 items.` },
    { role: 'user', content: `${problemContext(item, 1500)}${discoveryContext(item, 800)}${ctx1(prior.stage1)}${ctx2(prior.stage2)}${ctx3(prior.stage3)}${ctx4(prior.stage4)}${ctx5(prior.stage5)}` },
  ]
}

// ── Public API ─────────────────────────────────────────────────────────────────

/**
 * Build the chat messages array for a single stage call.
 *
 * @param {number} stageNum   1-6
 * @param {object} item       SprintItem (needs title + problemStatement)
 * @param {object} priorData  { stage1, stage2, ..., stage{n-1} } parsed data
 * @returns {{ role: string, content: string }[]}
 */
export function buildStageMessages(stageNum, item, priorData = {}) {
  switch (stageNum) {
    case 1: return stage1Messages(item)
    case 2: return stage2Messages(item, priorData)
    case 3: return stage3Messages(item, priorData)
    case 4: return stage4Messages(item, priorData)
    case 5: return stage5Messages(item, priorData)
    case 6: return stage6Messages(item, priorData)
    default: throw new Error(`Unknown stage ${stageNum}`)
  }
}

// Keep legacy export for any code still importing it (unused after runner refactor)
export function buildSprintSystemPrompt() {
  return '-- LEGACY: use buildStageMessages() instead --'
}

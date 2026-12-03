// src/pointzero/core/sprintChatBridge.js
/**
 * Sprint chat bridge — two modes:
 *
 * 1. openXxx(vfItem)   — dispatches an pz-chat-inject event so QuickChatLauncher
 *    opens with the pre-loaded message (legacy / manual-paste workflow).
 *
 * 2. buildXxxPayload(vfItem) — returns { message, systemOverride } so the caller
 *    can stream the LLM response directly into a textarea without opening the
 *    chat panel (in-container generation workflow).
 *
 * @param {object} vfItem  A SprintItem (v2 schema)
 */

import { coverageSummary, scoredPillars, outsideEvidence } from './coverage.js'
import { evidenceQualifies, DEFAULT_FRESHNESS } from './freshness.js'

function dispatch(message, systemOverride) {
  window.dispatchEvent(new CustomEvent('pz-chat-inject', { detail: { message, systemOverride } }))
}

// ── Enhance ──────────────────────────────────────────────────────────────────

export function buildEnhancePayload(vfItem) {
  const conceptName = vfItem.conceptTitle || vfItem.title
  const score = vfItem.compositeScore != null ? ` (Composite Score: ${vfItem.compositeScore}/100)` : ''

  const message = [
    `I just completed a PointZero Innovation Project on "${conceptName}"${score}.`,
    '',
    `**Problem:** ${vfItem.problemStatement}`,
    '',
    'Give me your critical perspective in exactly these three sections:',
    '',
    '## What this analysis got right',
    '2–3 sentences on the strongest points.',
    '',
    '## What it missed or underestimated',
    'At least 3 bullet points covering blind spots, unexamined risks, or assumptions that need more scrutiny.',
    '',
    '## The one thing to validate first',
    'One specific, actionable validation step — not generic advice.',
  ].join('\n')

  const systemOverride = [
    'You are continuing a PointZero Innovation Project.',
    'The user wants to deepen this concept.',
    'Focus on unproven assumptions, weakest pillar scores, and the 30-day action plan.',
    'Do not re-summarize what is already known about the concept.',
    'Be direct, specific, and honest. Avoid vague encouragement.',
  ].join(' ')

  return { message, systemOverride }
}

export function openEnhanceChat(vfItem) {
  const { message, systemOverride } = buildEnhancePayload(vfItem)
  dispatch(message, systemOverride)
}

// ── Virtual User Testing ─────────────────────────────────────────────────────

export function buildVirtualUserTestingPayload(vfItem) {
  const conceptName = vfItem.conceptTitle || vfItem.title

  const message = [
    `Run a **virtual user testing session** for "${conceptName}".`,
    '',
    `**Problem it solves:** ${vfItem.problemStatement}`,
    '',
    'Simulate 3 distinct user archetypes (each a realistic target user) encountering this product for the first time.',
    'For each archetype, cover:',
    '1. Their first impression and emotional reaction',
    '2. The first feature they try and where they get confused',
    '3. What they say out loud (verbatim quote, 1 sentence)',
    '4. Their likelihood to return (1–10) and why',
    '',
    'End with **2 design changes** that would most improve first-run experience across all archetypes.',
  ].join('\n')

  const systemOverride = [
    'You are a UX research facilitator running a virtual user test.',
    'Be realistic and critical — not every user succeeds.',
    'Ground each archetype in actual user behaviours, not ideal scenarios.',
    'Identify friction, confusion, and drop-off points honestly.',
  ].join(' ')

  return { message, systemOverride }
}

export function openVirtualUserTesting(vfItem) {
  const { message, systemOverride } = buildVirtualUserTestingPayload(vfItem)
  dispatch(message, systemOverride)
}

// ── Generate PRD ─────────────────────────────────────────────────────────────

/**
 * The evidence picture for the PRD prompt (FR-22): pillar coverage, how many
 * pillars have qualifying evidence, and up to six of those items. Short, to
 * stay inside the 4096-token context.
 */
export function prdEvidenceLines(item, now = new Date()) {
  const pillars = item?.stage5?.pillars
  const cov = coverageSummary(item, { now })
  if (!cov) return []
  const th = item?.researchSettings ?? DEFAULT_FRESHNESS
  const backedItems = scoredPillars(pillars).flatMap((p) => (p.evidence ?? [])
    .filter((e) => evidenceQualifies(e, now, th))
    .map((e) => `- ${p.name}: ${String(e.claim ?? '').slice(0, 160)} (${e.source === 'user_discovery' ? `your ${e.kind ?? 'discovery'}${e.date ? `, ${e.date}` : ''}` : `${e.domain ?? 'web'}${e.publishedDate ? `, ${String(e.publishedDate).slice(0, 10)}` : ''}`})`))
    .slice(0, 6)
  return [
    `**Pillar coverage:** ${cov.pillars.scored}/5 pillars scored${cov.pillars.scored < 5 ? ' (not comparable with other projects)' : ''}.`,
    `**Evidence:** ${outsideEvidence(cov.evidence.backed, cov.evidence.total)} (outside evidence: not the model's own).`,
    ...(backedItems.length ? ['**Evidence on record:**', ...backedItems] : ['**Evidence on record:** none yet; everything below is unvalidated.']),
  ]
}

export function buildGeneratePRDPayload(vfItem) {
  const conceptName = vfItem.conceptTitle || vfItem.title
  const score = vfItem.compositeScore != null ? ` (Score: ${vfItem.compositeScore}/100)` : ''
  const s6 = vfItem.stage6 ?? {}
  const nextSteps = Array.isArray(s6.next30Days) ? s6.next30Days.join('; ') : ''
  const evidence = prdEvidenceLines(vfItem)

  const message = [
    `Generate a **Product Requirements Document (PRD)** for "${conceptName}"${score}.`,
    '',
    `**Problem:** ${vfItem.problemStatement}`,
    nextSteps ? `**Suggested next steps (from the analysis, not yet validated):** ${nextSteps}` : '',
    ...evidence,
    '',
    'Structure the PRD with these sections:',
    '1. **Executive Summary** — 2 sentences',
    '2. **Problem Statement** — who is affected, how often, measurable impact',
    '3. **Goals & Success Metrics** — 3 measurable outcomes for v1',
    '4. **User Personas** — 2 personas with name, role, primary pain',
    '5. **Core Features (v1 Scope)** — 3–5 must-have features, each with acceptance criteria',
    '6. **Out of Scope** — explicit list of what v1 will NOT include',
    '7. **Technical Constraints** — integration dependencies, compliance requirements',
    '8. **Launch Checklist** — 5 items required before public launch',
    '9. **Evidence and confidence** — repeat the pillar coverage and evidence above as given; mark every requirement that rests on no evidence as an assumption to test',
  ].filter(Boolean).join('\n')

  const systemOverride = [
    'You are a senior product manager writing a concise, actionable PRD.',
    'Be specific and measurable — avoid vague requirements.',
    'Focus on v1 scope only. Flag any assumption that is not yet validated.',
    'Never claim evidence that is not listed in the request.',
  ].join(' ')

  return { message, systemOverride }
}

export function openGeneratePRD(vfItem) {
  const { message, systemOverride } = buildGeneratePRDPayload(vfItem)
  dispatch(message, systemOverride)
}

// ── Generate Technical Spec ──────────────────────────────────────────────────

export function buildGenerateTechSpecPayload(vfItem) {
  const conceptName = vfItem.conceptTitle || vfItem.title
  const s4 = Array.isArray(vfItem.stage4) ? vfItem.stage4 : []
  const buildScore = s4.find((f) => f.name === 'Ease of build')?.modelScore
  const integrationScore = s4.find((f) => f.name === 'Integration complexity')?.modelScore

  const message = [
    `Generate a **Technical Specification** for "${conceptName}".`,
    '',
    `**Problem:** ${vfItem.problemStatement}`,
    buildScore != null ? `**Build complexity:** ${buildScore}/10` : '',
    integrationScore != null ? `**Integration complexity:** ${integrationScore}/10` : '',
    '',
    'Cover:',
    '1. **Recommended Stack** — frontend, backend, database, hosting',
    '2. **System Architecture** — key components and data flow (describe in text)',
    '3. **Core Data Models** — 3–5 entities with their key fields',
    '4. **API Endpoints** — the 5 most critical endpoints with method, path, payload summary',
    '5. **Third-party Integrations** — list with purpose and complexity rating',
    '6. **Security & Privacy** — auth strategy, data storage, compliance notes',
    '7. **Build Phases** — 3 phases with deliverable and estimated effort',
    '8. **Known Technical Risks** — top 2 risks with mitigation strategy',
  ].filter(Boolean).join('\n')

  const systemOverride = [
    'You are a senior software architect writing a clear, pragmatic technical spec.',
    'Be opinionated about the stack — recommend what actually works for this problem.',
    'Flag integration unknowns and security concerns explicitly.',
    'Keep it implementable by a small team (2–4 engineers).',
  ].join(' ')

  return { message, systemOverride }
}

export function openGenerateTechSpec(vfItem) {
  const { message, systemOverride } = buildGenerateTechSpecPayload(vfItem)
  dispatch(message, systemOverride)
}

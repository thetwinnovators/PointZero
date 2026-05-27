// src/venture-flow/sprintChatBridge.js
/**
 * Open the corner chat panel pre-loaded with the sprint context.
 * QuickChatLauncher (src/components/flow/QuickChatLauncher.jsx) listens for
 * `fm-chat-inject` events on window and opens itself with the provided message.
 *
 * @param {object} vfItem  A VentureFlowItem (v2 schema)
 */

function dispatch(message, systemOverride) {
  window.dispatchEvent(new CustomEvent('fm-chat-inject', { detail: { message, systemOverride } }))
}

export function openEnhanceChat(vfItem) {
  // Build a rich initial message from the sprint data
  const conceptName = vfItem.conceptTitle || vfItem.title
  const score = vfItem.compositeScore != null ? ` (Composite Score: ${vfItem.compositeScore}/100)` : ''

  const message = [
    `I just completed a VentureFlow Innovation Sprint on "${conceptName}"${score}.`,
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
    'You are continuing a VentureFlow Innovation Sprint.',
    'The user wants to deepen this concept.',
    'Focus on unproven assumptions, weakest pillar scores, and the 30-day action plan.',
    'Do not re-summarize what is already known about the concept.',
    'Be direct, specific, and honest. Avoid vague encouragement.',
  ].join(' ')

  dispatch(message, systemOverride)
}

/** Virtual User Testing — AI simulates 3 user archetypes testing the concept */
export function openVirtualUserTesting(vfItem) {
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

  dispatch(message, systemOverride)
}

/** Generate PRD — structured product requirements document */
export function openGeneratePRD(vfItem) {
  const conceptName = vfItem.conceptTitle || vfItem.title
  const score = vfItem.compositeScore != null ? ` (Score: ${vfItem.compositeScore}/100)` : ''
  const s6 = vfItem.stage6 ?? {}
  const nextSteps = Array.isArray(s6.next30Days) ? s6.next30Days.join('; ') : ''

  const message = [
    `Generate a **Product Requirements Document (PRD)** for "${conceptName}"${score}.`,
    '',
    `**Problem:** ${vfItem.problemStatement}`,
    nextSteps ? `**Validated next steps:** ${nextSteps}` : '',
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
  ].filter(Boolean).join('\n')

  const systemOverride = [
    'You are a senior product manager writing a concise, actionable PRD.',
    'Be specific and measurable — avoid vague requirements.',
    'Focus on v1 scope only. Flag any assumption that is not yet validated.',
  ].join(' ')

  dispatch(message, systemOverride)
}

/** Generate Technical Spec — architecture and implementation blueprint */
export function openGenerateTechSpec(vfItem) {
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

  dispatch(message, systemOverride)
}

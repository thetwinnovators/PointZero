// src/pointzero/core/sprintDocs.js — text built from a sprint: the markdown
// summary (copy, PPTX export) and the prompts for discovery and competitive
// research. Moved unchanged from the old sprint page in Phase 4b, except that
// the summary now names the disposition.

import { originSuffix, originOf, isAI, ORIGIN_FIELDS } from './provenance.js'
import { wedgeLabel, normalizeScoreEntry, computeVerdict } from './shared.js'
import { verdictText } from './assumptions.js'
import { unreviewedLabel } from './review.js'
import { projectName } from './projectName.js'

export function scoreLabel(n) {
  if (n >= 75) return 'Strong concept'
  if (n >= 60) return 'Promising — needs sharpening'
  if (n >= 45) return 'Early stage — key gaps remain'
  return 'Needs significant rethinking'
}

// ── Markdown summary builder (for the Report tab copy button) ────────────────────

/** Plain text from a markdown fragment — these panels render into <p>, not a
 *  markdown renderer, so emphasis markers would otherwise show as literal
 *  asterisks. */
export function mdText(s) {
  return String(s ?? '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|\s)\*(\S[^*]*?)\*(?=\s|$)/g, '$1$2')
    .replace(/`(.+?)`/g, '$1')
    .trim()
}

/** Push a standalone markdown document one level down the heading tree so it
 *  nests under the report's own `##` sections. Its `# Title` line is dropped —
 *  the report already names the section. */
export function demoteHeadings(md) {
  return String(md ?? '')
    .split(/\r?\n/)
    .filter((l) => !/^#\s+/.test(l))
    .map((l) => (/^#{2,5}\s+/.test(l) ? `#${l}` : l))
    .join('\n')
    .trim()
}

export function buildMarkdownSummary(item) {
  const lines = []
  const title = projectName(item)
  lines.push(`# ${title}`)
  // RV-8: a report with unreviewed content says so at the top.
  // Who wrote what: a legend when anything here is the AI's (provenance.js).
  if (ORIGIN_FIELDS.some((k) => isAI(originOf(item, k)))) lines.push('\n_Sections marked (AI) were written by the AI; (AI, edited by you) were changed by you after. Everything else is yours or computed by PointZero._')
  if (unreviewedLabel(item)) lines.push(`\n> **${unreviewedLabel(item)}.** Review it in PointZero before relying on this report.`)
  if (item.compositeScore != null) lines.push(`\n**Composite Score:** ${item.compositeScore} / 100 — ${scoreLabel(item.compositeScore)}`)
  const verdictInfo = item.verdict
    ? { verdict: item.verdict, rationale: item.verdictRationale ?? '' }
    : computeVerdict(item)
  if (verdictInfo) lines.push(`**Verdict:** ${verdictText(verdictInfo.verdict, item)}${verdictInfo.rationale ? ` — ${verdictInfo.rationale}` : ''}`)
  if (item.disposition?.value) lines.push(`**Decision:** ${item.disposition.value}${item.disposition.reason ? ` — ${item.disposition.reason}` : ''}`)
  if (item.wedge) lines.push(`**Wedge:** ${wedgeLabel(item.wedge)}`)
  lines.push(`\n## Problem${originSuffix(item, 'problemStatement')}\n${item.problemStatement || ''}`)

  if (item.shortSummary) lines.push(`\n## Summary${originSuffix(item, 'stage6')}\n${item.shortSummary}`)

  // Stage 1 — problem deconstruction highlights
  const s1 = item.stage1
  if (s1) {
    if (s1.who?.primary) lines.push(`\n## Target User${originSuffix(item, 'stage1')}\n${s1.who.primary}`)
    const rootCause = s1.whyHow?.rootCause ?? s1.rootCause
    if (rootCause) lines.push(`\n## Root Cause${originSuffix(item, 'stage1')}\n${rootCause}`)
    if (Array.isArray(s1.evidence) && s1.evidence.length) {
      lines.push(`\n## Evidence${originSuffix(item, 'stage1')}`)
      for (const e of s1.evidence) {
        if (!e) continue
        if (typeof e === 'string') { lines.push(`- ${e}`); continue }
        lines.push(`- ${e.claim ?? ''}${e.source ? ` _(source: ${e.source})_` : ''}`)
      }
    }
  }

  // Stage 2 — pain points
  if (Array.isArray(item.stage2) && item.stage2.length) {
    lines.push(`\n## Pain Points${originSuffix(item, 'stage2')}`)
    for (const p of item.stage2) {
      const sev = p.severity ? ` _(${p.severity})_` : ''
      lines.push(`- **${p.title}**${sev}${p.description ? ` — ${p.description}` : ''}`)
    }
  }

  // Stage 3 — solutions
  if (Array.isArray(item.stage3) && item.stage3.length) {
    lines.push(`\n## Solution Concepts${originSuffix(item, 'stage3')}`)
    for (const s of item.stage3) {
      lines.push(`- **${s.title}**${s.pitch ? ` — ${s.pitch}` : ''}`)
      if (s.v1Scope) lines.push(`  - v1 scope: ${s.v1Scope}`)
      if (s.successSignal) lines.push(`  - success signal: ${s.successSignal}`)
    }
  }

  // Stage 4 — feasibility
  if (Array.isArray(item.stage4) && item.stage4.length) {
    lines.push(`\n## Feasibility${originSuffix(item, 'stage4')}`)
    for (const f of item.stage4) {
      const eff = f.userScore ?? f.modelScore
      lines.push(`- ${f.name}: ${eff}/10 (weight ${f.weightPct}%)`)
    }
  }

  // Stage 5 — scorecard pillars (scores are on the 1–10 scale)
  const s5 = item.stage5
  if (s5?.pillars) {
    lines.push(`\n## Scorecard Pillars${originSuffix(item, 'stage5')}`)
    for (const [name, val] of Object.entries(s5.pillars)) {
      lines.push(`- ${name}: ${val?.score ?? '—'}/10`)
    }
    if (Array.isArray(s5.drivers) && s5.drivers.length) {
      lines.push('\n### What\'s driving the score')
      for (const d of s5.drivers) {
        const { label, detail } = normalizeScoreEntry(d)
        lines.push(detail ? `- **${label}** — ${detail}` : `- ${label}`)
      }
    }
    if (Array.isArray(s5.detractors) && s5.detractors.length) {
      lines.push('\n### What\'s pulling it down')
      for (const d of s5.detractors) {
        const { label, detail } = normalizeScoreEntry(d)
        lines.push(detail ? `- **${label}** — ${detail}` : `- ${label}`)
      }
    }
  }

  // Stage 6 — next 30 days + assumptions
  const s6 = item.stage6
  if (Array.isArray(s6?.next30Days) && s6.next30Days.length) {
    lines.push(`\n## Recommended Next 30 Days${originSuffix(item, 'stage6')}`)
    s6.next30Days.forEach((step, i) => lines.push(`${i + 1}. ${step}`))
  }
  const assumptions = Array.isArray(s6?.assumptions) ? s6.assumptions : (item.assumptions || [])
  if (assumptions.length) {
    lines.push(`\n## Assumptions${originSuffix(item, 'stage6')}`)
    for (const a of assumptions) lines.push(`- ${a}`)
  }

  // Discovery + research. These are full markdown documents with their own
  // heading tree, so demote them to sit under this report's ## sections rather
  // than competing with them.
  if (item.intentDiscovery?.trim()) {
    lines.push(`\n## Intent-Driven Discovery${originSuffix(item, 'intentDiscovery')}`)
    lines.push('_The request pressure-tested before scoping: the intent beneath it, the boundaries that must hold, and what the solution sets in motion. Where this conflicts with the problem statement above, this supersedes it._')
    lines.push(demoteHeadings(item.intentDiscovery))
  }
  if (item.competitiveResearch?.trim()) {
    lines.push(`\n## Competitive Research${originSuffix(item, 'competitiveResearch')}`)
    lines.push('_Synthesised from live web results; [n] markers refer to the source list at the end of this section. Anything drawn from model memory is labelled unverified._')
    lines.push(demoteHeadings(item.competitiveResearch))
  }

  // Report tab generated content
  if (item.aiConcept?.trim())           lines.push(`\n## AI Enhanced Concept${originSuffix(item, 'aiConcept')}\n${item.aiConcept}`)
  if (item.userTestingNotes?.trim())    lines.push(`\n## Virtual User Testing${originSuffix(item, 'userTestingNotes')}\n${item.userTestingNotes}`)
  if (item.prdNotes?.trim())            lines.push(`\n## Product Requirements Document${originSuffix(item, 'prdNotes')}\n${item.prdNotes}`)
  if (item.techSpecNotes?.trim())       lines.push(`\n## Technical Specification${originSuffix(item, 'techSpecNotes')}\n${item.techSpecNotes}`)

  return lines.join('\n')
}

// ── Problem Discovery AI payloads ────────────────────────────────────────────

export function buildFollowUpQuestionsPayload(item) {
  return {
    systemOverride: `You are an expert product researcher and problem discovery specialist. Your role is to identify the most important questions that need answering before any solution is designed.

Use chain-of-thought reasoning: work through the problem statement step by step, surfacing hidden assumptions, unstated constraints, and critical unknowns. Then crystallise that thinking into sharp, open-ended research questions.

Think through each of these lenses before writing your questions:
- WHO: Who exactly is the user? What makes their situation unique vs others who face similar friction?
- CURRENT STATE: What have they already tried? Why did those approaches fail?
- COST: What is the full cost of the problem — time, money, morale, downstream effects?
- IDEAL STATE: What does success look like from their perspective, in concrete terms?
- CONSTRAINTS: What organisational, technical, budget, or political constraints shape the problem?
- ASSUMPTIONS: What is the problem statement taking for granted that might not be true?
- BEHAVIOUR: What do users currently do (workarounds, hacks, avoidance)? Why?

Output ONLY a numbered list of 6–8 sharp, open-ended research questions. No preamble. No explanations. Just the questions.`,
    message: [`Problem Statement:\n${item.problemStatement}`, framingNote(item.stage1)].filter(Boolean).join('\n\n'),
  }
}

/** The framing, when there is one (user, 2026-12-04): the questions build on it, not on the statement alone. */
function framingNote(stage1) {
  if (!stage1 || typeof stage1 !== 'object') return ''
  const who = stage1.who && typeof stage1.who === 'object' ? stage1.who : {}
  const whyHow = stage1.whyHow && typeof stage1.whyHow === 'object' ? stage1.whyHow : {}
  const lines = [
    stage1.what && `What is broken: ${stage1.what}`,
    who.primary && `Who: ${who.primary}`,
    stage1.when && `When: ${stage1.when}`,
    stage1.where && `Where: ${stage1.where}`,
    (whyHow.rootCause ?? stage1.rootCause) && `Likely root cause: ${whyHow.rootCause ?? stage1.rootCause}`,
  ].filter(Boolean)
  return lines.length ? `Problem framing (the AI's first reading; ask questions that test it):\n${lines.join('\n')}` : ''
}

/** Competitive-research synthesis: grounded in live SearXNG results when
 *  available (cited [n]); model-memory additions must be labeled unverified.
 *  Zero results → the reply opens with an explicit no-web-data warning. */
export function buildCompetitiveResearchPayload(item, results) {
  const idea = [
    `Idea: ${item.conceptTitle || item.title}`,
    `Problem: ${item.problemStatement}`,
    item.wedge ? `Wedge: ${item.wedge}` : null,
  ].filter(Boolean).join('\n')
  const sourceBlock = results.length
    ? results.map((r, i) => `[${i + 1}] ${r.title} — ${r.url}${r.summary ? `\n    ${r.summary}` : ''}`).join('\n')
    : '(no web results available)'
  return {
    systemOverride:
      'You are a rigorous competitive-research analyst. Ground every claim in the numbered web results provided, citing them as [n]. ' +
      'Anything you add from your own knowledge MUST be suffixed "(unverified — model memory)". Never invent URLs or company names.' +
      (results.length === 0
        ? '\nNo web results were available. Begin your reply with this exact line: "⚠ No live web data — everything below is from model memory; verify before relying on it."'
        : ''),
    message: `${idea}\n\nWEB RESULTS:\n${sourceBlock}\n\nWrite markdown with these sections:\n` +
      '## Competitive Landscape — 3-6 competitors/alternatives: name, what it does, how it overlaps with this idea, and our differentiation\n' +
      '## Threats — the strongest reasons an incumbent wins anyway\n' +
      '## Openings — gaps none of them cover, tied to our wedge\n' +
      '## Sources — the numbered URLs you actually cited',
  }
}

export function buildProblemDiscoveryPayload(item) {
  const questions = item.followUpQuestions ?? ''
  return {
    systemOverride: `You are the primary target user described in the following problem statement. You are being interviewed by a product researcher. Answer each question candidly, specifically, and in depth — exactly as someone who lives this problem every day would answer.

Include:
- Concrete real-world details from your day-to-day experience
- Honest frustrations, including politically inconvenient truths
- Specific numbers, frequencies, and costs where you can
- What you've tried before and why it didn't work
- What a genuinely good solution would feel like to you

Do not be generic. Speak from lived experience. If you're not sure of a precise number, give a realistic range.`,
    message: `Problem Statement:\n${item.problemStatement}\n\nResearch Questions:\n${questions}\n\nPlease answer each question in order, clearly marking each answer (e.g. "Q1:" or "Answer 1:").`,
  }
}

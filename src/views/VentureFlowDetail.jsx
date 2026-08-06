// src/views/VentureFlowDetail.jsx
import { useState, useEffect, useRef, useMemo } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import {
  RefreshCw, Clock, Telescope, Clipboard, Check, Sparkles, Pencil, ChevronDown, ChevronRight,
  FileText, Download, LayoutDashboard, Lightbulb, SlidersHorizontal, Gauge, Zap,
  Users, FileCode2, BookOpen, HelpCircle, MessageSquare, Swords, Compass, Presentation,
} from 'lucide-react'
import Breadcrumb from '../components/ui/Breadcrumb.jsx'
import { loadItems, saveItem } from '../venture-flow/ventureFlowStorage.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'
import { buildEnhancePayload, buildVirtualUserTestingPayload, buildGeneratePRDPayload, buildGenerateTechSpecPayload } from '../venture-flow/sprintChatBridge.js'
import { streamChat } from '../lib/llm/ollama.js'
import { searchSearxng } from '../lib/search/searxng.js'
import { showToast } from '../notifications/toastStore.js'
import ChatMessage from '../components/chat/ChatMessage.jsx'
import TabBar from '../components/ui/TabBar.jsx'
import Scorecard from './components/Scorecard.jsx'
import BuildKitTab from '../venture-flow/BuildKitTab.jsx'
import ScoreAudit from './components/ScoreAudit.jsx'
import PainSolutionMap from './components/PainSolutionMap.jsx'
import FeasibilityTable from './components/FeasibilityTable.jsx'
import ScoreRing, { scoreColor } from './components/ScoreRing.jsx'
import FlowRing from '../components/moneyFlow/v2/FlowRing.jsx'
import {
  wedgeLabel, timeAgo, STATUS_BADGE, normalizeScoreEntry,
  pillarColor, computeVerdict, VERDICT_BADGE,
} from '../venture-flow/ventureFlowShared.js'
import {
  DISCOVERY_STAGES, parseIntentDiscovery, hasResearchContext,
  discoverySections, discoveryPreamble,
} from '../venture-flow/intentDiscovery.js'
import { DiscoveryExercise, DiscoveryFraming } from '../venture-flow/IntentDiscoveryView.jsx'
import { downloadDiscoveryHtml } from '../venture-flow/intentDiscoveryExport.js'
import { downloadDiscoverySvg } from '../venture-flow/intentDiscoverySvg.js'
import { downloadVentureFlowPptx } from '../venture-flow/ventureFlowPptx.js'
import { debounce } from '../lib/util/debounce.js'
import { usePublishFocus, usePublishViewState } from '../context/RouteContextProvider.jsx'

const TABS = [
  { id: 'overview',    label: 'Overview'    },
  { id: 'research',    label: 'Research'    },
  { id: 'discovery',   label: 'Intent-Driven Discovery' },
  { id: 'solutions',   label: 'Ideation'    },
  { id: 'feasibility', label: 'Feasibility' },
  { id: 'scorecard',   label: 'Scorecard'   },
  { id: 'report',      label: 'Report'      },
  { id: 'buildkit',    label: 'Build Kit'   },
]

// Map a tab to the stage key whose failure card belongs in that slot.
// Ideation merges the old Pain Map (stage2) + Solutions (stage3); its slot keys
// off stage3 (the later stage) but the tab renders both columns.
const TAB_STAGE = {
  solutions:   { key: 'stage3', n: 3, expected: 'Customer pain points and the solution concepts that address them.' },
  feasibility: { key: 'stage4', n: 4, expected: 'A weighted feasibility matrix.' },
  scorecard:   { key: 'stage5', n: 5, expected: 'A composite idea scorecard with pillar breakdown.' },
  report:      { key: 'stage6', n: 6, expected: 'A concept summary, 30-day plan, and assumptions.' },
}

// ── Per-stage failure card (§11) ────────────────────────────────────────────────

function StageFailureCard({ n, errorStatus, rawPreview, expected, missing, onRerun }) {
  const STATUS_MSG = {
    'model-incomplete': 'The model returned partial JSON — the output was cut off mid-generation. A rerun usually fixes this.',
    'parse-failed':     'The model output couldn\'t be parsed as valid JSON. A rerun with a larger model usually fixes this.',
    'missing':          `Stage ${n} didn't produce output on the last run.`,
  }
  const msg = missing
    ? `Stage ${n} didn't produce output on the last run.`
    : (STATUS_MSG[errorStatus] ?? `Parse status: ${errorStatus}`)

  return (
    <div className="rounded-xl p-5" style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.25)' }}>
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="text-[11px] font-semibold text-amber-400/80">Stage {n} incomplete</div>
        {onRerun && (
          <button
            onClick={onRerun}
            className="flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors flex-shrink-0"
            style={{ background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.28)', color: 'rgba(245,158,11,0.85)' }}
          >
            <RefreshCw size={10} />
            Rerun
          </button>
        )}
      </div>
      {expected && <div className="text-[12px] text-white/45 mb-1.5">Expected: {expected}</div>}
      <div className="text-[12px] text-white/55 mb-3">{msg}</div>
      {(missing || errorStatus) && (
        <div className="text-[11px] text-indigo-400/60">
          If this keeps happening, try a 7B+ model in <span className="text-indigo-400/80">Settings → System</span>.
        </div>
      )}
      {rawPreview && (
        <details className="mt-3">
          <summary className="text-[10px] text-white/25 cursor-pointer hover:text-white/40 transition-colors">Show raw output</summary>
          <pre className="text-[10px] text-white/30 font-mono bg-white/[0.03] rounded p-2 overflow-x-auto mt-2">{rawPreview}</pre>
        </details>
      )}
    </div>
  )
}

// ── Per-stage pending / loading card ────────────────────────────────────────────
// 'not-run' means a stage is pending — queued or actively generating — NOT failed.
// While the sprint runs we show animated progress; when idle we offer a Run CTA so
// the alarming amber failure card never appears for a stage that simply hasn't run.
function StageLoadingCard({ n, label, expected, active, progress, onRun }) {
  return (
    <div className="rounded-xl p-6" style={{ background: 'rgba(99,102,241,0.05)', border: '1px solid rgba(99,102,241,0.18)' }}>
      <div className="flex items-center gap-3.5 mb-5">
        {/* Spinner ring with stage number */}
        <div className="relative grid place-items-center w-10 h-10 flex-shrink-0">
          <span className="absolute inset-0 rounded-full border-2 border-indigo-400/15" />
          {active && <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-indigo-400 animate-spin" />}
          <span className="text-[11px] font-bold text-indigo-200/90">{n}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-white/85">{label}</div>
          <div className="text-[11px] text-indigo-300/70 truncate mt-0.5">
            {active ? (progress || 'Flow AI is generating this stage…') : 'Not generated yet — run the Innovation Sprint to build this stage.'}
          </div>
        </div>
        {!active && onRun && (
          <button
            onClick={onRun}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold flex-shrink-0 transition-transform hover:-translate-y-[1px]"
            style={{ background: 'linear-gradient(135deg, rgba(99,102,241,0.9) 0%, rgba(168,85,247,0.9) 100%)', color: '#fff', border: '1px solid rgba(255,255,255,0.18)' }}
          >
            <Zap size={12} aria-hidden="true" /> Run Innovation Sprint
          </button>
        )}
      </div>
      {/* Shimmer placeholders — animated house skeleton while active, static when idle */}
      <div className="space-y-2.5" aria-hidden="true">
        {[100, 86, 94, 70].map((w, i) => (
          <div
            key={i}
            className={active ? 'skeleton-bar skeleton-bar--sm' : 'rounded-md bg-white/[0.04] h-3'}
            style={{ width: `${w}%` }}
          />
        ))}
      </div>
      {expected && <div className="mt-5 text-[11px] text-white/30">Expected: {expected}</div>}
    </div>
  )
}

function scoreLabel(n) {
  if (n >= 75) return 'Strong concept'
  if (n >= 60) return 'Promising — needs sharpening'
  if (n >= 45) return 'Early stage — key gaps remain'
  return 'Needs significant rethinking'
}

// ── Pillar cylinders chart (shared with VentureFlow card) ─────────────────────

const PILLAR_ABBR = { Desirability: 'Des', Feasibility: 'Feas', Viability: 'Via', Defensibility: 'Def', Responsibility: 'Resp' }
const CYL_W = 22; const CYL_RY = 6; const CYL_G = 10; const CYL_MH = 52; const CYL_B = CYL_MH + CYL_RY + 4

function PillarCylindersChart({ pillars }) {
  const entries = pillars ? Object.entries(pillars) : []
  if (entries.length === 0) return null
  const totalW = entries.length * (CYL_W + CYL_G) - CYL_G
  const svgH   = CYL_B + CYL_RY + 16
  return (
    <div className="pt-3 border-t border-white/[0.06]">
      <div className="flex justify-center">
        <svg width={totalW} height={svgH} viewBox={`0 0 ${totalW} ${svgH}`}>
          {entries.map(([name, val], i) => {
            const score = typeof val?.score === 'number' ? val.score : 0
            const col   = pillarColor(score)
            const h     = Math.max(3, Math.round(CYL_MH * score / 10))
            const xOff  = i * (CYL_W + CYL_G)
            const cx    = xOff + CYL_W / 2
            const abbr  = PILLAR_ABBR[name] ?? name.slice(0, 4)
            return (
              <g key={name}>
                <rect x={xOff} y={CYL_B - CYL_MH} width={CYL_W} height={CYL_MH} fill={col} fillOpacity={0.08} />
                <ellipse cx={cx} cy={CYL_B - CYL_MH} rx={CYL_W / 2} ry={CYL_RY} fill={col} fillOpacity={0.10} />
                <ellipse cx={cx} cy={CYL_B} rx={CYL_W / 2} ry={CYL_RY} fill={col} fillOpacity={0.08} />
                <rect x={xOff} y={CYL_B - h} width={CYL_W} height={h} fill={col} fillOpacity={0.72} />
                <ellipse cx={cx} cy={CYL_B - h} rx={CYL_W / 2} ry={CYL_RY} fill={col} fillOpacity={0.95} />
                <text x={cx} y={CYL_B - h - CYL_RY - 2} textAnchor="middle" fontSize={8} fill={col} fillOpacity={0.9} fontWeight="600" fontFamily="inherit">{score}</text>
                <text x={cx} y={CYL_B + CYL_RY + 11} textAnchor="middle" fontSize={8} fill="rgba(255,255,255,0.4)" fontFamily="inherit">{abbr}</text>
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}

// ── Markdown summary builder (for the Report tab copy button) ────────────────────

/** Plain text from a markdown fragment — these panels render into <p>, not a
 *  markdown renderer, so emphasis markers would otherwise show as literal
 *  asterisks. */
function mdText(s) {
  return String(s ?? '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|\s)\*(\S[^*]*?)\*(?=\s|$)/g, '$1$2')
    .replace(/`(.+?)`/g, '$1')
    .trim()
}

/** Push a standalone markdown document one level down the heading tree so it
 *  nests under the report's own `##` sections. Its `# Title` line is dropped —
 *  the report already names the section. */
function demoteHeadings(md) {
  return String(md ?? '')
    .split(/\r?\n/)
    .filter((l) => !/^#\s+/.test(l))
    .map((l) => (/^#{2,5}\s+/.test(l) ? `#${l}` : l))
    .join('\n')
    .trim()
}

export function buildMarkdownSummary(item) {
  const lines = []
  const title = item.conceptTitle || item.title
  lines.push(`# ${title}`)
  if (item.compositeScore != null) lines.push(`\n**Composite Score:** ${item.compositeScore} / 100 — ${scoreLabel(item.compositeScore)}`)
  const verdictInfo = item.verdict
    ? { verdict: item.verdict, rationale: item.verdictRationale ?? '' }
    : computeVerdict(item)
  if (verdictInfo) lines.push(`**Verdict:** ${verdictInfo.verdict}${verdictInfo.rationale ? ` — ${verdictInfo.rationale}` : ''}`)
  if (item.wedge) lines.push(`**Wedge:** ${wedgeLabel(item.wedge)}`)
  lines.push(`\n## Problem\n${item.problemStatement || ''}`)

  if (item.shortSummary) lines.push(`\n## Summary\n${item.shortSummary}`)

  // Stage 1 — problem deconstruction highlights
  const s1 = item.stage1
  if (s1) {
    if (s1.who?.primary) lines.push(`\n## Target User\n${s1.who.primary}`)
    const rootCause = s1.whyHow?.rootCause ?? s1.rootCause
    if (rootCause) lines.push(`\n## Root Cause\n${rootCause}`)
    if (Array.isArray(s1.evidence) && s1.evidence.length) {
      lines.push('\n## Evidence')
      for (const e of s1.evidence) {
        if (!e) continue
        if (typeof e === 'string') { lines.push(`- ${e}`); continue }
        lines.push(`- ${e.claim ?? ''}${e.source ? ` _(source: ${e.source})_` : ''}`)
      }
    }
  }

  // Stage 2 — pain points
  if (Array.isArray(item.stage2) && item.stage2.length) {
    lines.push('\n## Pain Points')
    for (const p of item.stage2) {
      const sev = p.severity ? ` _(${p.severity})_` : ''
      lines.push(`- **${p.title}**${sev}${p.description ? ` — ${p.description}` : ''}`)
    }
  }

  // Stage 3 — solutions
  if (Array.isArray(item.stage3) && item.stage3.length) {
    lines.push('\n## Solution Concepts')
    for (const s of item.stage3) {
      lines.push(`- **${s.title}**${s.pitch ? ` — ${s.pitch}` : ''}`)
      if (s.v1Scope) lines.push(`  - v1 scope: ${s.v1Scope}`)
      if (s.successSignal) lines.push(`  - success signal: ${s.successSignal}`)
    }
  }

  // Stage 4 — feasibility
  if (Array.isArray(item.stage4) && item.stage4.length) {
    lines.push('\n## Feasibility')
    for (const f of item.stage4) {
      const eff = f.userScore ?? f.modelScore
      lines.push(`- ${f.name}: ${eff}/10 (weight ${f.weightPct}%)`)
    }
  }

  // Stage 5 — scorecard pillars (scores are on the 1–10 scale)
  const s5 = item.stage5
  if (s5?.pillars) {
    lines.push('\n## Scorecard Pillars')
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
    lines.push('\n## Recommended Next 30 Days')
    s6.next30Days.forEach((step, i) => lines.push(`${i + 1}. ${step}`))
  }
  const assumptions = Array.isArray(s6?.assumptions) ? s6.assumptions : (item.assumptions || [])
  if (assumptions.length) {
    lines.push('\n## Assumptions')
    for (const a of assumptions) lines.push(`- ${a}`)
  }

  // Discovery + research. These are full markdown documents with their own
  // heading tree, so demote them to sit under this report's ## sections rather
  // than competing with them.
  if (item.intentDiscovery?.trim()) {
    lines.push('\n## Intent-Driven Discovery')
    lines.push('_The request pressure-tested before scoping: the intent beneath it, the boundaries that must hold, and what the solution sets in motion. Where this conflicts with the problem statement above, this supersedes it._')
    lines.push(demoteHeadings(item.intentDiscovery))
  }
  if (item.competitiveResearch?.trim()) {
    lines.push('\n## Competitive Research')
    lines.push('_Synthesised from live web results; [n] markers refer to the source list at the end of this section. Anything drawn from model memory is labelled unverified._')
    lines.push(demoteHeadings(item.competitiveResearch))
  }

  // Report tab generated content
  if (item.aiConcept?.trim())           lines.push(`\n## AI Enhanced Concept\n${item.aiConcept}`)
  if (item.userTestingNotes?.trim())    lines.push(`\n## Virtual User Testing\n${item.userTestingNotes}`)
  if (item.prdNotes?.trim())            lines.push(`\n## Product Requirements Document\n${item.prdNotes}`)
  if (item.techSpecNotes?.trim())       lines.push(`\n## Technical Specification\n${item.techSpecNotes}`)

  return lines.join('\n')
}

// ── Problem Discovery AI payloads ────────────────────────────────────────────

function buildFollowUpQuestionsPayload(item) {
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
    message: `Problem Statement:\n${item.problemStatement}`,
  }
}

/** Competitive-research synthesis: grounded in live SearXNG results when
 *  available (cited [n]); model-memory additions must be labeled unverified.
 *  Zero results → the reply opens with an explicit no-web-data warning. */
function buildCompetitiveResearchPayload(item, results) {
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

function buildProblemDiscoveryPayload(item) {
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

// ── Stage 1 — Problem Deconstruction panel (Overview tab) ────────────────────
// Renders the who/what/when/where + 5-whys + root cause + evidence that the
// sprint generates in stage 1. This data used to be stored but never shown.

function Stage1Field({ label, children }) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-1">{label}</div>
      <div className="text-[12px] text-white/65 leading-relaxed">{children}</div>
    </div>
  )
}

function Stage1OverviewPanel({ stage1 }) {
  const [open, setOpen] = useState(true)
  if (!stage1 || typeof stage1 !== 'object') return null

  const who       = stage1.who && typeof stage1.who === 'object' ? stage1.who : {}
  const adjacent  = Array.isArray(who.adjacent) ? who.adjacent.filter(Boolean) : []
  const whyHow    = stage1.whyHow && typeof stage1.whyHow === 'object' ? stage1.whyHow : {}
  const fiveWhys  = Array.isArray(whyHow.fiveWhys)
    ? whyHow.fiveWhys
    : (Array.isArray(stage1.fiveWhys) ? stage1.fiveWhys : [])
  const rootCause = whyHow.rootCause ?? stage1.rootCause ?? null
  const evidence  = Array.isArray(stage1.evidence) ? stage1.evidence.filter(Boolean) : []

  const hasAnything = who.primary || stage1.what || stage1.when || stage1.where
    || fiveWhys.length > 0 || rootCause || evidence.length > 0
  if (!hasAnything) return null

  return (
    <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
      {/* Collapsible header */}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 text-left group"
      >
        <FileText size={11} className="text-teal-400/60 flex-shrink-0" aria-hidden="true" />
        <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25 group-hover:text-white/45 transition-colors">
          Problem Deconstruction
        </span>
        <span className="ml-auto text-white/25 group-hover:text-white/50 transition-colors">
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </span>
      </button>

      {open && (
        <div className="mt-4 space-y-5">
          {/* What — full width */}
          {stage1.what && (
            <Stage1Field label="What's broken">{stage1.what}</Stage1Field>
          )}

          {/* Who / When / Where */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {who.primary && (
              <Stage1Field label="Who (v1 user)">
                {who.primary}
                {adjacent.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {adjacent.map((a, i) => (
                      <span
                        key={i}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] text-white/45 border border-white/[0.08]"
                      >
                        {String(a)}
                      </span>
                    ))}
                  </div>
                )}
              </Stage1Field>
            )}
            {stage1.when && <Stage1Field label="When">{stage1.when}</Stage1Field>}
            {stage1.where && <Stage1Field label="Where">{stage1.where}</Stage1Field>}
          </div>

          {/* Five whys + root cause */}
          {(fiveWhys.length > 0 || rootCause) && (
            <div className="rounded-xl p-4" style={{ background: 'rgba(99,102,241,0.05)', border: '1px solid rgba(99,102,241,0.15)' }}>
              {fiveWhys.length > 0 && (
                <>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300/50 mb-2">Five Whys</div>
                  <ol className="space-y-1.5 mb-3">
                    {fiveWhys.map((w, i) => (
                      <li key={i} className="flex items-start gap-2.5 text-[12px] text-white/60 leading-relaxed">
                        <span className="text-[10px] font-bold text-indigo-300/60 tabular-nums flex-shrink-0 mt-0.5 w-3">{i + 1}</span>
                        {String(w)}
                      </li>
                    ))}
                  </ol>
                </>
              )}
              {rootCause && (
                <div className="pt-3" style={{ borderTop: fiveWhys.length ? '1px solid rgba(99,102,241,0.12)' : 'none' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300/60 mb-1">Root Cause</div>
                  <div className="text-[12px] text-white/75 leading-relaxed font-medium">{rootCause}</div>
                </div>
              )}
            </div>
          )}

          {/* Evidence */}
          {evidence.length > 0 && (
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-2">Evidence</div>
              <ul className="space-y-2">
                {evidence.map((e, i) => {
                  const claim  = typeof e === 'string' ? e : (e.claim ?? '')
                  const source = typeof e === 'object' ? (e.source ?? null) : null
                  if (!claim && !source) return null
                  return (
                    <li key={i} className="flex items-start gap-2 text-[12px]">
                      <span className="text-teal-400/50 flex-shrink-0 mt-0.5">▪</span>
                      <div className="min-w-0">
                        <span className="text-white/65 leading-relaxed">{claim}</span>
                        {source && <span className="text-white/30 text-[11px]"> — {source}</span>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Isometric disc score chart ────────────────────────────────────────────────

function IsometricDiscScore({ score, size = 80 }) {
  // Renders the Flow Ring (full variant) with the score overlaid. Larger sizes
  // get the large ring (idea card); smaller sizes get the small ring (overview).
  const s = Math.round(Math.max(0, Math.min(100, score ?? 0)))
  const ringSize = size >= 130 ? 'lg' : 'sm'
  const ringColor = s >= 75 ? 'teal' : s >= 60 ? 'lavender' : s >= 45 ? 'magenta' : 'rose'
  const font = ringSize === 'lg' ? 'text-[34px]' : 'text-xl'
  return (
    <div className="relative grid place-items-center" style={{ flexShrink: 0 }}>
      <FlowRing variant="full" value={s} size={ringSize} color={ringColor} ariaLabel={`Score ${s} of 100`} />
      <span className={`pointer-events-none absolute font-bold text-white/90 ${font}`}>{s}</span>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function VentureFlowDetail() {
  const { id }   = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const [item, setItem]               = useState(null)
  const [tab, setTab]                 = useState('overview')
  const [running, setRunning]         = useState(false)
  const [progressMsg, setProgressMsg] = useState('')
  const [copied, setCopied]           = useState(false)
  const [editingProblem, setEditingProblem] = useState(false)
  const [editedProblem,  setEditedProblem]  = useState('')
  const [exporting, setExporting]     = useState(false)
  const [exportingPptx, setExportingPptx] = useState(false)
  const abortRef = useRef(null)
  const [generatingField, setGeneratingField] = useState(null)
  /** Non-null after a generation fails: { field, message }. Rendered as a
   *  visible banner — a thrown streamChat used to reset the UI silently,
   *  which reads as "the button does nothing". */
  const [generateError, setGenerateError] = useState(null)
  const generateAbortRef = useRef(null)
  const [whyScoreOpen, setWhyScoreOpen] = useState(false)

  usePublishFocus({
    type: item ? 'venture' : null,
    id: item?.id ?? id ?? null,
    label: item?.name ?? item?.title ?? null,
    snippet: (item?.problem ?? item?.description ?? '').slice(0, 200) || null,
  }, [item?.id])

  usePublishViewState({
    activeTab: tab,
    stage: item?.currentStage ?? null,
  }, [tab, item?.id])

  // Abort any in-flight run or generation when the component unmounts
  useEffect(() => {
    return () => { abortRef.current?.abort(); generateAbortRef.current?.abort() }
  }, [])

  useEffect(() => {
    let cancelled = false
    loadItems()
      .then((items) => {
        if (cancelled) return
        const found = items.find((x) => x.id === id)
        if (!found) { navigate('/venture-flow', { replace: true }); return }
        setItem(found)
      })
      .catch(() => { if (!cancelled) navigate('/venture-flow', { replace: true }) })
    return () => { cancelled = true }
  }, [id, navigate])

  function reload() {
    loadItems()
      .then((items) => {
        const found = items.find((x) => x.id === id)
        if (found) setItem({ ...found })
      })
      .catch(() => {})
  }

  // baseItem allows callers to pass an updated item directly (e.g. after an
  // in-place problem-statement edit) without depending on React state having
  // flushed before the async call begins.
  async function handleRerun(baseItem) {
    const base = baseItem ?? item
    if (running || !base) return
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setRunning(true)
    setTab('overview')

    // C1: Don't wipe prior stage data before the new run finishes.
    // Keep existing stage cards visible (subtly faded by the 'running' state) until
    // each stage is overwritten in place. If the run fails partway, the user still
    // has the previous complete data for the stages not yet rerun.
    const reset = {
      ...base,
      status:    'running',
      runLogs:   ['Starting analysis…'],
      updatedAt: new Date().toISOString(),
      error:     null,
      legacy:    undefined,   // clear any legacy field that migrateV1ToV2 may have added
    }
    await saveItem(reset)
    setItem(reset)

    let succeeded = false
    try {
      await runVentureFlow(reset, (msg) => { setProgressMsg(msg); reload() }, ctrl.signal)
      succeeded = true
    } catch (err) {
      // Runner persists the error to the item in storage; also surface it here
      // so the user gets feedback even if they're not watching the overview tab.
      const isAbort = err?.name === 'AbortError'
      if (!isAbort) {
        const msg = err?.message ?? 'Analysis failed'
        showToast(msg, 'error')
      }
    } finally {
      setRunning(false)
      setProgressMsg('')
      abortRef.current = null
      reload()
      if (succeeded) showToast('Innovation Sprint complete!', 'success')
    }
  }

  function startEditProblem() {
    setEditedProblem(item.problemStatement ?? '')
    setEditingProblem(true)
  }

  function cancelEditProblem() {
    setEditingProblem(false)
    setEditedProblem('')
  }

  // andRerun = true: persist edited text then immediately re-run the analysis.
  async function saveProblem(andRerun = false) {
    const trimmed = editedProblem.trim()
    if (!trimmed || !item) return
    const updated = { ...item, problemStatement: trimmed }
    await saveItem(updated)   // S3: must complete before handleRerun reads storage
    setItem(updated)
    setEditingProblem(false)
    if (andRerun) await handleRerun(updated)
  }

  // FeasibilityTable onChange — debounced so rapid edits produce one write.
  // S3: fire-and-forget was firing one PUT per click; 250ms debounce collapses bursts.
  const debouncedSaveFactors = useMemo(
    () => debounce((updated) => { saveItem(updated) }, 250),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  )

  function handleFactorsChange(updatedFactors) {
    if (!item) return
    const updated = { ...item, stage4: updatedFactors, updatedAt: new Date().toISOString() }
    setItem(updated)
    debouncedSaveFactors(updated)
  }

  // PainSolutionMap — user-added pain points
  async function handleAddPain(newPain) {
    if (!item) return
    const updated = {
      ...item,
      stage2:    [...(Array.isArray(item.stage2) ? item.stage2 : []), newPain],
      updatedAt: new Date().toISOString(),
    }
    setItem(updated)
    await saveItem(updated)
  }

  // PainSolutionMap — user-added solutions
  async function handleAddSolution(newSolution) {
    if (!item) return
    const updated = {
      ...item,
      stage3:    [...(Array.isArray(item.stage3) ? item.stage3 : []), newSolution],
      updatedAt: new Date().toISOString(),
    }
    setItem(updated)
    await saveItem(updated)
  }

  // ── AI Concept notes (editable, auto-saved) ───────────────────────────────
  const [aiConcept, setAiConcept] = useState('')
  useEffect(() => { if (item) setAiConcept(item.aiConcept ?? '') }, [item?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const debouncedSaveAiConcept = useMemo(() => debounce((u) => saveItem(u), 600), []) // eslint-disable-line react-hooks/exhaustive-deps
  function handleAiConceptChange(text) {
    if (!item) return
    setAiConcept(text)
    const updated = { ...item, aiConcept: text, updatedAt: new Date().toISOString() }
    setItem(updated)
    debouncedSaveAiConcept(updated)
  }

  // ── Generated report fields (Virtual User Testing / PRD / Tech Spec) ──────
  const [userTestingNotes, setUserTestingNotes] = useState('')
  const [prdNotes,         setPrdNotes]         = useState('')
  const [techSpecNotes,    setTechSpecNotes]    = useState('')

  useEffect(() => {
    if (!item) return
    setUserTestingNotes(item.userTestingNotes ?? '')
    setPrdNotes(item.prdNotes ?? '')
    setTechSpecNotes(item.techSpecNotes ?? '')
  }, [item?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const debouncedSaveReport = useMemo(() => debounce((u) => saveItem(u), 600), []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Follow Up Questions + Problem Discovery + Competitive Research ────────
  const [followUpQuestions,   setFollowUpQuestions  ] = useState('')
  const [problemDiscovery,    setProblemDiscovery   ] = useState('')
  const [competitiveResearch, setCompetitiveResearch] = useState('')
  const [intentDiscovery,     setIntentDiscovery    ] = useState('')

  useEffect(() => {
    if (!item) return
    setFollowUpQuestions(item.followUpQuestions ?? '')
    setProblemDiscovery(item.problemDiscovery   ?? '')
    setCompetitiveResearch(item.competitiveResearch ?? '')
    setIntentDiscovery(item.intentDiscovery ?? '')
  }, [item?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Competitive research: gather live SearXNG results first (best-effort —
   *  unreachable search falls through to the labeled model-memory path), then
   *  stream the synthesis through the shared generateInto machinery. */
  async function generateCompetitiveResearch() {
    if (!item) return
    let results = []
    try {
      const base = (item.conceptTitle || item.title || '').trim()
      const probFrag = (item.problemStatement || '').split(/[.\n]/)[0].slice(0, 90).trim()
      const queries = [
        base ? `${base} competitors alternatives` : null,
        probFrag.length > 8 ? `${probFrag} software tools` : null,
      ].filter(Boolean)
      const settled = await Promise.allSettled(queries.map((q) => searchSearxng(q, 8)))
      const merged = settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : []))
      const seen = new Set()
      results = merged.filter((r) => {
        if (!r?.url || seen.has(r.url)) return false
        seen.add(r.url)
        return true
      }).slice(0, 10)
    } catch { /* SearXNG unreachable — labeled fallback */ }
    generateInto('competitiveResearch', setCompetitiveResearch, buildCompetitiveResearchPayload(item, results))
  }

  /** Intent-driven discovery — four sequential calls, one per exercise.
   *
   *  A single call could not do this: the combined prompt measured 3,888 tokens
   *  against the 4,096 ceiling, leaving ~200 for the answer, and Ollama evicts
   *  the OLDEST tokens when the window fills — so the "never invent facts / no
   *  generic anti-goals" rules were dropped before generation began. Splitting
   *  gives each exercise its own instruction budget AND enforces the framework
   *  order structurally: each stage receives the previous stage's output. */
  const [discoveryStage, setDiscoveryStage] = useState(null)

  async function generateIntentDiscovery() {
    if (!item) return
    generateAbortRef.current?.abort()
    const ctrl = new AbortController()
    generateAbortRef.current = ctrl
    setGeneratingField('intentDiscovery')
    setGenerateError(null)

    const baseItem = item
    const title = `# Intent-Driven Discovery: ${item.conceptTitle || item.title || 'Request'}\n\n`
    let doc = title
    setIntentDiscovery(doc)

    try {
      for (const [i, stage] of DISCOVERY_STAGES.entries()) {
        if (ctrl.signal.aborted) break
        setDiscoveryStage({ n: i + 1, of: DISCOVERY_STAGES.length, label: stage.label })

        const priorMarkdown = doc.slice(title.length)
        const { systemOverride, message } = stage.payload(baseItem, priorMarkdown)
        const messages = [
          { role: 'system', content: systemOverride },
          { role: 'user',   content: message },
        ]

        let stageText = ''
        for await (const chunk of streamChat(messages, { signal: ctrl.signal })) {
          if (ctrl.signal.aborted) break
          stageText += chunk
          setIntentDiscovery(doc + stageText)
        }
        if (!stageText.trim() && !ctrl.signal.aborted) {
          throw new Error(`No response from the local AI on the "${stage.label}" step — Ollama looks offline or the model failed to load`)
        }
        doc += `${stageText.trim()}\n\n`
        setIntentDiscovery(doc)
      }
    } catch (err) {
      if (!ctrl.signal.aborted) setGenerateError({ field: 'intentDiscovery', message: String(err?.message ?? err) })
    } finally {
      setGeneratingField(null)
      setDiscoveryStage(null)
      generateAbortRef.current = null
      // Persist whatever completed — a stopped run keeps its finished exercises.
      if (doc.trim() !== title.trim()) {
        const saved = { ...baseItem, intentDiscovery: doc.trim(), updatedAt: new Date().toISOString() }
        setItem(saved)
        await saveItem(saved)
      }
    }
  }

  // Staged-flow autostart: when opened via "Run Venture Flow" (?run=questions),
  // generate Follow-Up Questions once, then drop the param so a refresh won't
  // retrigger it. Ref guard survives React StrictMode's double effect invoke.
  const autoRunRef = useRef(false)
  useEffect(() => {
    if (!item || autoRunRef.current) return
    if (searchParams.get('run') !== 'questions') return
    autoRunRef.current = true
    setSearchParams({}, { replace: true })
    if (!(item.followUpQuestions ?? '').trim()) {
      generateInto('followUpQuestions', setFollowUpQuestions, buildFollowUpQuestionsPayload(item))
    }
  }, [item?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const debouncedSaveDiscovery = useMemo(() => debounce((u) => saveItem(u), 600), []) // eslint-disable-line react-hooks/exhaustive-deps

  function handleDiscoveryFieldChange(field, setter, text) {
    if (!item) return
    setter(text)
    const updated = { ...item, [field]: text, updatedAt: new Date().toISOString() }
    setItem(updated)
    debouncedSaveDiscovery(updated)
  }

  function handleReportFieldChange(field, setter, text) {
    if (!item) return
    setter(text)
    const updated = { ...item, [field]: text, updatedAt: new Date().toISOString() }
    setItem(updated)
    debouncedSaveReport(updated)
  }

  // Stream an LLM response directly into a report textarea field.
  // fieldKey must match the key used in ventureFlowStorage (e.g. 'aiConcept').
  async function generateInto(fieldKey, setter, payload) {
    if (!item) return
    generateAbortRef.current?.abort()
    const ctrl = new AbortController()
    generateAbortRef.current = ctrl
    setGeneratingField(fieldKey)
    setGenerateError(null)
    const baseItem = item  // snapshot — stable for the lifetime of this call

    setter('')
    setItem({ ...baseItem, [fieldKey]: '', updatedAt: new Date().toISOString() })

    const messages = [
      { role: 'system', content: payload.systemOverride },
      { role: 'user',   content: payload.message },
    ]

    let accumulated = ''
    try {
      for await (const chunk of streamChat(messages, { signal: ctrl.signal })) {
        if (ctrl.signal.aborted) break
        accumulated += chunk
        setter(accumulated)
      }
    } catch (err) {
      // 503 Ollama-busy throws; surface it — a silent reset reads as a dead button.
      if (!ctrl.signal.aborted) {
        setGenerateError({ field: fieldKey, message: String(err?.message ?? err) })
      }
    } finally {
      setGeneratingField(null)
      generateAbortRef.current = null
      // streamChat's contract: network/HTTP failures RETURN silently — empty
      // output without a user abort IS the failure signal. Surface it.
      if (!accumulated && !ctrl.signal.aborted) {
        setGenerateError(prev => prev ?? {
          field: fieldKey,
          message: 'No response from the local AI — Ollama looks offline or the model failed to load',
        })
      }
      if (accumulated) {
        const saved = { ...baseItem, [fieldKey]: accumulated, updatedAt: new Date().toISOString() }
        setItem(saved)
        await saveItem(saved)
      }
    }
  }

  async function handleCopySummary() {
    if (!item) return
    const text = buildMarkdownSummary(item)
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // M5: clipboard blocked (Safari iOS, insecure origin, iframe, missing permission).
      // Surface the text in a selectable toast so the user can still copy manually.
      showToast({
        severity: 'info',
        title: 'Clipboard blocked',
        body: 'Your browser blocked auto-copy. Open the report tab and select the text manually, or use the Export PDF button.',
      })
    }
  }

  async function handleExportPptx() {
    if (!item || exportingPptx) return
    setExportingPptx(true)
    try {
      await downloadVentureFlowPptx(item, buildMarkdownSummary(item))
      showToast({ kind: 'success', title: 'Deck ready', body: 'The PowerPoint report has been downloaded.' })
    } catch (err) {
      showToast({ kind: 'error', title: 'Deck export failed', body: err?.message ?? String(err) })
    } finally {
      setExportingPptx(false)
    }
  }

  async function handleExportPDF() {
    if (!item || exporting) return
    setExporting(true)
    try {
      const md    = buildMarkdownSummary(item)
      const title = item.conceptTitle || item.title || 'Sprint Report'

      // ── Inline markdown → HTML converter ────────────────────────────────────
      // Handles what buildMarkdownSummary emits, which since the discovery and
      // competitive-research sections were added includes TABLES (the anti-goal
      // guardrail grid, research source lists) and bullets nested more than one
      // level deep (the futures wheel's 1st/2nd/3rd-order chains). Both used to
      // fall through to <p> and print as raw pipe characters.
      function mdToHtml(src) {
        const esc    = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        const inline = (s) => esc(s)
          .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
          .replace(/_\((.+?)\)_/g,   '<em>($1)</em>')
          .replace(/\*(.+?)\*/g,      '<em>$1</em>')
          .replace(/`(.+?)`/g,        '<code>$1</code>')

        const isTableRow = (l) => /^\s*\|.*\|\s*$/.test(l)
        const isDivider  = (l) => /^\s*\|[\s:|-]+\|\s*$/.test(l)
        const cellsOf    = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())

        const lines = src.split('\n')
        let out = ''; let listTag = null; const items = []

        function flushList() {
          if (!listTag) return
          out += `<${listTag}>${items.join('')}</${listTag}>`
          listTag = null; items.length = 0
        }

        for (let i = 0; i < lines.length; i++) {
          const raw = lines[i]

          // Tables: a run of pipe rows, optionally with a header divider.
          if (isTableRow(raw)) {
            flushList()
            const block = []
            while (i < lines.length && isTableRow(lines[i])) block.push(lines[i++])
            i--
            const hasHeader = block.length > 1 && isDivider(block[1])
            const head = hasHeader ? block[0] : null
            const body = block.filter((l, n) => !isDivider(l) && !(hasHeader && n === 0))
            let html = '<table>'
            if (head) html += `<thead><tr>${cellsOf(head).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>`
            html += `<tbody>${body.map((r) => `<tr>${cellsOf(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
            out += html
            continue
          }

          if (raw.startsWith('#### ')) { flushList(); out += `<h4>${inline(raw.slice(5))}</h4>`; continue }
          if (raw.startsWith('### '))  { flushList(); out += `<h3>${inline(raw.slice(4))}</h3>`; continue }
          if (raw.startsWith('## '))   { flushList(); out += `<h2>${inline(raw.slice(3))}</h2>`; continue }
          if (raw.startsWith('# '))    { flushList(); out += `<h1>${inline(raw.slice(2))}</h1>`; continue }

          // Lists at any indent depth — indent drives the left margin so the
          // futures wheel's causal nesting survives into print.
          const liM = raw.match(/^(\s*)(?:[-*]|\d+\.)\s+(.+)$/)
          if (liM) {
            const depth  = Math.floor(liM[1].length / 2)
            const ordered = /^\s*\d+\./.test(raw)
            const tag    = ordered ? 'ol' : 'ul'
            if (listTag !== tag) { flushList(); listTag = tag }
            const style = depth > 0 ? ` style="margin-left:${depth * 1.4}em"` : ''
            items.push(`<li${style}>${inline(liM[2])}</li>`)
            continue
          }

          flushList()
          out += raw.trim() === '' ? '<div style="height:10px"></div>' : `<p>${inline(raw)}</p>`
        }
        flushList()
        return out
      }

      const bodyHtml = mdToHtml(md)

      // Build the full HTML document. The auto-print listener fires once
      // fonts/layout are ready so the user sees the print dialog immediately.
      const parts = [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '<meta charset="utf-8">',
        `<title>${title}</title>`,
        '<style>',
        '* { box-sizing: border-box; margin: 0; padding: 0 }',
        'body { font-family: Georgia, serif; font-size: 13px; line-height: 1.75; color: #1a1a1a; max-width: 720px; margin: 40px auto; padding: 0 24px }',
        'h1 { font-size: 24px; font-weight: 700; border-bottom: 2px solid #222; padding-bottom: 10px; margin-bottom: 22px }',
        'h2 { font-size: 16px; font-weight: 700; border-bottom: 1px solid #ddd; padding-bottom: 4px; margin: 26px 0 10px }',
        'h3 { font-size: 14px; font-weight: 600; color: #444; margin: 18px 0 6px }',
        'h4 { font-size: 12.5px; font-weight: 600; color: #555; margin: 14px 0 4px }',
        'p  { margin: 6px 0 }',
        'ul, ol { margin: 4px 0 10px 22px }',
        'li { margin: 3px 0 }',
        'strong { font-weight: 600 }',
        'code { font-family: "SF Mono", Consolas, monospace; font-size: 11.5px; background: #f4f4f4; padding: 1px 4px; border-radius: 3px }',
        'table { border-collapse: collapse; width: 100%; margin: 10px 0 14px; font-size: 11.5px }',
        'th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; vertical-align: top }',
        'th { background: #f2f2f2; font-weight: 600 }',
        'tbody tr:nth-child(even) { background: #fafafa }',
        '@media print { body { margin: 20px auto } h2 { page-break-after: avoid } table, tr { page-break-inside: avoid } }',
        '</style>',
        '</head>',
        `<body>${bodyHtml}</body>`,
        '</html>',
      ]
      const html = parts.join('\n')

      // Use a Blob URL so no document.write() is needed
      const blob    = new Blob([html], { type: 'text/html' })
      const blobUrl = URL.createObjectURL(blob)
      const win     = window.open(blobUrl, '_blank', 'width=860,height=960,scrollbars=yes')
      if (!win) {
        URL.revokeObjectURL(blobUrl)
        showToast({ severity: 'info', title: 'Pop-up blocked', body: 'Allow pop-ups for this site, then try again.' })
        return
      }
      // Revoke after the browser has had enough time to load the page
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
      showToast({ severity: 'success', title: 'Print / Save as PDF', body: 'Use your browser\'s print dialog to save as PDF.' })
    } catch (err) {
      showToast({ severity: 'error', title: 'Export failed', body: err?.message ?? 'Could not generate the report.' })
    } finally {
      setExporting(false)
    }
  }

  if (!item) return null

  // Problem Discovery gate — other tabs are locked until discovery is complete.
  const discoveryDone = !!(item.problemDiscovery ?? problemDiscovery)?.trim()
  // Backward-compat: sprints created before the staged flow already have stage
  // output and must stay fully accessible even without Problem Discovery.
  const sprintHasOutput = item.status === 'complete' || item.status === 'partial'
    || item.stage2 != null || item.stage5 != null
  const tabsUnlocked = discoveryDone || sprintHasOutput

  const badge       = STATUS_BADGE[item.status] ?? STATUS_BADGE.draft
  // Stored verdict wins; older sprints without one get it computed on the fly.
  const verdictInfo = item.verdict
    ? { verdict: item.verdict, rationale: item.verdictRationale ?? '' }
    : computeVerdict(item)
  const verdictBadge = verdictInfo ? VERDICT_BADGE[verdictInfo.verdict] : null
  const stageErrors = item.stageErrors ?? {}
  const stageRaw    = item.stageRaw ?? {}
  const s6          = item.stage6
  const s6Assumptions = Array.isArray(s6?.assumptions) && s6.assumptions.length
    ? s6.assumptions
    : (item.assumptions || [])

  // Sprint progress context — drives the pending/loading cards on stage tabs.
  const sprintRunning = running || item.status === 'running'
  const liveProgress  = progressMsg || (item.runLogs?.length ? item.runLogs[item.runLogs.length - 1] : '')

  // Helper: should this tab slot show a pending/loading card?
  // 'not-run' = the stage is queued or actively generating, not a failure.
  function stagePending(tabId) {
    const meta = TAB_STAGE[tabId]
    if (!meta) return false
    if (item[meta.key] != null) return false          // already produced — show content
    if (sprintRunning) return true                     // actively generating
    return stageErrors[meta.key] === 'not-run'         // queued, sprint not yet run
  }

  // Helper: should this tab slot show a failure card instead of its content?
  function stageFailedFor(tabId) {
    const meta = TAB_STAGE[tabId]
    if (!meta) return null

    const errStatus = stageErrors[meta.key]
    const stageVal  = item[meta.key]

    // Explicit failure recorded by the runner — definitely show the failure card.
    // 'not-run' is pending (handled by stagePending), so it is NOT a failure here.
    if (typeof errStatus === 'string' && errStatus.length && errStatus !== 'not-run') return meta

    // Item claims to be complete but the stage payload is missing.
    // This is the "storage dropped my data" or "rerun half-finished" case.
    // Show the failure card so the user sees something actionable instead
    // of "No X yet" — that empty-state should only appear for drafts.
    if (item.status === 'complete' && stageVal == null) {
      return { ...meta, missing: true }
    }

    return null
  }

  return (
    <div className="px-6 py-6">

      {/* ── Breadcrumb ── */}
      <div className="mb-3">
        <Breadcrumb
          items={[
            { label: 'Venture Flow', to: '/venture-flow' },
            { label: item.conceptTitle || item.title, current: true },
          ]}
        />
      </div>

      {/* ── Hero ── */}
      <div className="flex items-start gap-3 mb-5">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <h1 className="text-[17px] font-semibold truncate">{item.conceptTitle || item.title}</h1>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
              style={{ background: badge.bg, color: badge.color, border: `1px solid ${badge.border}` }}>
              {badge.label}
            </span>
            {item.wedge && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded flex-shrink-0"
                style={{ background: 'rgba(99,102,241,0.1)', color: 'var(--color-info)', border: '1px solid rgba(99,102,241,0.2)' }}>
                {wedgeLabel(item.wedge)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 text-[10px] text-white/20 mt-1">
            <Clock size={9} /> Run {timeAgo(item.updatedAt || item.createdAt)}
          </div>
          {item.shortSummary && (
            <p className="text-[12px] text-white/45 leading-relaxed mt-2">{item.shortSummary}</p>
          )}
        </div>

        <div className="flex items-center gap-2 flex-shrink-0 mt-0.5">
          <button
            onClick={() => handleRerun()}
            disabled={running}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-40 transition-opacity"
            style={{
              background: 'rgba(13,148,136,0.15)',
              border:     '1px solid rgba(45,212,191,0.25)',
              color:      'var(--color-success)',
            }}
          >
            <RefreshCw size={12} className={running ? 'animate-spin' : ''} />
            {running ? 'Running…' : 'Rerun'}
          </button>

          {item.status === 'complete' && (
            <>
              <button
                onClick={handleExportPDF}
                disabled={exporting}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-40 transition-opacity"
                style={{ background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.75)', border: '1px solid rgba(255,255,255,0.15)' }}
                title="Export this sprint as a PDF"
              >
                {exporting ? <RefreshCw size={12} className="animate-spin" /> : <Download size={12} />}
                {exporting ? 'Exporting…' : 'Export PDF'}
              </button>
              <button
                onClick={handleExportPptx}
                disabled={exportingPptx}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-40 transition-opacity"
                style={{ background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.75)', border: '1px solid rgba(255,255,255,0.15)' }}
                title="Export this report as a PowerPoint deck — same content as the PDF, one section per slide"
              >
                {exportingPptx ? <RefreshCw size={12} className="animate-spin" /> : <Presentation size={12} />}
                {exportingPptx ? 'Building…' : 'Export PPTX'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* ── Tab strip — non-overview tabs locked until Problem Discovery is done ── */}
      <TabBar
        tabs={TABS.map(t => (t.id === 'overview' || t.id === 'research' || t.id === 'discovery') ? t : { ...t, disabled: !tabsUnlocked })}
        value={tab}
        onChange={setTab}
        className="mb-6"
      />

      {/* ── Generation failure banner — visible on every tab ── */}
      {generateError && (
        <div
          className="flex items-start gap-2.5 rounded-xl p-3.5 mb-5"
          style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}
        >
          <div className="flex-1 min-w-0">
            <div className="text-[12px] font-semibold" style={{ color: 'rgba(252,165,165,0.95)' }}>
              Flow.AI generation failed
            </div>
            <div className="text-[11px] mt-1 leading-relaxed" style={{ color: 'rgba(255,255,255,0.55)' }}>
              {generateError.message} — check that Ollama is running (Knowledge Base → Overview → AI Engine), then try again.
            </div>
          </div>
          <button
            onClick={() => setGenerateError(null)}
            className="flex-shrink-0 text-[13px] leading-none"
            style={{ color: 'rgba(255,255,255,0.40)', background: 'none', border: 'none', cursor: 'pointer' }}
          >
            ×
          </button>
        </div>
      )}

      {/* ── Tab content ── */}

      {/* Overview */}
      {tab === 'overview' && (
        <div className="space-y-5">
          {/* Legacy banner */}
          {item.legacy && (
            <div className="rounded-xl p-4" style={{ background: 'rgba(99,102,241,0.07)', border: '1px solid rgba(99,102,241,0.2)' }}>
              <div className="text-[12px] text-indigo-300/80 mb-1 font-medium">Legacy sprint — re-run for full report</div>
              <div className="text-[11px] text-white/40">This sprint was run before the Innovation Sprint update. Click Rerun to regenerate all 6 stages.</div>
              {item.legacy?.markdownOutput && (
                <div className="mt-3 rounded-xl p-4 bg-white">
                  <ChatMessage content={item.legacy.markdownOutput} />
                </div>
              )}
            </div>
          )}

          {/* Stage 1 parse failure — surfaced in Overview since Stage 1 has no tab of its own */}
          {stageErrors.stage1 != null && (
            <StageFailureCard
              n={1}
              errorStatus={stageErrors.stage1}
              rawPreview={stageRaw.stage1}
              expected="A deconstructed problem statement with root causes and target persona."
            />
          )}

          {/* ── 2-column: Problem Statement (left) + Composite Score (right) ── */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">

          {/* Problem statement (editable) */}
          <div className="glass-panel p-5 lg:col-span-2" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-2 flex items-center justify-between">
              <span>Problem Statement</span>
              {!editingProblem && !running && (
                <button
                  onClick={startEditProblem}
                  aria-label="Edit problem statement"
                  className="p-1 rounded hover:bg-white/[0.06] transition-colors"
                  style={{ color: 'rgba(255,255,255,0.25)' }}
                  title="Edit problem statement"
                >
                  <Pencil size={11} />
                </button>
              )}
            </div>
            {editingProblem ? (
              <>
                <textarea
                  value={editedProblem}
                  onChange={(e) => setEditedProblem(e.target.value)}
                  className="w-full text-[13px] text-white/80 leading-relaxed bg-white/[0.03] border border-white/[0.08] rounded-lg px-3 py-2 resize-y outline-none focus:border-white/20 focus:ring-1 focus:ring-white/20 mb-3"
                  rows={5}
                  autoFocus
                />
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => saveProblem(false)}
                    disabled={!editedProblem.trim()}
                    className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-teal-500/15 border border-teal-500/30 text-teal-300 hover:bg-teal-500/25 disabled:opacity-40 transition-colors"
                  >
                    Save
                  </button>
                  <button
                    onClick={() => saveProblem(true)}
                    disabled={!editedProblem.trim() || running}
                    className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 hover:bg-indigo-500/25 disabled:opacity-40 transition-colors"
                  >
                    Save &amp; Re-run
                  </button>
                  <button
                    onClick={cancelEditProblem}
                    className="px-3 py-1.5 rounded-lg text-[12px] font-medium text-white/30 hover:text-white/60 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <p className="text-[13px] text-white/60 leading-relaxed whitespace-pre-wrap">{item.problemStatement}</p>
            )}
          </div>

          {/* Right column: Composite Score */}
          {item.compositeScore != null ? (
            <div className="glass-panel p-5 flex flex-col gap-4" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <div className="flex items-center gap-5">
                <IsometricDiscScore score={item.compositeScore} size={110} />
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-2">Composite Score</div>
                  <div className="text-[15px] font-semibold leading-snug" style={{ color: scoreColor(item.compositeScore), opacity: 0.88 }}>
                    {scoreLabel(item.compositeScore)}
                  </div>
                </div>
                <button
                  onClick={() => setTab('scorecard')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold flex-shrink-0 transition-colors hover:bg-white/[0.06]"
                  style={{ border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.45)' }}
                >
                  <Gauge size={11} aria-hidden="true" /> See Scorecard
                </button>
              </div>
              {/* Deterministic verdict (spec §3.2) */}
              {verdictInfo && verdictBadge && (
                <div className="flex items-start gap-2.5 flex-wrap">
                  <span
                    className="text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-md flex-shrink-0"
                    style={{ background: verdictBadge.bg, color: verdictBadge.color, border: `1px solid ${verdictBadge.border}` }}
                  >
                    {verdictInfo.verdict}
                  </span>
                  {verdictInfo.rationale && (
                    <p className="text-[11px] text-white/45 leading-relaxed flex-1 min-w-[180px]">{verdictInfo.rationale}</p>
                  )}
                </div>
              )}
              {item.stage5?.pillars && Object.keys(item.stage5.pillars).length > 0 && (
                <PillarCylindersChart pillars={item.stage5.pillars} />
              )}
              {(item.stage5?.drivers?.length > 0 || item.stage5?.detractors?.length > 0) && (
                <>
                  <button
                    onClick={() => setWhyScoreOpen(v => !v)}
                    className="flex items-center gap-1 text-[11px] text-white/35 hover:text-white/60 transition-colors"
                  >
                    {whyScoreOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                    <span>Why this score?</span>
                  </button>

                  {whyScoreOpen && (
                    <div className="space-y-3 pt-1">
                      {item.stage5.drivers?.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25">
                            What's driving it up
                          </div>
                          {item.stage5.drivers.map((d, i) => {
                            const { label, detail } = normalizeScoreEntry(d)
                            return (
                              <div key={i} className="flex items-start gap-2 text-[12px] text-white/65">
                                <span style={{ color: 'var(--color-success)' }} className="flex-shrink-0 mt-0.5">▲</span>
                                <div className="min-w-0">
                                  <span className="text-white/75">{label}</span>
                                  {detail && <span className="text-white/45"> — {detail}</span>}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                      {item.stage5.detractors?.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25">
                            What's pulling it down
                          </div>
                          {item.stage5.detractors.map((d, i) => {
                            const { label, detail } = normalizeScoreEntry(d)
                            return (
                              <div key={i} className="flex items-start gap-2 text-[12px] text-white/65">
                                <span style={{ color: 'var(--color-warning)' }} className="flex-shrink-0 mt-0.5">▼</span>
                                <div className="min-w-0">
                                  <span className="text-white/75">{label}</span>
                                  {detail && <span className="text-white/45"> — {detail}</span>}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : <div />}

          </div>{/* end 2-col grid */}

          {/* ── Stage 1: Problem Deconstruction (who/what/when/where/5-whys/evidence) ── */}
          {item.stage1 != null && <Stage1OverviewPanel stage1={item.stage1} />}

          {/* ── Follow Up Questions ─────────────────────────────────────────── */}
          {item.problemStatement ? (
            <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <div className="flex items-center gap-2 mb-3">
                <HelpCircle size={11} className="text-indigo-400/60 flex-shrink-0" aria-hidden="true" />
                <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Follow Up Questions</span>
                {generatingField === 'followUpQuestions' ? (
                  <div className="ml-auto flex items-center gap-2">
                    <RefreshCw size={11} className="animate-spin text-indigo-300/60" />
                    <span className="text-[10px] text-white/35">
                      {followUpQuestions ? 'Thinking…' : 'Warming up the model — first words can take ~30s…'}
                    </span>
                    <button
                      onClick={() => generateAbortRef.current?.abort()}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold"
                      style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                    >
                      Stop
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => generateInto('followUpQuestions', setFollowUpQuestions, buildFollowUpQuestionsPayload(item))}
                    className="ml-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold shadow-md transition-transform hover:-translate-y-[1px]"
                    style={{
                      background: 'linear-gradient(135deg, rgba(99,102,241,0.85) 0%, rgba(168,85,247,0.85) 100%)',
                      color: '#fff',
                      border: '1px solid rgba(255,255,255,0.18)',
                    }}
                  >
                    <Sparkles size={12} aria-hidden="true" />
                    {followUpQuestions ? 'Regenerate' : 'Generate with Flow.AI'}
                  </button>
                )}
              </div>
              <textarea
                value={followUpQuestions}
                onChange={(e) => handleDiscoveryFieldChange('followUpQuestions', setFollowUpQuestions, e.target.value)}
                disabled={generatingField === 'followUpQuestions'}
                rows={followUpQuestions ? 8 : 4}
                placeholder="Type your own follow-up questions here, or click Generate with Flow.AI above. Anything here unlocks the rest of the sprint flow."
                className="w-full resize-y rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 py-2.5 text-[13px] leading-relaxed text-white/75 placeholder:text-white/25 outline-none transition-colors focus:border-white/20 disabled:opacity-60"
              />
            </div>
          ) : null}

          {/* ── Problem Discovery — unlocked once questions exist ───────────── */}
          {followUpQuestions ? (
            <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <div className="flex items-center gap-2 mb-3">
                <MessageSquare size={11} className="text-teal-400/60 flex-shrink-0" aria-hidden="true" />
                <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Problem Discovery</span>
                {generatingField === 'problemDiscovery' ? (
                  <div className="ml-auto flex items-center gap-2">
                    <RefreshCw size={11} className="animate-spin text-teal-300/60" />
                    <span className="text-[10px] text-white/35">Interviewing…</span>
                    <button
                      onClick={() => generateAbortRef.current?.abort()}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold"
                      style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                    >
                      Stop
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => generateInto('problemDiscovery', setProblemDiscovery, buildProblemDiscoveryPayload({ ...item, followUpQuestions }))}
                    className="ml-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold shadow-md transition-transform hover:-translate-y-[1px]"
                    style={{
                      background: 'linear-gradient(135deg, rgba(13,148,136,0.9) 0%, rgba(6,182,212,0.9) 100%)',
                      color: '#fff',
                      border: '1px solid rgba(255,255,255,0.18)',
                    }}
                  >
                    <MessageSquare size={12} aria-hidden="true" />
                    {problemDiscovery ? 'Re-interview' : 'Interview the Client with Flow.AI'}
                  </button>
                )}
              </div>
              <p className="text-[10px] text-white/20 mb-3 italic">
                Flow.AI responds as the target user — answering each question from lived experience.
                {!problemDiscovery && !discoveryDone && (
                  <span className="ml-1 not-italic text-amber-400/60">
                    Completing this unlocks Pain Map, Solutions, Feasibility, Scorecard, and Report.
                  </span>
                )}
              </p>
              <textarea
                value={problemDiscovery}
                onChange={(e) => handleDiscoveryFieldChange('problemDiscovery', setProblemDiscovery, e.target.value)}
                disabled={generatingField === 'problemDiscovery'}
                rows={problemDiscovery ? 10 : 4}
                placeholder="Type your own answers here — speak as the target user — or click Interview the Client with Flow.AI above. Any content here unlocks Pain Map, Solutions, Feasibility, Scorecard, and Report."
                className="w-full resize-y rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 py-2.5 text-[13px] leading-relaxed text-white/75 placeholder:text-white/25 outline-none transition-colors focus:border-white/20 disabled:opacity-60"
              />
              {discoveryDone && (
                <div className="mt-4 pt-4 border-t border-white/[0.06] flex items-center gap-3 flex-wrap">
                  <Check size={12} className="text-teal-400 flex-shrink-0" />
                  <span className="text-[11px] text-teal-400/80 flex-1 min-w-[200px]">
                    {sprintHasOutput
                      ? 'Discovery saved. Re-run the sprint to regenerate every stage from these answers, or jump to the results.'
                      : 'Discovery complete. Run the Innovation Sprint — Flow AI reads your problem statement and these answers to build the Pain Map, Solutions, Feasibility, Scorecard, and Report.'}
                  </span>
                  <button
                    onClick={() => handleRerun()}
                    disabled={running}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold transition-transform hover:-translate-y-[1px] disabled:opacity-40"
                    style={{ background: 'linear-gradient(135deg, rgba(99,102,241,0.9) 0%, rgba(168,85,247,0.9) 100%)', color: '#fff', border: '1px solid rgba(255,255,255,0.18)' }}
                  >
                    {running ? <RefreshCw size={12} className="animate-spin" /> : <Zap size={12} />}
                    {running ? 'Running Sprint…' : sprintHasOutput ? 'Re-run Innovation Sprint' : 'Run Innovation Sprint'}
                  </button>
                  {sprintHasOutput && (
                    <button
                      onClick={() => setTab('solutions')}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors hover:bg-white/[0.08]"
                      style={{ border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.55)' }}
                    >
                      Continue to Ideation →
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : null}

          {/* Running state */}
          {(item.status === 'running' || running) && (
            <div className="glass-panel p-5 flex items-center gap-3" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <RefreshCw size={14} className="animate-spin text-indigo-400 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-[13px] text-white/65">Flow AI is running the Innovation Sprint…</div>
                {progressMsg && <div className="text-[11px] text-indigo-400/70 mt-0.5">{progressMsg}</div>}
                {!progressMsg && item.runLogs?.length > 0 && (
                  <div className="text-[11px] text-indigo-400/70 mt-0.5">{item.runLogs[item.runLogs.length - 1]}</div>
                )}
              </div>
              <button
                onClick={() => abortRef.current?.abort()}
                className="text-[12px] text-white/25 hover:text-white/55 transition-colors flex-shrink-0"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Failed state */}
          {item.status === 'failed' && (
            <div className="glass-panel p-5" style={{ borderColor: 'rgba(239,68,68,0.2)', boxShadow: 'inset 0 1px 0 rgba(239,68,68,0.08)' }}>
              <div className="text-[12px] text-red-400/80">{item.error ?? 'Analysis failed. Click Rerun to try again.'}</div>
            </div>
          )}

          {/* Draft with no output — distinguish workflow-generated from user-saved */}
          {item.status === 'draft' && (
            item.source?.startsWith('workflow:') ? (
              // C3: workflow-generated idea landed here as a blank draft.
              // Show the source context so the user understands why it exists.
              <div className="rounded-xl p-5" style={{ background: 'rgba(99,102,241,0.07)', border: '1px solid rgba(99,102,241,0.2)' }}>
                <div className="flex items-center gap-2 mb-2">
                  <Zap size={13} className="text-indigo-400 flex-shrink-0" />
                  <div className="text-[12px] font-medium text-indigo-300/80">Generated by a workflow</div>
                </div>
                <div className="text-[11px] text-white/40 mb-3">
                  This opportunity brief was created automatically from your workflow output.
                  Click <strong className="text-white/60">Rerun</strong> to run the full 6-stage Innovation Sprint on it.
                </div>
                {item.problemStatement && (
                  <p className="text-[12px] text-white/50 leading-relaxed whitespace-pre-wrap border-t border-white/[0.06] pt-3 mt-1">
                    {item.problemStatement}
                  </p>
                )}
              </div>
            ) : !item.problemStatement ? (
              <div className="py-14 text-center">
                <Telescope size={28} className="mx-auto mb-3 text-white/10" />
                <p className="text-[13px] text-white/25">This is a saved draft.</p>
                <p className="text-[12px] text-white/15 mt-1">Add a problem statement (✏️ above) to start generating Follow-Up Questions.</p>
              </div>
            ) : null
          )}
        </div>
      )}

      {/* Ideation — merged Pain Points + Solutions map */}
      {/* ── Research tab — live SearXNG results, cited competitive synthesis ── */}
      {tab === 'research' && (
        <div className="space-y-5">
          <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
            <div className="flex items-center gap-2 mb-3">
              <Swords size={11} className="text-rose-400/60 flex-shrink-0" aria-hidden="true" />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Competitive Research</span>
              {generatingField === 'competitiveResearch' ? (
                <div className="ml-auto flex items-center gap-2">
                  <RefreshCw size={11} className="animate-spin text-rose-300/60" />
                  <span className="text-[10px] text-white/35">
                    {competitiveResearch ? 'Thinking…' : 'Searching the web, then warming up the model — first words can take ~30s…'}
                  </span>
                  <button
                    onClick={() => generateAbortRef.current?.abort()}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold"
                    style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                  >
                    Stop
                  </button>
                </div>
              ) : (
                <button
                  onClick={generateCompetitiveResearch}
                  className="ml-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold shadow-md transition-transform hover:-translate-y-[1px]"
                  style={{
                    background: 'linear-gradient(135deg, rgba(244,63,94,0.85) 0%, rgba(217,70,239,0.85) 100%)',
                    color: '#fff',
                    border: '1px solid rgba(255,255,255,0.18)',
                  }}
                >
                  <Swords size={12} aria-hidden="true" />
                  {competitiveResearch ? 'Regenerate' : 'Research competitors'}
                </button>
              )}
            </div>
            <p className="text-[10px] text-white/20 mb-3 italic">
              Searches the live web via SearXNG, then maps the landscape with [n] citations — anything from model
              memory is labeled unverified. Edit freely; everything here persists with the idea.
            </p>
            <textarea
              value={competitiveResearch}
              onChange={(e) => handleDiscoveryFieldChange('competitiveResearch', setCompetitiveResearch, e.target.value)}
              disabled={generatingField === 'competitiveResearch'}
              rows={competitiveResearch ? 22 : 6}
              placeholder="Click Research competitors — live web results become a cited landscape: who else solves this, their overlap, your differentiation, threats, and openings. Or paste your own notes."
              className="w-full resize-y rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 py-2.5 text-[13px] leading-relaxed text-white/75 placeholder:text-white/25 outline-none transition-colors focus:border-white/20 disabled:opacity-60"
            />
          </div>
          {/* Rendered preview once content exists — markdown reads better than a textarea */}
          {competitiveResearch && generatingField !== 'competitiveResearch' && (
            <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-3">Formatted view</p>
              {/* dark-prose: ChatMessage's markdown styles assume a white card —
                  re-colored for the dark glass panel (see index.css) */}
              <div className="dark-prose">
                <ChatMessage content={competitiveResearch} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Intent-Driven Discovery — pressure-test before the venture stages ── */}
      {tab === 'discovery' && (() => {
        const parsed  = parseIntentDiscovery(intentDiscovery)
        const running = generatingField === 'intentDiscovery'
        return (
          <div className="space-y-5">
            <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <div className="flex items-center gap-2 mb-3">
                <Compass size={11} className="text-indigo-300/60 flex-shrink-0" aria-hidden="true" />
                <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Intent-Driven Discovery</span>
                {running ? (
                  <div className="ml-auto flex items-center gap-2">
                    <RefreshCw size={11} className="animate-spin text-indigo-300/60" />
                    <span className="text-[10px] text-white/35">
                      {discoveryStage
                        ? `Step ${discoveryStage.n} of ${discoveryStage.of} — ${discoveryStage.label}…`
                        : 'Warming up the model — first words can take ~30s…'}
                    </span>
                    <button
                      onClick={() => generateAbortRef.current?.abort()}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold"
                      style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                    >
                      Stop
                    </button>
                  </div>
                ) : (
                  <div className="ml-auto flex items-center gap-2">
                    {intentDiscovery?.trim() && (
                      <button
                        onClick={() => downloadDiscoveryHtml(item, intentDiscovery)}
                        title="Download this analysis as a standalone HTML page — same layout, light theme for reading, sharing and printing"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors hover:bg-white/[0.06]"
                        style={{ color: 'rgba(255,255,255,0.6)', border: '1px solid var(--color-border-subtle)', background: 'transparent' }}
                      >
                        <Download size={12} aria-hidden="true" /> Download HTML
                      </button>
                    )}
                    {intentDiscovery?.trim() && (
                      <button
                        onClick={() => downloadDiscoverySvg(item, intentDiscovery)}
                        title="Download as vector SVG — same layout, editable text, opens in Illustrator, Figma and any browser"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors hover:bg-white/[0.06]"
                        style={{ color: 'rgba(255,255,255,0.6)', border: '1px solid var(--color-border-subtle)', background: 'transparent' }}
                      >
                        <Download size={12} aria-hidden="true" /> Download SVG
                      </button>
                    )}
                    <button
                      onClick={generateIntentDiscovery}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold shadow-md transition-transform hover:-translate-y-[1px]"
                      style={{
                        background: 'linear-gradient(135deg, rgba(99,102,241,0.85) 0%, rgba(139,92,246,0.85) 100%)',
                        color: '#fff',
                        border: '1px solid rgba(255,255,255,0.18)',
                      }}
                    >
                      <Compass size={12} aria-hidden="true" />
                      {intentDiscovery ? 'Regenerate' : 'Run discovery'}
                      <span className="opacity-60 font-normal">· {DISCOVERY_STAGES.length} steps</span>
                    </button>
                  </div>
                )}
              </div>
              <p className="text-[10px] text-white/20 mb-3 italic">
                Treats the idea as a proposed <em>solution</em>, not a confirmed problem. Climbs to the intent underneath it,
                fixes the boundaries that must not be crossed, then projects what the solution sets in motion over 6–18 months.
                Uses the Overview and Research as context without taking their conclusions on trust. Edit freely — everything persists.
              </p>
              {!hasResearchContext(item) && !intentDiscovery && (
                <div className="mb-3 rounded-lg px-3 py-2 text-[11px]"
                     style={{ background: 'rgba(251,191,36,0.07)', border: '1px solid rgba(251,191,36,0.22)', color: 'rgba(253,230,138,0.9)' }}>
                  No competitive research or user interview on file yet. Discovery will run on the Overview alone — richer
                  research makes the intent ladder and futures wheel considerably sharper.
                </div>
              )}
              <textarea
                value={intentDiscovery}
                onChange={(e) => handleDiscoveryFieldChange('intentDiscovery', setIntentDiscovery, e.target.value)}
                disabled={running}
                rows={intentDiscovery ? 26 : 6}
                placeholder="Click Run discovery — the request gets pressure-tested into an intent ladder, anti-goals with executable guardrails, a futures wheel of 6–18 month consequences, and a verdict with a reframed request the Venture flow can scope. Or paste your own."
                className="w-full resize-y rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 py-2.5 text-[13px] leading-relaxed text-white/75 placeholder:text-white/25 outline-none transition-colors focus:border-white/20 disabled:opacity-60"
              />
            </div>

            {/* Structured slice — exactly what the Venture flow will consume */}
            {parsed && !running && (parsed.coreIntent || parsed.antiGoalPairs.length || parsed.reframedRequest) && (
              <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                <div className="flex items-center gap-2 mb-3">
                  <Compass size={11} className="text-emerald-300/60 flex-shrink-0" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">
                    Structured handoff — what the Venture flow reads
                  </span>
                </div>
                <div className="space-y-3">
                  {parsed.coreIntent && (
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-1">Core intent</div>
                      <div className="text-[12px] text-white/70 leading-relaxed">{mdText(parsed.coreIntent)}</div>
                    </div>
                  )}
                  {parsed.reframedRequest && (
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-1">Reframed request</div>
                      <div className="text-[12px] text-white/70 leading-relaxed">{mdText(parsed.reframedRequest)}</div>
                    </div>
                  )}
                  {parsed.antiGoalPairs.length > 0 && (
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-1.5">
                        Anti-goals ({parsed.antiGoalPairs.length}) — every downstream stage is told not to breach these
                      </div>
                      {/* Two columns: the shortcut and the control that stops
                          it. On one line they run together and neither reads. */}
                      <div className="space-y-1.5">
                        {parsed.antiGoalPairs.map((a, i) => (
                          <div
                            key={i}
                            className="grid md:grid-cols-2 rounded-md overflow-hidden"
                            style={{ border: '1px solid rgba(255,255,255,0.06)' }}
                          >
                            <div className="px-3 py-2" style={{ background: 'rgba(251,113,133,0.05)', borderRight: '1px solid rgba(255,255,255,0.06)' }}>
                              <div className="text-[8.5px] font-semibold uppercase tracking-[0.09em] text-rose-300/45 mb-0.5">
                                {a.n && /^AG-/i.test(a.n) ? a.n : `AG-${i + 1}`} · must not happen
                              </div>
                              <p className="text-[11.5px] leading-relaxed text-white/65">{mdText(a.antiGoal)}</p>
                            </div>
                            <div className="px-3 py-2">
                              <div className="text-[8.5px] font-semibold uppercase tracking-[0.09em] text-emerald-300/45 mb-0.5">Guardrail</div>
                              <p className="text-[11.5px] leading-relaxed text-white/60">{mdText(a.guardrail)}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {parsed.openQuestions.length > 0 && (
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-1">
                        Unanswered — carried forward as explicit uncertainty
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {parsed.openQuestions.map((q, i) => (
                          <li key={i} className="text-[12px] text-white/60 leading-relaxed">{mdText(q)}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
                <p className="text-[10px] text-white/20 mt-3 italic">
                  Ideation, Feasibility and the Report read this instead of the raw request — the reframed request and the
                  guardrails become their starting constraints.
                </p>
              </div>
            )}

            {/* Framing — the request restated, what was inferred, what is still unknown */}
            {!running && <DiscoveryFraming sections={discoveryPreamble(intentDiscovery)} />}

            {/* The four exercises, each parsed into its own card layout */}
            {!running && discoverySections(intentDiscovery).map((s) => (
              <DiscoveryExercise key={s.id} section={s} />
            ))}
          </div>
        )
      })()}

      {tab === 'solutions' && (() => {
        // Render the map whenever EITHER stage produced content, so a solutions
        // (stage3) failure never hides already-generated pain points (stage2).
        const hasContent = item.stage2 != null || item.stage3 != null
        if (!hasContent && stagePending('solutions'))
          return <StageLoadingCard n={3} label="Ideation" expected={TAB_STAGE.solutions.expected} active={sprintRunning} progress={liveProgress} onRun={() => handleRerun()} />
        if (!hasContent && stageFailedFor('solutions'))
          return <StageFailureCard n={3} errorStatus={stageErrors.stage3} rawPreview={stageRaw.stage3} expected={TAB_STAGE.solutions.expected} missing={stageFailedFor('solutions')?.missing} onRerun={() => handleRerun()} />
        return (
          <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
            <PainSolutionMap stage2={item.stage2} stage3={item.stage3} onAddPain={handleAddPain} onAddSolution={handleAddSolution} />
          </div>
        )
      })()}

      {/* Feasibility */}
      {tab === 'feasibility' && (
        stagePending('feasibility')
          ? <StageLoadingCard n={4} label="Feasibility" expected={TAB_STAGE.feasibility.expected} active={sprintRunning} progress={liveProgress} onRun={() => handleRerun()} />
          : stageFailedFor('feasibility')
          ? <StageFailureCard n={4} errorStatus={stageErrors.stage4} rawPreview={stageRaw.stage4} expected={TAB_STAGE.feasibility.expected} missing={stageFailedFor('feasibility')?.missing} onRerun={() => handleRerun()} />
          : <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
              <FeasibilityTable factors={item.stage4} item={item} onChange={handleFactorsChange} />
            </div>
      )}

      {/* Scorecard */}
      {tab === 'scorecard' && (
        stagePending('scorecard')
          ? <StageLoadingCard n={5} label="Scorecard" expected={TAB_STAGE.scorecard.expected} active={sprintRunning} progress={liveProgress} onRun={() => handleRerun()} />
          : stageFailedFor('scorecard')
          ? <StageFailureCard n={5} errorStatus={stageErrors.stage5} rawPreview={stageRaw.stage5} expected={TAB_STAGE.scorecard.expected} missing={stageFailedFor('scorecard')?.missing} onRerun={() => handleRerun()} />
          : (item.stage5
              ? (
                <div className="space-y-6">
                  <Scorecard scorecard={item.stage5} />
                  <ScoreAudit scoreAudit={item.stage5?.scoreAudit} />
                </div>
              )
              : <div className="text-[13px] text-white/40 text-center py-10">No scorecard yet. Click Rerun to generate one.</div>
            )
      )}

      {/* Report */}
      {tab === 'report' && (
        stagePending('report')
          ? <StageLoadingCard n={6} label="Report" expected={TAB_STAGE.report.expected} active={sprintRunning} progress={liveProgress} onRun={() => handleRerun()} />
          : stageFailedFor('report')
          ? <StageFailureCard n={6} errorStatus={stageErrors.stage6} rawPreview={stageRaw.stage6} expected={TAB_STAGE.report.expected} missing={stageFailedFor('report')?.missing} onRerun={() => handleRerun()} />
          : (
            <div className="space-y-5">
              {/* Recommended Next 30 Days */}
              {Array.isArray(s6?.next30Days) && s6.next30Days.length > 0 ? (
                <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-3">Recommended Next 30 Days</div>
                  <ol className="list-decimal pl-5 space-y-2">
                    {s6.next30Days.map((step, i) => (
                      <li key={i} className="text-[13px] text-white/65 leading-relaxed">{step}</li>
                    ))}
                  </ol>
                </div>
              ) : (
                <div className="text-[13px] text-white/40 text-center py-10">No report generated yet. Click Rerun to generate one.</div>
              )}

              {/* Assumptions */}
              {s6Assumptions.length > 0 && (
                <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-2">Assumptions Flow AI Made</div>
                  <ul className="space-y-1">
                    {s6Assumptions.map((a, i) => (
                      <li key={i} className="text-[12px] text-white/50 flex gap-2">
                        <span className="text-white/20 flex-shrink-0">·</span>{a}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* AI Enhanced Concept — editable notes from FlowAI chat */}
              <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                <div className="flex items-center gap-2 mb-3">
                  <Sparkles size={11} className="text-indigo-400/60 flex-shrink-0" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">AI Enhanced Concept</span>
                  {generatingField === 'aiConcept' ? (
                    <div className="ml-auto flex items-center gap-2">
                      <RefreshCw size={11} className="animate-spin text-white/40" />
                      <span className="text-[10px] text-white/35">Generating…</span>
                      <button
                        onClick={() => generateAbortRef.current?.abort()}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold"
                        style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                      >
                        Stop
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => generateInto('aiConcept', setAiConcept, buildEnhancePayload(item))}
                      className="ml-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold shadow-md transition-transform hover:-translate-y-[1px]"
                      style={{
                        background: 'linear-gradient(135deg, rgba(20,184,166,0.9) 0%, rgba(99,102,241,0.9) 100%)',
                        color: '#fff',
                        border: '1px solid rgba(255,255,255,0.18)',
                      }}
                    >
                      <Sparkles size={12} aria-hidden="true" /> Enhance with Flow.AI
                    </button>
                  )}
                </div>
                <textarea
                  value={aiConcept}
                  onChange={(e) => handleAiConceptChange(e.target.value)}
                  placeholder="Click 'Enhance with Flow.AI' to generate an AI critique of this concept — it streams directly here and auto-saves…"
                  rows={aiConcept ? Math.max(6, aiConcept.split('\n').length + 1) : 4}
                  className="w-full bg-transparent text-[12px] text-white/65 leading-relaxed resize-none outline-none placeholder:text-white/20 focus:text-white/80 transition-colors"
                />
              </div>

              {/* Virtual User Testing */}
              <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                <div className="flex items-center gap-2 mb-3">
                  <Users size={11} className="text-indigo-400/60 flex-shrink-0" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Virtual User Testing</span>
                  {generatingField === 'userTestingNotes' ? (
                    <div className="ml-auto flex items-center gap-2">
                      <RefreshCw size={10} className="animate-spin text-indigo-300/60" />
                      <span className="text-[10px] text-white/35">Generating…</span>
                      <button
                        onClick={() => generateAbortRef.current?.abort()}
                        className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold"
                        style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                      >
                        Stop
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => generateInto('userTestingNotes', setUserTestingNotes, buildVirtualUserTestingPayload(item))}
                      className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold shadow-sm transition-transform hover:-translate-y-[1px]"
                      style={{ background: 'rgba(99,102,241,0.18)', border: '1px solid rgba(99,102,241,0.35)', color: 'rgba(165,180,252,0.95)' }}
                    >
                      <Users size={10} aria-hidden="true" /> Generate with Flow.AI
                    </button>
                  )}
                </div>
                <textarea
                  value={userTestingNotes}
                  onChange={(e) => handleReportFieldChange('userTestingNotes', setUserTestingNotes, e.target.value)}
                  placeholder="Click 'Generate with Flow.AI' to stream a virtual user testing session directly here — it auto-saves when complete…"
                  rows={userTestingNotes ? Math.max(6, userTestingNotes.split('\n').length + 1) : 4}
                  className="w-full bg-transparent text-[12px] text-white/65 leading-relaxed resize-none outline-none placeholder:text-white/20 focus:text-white/80 transition-colors"
                />
              </div>

              {/* Product Requirements Document */}
              <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                <div className="flex items-center gap-2 mb-3">
                  <BookOpen size={11} className="text-teal-400/60 flex-shrink-0" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Product Requirements Document</span>
                  {generatingField === 'prdNotes' ? (
                    <div className="ml-auto flex items-center gap-2">
                      <RefreshCw size={10} className="animate-spin text-teal-300/60" />
                      <span className="text-[10px] text-white/35">Generating…</span>
                      <button
                        onClick={() => generateAbortRef.current?.abort()}
                        className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold"
                        style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                      >
                        Stop
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => generateInto('prdNotes', setPrdNotes, buildGeneratePRDPayload(item))}
                      className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold shadow-sm transition-transform hover:-translate-y-[1px]"
                      style={{ background: 'rgba(20,184,166,0.15)', border: '1px solid rgba(20,184,166,0.35)', color: 'rgba(94,234,212,0.95)' }}
                    >
                      <BookOpen size={10} aria-hidden="true" /> Generate with Flow.AI
                    </button>
                  )}
                </div>
                <textarea
                  value={prdNotes}
                  onChange={(e) => handleReportFieldChange('prdNotes', setPrdNotes, e.target.value)}
                  placeholder="Click 'Generate with Flow.AI' to stream a structured PRD with personas, v1 features, and a launch checklist…"
                  rows={prdNotes ? Math.max(6, prdNotes.split('\n').length + 1) : 4}
                  className="w-full bg-transparent text-[12px] text-white/65 leading-relaxed resize-none outline-none placeholder:text-white/20 focus:text-white/80 transition-colors"
                />
              </div>

              {/* Technical Specification */}
              <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                <div className="flex items-center gap-2 mb-3">
                  <FileCode2 size={11} className="text-violet-400/60 flex-shrink-0" aria-hidden="true" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Technical Specification</span>
                  {generatingField === 'techSpecNotes' ? (
                    <div className="ml-auto flex items-center gap-2">
                      <RefreshCw size={10} className="animate-spin text-violet-300/60" />
                      <span className="text-[10px] text-white/35">Generating…</span>
                      <button
                        onClick={() => generateAbortRef.current?.abort()}
                        className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold"
                        style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
                      >
                        Stop
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => generateInto('techSpecNotes', setTechSpecNotes, buildGenerateTechSpecPayload(item))}
                      className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold shadow-sm transition-transform hover:-translate-y-[1px]"
                      style={{ background: 'rgba(139,92,246,0.15)', border: '1px solid rgba(139,92,246,0.35)', color: 'rgba(196,181,253,0.95)' }}
                    >
                      <FileCode2 size={10} aria-hidden="true" /> Generate with Flow.AI
                    </button>
                  )}
                </div>
                <textarea
                  value={techSpecNotes}
                  onChange={(e) => handleReportFieldChange('techSpecNotes', setTechSpecNotes, e.target.value)}
                  placeholder="Click 'Generate with Flow.AI' to stream stack recommendations, data models, API endpoints, and build phases…"
                  rows={techSpecNotes ? Math.max(6, techSpecNotes.split('\n').length + 1) : 4}
                  className="w-full bg-transparent text-[12px] text-white/65 leading-relaxed resize-none outline-none placeholder:text-white/20 focus:text-white/80 transition-colors"
                />
              </div>

              {/* Discovery + research carried into the report. Read-only here —
                  their own tabs own the editing; this is the assembled record,
                  and both are included in the markdown copy and the PDF. */}
              {intentDiscovery?.trim() && (() => {
                const d = parseIntentDiscovery(intentDiscovery)
                return (
                  <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                    <div className="flex items-center gap-2 mb-1">
                      <Compass size={11} className="text-indigo-300/60 flex-shrink-0" aria-hidden="true" />
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Intent-Driven Discovery</span>
                      <button
                        onClick={() => setTab('discovery')}
                        className="ml-auto text-[10px] text-white/30 hover:text-white/60 transition-colors"
                        style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}
                      >
                        Open full analysis →
                      </button>
                    </div>
                    <p className="text-[10px] text-white/20 italic mb-3">
                      The decision-relevant slice. The full four-exercise analysis is in its own tab and in the PDF export.
                    </p>
                    <div className="space-y-3">
                      {d?.coreIntent && (
                        <div>
                          <div className="text-[9px] font-semibold uppercase tracking-[0.09em] text-white/25 mb-1">Core intent</div>
                          <p className="text-[12px] text-white/70 leading-relaxed">{d.coreIntent}</p>
                        </div>
                      )}
                      {d?.reframedRequest && (
                        <div>
                          <div className="text-[9px] font-semibold uppercase tracking-[0.09em] text-emerald-300/45 mb-1">Reframed request — what was scoped</div>
                          <p className="text-[12px] text-white/70 leading-relaxed">{d.reframedRequest}</p>
                        </div>
                      )}
                      {d?.antiGoalPairs?.length > 0 && (
                        <div>
                          <div className="text-[9px] font-semibold uppercase tracking-[0.09em] text-rose-300/45 mb-1">
                            Anti-goals held throughout ({d.antiGoalPairs.length})
                          </div>
                          <ul className="space-y-1">
                            {d.antiGoalPairs.map((a, i) => (
                              <li key={i} className="text-[11.5px] text-white/60 leading-relaxed">
                                <span className="text-rose-300/70">✕ {a.antiGoal}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {d?.openQuestions?.length > 0 && (
                        <div>
                          <div className="text-[9px] font-semibold uppercase tracking-[0.09em] text-sky-300/45 mb-1">Still unanswered</div>
                          <ul className="list-disc pl-4 space-y-0.5">
                            {d.openQuestions.map((q, i) => (
                              <li key={i} className="text-[11.5px] text-white/55 leading-relaxed">{q}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })()}

              {competitiveResearch?.trim() && (
                <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
                  <div className="flex items-center gap-2 mb-1">
                    <Swords size={11} className="text-rose-400/60 flex-shrink-0" aria-hidden="true" />
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">Competitive Research</span>
                    <button
                      onClick={() => setTab('research')}
                      className="ml-auto text-[10px] text-white/30 hover:text-white/60 transition-colors"
                      style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}
                    >
                      Open research tab →
                    </button>
                  </div>
                  <p className="text-[10px] text-white/20 italic mb-3">
                    Cited from live web results; [n] markers refer to its source list. Model-memory claims are labelled unverified.
                  </p>
                  <div className="dark-prose text-[12px]">
                    <ChatMessage content={competitiveResearch} />
                  </div>
                </div>
              )}

              {/* Copy markdown summary */}
              <button
                onClick={handleCopySummary}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[12px] font-medium transition-colors hover:bg-white/[0.06]"
                style={{ color: copied ? 'var(--color-success)' : 'rgba(255,255,255,0.55)', border: `1px solid ${copied ? 'rgba(45,212,191,0.3)' : 'var(--color-border-subtle)'}` }}
              >
                {copied ? <Check size={12} /> : <Clipboard size={12} />}
                {copied ? 'Copied!' : 'Copy markdown summary'}
              </button>
            </div>
          )
      )}

      {/* Build Kit — unlocked by a BUILD/VALIDATE verdict; locked note otherwise.
          LLM failures inside the tab surface through the shared generateError banner. */}
      {tab === 'buildkit' && (
        <BuildKitTab
          item={item}
          verdictInfo={verdictInfo}
          onError={(field, message) => setGenerateError({ field, message })}
        />
      )}

    </div>
  )
}

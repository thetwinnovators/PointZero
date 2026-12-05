// src/pointzero/core/executiveSummary.js — the Executive summary, elaborated
// (user, 2026-12-04: "elaborate"). Stage 6 writes only a short summary, a
// 30-day plan and the assumptions; this pulls the rest of the story together
// from what the other stages already found, so it works for every project
// without another model call: the problem and who has it, the verdict and its
// scores, the pains that matter most, the lead solution and the feasibility
// highs and lows. Pure: the view only lays it out.

import { computeCompositeScore } from './shared.js'
import { itemVerdict } from './sprintFlow.js'

const str = (v) => (typeof v === 'string' ? v.trim() : '')
const list = (v) => (Array.isArray(v) ? v : [])
const SEVERITY = { critical: 0, significant: 1, moderate: 2, minor: 3 }
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null)

/** "Validate X by Y — success = Z" → { action, success }. */
export function splitStep(s) {
  const t = str(s)
  const m = t.match(/^(.*?)\s*[—–-]+\s*success\s*[=:]\s*(.+)$/i)
  return m ? { action: m[1].trim(), success: m[2].trim() } : { action: t, success: '' }
}

export function executiveSummary(item, now = new Date()) {
  const s1 = item?.stage1 ?? {}
  const s6 = item?.stage6 ?? {}

  const problem = {
    what: str(s1.what),
    who: str(s1.who?.primary),
    rootCause: str(s1.whyHow?.rootCause),
  }

  const pillars = item?.stage5?.pillars && typeof item.stage5.pillars === 'object'
    ? Object.entries(item.stage5.pillars)
      .map(([name, p]) => ({ name, score: num(p?.score) }))
      .filter((p) => p.score != null)
    : []
  const ranked = [...pillars].sort((a, b) => b.score - a.score)
  const v = itemVerdict(item, now)
  const verdict = v || pillars.length ? {
    verdict: v?.verdict ?? null,
    rationale: str(v?.rationale),
    score: computeCompositeScore(item?.stage5?.pillars),
    pillars,
    strongest: ranked.length > 1 ? ranked[0] : null,
    weakest: ranked.length > 1 ? ranked.at(-1) : null,
  } : null

  const pains = list(item?.stage2)
    .filter((p) => str(p?.title))
    .map((p, i) => ({ i, title: str(p.title), description: str(p.description), severity: str(p.severity).toLowerCase() }))
    .sort((a, b) => (SEVERITY[a.severity] ?? 9) - (SEVERITY[b.severity] ?? 9) || a.i - b.i)
    .slice(0, 3)

  const lead = list(item?.stage3).find((x) => str(x?.title))
  const solution = lead ? {
    title: str(lead.title),
    pitch: str(lead.pitch),
    scope: list(lead.v1Scope).map(str).filter(Boolean).slice(0, 4),
    signal: str(lead.successSignal),
    others: list(item.stage3).filter((x) => x !== lead && str(x?.title)).length,
  } : null

  const factors = list(item?.stage4)
    .map((f) => ({ name: str(f?.name), score: num(f?.userScore) ?? num(f?.modelScore), rationale: str(f?.rationale) }))
    .filter((f) => f.name && f.score != null)
    .sort((a, b) => b.score - a.score)
  const feasibility = factors.length > 1 ? { best: factors[0], worst: factors.at(-1) } : null

  return {
    title: str(s6.conceptTitle),
    summary: str(item?.shortSummary) || str(s6.shortSummary),
    problem,
    verdict,
    pains,
    solution,
    feasibility,
    next: list(s6.next30Days).map(splitStep).filter((x) => x.action),
    assumptions: list(s6.assumptions).length ? list(s6.assumptions).map(str).filter(Boolean) : list(item?.assumptions).map(str).filter(Boolean),
  }
}

// src/pointzero/core/shared.js
// Scoring, the verdict, and small helpers shared across PointZero.
// Single source of truth — update here, both views pick it up.

import { DEFAULT_FRESHNESS, blockedReason } from './freshness.js'
import { scoredPillars, evidenceCoverage, toScore } from './coverage.js'
import { PILLAR_WEIGHTS, mapPillars } from './pillars.js'
import { pillarLift } from './evidenceLift.js'

// ── Wedge taxonomy ────────────────────────────────────────────────────────────

export const WEDGE_LABELS = {
  TRUCKING:         '🚛 Trucking',
  LAW:              '⚖️ Law',
  REAL_ESTATE:      '🏠 Real Estate',
  PERSONAL_FINANCE: '💰 Personal Finance',
  CONSUMER_FINANCE: '💰 Consumer Finance',
  FINTECH:          '💳 Fintech',
  HEALTHCARE:       '🏥 Healthcare',
  EDUCATION:        '📚 Education',
  ECOMMERCE:        '🛒 E-Commerce',
  HOSPITALITY:      '🏨 Hospitality',
  // Prompt-defined tags
  LOGISTICS_OPS:    '🚚 Logistics & Ops',
  CREATOR_ECONOMY:  '🎨 Creator Economy',
  B2B_SAAS:         '💼 B2B SaaS',
  HEALTH_WELLNESS:  '🏃 Health & Wellness',
  LEGAL_COMPLIANCE: '⚖️ Legal & Compliance',
  HR_PRODUCTIVITY:  '🧑‍💼 HR & Productivity',
  EDTECH:           '📚 EdTech',
}

export function wedgeLabel(wedge) {
  if (!wedge) return null
  if (WEDGE_LABELS[wedge]) return WEDGE_LABELS[wedge]
  // Unknown tag — "PERSONAL_FINANCE" → "Personal Finance"
  return wedge
    .replace(/[\s-]+/g, '_')
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ')
}

// ── Scorecard driver/detractor normalization ──────────────────────────────────
// Backward-compat: older scorecards stored drivers/detractors as plain strings;
// newer ones store { label, detail }. Normalize either shape to { label, detail }.
export function normalizeScoreEntry(entry) {
  if (entry && typeof entry === 'object') {
    return {
      label:  entry.label ?? entry.title ?? entry.name ?? '',
      detail: entry.detail ?? entry.description ?? null,
    }
  }
  return { label: String(entry ?? ''), detail: null }
}

// ── Pillar weights + composite score ──────────────────────────────────────────
// The composite is computed in code from the parsed pillar values — the LLM's
// own arithmetic is ignored entirely (it routinely contradicted its pillars).

export { PILLAR_WEIGHTS }

/**
 * Compute the 0–100 composite score from a stage-5 pillars object.
 * round(Σ(score × weight) / Σweights × 10) over the five pillars, with the
 * PRD's weights; scores are 1–10, clamped to [0, 10]. Names are mapped onto
 * the five (pillars.js, FR-11); a name that is not one of them is left out,
 * and so is a weight the model wrote. Returns null when no pillar carries a
 * numeric score.
 *
 * Each pillar counts at its score with checked evidence (evidenceLift.js,
 * user 2026-12-10); the model's own scores are read, never changed. Pass
 * `{ evidence: false }` for the model-only score.
 *
 * @param {Record<string, { score?: number }>} pillars
 * @param {{ evidence?: boolean, now?: Date, thresholds?: object }} [opts]
 * @returns {number | null}
 */
export function computeCompositeScore(pillars, { evidence = true, now = new Date(), thresholds = DEFAULT_FRESHNESS } = {}) {
  if (!pillars || typeof pillars !== 'object') return null
  let weighted = 0
  let totalWeight = 0
  const { byPillar } = mapPillars(pillars)
  for (const [pillar, { entry }] of Object.entries(byPillar)) {
    const score = evidence ? (pillarLift(entry, now, thresholds).score ?? NaN) : toScore(entry?.score)
    if (!Number.isFinite(score)) continue
    const clamped = Math.max(0, Math.min(10, score))
    const weight = PILLAR_WEIGHTS[pillar]
    weighted += clamped * weight
    totalWeight += weight
  }
  if (totalWeight <= 0) return null
  return Math.round((weighted / totalWeight) * 10)
}


// ── Anchored 1–10 scale definitions ──────────────────────────────────────────
// Shipped as data so the scoring prompt and the UI tooltips read the same
// anchors — the model scores against exactly what the user sees.

export const SCORE_ANCHORS = [
  { min: 1, max: 2,  label: 'No evidence', description: 'No evidence it holds / fatal blocker identified' },
  { min: 3, max: 4,  label: 'Weak',        description: 'Significant unresolved doubts; evidence is speculative' },
  { min: 5, max: 6,  label: 'Plausible',   description: 'Mixed evidence; key assumptions untested' },
  { min: 7, max: 8,  label: 'Strong',      description: 'Concrete evidence or working analog; minor open questions' },
  { min: 9, max: 10, label: 'Proven',      description: 'Direct evidence — users, revenue, working prototype' },
]

export function scoreAnchorFor(score) {
  const s = Math.round(Number(score))
  if (!Number.isFinite(s)) return null
  return SCORE_ANCHORS.find((a) => s >= a.min && s <= a.max) ?? null
}

export const SCORE_ANCHOR_PROMPT = SCORE_ANCHORS
  .map((a) => `${a.min}-${a.max} = ${a.label} — ${a.description}`)
  .join('\n')

// ── Deterministic verdict (spec §3.2) ────────────────────────────────────────


/**
 * Deterministic verdict from a sprint's scorecard. Pure function.
 *
 *   BUILD     composite ≥ 70 AND no pillar < 4 AND ≥ 60% of pillars carry
 *             qualifying non-LLM evidence
 *   VALIDATE  composite ≥ 55 AND no pillar ≤ 2 (also the cap when BUILD
 *             thresholds are met but qualifying evidence is below 60%)
 *   PARK      composite in [45, 55)
 *   DROP      composite < 45 OR any pillar ≤ 2
 *
 * Evidence per pillar is an optional `evidence: [...]` array. Which items
 * qualify is decided by freshness.js (`evidenceQualifies`): the user's own
 * discovery evidence; confirmed web sources that are fresh or aging, or
 * carry a written evergreen/override reason. LLM drafts never count. When
 * confirmed sources are excluded for being stale or undated, the rationale
 * says so (research update RS-15).
 *
 * @param {object} item  Needs stage5.pillars; uses item.compositeScore when
 *                       present, else recomputes it from the pillars.
 * @param {{ now?: Date }} [ctx]  `now` for freshness; thresholds come from
 *                       item.researchSettings, else the defaults (24 / 60).
 * @returns {{ verdict: 'BUILD'|'VALIDATE'|'PARK'|'DROP', rationale: string } | null}
 */
export function computeVerdict(item, ctx = {}) {
  const pillars = item?.stage5?.pillars
  if (!pillars || typeof pillars !== 'object') return null

  const now = ctx.now ?? new Date()
  const thresholds = item?.researchSettings ?? DEFAULT_FRESHNESS
  const entries = scoredPillars(pillars, { now, thresholds })
  if (!entries.length) return null

  const stored = Number(item?.compositeScore)
  const composite = Number.isFinite(stored) ? stored : computeCompositeScore(pillars, { now, thresholds })
  if (composite == null) return null
  // When checked evidence moved the score, the rationale says what the model gave.
  const model = computeCompositeScore(pillars, { evidence: false })
  const lifted = model != null && model !== composite ? ` Checked evidence moved it from the model's ${model}.` : ''

  const min = entries.reduce((m, p) => (p.score < m.score ? p : m))

  // Evidence coverage: fraction of pillars with ≥1 qualifying evidence item.
  // No evidence arrays at all → LLM-only data (coverage 0).
  const { fraction: coverage, none: evidenceMissing } = evidenceCoverage(entries, now, thresholds)
  // Confirmed web sources that do not count only because of their age.
  const blocked = { stale: 0, undated: 0 }
  for (const p of entries) for (const e of p.evidence ?? []) {
    const why = blockedReason(e, now, thresholds)
    if (why) blocked[why]++
  }
  const blockedNote = blocked.stale || blocked.undated
    ? ` Confirmed sources not counted: ${[
        blocked.stale ? `${blocked.stale} stale` : null,
        blocked.undated ? `${blocked.undated} undated` : null,
      ].filter(Boolean).join(', ')} (add a dated source, or record an evergreen or override reason).`
    : ''

  const fatal = entries.find((p) => p.score <= 2)
  if (fatal) {
    return {
      verdict: 'DROP',
      rationale: `${fatal.name} scored ${fatal.score}/10 — a pillar at 2 or below is a fatal blocker.`,
    }
  }
  if (composite < 45) {
    return { verdict: 'DROP', rationale: `Score ${composite} is below the 45 floor.` }
  }
  if (composite >= 70 && min.score >= 4) {
    if (coverage >= 0.6) {
      return {
        verdict: 'BUILD',
        rationale: `Score ${composite}, no pillar below 4, and ${Math.round(coverage * 100)}% of pillars backed by qualifying non-LLM evidence.${lifted}`,
      }
    }
    return {
      verdict: 'VALIDATE',
      rationale: evidenceMissing
        ? `Score ${composite} meets the BUILD bar, but the scores carry no recorded evidence (LLM-only), so it stays at VALIDATE until real evidence is gathered.`
        : `Score ${composite} meets the BUILD bar, but only ${Math.round(coverage * 100)}% of pillars have qualifying non-LLM evidence (60% needed), so it stays at VALIDATE.${blockedNote}${lifted}`,
    }
  }
  if (composite >= 55) {
    return {
      verdict: 'VALIDATE',
      rationale: `Score ${composite} is promising; weakest pillar is ${min.name} at ${min.score}/10, so validate its assumptions first.${lifted}`,
    }
  }
  if (composite >= 45) {
    return {
      verdict: 'PARK',
      rationale: `Score ${composite} sits in the 45 to 54 park band; weakest pillar is ${min.name} at ${min.score}/10.`,
    }
  }
  return { verdict: 'DROP', rationale: `Score ${composite} is below the 45 floor.` }
}

// ── Time formatting ───────────────────────────────────────────────────────────

export function timeAgo(iso) {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

// ── Status badge definitions ──────────────────────────────────────────────────
// C3: 'partial' is renamed to 'legacy' so it cannot be confused with a runtime
// status. Backward-compat alias keeps old stored items rendering correctly.


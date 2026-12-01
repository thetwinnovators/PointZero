import { describe, it, expect } from 'vitest'
import { computeCompositeScore, computeVerdict, PILLAR_WEIGHTS } from '../shared.js'
import { extractStage5 } from '../stages/stage5Scorecard.js'

// Helper — build a pillars object from 5 scores in canonical order, with the
// stored 25/25/20/15/15 weights.
function pillars(des, feas, via, def, resp, extra = {}) {
  const mk = (name, score, weight) => ({ [name]: { score, weight, ...(extra[name] ?? {}) } })
  return {
    ...mk('Desirability', des, 25),
    ...mk('Feasibility', feas, 25),
    ...mk('Viability', via, 20),
    ...mk('Defensibility', def, 15),
    ...mk('Responsibility', resp, 15),
  }
}

// Evidence helpers
const userEvidence = [{ claim: 'said so in interview', source: 'user_discovery', confidence: 'high' }]
const llmEvidence  = [{ claim: 'model assumption', source: 'llm', confidence: 'low' }]

// ── computeCompositeScore ─────────────────────────────────────────────────────

describe('computeCompositeScore', () => {
  it('computes round(Σ score×weight / Σweights × 10) on the 0–100 domain', () => {
    // 8×25 + 7×25 + 6×20 + 5×15 + 6×15 = 660 → 6.6 × 10 = 66
    expect(computeCompositeScore(pillars(8, 7, 6, 5, 6))).toBe(66)
  })

  it('maps all-10 pillars to 100 (no artificial 88 cap)', () => {
    expect(computeCompositeScore(pillars(10, 10, 10, 10, 10))).toBe(100)
  })

  it('maps all-1 pillars to 10 and all-5s to 50', () => {
    expect(computeCompositeScore(pillars(1, 1, 1, 1, 1))).toBe(10)
    expect(computeCompositeScore(pillars(5, 5, 5, 5, 5))).toBe(50)
  })

  it('falls back to the canonical 25/25/20/15/15 weights when weights are missing', () => {
    const noWeights = Object.fromEntries(
      Object.entries(pillars(8, 7, 6, 5, 6)).map(([k, v]) => [k, { score: v.score }])
    )
    expect(computeCompositeScore(noWeights)).toBe(66)
    expect(PILLAR_WEIGHTS.Desirability + PILLAR_WEIGHTS.Feasibility + PILLAR_WEIGHTS.Viability
      + PILLAR_WEIGHTS.Defensibility + PILLAR_WEIGHTS.Responsibility).toBe(100)
  })

  it('clamps out-of-range scores into [0, 10]', () => {
    expect(computeCompositeScore(pillars(15, 10, 10, 10, 10))).toBe(100)
    expect(computeCompositeScore(pillars(-3, 1, 1, 1, 1))).toBe(
      computeCompositeScore(pillars(0, 1, 1, 1, 1))
    )
  })

  it('skips pillars without a numeric score and reweights over the rest', () => {
    const p = {
      Desirability: { score: 8, weight: 25 },
      Feasibility:  { score: 'high', weight: 25 },  // non-numeric → skipped
    }
    // Only Desirability counts: 8×25/25 × 10 = 80
    expect(computeCompositeScore(p)).toBe(80)
  })

  it('returns null for empty, missing, or score-less pillars', () => {
    expect(computeCompositeScore(null)).toBeNull()
    expect(computeCompositeScore(undefined)).toBeNull()
    expect(computeCompositeScore({})).toBeNull()
    expect(computeCompositeScore({ Desirability: { weight: 25 } })).toBeNull()
  })
})

// ── extractStage5 — LLM arithmetic is ignored ────────────────────────────────

describe('extractStage5 composite override', () => {
  it('replaces the LLM compositeScore with the code-computed value', () => {
    const raw = JSON.stringify({ compositeScore: 12, pillars: pillars(8, 7, 6, 5, 6) })
    const { data, status } = extractStage5(raw)
    expect(status).toBe('success')
    expect(data.compositeScore).toBe(66)   // not the model's 12
  })

  it('no longer caps the composite at 88', () => {
    const raw = JSON.stringify({ compositeScore: 88, pillars: pillars(10, 10, 10, 10, 10) })
    const { data } = extractStage5(raw)
    expect(data.compositeScore).toBe(100)
  })

  it('still repairs formula-shaped compositeScore output so pillar values survive', () => {
    const raw = `{
  "pillars": ${JSON.stringify(pillars(5, 5, 5, 5, 5))},
  "compositeScore": (5×25 + 5×25 + 5×20 + 5×15 + 5×15) / 100 × 10 = 64
}`
    const { data, status } = extractStage5(raw)
    expect(status).toBe('success')
    expect(data.compositeScore).toBe(50)   // computed from pillars, not the model's 64
  })

  it('flags a scorecard without usable pillars as model-incomplete', () => {
    const { status } = extractStage5(JSON.stringify({ compositeScore: 70, pillars: {} }))
    expect(status).toBe('model-incomplete')
  })
})

// ── computeVerdict ────────────────────────────────────────────────────────────

describe('computeVerdict', () => {
  it('returns null without stage5 pillars', () => {
    expect(computeVerdict(null)).toBeNull()
    expect(computeVerdict({})).toBeNull()
    expect(computeVerdict({ stage5: {} })).toBeNull()
    expect(computeVerdict({ stage5: { pillars: {} }, compositeScore: 80 })).toBeNull()
  })

  it('BUILD: composite ≥70, no pillar <4, ≥60% pillars with non-llm evidence', () => {
    const p = pillars(8, 8, 7, 6, 7, {
      Desirability:  { evidence: userEvidence },
      Feasibility:   { evidence: userEvidence },
      // A confirmed web source dated within the fresh window (research update RS-12).
      Viability:     { evidence: [{ claim: 'searx result', source: 'web', confirmedAt: '2026-11-20T00:00:00Z', publishedDate: new Date(Date.now() - 30 * 864e5).toISOString() }] },
      Defensibility: { evidence: llmEvidence },
      Responsibility:{ evidence: llmEvidence },
    })
    const item = { stage5: { pillars: p }, compositeScore: computeCompositeScore(p) }
    const v = computeVerdict(item)
    expect(v.verdict).toBe('BUILD')
    expect(v.rationale).toMatch(/non-LLM evidence/)
  })

  it('never awards BUILD when evidence is missing — capped at VALIDATE with a note', () => {
    const p = pillars(8, 8, 7, 6, 7)   // no evidence arrays at all (existing data)
    const item = { stage5: { pillars: p }, compositeScore: computeCompositeScore(p) }
    const v = computeVerdict(item)
    expect(item.compositeScore).toBeGreaterThanOrEqual(70)
    expect(v.verdict).toBe('VALIDATE')
    expect(v.rationale).toMatch(/LLM-only/)
  })

  it('caps at VALIDATE when non-llm evidence coverage is below 60%', () => {
    const p = pillars(8, 8, 7, 6, 7, {
      Desirability: { evidence: userEvidence },   // 1/5 = 20% coverage
      Feasibility:  { evidence: llmEvidence },
    })
    const v = computeVerdict({ stage5: { pillars: p }, compositeScore: 75 })
    expect(v.verdict).toBe('VALIDATE')
    expect(v.rationale).toMatch(/60%/)
  })

  it('VALIDATE: composite ≥55 with a weak (3) but non-fatal pillar', () => {
    const v = computeVerdict({ stage5: { pillars: pillars(8, 8, 8, 3, 8) }, compositeScore: 72 })
    expect(v.verdict).toBe('VALIDATE')
    expect(v.rationale).toMatch(/Defensibility/)
  })

  it('PARK: composite in [45, 55)', () => {
    expect(computeVerdict({ stage5: { pillars: pillars(5, 5, 5, 5, 5) }, compositeScore: 45 }).verdict).toBe('PARK')
    expect(computeVerdict({ stage5: { pillars: pillars(5, 5, 5, 5, 5) }, compositeScore: 54 }).verdict).toBe('PARK')
    expect(computeVerdict({ stage5: { pillars: pillars(6, 6, 5, 5, 5) }, compositeScore: 55 }).verdict).toBe('VALIDATE')
  })

  it('DROP: composite below 45', () => {
    const v = computeVerdict({ stage5: { pillars: pillars(4, 4, 4, 4, 4) }, compositeScore: 40 })
    expect(v.verdict).toBe('DROP')
    expect(v.rationale).toMatch(/45/)
  })

  it('DROP: any pillar ≤2 is fatal even with a high composite', () => {
    const v = computeVerdict({ stage5: { pillars: pillars(10, 10, 10, 2, 10) }, compositeScore: 85 })
    expect(v.verdict).toBe('DROP')
    expect(v.rationale).toMatch(/Defensibility/)
  })

  it('recomputes the composite from pillars when item.compositeScore is absent', () => {
    const v = computeVerdict({ stage5: { pillars: pillars(5, 5, 5, 5, 5) } })
    expect(v.verdict).toBe('PARK')   // composite 50
  })

  it('BUILD boundary: composite exactly 70 and min pillar exactly 4 qualifies', () => {
    const p = pillars(8, 8, 7, 4, 7, {
      Desirability:  { evidence: userEvidence },
      Feasibility:   { evidence: userEvidence },
      Viability:     { evidence: userEvidence },
      Defensibility: { evidence: userEvidence },
      Responsibility:{ evidence: userEvidence },
    })
    // 8×25+8×25+7×20+4×15+7×15 = 705 → 70.5 → 71… use compositeScore 70 directly
    const v = computeVerdict({ stage5: { pillars: p }, compositeScore: 70 })
    expect(v.verdict).toBe('BUILD')
  })
})

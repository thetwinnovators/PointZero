// src/pointzero/views/components/feasibilityLayout.js — where each factor goes on
// the feasibility board (FeasibilityBoard.jsx), and what a note dragged to a
// spot means, kept apart so both can be tested.

/** The four quadrants: where a factor sits, what that means, and its note colour (palette tints only). */
export const QUADRANTS = {
  strength: { label: 'Strengths', hint: 'Counts a lot, and looks feasible', cls: 'bg-build-tint border-build-accent' },
  risk: { label: 'Fix first', hint: 'Counts a lot, but looks hard', cls: 'bg-drop-tint border-drop-accent' },
  easy: { label: 'Easy, minor', hint: 'Counts little, and looks feasible', cls: 'bg-primary-tint border-primary-soft' },
  watch: { label: 'Watch', hint: 'Counts little, and looks hard', cls: 'bg-page border-ink-muted' },
}

const clamp01 = (v) => Math.max(0, Math.min(1, v))

/** A factor's score: yours if you set one, else the model's. */
export const scoreOf = (f) => f.userScore ?? f.modelScore ?? 0

/**
 * Where each factor goes, 0–1 on both axes: exactly where its weight and
 * score put it. Notes may overlap (user, 2026-12-02); the one you point at
 * or focus comes to the front. Notes on the very same spot get `stack` 0, 1,
 * 2… so the board can fan them out a few pixels and each stays visible.
 */
export function placeFactors(factors) {
  const fair = 100 / Math.max(1, factors.length)
  const seen = new Map()
  return factors.map((f, index) => {
    const score = scoreOf(f)
    const x = clamp01((f.weightPct ?? 0) / (2 * fair))
    const ny = clamp01((score - 1) / 9)
    const quadrant = x >= 0.5 ? (ny >= 0.5 ? 'strength' : 'risk') : (ny >= 0.5 ? 'easy' : 'watch')
    const spot = `${x.toFixed(4)},${ny.toFixed(4)}`
    const stack = seen.get(spot) ?? 0
    seen.set(spot, stack + 1)
    return { f, index, score, x, ny, quadrant, stack }
  })
}

/**
 * The board in figures (user, 2026-12-05): the weighted score, how many
 * factors and how much weight sit in each quadrant, and the factors that
 * help and hurt the total most. Only reads the notes; changes nothing.
 */
export function boardReading(notes) {
  const n = Math.max(1, notes.length)
  const fair = 100 / n
  const byQuadrant = Object.fromEntries(Object.keys(QUADRANTS).map((q) => [q, { count: 0, weight: 0 }]))
  let total = 0, weightSum = 0
  for (const note of notes) {
    const w = note.f.weightPct ?? 0
    byQuadrant[note.quadrant].count += 1
    byQuadrant[note.quadrant].weight += w
    total += note.score * w
    weightSum += w
  }
  const weighted = weightSum > 0 ? total / weightSum : 0
  const feasibleShare = weightSum > 0 ? ((byQuadrant.strength.weight + byQuadrant.easy.weight) / weightSum) * 100 : 0
  // Most help: the highest score × weight; most drag: the most weight lost below a 10.
  const by = (fn) => notes.reduce((best, x) => (best == null || fn(x) > fn(best) ? x : best), null)
  const strongest = by((x) => x.score * (x.f.weightPct ?? 0))
  const riskiest = by((x) => (10 - x.score) * (x.f.weightPct ?? 0))
  return { n: notes.length, fair, mid: 5.5, weighted, feasibleShare, byQuadrant, strongest, riskiest: riskiest === strongest && notes.length > 1 ? null : riskiest }
}

/** What a note dropped at (x, y) on the board means: a score of 1–10 and a weight in whole percent. */
export function valuesAt(factors, x, y) {
  const n = Math.max(1, factors.length)
  const fair = 100 / n
  return {
    score: Math.max(1, Math.min(10, Math.round(1 + clamp01(y) * 9))),
    weightPct: Math.max(1, Math.min(100 - (n - 1), Math.round(clamp01(x) * 2 * fair))),
  }
}

/**
 * A factor moved to a new score and weight. The others' weights shift in
 * proportion so the total stays 100%; each keeps the model's first weight
 * (modelWeightPct) so it can be reset. Marked placedByYou.
 */
export function moveFactor(factors, index, { score, weightPct }) {
  const others = factors.reduce((s, f, i) => (i === index ? s : s + (f.weightPct ?? 0)), 0)
  const scale = others > 0 ? (100 - weightPct) / others : 0
  const next = factors.map((f, i) => {
    const base = { ...f, modelWeightPct: f.modelWeightPct ?? f.weightPct }
    if (i === index) return { ...base, userScore: score, weightPct, placedByYou: true }
    return { ...base, weightPct: Math.max(1, Math.round((f.weightPct ?? 0) * scale)) }
  })
  // Rounding can leave the total a point or two off: settle it on the largest other weight.
  const diff = 100 - next.reduce((s, f) => s + f.weightPct, 0)
  if (diff !== 0 && next.length > 1) {
    const j = next.reduce((best, f, i) => (i !== index && (best < 0 || f.weightPct > next[best].weightPct) ? i : best), -1)
    next[j] = { ...next[j], weightPct: next[j].weightPct + diff }
  }
  return next
}

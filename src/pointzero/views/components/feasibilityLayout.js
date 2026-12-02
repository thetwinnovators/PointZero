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
// How far apart two notes must be, as a share of the board's travel, not to
// cover each other. The board passes its measured size; these defaults are a
// 148 × 76 px note on a board about 750 × 480 px.
const GAP_X = 0.26
const GAP_Y = 0.22
const STEPS = 40     // candidate spots per axis when a note has to move

/** A factor's score: yours if you set one, else the model's. */
export const scoreOf = (f) => f.userScore ?? f.modelScore ?? 0

/** Where each factor goes, 0–1 on both axes, with notes that would cover each other nudged apart. */
export function placeFactors(factors, { gapX = GAP_X, gapY = GAP_Y } = {}) {
  const fair = 100 / Math.max(1, factors.length)
  const placed = factors.map((f, index) => {
    const score = scoreOf(f)
    const x = clamp01((f.weightPct ?? 0) / (2 * fair))
    const y = clamp01((score - 1) / 9)
    const quadrant = x >= 0.5 ? (y >= 0.5 ? 'strength' : 'risk') : (y >= 0.5 ? 'easy' : 'watch')
    return { f, index, score, x, y, quadrant }
  })
  // Notes you placed keep their spot; each other note takes the nearest free
  // spot to where its values put it: moving up or down is preferred to
  // sideways (across is the weight), and leaving its quadrant costs most.
  const order = [...placed].sort((a, b) => Number(!!b.f.placedByYou) - Number(!!a.f.placedByYou))
  const out = []
  const free = (x, y) => !out.some((q) => Math.abs(q.x - x) < gapX && Math.abs(q.ny - y) < gapY)
  const side = (v) => v >= 0.5
  for (const p of order) {
    let best = { x: p.x, y: p.y, cost: free(p.x, p.y) ? 0 : Infinity }
    if (best.cost) {
      for (let i = 0; i <= STEPS; i++) {
        for (let j = 0; j <= STEPS; j++) {
          const x = i / STEPS, y = j / STEPS
          if (!free(x, y)) continue
          const cost = 2 * Math.abs(x - p.x) + Math.abs(y - p.y) + (side(x) !== side(p.x) || side(y) !== side(p.y) ? 10 : 0)
          if (cost < best.cost) best = { x, y, cost }
        }
      }
    }
    out.push({ ...p, x: best.x, ny: best.y })
  }
  return out.sort((a, b) => a.index - b.index)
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

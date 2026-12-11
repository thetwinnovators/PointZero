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
 * Where each note's box goes on a board of w × h px (user, 2026-12-10: "make
 * sure placement are realistic and has a logic behind it"). The factor's exact
 * point (its dot) comes from its weight and score; its note stays wholly inside
 * the dot's quadrant, never across a middle line, and as near the dot as it can
 * get without covering another note. Heavier factors are placed first, so they
 * sit nearest their dots. Returns, per note, { dotX, dotY, left, top, fits }:
 * fits is false only when the quadrant is too full, and the note then sits on
 * its nearest spot, overlapping.
 */
export function arrangeNotes(notes, { w, h, noteW, noteH, edge = 12, labelRoom = 28, gap = 8, step = 4 }) {
  const midX = w / 2, midY = h / 2
  const DOT_IN = 6   // keeps a dot at 1/10 or 10/10 visible inside the border
  const rectFor = (q) => {
    const left = q === 'easy' || q === 'watch'
    const top = q === 'easy' || q === 'strength'
    return {
      x0: left ? edge : midX + gap, x1: (left ? midX - gap : w - edge) - noteW,
      // The quadrant names sit in the outer corners: top ones at the top, bottom ones at the bottom.
      y0: top ? labelRoom : midY + gap, y1: (top ? midY - gap : h - labelRoom) - noteH,
    }
  }
  const order = notes.map((n, i) => i).sort((a, b) => (notes[b].f.weightPct ?? 0) - (notes[a].f.weightPct ?? 0) || a - b)
  const placed = []
  const out = new Array(notes.length)
  const clash = (l, t) => placed.some((p) => l < p.left + noteW + gap && l + noteW + gap > p.left && t < p.top + noteH + gap && t + noteH + gap > p.top)
  for (const i of order) {
    const n = notes[i]
    const dotX = Math.max(DOT_IN, Math.min(w - DOT_IN, n.x * w))
    const dotY = Math.max(DOT_IN, Math.min(h - DOT_IN, (1 - n.ny) * h))
    const r = rectFor(n.quadrant)
    const fitX = (v) => Math.max(r.x0, Math.min(Math.max(r.x0, r.x1), v))
    const fitY = (v) => Math.max(r.y0, Math.min(Math.max(r.y0, r.y1), v))
    // Ideal: the note centred on its dot, pulled inside its quadrant.
    const ix = fitX(dotX - noteW / 2), iy = fitY(dotY - noteH / 2)
    let best = clash(ix, iy) ? null : { left: ix, top: iy, d: 0 }
    if (!best) {
      for (let t = r.y0; t <= Math.max(r.y0, r.y1); t += step) {
        for (let l = r.x0; l <= Math.max(r.x0, r.x1); l += step) {
          if (clash(l, t)) continue
          const d = Math.hypot(l - ix, t - iy)
          if (!best || d < best.d) best = { left: l, top: t, d }
        }
      }
    }
    const spot = best ?? { left: ix, top: iy }
    placed.push(spot)
    out[i] = { dotX, dotY, left: spot.left, top: spot.top, fits: !!best }
  }
  return out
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

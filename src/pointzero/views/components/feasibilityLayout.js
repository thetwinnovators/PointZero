// src/pointzero/views/components/feasibilityLayout.js — where each factor goes on
// the feasibility board (FeasibilityBoard.jsx), kept apart so it can be tested.

/** The four quadrants: where a factor sits, what that means, and its note colour (palette tints only). */
export const QUADRANTS = {
  strength: { label: 'Strengths', hint: 'Counts a lot, and looks feasible', cls: 'bg-build-tint border-build-accent' },
  risk: { label: 'Fix first', hint: 'Counts a lot, but looks hard', cls: 'bg-drop-tint border-drop-accent' },
  easy: { label: 'Easy, minor', hint: 'Counts little, and looks feasible', cls: 'bg-primary-tint border-primary-soft' },
  watch: { label: 'Watch', hint: 'Counts little, and looks hard', cls: 'bg-page border-ink-muted' },
}

const clamp01 = (v) => Math.max(0, Math.min(1, v))

/** Where each factor goes, 0–1 on both axes, with notes that would cover each other nudged apart. */
export function placeFactors(factors) {
  const fair = 100 / Math.max(1, factors.length)
  const placed = factors.map((f, index) => {
    const score = f.userScore ?? f.modelScore ?? 0
    const x = clamp01((f.weightPct ?? 0) / (2 * fair))
    const y = clamp01((score - 1) / 9)
    const quadrant = x >= 0.5 ? (y >= 0.5 ? 'strength' : 'risk') : (y >= 0.5 ? 'easy' : 'watch')
    return { f, index, score, x, y, quadrant }
  })
  // Nudge overlapping notes down (or up at the bottom edge), one step at a time.
  const out = []
  for (const p of placed) {
    let { y } = p
    for (let tries = 0; tries < 12; tries++) {
      const hit = out.find((q) => Math.abs(q.x - p.x) < 0.13 && Math.abs(q.ny - y) < 0.16)
      if (!hit) break
      y = hit.ny - 0.17 >= 0 ? hit.ny - 0.17 : hit.ny + 0.17
      y = clamp01(y)
    }
    out.push({ ...p, ny: y })
  }
  return out
}

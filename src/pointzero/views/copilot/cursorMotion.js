// src/pointzero/views/copilot/cursorMotion.js — how the Copilot cursor moves
// (user, 2026-12-02): like a hand on a mouse, and steady, never abrupt.
//
// A move is a gentle arc (a quadratic curve bent a little to one side), timed
// by distance the way people point (short moves are quick, long ones take
// longer but not proportionally longer), with a soft start and a soft
// landing. No overshoot, no wobble, no jumps.

const lerp = (a, b, t) => a + (b - a) * t

/** Soft at both ends: a sine ease in and out. */
export const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2

/** How long a move of this many pixels takes, at most maxMs (0: no motion). */
export function moveDuration(distance, maxMs) {
  if (!maxMs) return 0
  const ms = 280 + 120 * Math.log2(1 + Math.max(0, distance) / 32)
  return Math.round(Math.min(maxMs, Math.max(Math.min(360, maxMs), ms)))
}

/**
 * The point at time t (0–1) on a move from `from` to `to`. `bend` picks how
 * far, and to which side, the arc leans (-1 to 1); a fixed bend for a given
 * pair of points keeps repeated moves calm.
 */
export function humanPath(from, to, bend = 0.5) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dist = Math.hypot(dx, dy)
  const lean = dist * 0.1 * Math.max(-1, Math.min(1, bend))
  const nx = dist ? -dy / dist : 0
  const ny = dist ? dx / dist : 0
  const c = { x: from.x + dx * 0.5 + nx * lean, y: from.y + dy * 0.5 + ny * lean }
  return (t) => {
    if (t <= 0) return { x: from.x, y: from.y }
    if (t >= 1) return { x: to.x, y: to.y }
    const u = easeInOutSine(t)
    const a = { x: lerp(from.x, c.x, u), y: lerp(from.y, c.y, u) }
    const b = { x: lerp(c.x, to.x, u), y: lerp(c.y, to.y, u) }
    return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u) }
  }
}

/** A steady bend for a move: alternates sides by direction, so the cursor does not swing back and forth at random. */
export const bendFor = (from, to) => ((to.x - from.x) >= 0 ? 0.6 : -0.6)

/** Where the Copilot logo is on screen (the cursor appears out of it): the panel's mark, else the header button's. */
export function logoPoint() {
  if (typeof document === 'undefined') return null
  const el = document.querySelector('[data-pz-id="copilot.panel"] header svg') ?? document.querySelector('[data-pz-id="shell.copilot"] svg')
  const r = el?.getBoundingClientRect?.()
  return r && (r.width || r.height) ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
}

// src/pointzero/views/team/organicMotion.js — how a simulated teammate's hand
// moves the mouse (user, 2026-12-04: "move in an organic fashion so that it
// appears more human-like"). What makes it read as a person:
//
// - a curved path with an uneven bow, different every time (a cubic curve
//   with two loose control points), not a neat arc;
// - minimum-jerk timing: a smooth start, the fastest point near the middle,
//   a long gentle landing, the way an arm moves;
// - a faint tremor along the way that fades out at both ends;
// - long moves often overshoot a few pixels and correct back slowly, and
//   sometimes stop halfway as if deciding where to go;
// - durations that follow distance (Fitts) but vary from move to move;
// - while "reading" or waiting, small slow drifts instead of a frozen cursor.
//
// Pure functions of `rand` (0–1), so they can be tested.

const clamp01 = (t) => Math.max(0, Math.min(1, t))

/** Minimum-jerk easing: the smooth speed curve of a reaching arm. */
export const minJerk = (t) => { const u = clamp01(t); return u * u * u * (10 - 15 * u + 6 * u * u) }

/** How long a move of this many pixels takes, in ms: longer for longer moves, never quite the same twice. */
export function organicDuration(distance, rand, scale = 1) {
  const base = 230 + 150 * Math.log2(1 + Math.max(0, distance) / 24)
  return Math.round(base * (0.85 + rand() * 0.4) * scale)
}

/** The point at time t (0–1) on one stroke from `from` to `to`. */
export function organicPath(from, to, rand) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dist = Math.hypot(dx, dy)
  const nx = dist ? -dy / dist : 0
  const ny = dist ? dx / dist : 0
  // An uneven bow to one side, at most 160 px.
  const bow = Math.max(-160, Math.min(160, (rand() - 0.5) * 0.5 * dist))
  const a = 0.22 + rand() * 0.16
  const b = 0.62 + rand() * 0.16
  const c1 = { x: from.x + dx * a + nx * bow * (0.6 + rand() * 0.6), y: from.y + dy * a + ny * bow * (0.6 + rand() * 0.6) }
  const c2 = { x: from.x + dx * b + nx * bow * (0.3 + rand() * 0.5), y: from.y + dy * b + ny * bow * (0.3 + rand() * 0.5) }
  // A faint tremor, gone at both ends so the cursor starts and lands cleanly.
  const amp = Math.min(1.4, dist / 140)
  const f1 = 4 + rand() * 4
  const f2 = 7 + rand() * 5
  const p1 = rand() * Math.PI * 2
  const p2 = rand() * Math.PI * 2
  return (t) => {
    if (t <= 0) return { x: from.x, y: from.y }
    if (t >= 1) return { x: to.x, y: to.y }
    const u = minJerk(t)
    const v = 1 - u
    const x = v * v * v * from.x + 3 * v * v * u * c1.x + 3 * v * u * u * c2.x + u * u * u * to.x
    const y = v * v * v * from.y + 3 * v * v * u * c1.y + 3 * v * u * u * c2.y + u * u * u * to.y
    const fade = Math.sin(Math.PI * t)
    return { x: x + fade * amp * Math.sin(2 * Math.PI * f1 * t + p1), y: y + fade * amp * Math.cos(2 * Math.PI * f2 * t + p2) }
  }
}

/**
 * A move as strokes: [{ to, scale, pause }]. Long moves sometimes stop on the
 * way; most longer ones overshoot by a few pixels and come back slowly.
 */
export function strokes(from, to, rand) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dist = Math.hypot(dx, dy)
  const out = []
  if (dist > 280 && rand() < 0.3) {
    // Halfway, a little off the line: a moment of deciding.
    const k = 0.45 + rand() * 0.2
    const off = (rand() - 0.5) * Math.min(120, dist * 0.2)
    const nx = -dy / dist
    const ny = dx / dist
    out.push({ to: { x: from.x + dx * k + nx * off, y: from.y + dy * k + ny * off }, scale: 0.8, pause: 80 + Math.round(rand() * 220) })
  }
  if (dist > 110 && rand() < 0.6) {
    const over = 4 + rand() * 12
    const ux = dx / dist
    const uy = dy / dist
    const side = (rand() - 0.5) * 6
    out.push({ to: { x: to.x + ux * over - uy * side, y: to.y + uy * over + ux * side }, scale: 1, pause: 30 + Math.round(rand() * 60) })
    out.push({ to, scale: 1.6, pause: 0 })   // the slow correction back
  } else {
    out.push({ to, scale: 1, pause: 0 })
  }
  return out
}

/** A small, slow drift near `at`, for idle moments: a few pixels, mostly sideways. */
export function driftTarget(at, rand, reading = false) {
  if (reading) return { x: at.x + 30 + rand() * 120, y: at.y + (rand() - 0.5) * 4 }
  return { x: at.x + (rand() - 0.5) * 18, y: at.y + (rand() - 0.5) * 12 }
}

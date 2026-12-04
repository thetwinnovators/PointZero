// src/pointzero/design/components/CardBanner.jsx — the default cover for a
// project card with no photo (user, 2026-12-04: "a generic design for the
// default card image banner instead of this plain grey… brand it to Point
// Zero… squares and the 0s in a pattern").
//
// A grid of the mark's two parts, the point (a square) and the zero, in one
// of four brand tones, with a large .0 cropped at the right. The layout and
// tone come from the project's id, so each card differs and stays the same
// on every visit. Drawn here, from the tokens; decorative (aria-hidden).

import { ZERO } from './logoPaths.js'

const W = 400
const H = 128
const CELL = 32
/** Where the large .0 starts. */
const MARK_X = 262

// Tint behind, mark colour on top: brand tokens only.
const TONES = [
  { bg: 'fill-primary-tint', ink: 'fill-primary' },
  { bg: 'fill-copilot-tint', ink: 'fill-copilot' },
  { bg: 'fill-build-tint', ink: 'fill-build-accent' },
  { bg: 'fill-validate-tint', ink: 'fill-validate-accent' },
]

/** A small, stable number stream from a string (FNV-1a, then xorshift). */
function stream(seed) {
  let h = 2166136261
  for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) }
  return () => {
    h ^= h << 13; h ^= h >>> 17; h ^= h << 5
    return ((h >>> 0) % 1000) / 1000
  }
}

export default function CardBanner({ seed = '', className = '' }) {
  const next = stream(seed || 'pointzero')
  const tone = TONES[Math.floor(next() * TONES.length)]
  const cells = []
  for (let y = 0; y < Math.ceil(H / CELL); y++) {
    for (let x = 0; x < Math.ceil(W / CELL); x++) {
      const r = next()
      // Nothing behind the large .0 on the right, so it stands clear.
      if (x * CELL + CELL > MARK_X) continue
      if (r < 0.22) cells.push({ x, y, kind: 'point', o: 0.18 + next() * 0.22 })
      else if (r < 0.4) cells.push({ x, y, kind: 'zero', o: 0.1 + next() * 0.14 })
    }
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"
      className={`block h-full w-full ${className}`} data-pz-cover="none">
      <rect width={W} height={H} className={tone.bg} />
      {cells.map((c) => (c.kind === 'point'
        ? <rect key={`${c.x}-${c.y}`} x={c.x * CELL + 11} y={c.y * CELL + 11} width="10" height="10" rx="1" className={tone.ink} opacity={c.o} />
        : <path key={`${c.x}-${c.y}`} d={ZERO} fillRule="evenodd" className={tone.ink} opacity={c.o}
            transform={`translate(${c.x * CELL + 6} ${c.y * CELL + 6}) scale(${20 / 64})`} />))}
      {/* The mark, large and cropped: the point on the baseline, then the zero. */}
      <g transform={`translate(${MARK_X} -4) scale(2.2)`} className={tone.ink}>
        <rect x="2" y="42" width="14" height="14" rx="1.5" opacity="0.55" />
        <path d={ZERO} fillRule="evenodd" opacity="0.3" />
      </g>
    </svg>
  )
}

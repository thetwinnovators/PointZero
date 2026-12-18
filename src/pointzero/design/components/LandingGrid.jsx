// src/pointzero/design/components/LandingGrid.jsx — the sign-in and landing
// pages' background (user, 2026-12-18): ShapeGrid, a drifting honeycomb that
// lights up around the cursor, replacing the waves. The waves' colour scheme
// is kept: a soft wash from teal into .0 magenta behind (.pz-landing-wash),
// grid lines in the soft teal, cells lit in the primary teal and, now and
// then, one in .0 magenta. Colours are read from the palette tokens at
// runtime, so nothing here is a new colour. Clicks never send a ripple (the
// pages have forms), and reduced motion holds the grid still.

import { useState } from 'react'
import ShapeGrid from './ShapeGrid.jsx'

/** A palette token's value, or null. */
function token(name) {
  if (typeof document === 'undefined') return null
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || null
}

export default function LandingGrid({ className = '' }) {
  const [c] = useState(() => ({ line: token('--color-primary-soft'), lit: token('--color-primary'), accent: token('--color-copilot') }))
  return (
    <div className={`overflow-hidden ${className}`.trim()}>
      <div className="pz-landing-wash absolute inset-0" />
      {c.line && c.lit && (
        <ShapeGrid className="absolute! inset-0" shape="hexagon" direction="diagonal" speed={0.3} cellSize={72}
          lineColor={c.line} hoverColor={c.lit} hoverFillColor={c.lit} accentColor={c.accent ?? c.lit}
          fillOpacity={0.12} radius={1.5} trail={0.6} glow={0.3} twinkle={0.4} fade={0.6}
          clickCascade={false} opacity={0.75} />
      )}
    </div>
  )
}

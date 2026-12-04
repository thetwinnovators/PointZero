// src/pointzero/design/components/LandingWaves.jsx — the landing page's
// background (user, 2026-12-02): GradientWaves in PointZero's own colours,
// teal at the horizon running into Copilot magenta, white crests, the same
// pairing as the Copilot button. Colours are read from the palette tokens at
// runtime, so nothing here is a new colour. Light mode, kept soft so the text
// above it stays easy to read; clicks never make swells (the page has a form).

import { useState } from 'react'
import GradientWaves from './GradientWaves.jsx'

/** A palette token as [r, g, b] in 0–1, or null. */
function tokenRgb(name) {
  if (typeof document === 'undefined') return null
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  // The build may shorten a token to three hex digits: accept both forms.
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v)
  if (!m) return null
  const hex = m[1].length === 3 ? m[1].replace(/./g, (d) => d + d) : m[1]
  const n = parseInt(hex, 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

export default function LandingWaves({ className = '' }) {
  const [colours] = useState(() => {
    // The waves lean teal (user, 2026-12-02): the wave body is the primary
    // teal, with Copilot magenta kept in the horizon haze. (Blending the two
    // into one colour turned a muddy slate, so they stay separate tokens.)
    return { horizon: tokenRgb('--color-copilot'), wave: tokenRgb('--color-primary'), crest: tokenRgb('--color-page') }
  })
  if (!colours.horizon || !colours.wave || !colours.crest) return null
  return (
    <GradientWaves
      {...colours}
      lightMode
      speed={0.3}
      amplitude={2.2}
      relief={0.8}
      opacity={0.9}
      brightness={1.5}
      grain={0.12}
      quality="low"
      dpr={0.5}
      fps={30}
      swellOnClick={false}
      parallaxStrength={0.35}
      className={className}
    />
  )
}

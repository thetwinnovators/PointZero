// daemon/src/flow-reports/brand.ts
//
// FlowAgent's own style guide, as constants an exporter can use.
//
// ── Where these values come from ─────────────────────────────────────────────
//
// `src/index.css` is the single source of truth for the running application:
// its `@theme` block defines the canvas, the text ramp, the borders and the
// semantic states. Everything below is transcribed from it rather than chosen
// here, so a report looks like the product it came from. If a token changes
// there, it changes here — the two are not independent.
//
// ── Two accents, and they are not interchangeable ────────────────────────────
//
// The bolt in `public/favicon.svg` is violet (#863bff, with a cyan highlight).
// The interface accent — buttons, Flow AI, `--color-accent` — is magenta
// (#d946ef). Both are real. The mark stays violet; rules, keylines and section
// headings take the magenta, which is what a user sees all day.
//
// ── On-light variants are not the dark ones lightened ────────────────────────
//
// A ramp tuned for #05070f fails on paper: #f87171 on white is a pink smear at
// 8pt. Each state therefore carries two values, picked to hold the same hue at
// both polarities rather than computed from one another.
//
// ── Severity and confidence must never share a colour family ─────────────────
//
// Severity gets the whole semantic ramp. Confidence gets greyscale and words.
// Collapsing them lets a reader mistake "we are sure this is minor" for "this
// might be serious", which is the one confusion this report exists to prevent.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import type { Severity } from './types.js'

const HERE = dirname(fileURLToPath(import.meta.url))

/** The mark. Violet, from `public/favicon.svg`. */
export const BOLT_VIOLET = '#863bff'
export const BOLT_VIOLET_DEEP = '#7e14ff'
export const BOLT_CYAN = '#47bfff'

/** The interface accent, from `--color-accent`. */
export const ACCENT = '#d946ef'
/** Fuchsia-600. The magenta above is a screen value; on paper it needs weight. */
export const ACCENT_ON_LIGHT = '#b81fd1'

/** Surfaces, from `--color-bg-*`. */
export const CANVAS = '#05070f'
export const DEEP = '#0b0d18'
export const GLASS = 'rgba(255,255,255,0.04)'
export const GLASS_STRONG = 'rgba(255,255,255,0.06)'

/** The text ramp on dark, from `--color-text-*`. */
export const TEXT_PRIMARY = 'rgba(255,255,255,0.92)'
export const TEXT_SECONDARY = 'rgba(255,255,255,0.62)'
export const TEXT_TERTIARY = 'rgba(255,255,255,0.38)'

/** And its counterpart on paper. Same three steps, inverted and darkened so the
 *  tertiary step stays readable rather than becoming decoration. */
export const INK = '#0d1018'
export const INK_SECONDARY = '#4a4f5e'
export const INK_TERTIARY = '#767c8c'

export const BORDER_DARK = 'rgba(255,255,255,0.08)'
export const BORDER_DARK_STRONG = 'rgba(255,255,255,0.16)'
export const BORDER_LIGHT = 'rgba(13,16,24,0.10)'
export const WASH = '#f5f5f8'

/**
 * The severity ramp, at both polarities.
 *
 * Five steps from four semantic tokens: critical and medium take danger and
 * warning directly, high sits between them on an orange that exists in neither
 * token set but is needed — four colours cannot carry five ranks without two of
 * them reading as the same urgency.
 */
export const SEVERITY_COLOUR: Record<Severity, { dark: string; light: string }> = {
  critical: { dark: '#f87171', light: '#c11d2b' },
  high: { dark: '#fb923c', light: '#c2410c' },
  medium: { dark: '#fbbf24', light: '#a16207' },
  low: { dark: '#a5b4fc', light: '#4f56c9' },
  info: { dark: 'rgba(255,255,255,0.45)', light: '#6b7280' },
}

export const SUCCESS = { dark: '#2dd4bf', light: '#0d8a7d' }

/**
 * The type stacks, from `--font-heading` and `--font-sans`.
 *
 * The fallbacks matter more here than in the browser: a PDF renders once, on
 * whatever fonts the machine has, and nobody sees it fail. League Spartan is
 * listed after Plus Jakarta Sans because it is bundled and geometric, so a
 * machine without the brand faces still produces a heading with the right
 * weight rather than dropping to Times.
 */
export const HEADING_STACK =
  `'Plus Jakarta Sans', 'League Spartan', 'Manrope', system-ui, sans-serif`
export const BODY_STACK = `'Manrope', 'Inter', system-ui, sans-serif`
export const MONO_STACK = `'JetBrains Mono', Consolas, 'Courier New', monospace`

/**
 * The faces to embed, in preference order per role.
 *
 * Files live beside the Poschi exporter's, which is where the repository keeps
 * its embedded type. A face that is not on disk is skipped and reported, never
 * substituted silently.
 */
const FACES: Array<{ family: string; weight: number; file: string; fmt: string }> = [
  { family: 'Manrope', weight: 400, file: 'Manrope-400.woff2', fmt: 'woff2' },
  { family: 'Manrope', weight: 600, file: 'Manrope-600.woff2', fmt: 'woff2' },
  { family: 'Manrope', weight: 700, file: 'Manrope-700.woff2', fmt: 'woff2' },
  { family: 'Plus Jakarta Sans', weight: 600, file: 'PlusJakartaSans-600.woff2', fmt: 'woff2' },
  { family: 'Plus Jakarta Sans', weight: 800, file: 'PlusJakartaSans-800.woff2', fmt: 'woff2' },
  // Bundled already, and the reason a missing brand face degrades rather than
  // collapses.
  { family: 'Inter', weight: 400, file: 'Inter-400.woff2', fmt: 'woff2' },
  { family: 'Inter', weight: 600, file: 'Inter-600.woff2', fmt: 'woff2' },
  { family: 'Inter', weight: 700, file: 'Inter-700.woff2', fmt: 'woff2' },
  { family: 'League Spartan', weight: 700, file: 'LeagueSpartan-Bold.ttf', fmt: 'truetype' },
]

const DIRS = [
  join(HERE, 'fonts'),
  join(HERE, '..', 'integrations', 'poschi', 'reports', 'fonts'),
]

let cached: { css: string; missing: string[] } | null = null

/**
 * The typefaces as inline `@font-face` rules, base64 in the document.
 *
 * Inline because the renderer must not make a network request: a report that
 * claims nothing left the machine cannot fetch a font while saying so.
 *
 * `missing` names the faces that were not found, so a caller can record it as a
 * limitation. A report set in the wrong typeface still says everything true and
 * still looks like it came from somewhere else; that is worth stating and not
 * worth failing an export over.
 */
export function flowAgentFontFace(): { css: string; missing: string[] } {
  if (cached) return cached
  const parts: string[] = []
  const missing: string[] = []

  for (const f of FACES) {
    let loaded = false
    for (const dir of DIRS) {
      try {
        const b64 = readFileSync(join(dir, f.file)).toString('base64')
        const mime = f.fmt === 'woff2' ? 'font/woff2' : 'font/ttf'
        parts.push(`@font-face{font-family:'${f.family}';font-weight:${f.weight};`
          + `font-style:normal;font-display:block;`
          + `src:url(data:${mime};base64,${b64}) format('${f.fmt}');}`)
        loaded = true
        break
      } catch { /* try the next directory */ }
    }
    if (!loaded) missing.push(`${f.family} ${f.weight}`)
  }

  cached = { css: parts.join(''), missing }
  return cached
}

/** The bolt, at a given height, in the brand violet with its cyan highlight
 *  flattened away — the gradient version is 40 KB of filters that a print
 *  engine renders as a grey box. */
export function boltMark(height: number, colour = BOLT_VIOLET): string {
  const w = (height * 48) / 46
  return `<svg width="${w.toFixed(1)}" height="${height}" viewBox="0 0 48 46" fill="none" aria-hidden="true">`
    + `<path fill="${colour}" d="M25.946 44.938c-.664.845-2.021.375-2.021-.698V33.937a2.26 2.26 0 0 0-2.262-2.262H10.287c-.92 `
    + '0-1.456-1.04-.92-1.788l7.48-10.471c1.07-1.497 0-3.578-1.842-3.578H1.237c-.92 0-1.456-1.04-.92-1.788L10.013.474c.214-.297.556-.474.92-.474h28.894c.92 '
    + '0 1.456 1.04.92 1.788l-7.48 10.471c-1.07 1.498 0 3.579 1.842 3.579h11.377c.943 0 1.473 1.088.89 1.83L25.947 44.94z"/></svg>'
}

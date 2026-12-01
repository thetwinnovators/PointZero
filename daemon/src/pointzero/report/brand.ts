// daemon/src/pointzero/report/brand.ts
//
// PointZero's brand for exported documents (PRD §7, FR-25): Inter only, the
// PointZero palette, and the PointZero wordmark.
//
// Text is #231F20 everywhere on light pages (PRD §7.2): hierarchy comes from
// size and weight, not from greyed text, so the three INK levels are the same
// colour and remain separate names only so the layout code reads clearly.
// The cover is the one dark surface (teal XX) and uses white text, which the
// PRD allows on #002F35.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

// ── Palette (PRD §7.3) ───────────────────────────────────────────────────────
export const BRAND = '#006E74'            // teal 100% — brand primary
export const ACCENT_ON_LIGHT = '#006E74'  // kickers, icons, rules on white
export const TEAL_ON_LIGHT = '#005974'    // blue-teal XX — the secondary accent on white
export const CANVAS = '#002F35'           // teal XX — cover background

export const TEXT_PRIMARY = '#FFFFFF'                  // on the cover
export const TEXT_SECONDARY = 'rgba(255,255,255,0.82)' // on the cover
export const TEXT_TERTIARY = 'rgba(255,255,255,0.66)'  // on the cover

export const INK = '#231F20'
export const INK_SECONDARY = '#231F20'
export const INK_TERTIARY = '#231F20'

export const BORDER_DARK = 'rgba(255,255,255,0.18)'
export const BORDER_LIGHT = '#EBEBEB'
export const WASH = '#E8F6F7'

// ── Type (PRD §7.2) ──────────────────────────────────────────────────────────
export const BODY_STACK = `'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif`
export const HEADING_STACK = BODY_STACK

// Weights stop at semibold (600): PointZero sets nothing heavier.
const FACES = [
  { weight: 400, file: 'Inter-400.woff2' },
  { weight: 600, file: 'Inter-600.woff2' },
]
const FONT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'fonts')

let cached: { css: string; missing: string[] } | null = null

/**
 * Inter as inline `@font-face` rules. Inline because the PDF renderer runs
 * with no network: a face has to be in the document. `missing` names any face
 * not found on disk, so an export in the wrong typeface can say so instead of
 * failing.
 */
export function fontFace(): { css: string; missing: string[] } {
  if (cached) return cached
  const parts: string[] = []
  const missing: string[] = []
  for (const f of FACES) {
    try {
      const b64 = readFileSync(join(FONT_DIR, f.file)).toString('base64')
      parts.push(`@font-face{font-family:'Inter';font-weight:${f.weight};font-style:normal;`
        + `font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2');}`)
    } catch {
      missing.push(`Inter ${f.weight}`)
    }
  }
  cached = { css: parts.join(''), missing }
  return cached
}

/**
 * The PointZero mark: a square frame with its origin point, the same square
 * as the app's header. Square because PointZero's corners are 0–4 px, in
 * exports too. Flat SVG, print-safe.
 */
export function wordmark(height: number, colour = '#FFFFFF'): string {
  const inset = 1.2
  const dot = height / 4.5
  return `<svg width="${height}" height="${height}" viewBox="0 0 ${height} ${height}" fill="none" aria-hidden="true">`
    + `<rect x="${inset}" y="${inset}" width="${(height - 2 * inset).toFixed(1)}" height="${(height - 2 * inset).toFixed(1)}" rx="2" stroke="${colour}" stroke-width="2.4"/>`
    + `<rect x="${((height - dot) / 2).toFixed(1)}" y="${((height - dot) / 2).toFixed(1)}" width="${dot.toFixed(1)}" height="${dot.toFixed(1)}" fill="${colour}"/></svg>`
}

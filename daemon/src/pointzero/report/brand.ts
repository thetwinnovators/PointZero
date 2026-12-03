// daemon/src/pointzero/report/brand.ts
//
// PointZero's brand for exported documents (PRD §7, FR-25): Public Sans and
// Hanken Grotesk only (typeface correction, 2026-12-02), the PointZero palette,
// and the PointZero wordmark.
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
export const CANVAS = '#002F35'           // teal XX — dark surface
export const MAGENTA = '#881E87'          // purple 100% — the app's Copilot magenta
// The cover (user, 2026-12-02): teal to magenta, the same two palette colours
// as the app's Copilot button. White text holds at least 6:1 across it.
export const COVER_GRADIENT = `linear-gradient(120deg, ${BRAND} 0%, ${MAGENTA} 100%)`

export const TEXT_PRIMARY = '#FFFFFF'                  // on the cover
export const TEXT_SECONDARY = 'rgba(255,255,255,0.82)' // on the cover
export const TEXT_TERTIARY = 'rgba(255,255,255,0.66)'  // on the cover

export const INK = '#231F20'
export const INK_SECONDARY = '#231F20'
export const INK_TERTIARY = '#231F20'

export const BORDER_DARK = 'rgba(255,255,255,0.18)'
export const BORDER_LIGHT = '#EBEBEB'
export const WASH = '#E8F6F7'

// ── Type (PRD §7.2; typeface correction, 2026-12-02) ─────────────────────────
// Public Sans for headings, brand lines and the score; Hanken Grotesk for body
// text, labels, tables, numbers and IDs. Each falls back to the generic
// sans-serif only. Both are SIL Open Font License 1.1 (fonts/OFL-*.txt), which
// allows embedding them in a PDF.
export const HEADING_FAMILY = 'Public Sans'
export const BODY_FAMILY = 'Hanken Grotesk'
export const BODY_STACK = `'${BODY_FAMILY}', sans-serif`
export const HEADING_STACK = `'${HEADING_FAMILY}', sans-serif`
/** Numbers, IDs and counts: the body face (its digits are all one width). */
export const DATA_STACK = BODY_STACK

// Variable fonts (weights 100–900, declared 300–600: the weights PointZero uses), latin and
// latin-ext, from @fontsource-variable 5.3.0.
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'
const FACES = [
  { family: HEADING_FAMILY, file: 'PublicSans-latin-wght.woff2', range: LATIN },
  { family: HEADING_FAMILY, file: 'PublicSans-latin-ext-wght.woff2', range: LATIN_EXT },
  { family: BODY_FAMILY, file: 'HankenGrotesk-latin-wght.woff2', range: LATIN },
  { family: BODY_FAMILY, file: 'HankenGrotesk-latin-ext-wght.woff2', range: LATIN_EXT },
]
const FONT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'fonts')

let cached: { css: string; missing: string[] } | null = null

/**
 * The two faces as inline `@font-face` rules. Inline because the PDF renderer
 * runs with no network: a face has to be in the document. `missing` names any
 * face not found on disk, so an export in the wrong typeface can say so
 * instead of failing.
 */
export function fontFace(): { css: string; missing: string[] } {
  if (cached) return cached
  const parts: string[] = []
  const missing: string[] = []
  for (const f of FACES) {
    try {
      const b64 = readFileSync(join(FONT_DIR, f.file)).toString('base64')
      parts.push(`@font-face{font-family:'${f.family}';font-weight:300 600;font-style:normal;`
        + `font-display:block;unicode-range:${f.range};src:url(data:font/woff2;base64,${b64}) format('woff2');}`)
    } catch {
      missing.push(`${f.family} (${f.file})`)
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

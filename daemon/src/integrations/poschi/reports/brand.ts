// daemon/src/integrations/poschi/reports/brand.ts
//
// The palette these reports print in: FlowAgent's.
//
// ── This used to be POSCHI's own palette, and the change was deliberate ──────
//
// Every colour here was once transcribed from POSCHI's src/styles/index.css —
// sage #5A6E4A, square corners, their off-white page — on the reasoning that a
// report about a company should look like that company, with FlowAgent credited
// in the footer as the author. That reasoning was sound and it was overruled on
// purpose: these are FlowAgent's reports, and a POSCHI report and a Flow Report
// side by side should be recognisably the same document from the same tool.
//
// What that costs is the visual signal of who analysed whom. The masthead
// therefore has to carry it in words, which it does, and that is now the only
// thing keeping the two apart — so do not quietly remove it.
//
// ── One source of truth, imported ────────────────────────────────────────────
//
// The values come from `flow-reports/brand.ts` by import. Transcribing them
// would put two palettes in the tree that agree today and diverge the first
// time either is tuned, with nothing to say which one is stale.
//
// ── The typefaces did not change ─────────────────────────────────────────────
//
// League Spartan for display and Inter for body were already both products'
// faces, so the wordmark and the body text are untouched. All faces stay
// embedded as data URIs rather than linked: the renderer runs in a headless
// browser with no network, and a missing webfont fails silently into whatever
// the fallback is — the one failure mode nobody notices until a client has the
// document.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import * as FA from '../../../flow-reports/brand.js'

const HERE = dirname(fileURLToPath(import.meta.url))

// ── The palette is FlowAgent's ───────────────────────────────────────────────
//
// These constants kept their names when the values changed, so the ten
// renderers and two SVG builders that import them did not have to be touched
// one by one. The names now describe the ROLE each colour plays rather than the
// colour it used to be: `POSCHI_GREEN` is the accent that touches type, not a
// green. Renaming them is a separate change to make on a quiet day.
//
// Every value below is imported from `flow-reports/brand.ts` rather than
// transcribed, because a copied palette drifts the first time one of them is
// tuned and nothing says which is stale.

/**
 * The accent that touches type on the printed page.
 *
 * Teal, not the brand magenta, and the reasoning is Flow Reports' own: in the
 * body of a report magenta collided with severity, so a page where the field
 * labels, the section rules and half the severities were all magenta had no way
 * to tell a heading from a warning. Teal carries the structure and magenta is
 * left to mean something. It takes the place sage held here, which is the same
 * role the same way round.
 */
export const POSCHI_GREEN = FA.TEAL_ON_LIGHT
export const POSCHI_GREEN_ON_DARK = FA.TEAL_ON_DARK

/** The tints either side of it: a muted mark, and two filled surfaces that
 *  still read as the brand rather than as grey. */
export const POSCHI_GREEN_LIGHT = FA.ACCENT
export const POSCHI_GREEN_WASH = FA.WASH
export const POSCHI_GREEN_SUBTLE = '#fafafc'

/** The cover accent. Magenta is FlowAgent's interface accent and stays on the
 *  cover, where nothing competes with it. */
export const POSCHI_LIME = FA.ACCENT

/** What marks "this is the thing you asked about". The cyan from the bolt's
 *  own highlight, which is the one other colour the mark contains. */
export const POSCHI_GOLD = FA.BOLT_CYAN

/** The FlowAgent violet, as the mark uses everywhere else in the product. */
export const FLOWAGENT_VIOLET = FA.BOLT_VIOLET

// The surface palette.
export const INK = FA.INK
/** White, not an off-white: Flow Reports prints on `#fff` and two documents
 *  from the same tool on a desk should not be two different papers. */
export const PAGE_LIGHT = '#ffffff'
export const SURFACE_DARK = FA.DEEP
export const BORDER_DARK = FA.BORDER_DARK
export const BORDER_LIGHT = FA.BORDER_LIGHT
export const BORDER_STRONG = 'rgba(13, 16, 24, 0.18)'
export const MUTED = FA.INK_SECONDARY
export const MUTED_ON_DARK = FA.TEXT_SECONDARY

/** 1mm, matching the chips Flow Reports sets. POSCHI's surfaces were square
 *  because POSCHI's are; these documents are FlowAgent's now. */
export const RADIUS = '1mm'

/** The cover is the deep canvas, which is where the magenta and the violet
 *  bolt both have room to read. */
export const COVER_INK = FA.CANVAS

/** The FlowAgent bolt, same path the app draws. Inline so it needs no network
 *  and cannot 404 into an empty box on a client's desk. */
export function boltSvg(height: number, colour = FLOWAGENT_VIOLET): string {
  const w = (height * 48) / 46
  return `<svg width="${w.toFixed(1)}" height="${height}" viewBox="0 0 48 46" fill="none" aria-hidden="true">`
    + `<path fill="${colour}" d="M25.946 44.938c-.664.845-2.021.375-2.021-.698V33.937a2.26 2.26 0 0 0-2.262-2.262H10.287c-.92 `
    + '0-1.456-1.04-.92-1.788l7.48-10.471c1.07-1.497 0-3.578-1.842-3.578H1.237c-.92 0-1.456-1.04-.92-1.788L10.013.474c.214-.297.556-.474.92-.474h28.894c.92 '
    + '0 1.456 1.04.92 1.788l-7.48 10.471c-1.07 1.498 0 3.579 1.842 3.579h11.377c.943 0 1.473 1.088.89 1.83L25.947 44.94z"/></svg>'
}

const FACES: Array<{ family: string; weight: number; file: string; fmt: string }> = [
  { family: 'Inter', weight: 400, file: 'Inter-400.woff2', fmt: 'woff2' },
  { family: 'Inter', weight: 600, file: 'Inter-600.woff2', fmt: 'woff2' },
  { family: 'Inter', weight: 700, file: 'Inter-700.woff2', fmt: 'woff2' },
  { family: 'League Spartan', weight: 700, file: 'LeagueSpartan-Bold.ttf', fmt: 'truetype' },
]

/** The display stack, as one string so the cover and the section headings
 *  cannot drift apart.
 *
 *  The tracking Poschi put on their wordmark is deliberately not part of it: a
 *  tracked heading makes the print engine emit one glyph per run, and the
 *  heading stops matching a search in the text layer. */
export const DISPLAY_STACK = `'League Spartan', 'Manrope', system-ui, sans-serif`
export const BODY_STACK = `'Inter', system-ui, sans-serif`

let cached: { css: string; authentic: boolean } | null = null

/**
 * Poschi's typefaces as inline @font-face rules.
 *
 * `authentic` is false when any face is missing, and the caller is told rather
 * than left to notice: a report set in Arial where the brand expects League
 * Spartan still renders, still says everything true, and looks like it came
 * from somewhere else. That is worth reporting, and it is not worth failing an
 * export over.
 */
export function poschiFontFace(): { css: string; authentic: boolean } {
  if (cached) return cached
  const parts: string[] = []
  let authentic = true
  for (const f of FACES) {
    try {
      const b64 = readFileSync(join(HERE, 'fonts', f.file)).toString('base64')
      const mime = f.fmt === 'woff2' ? 'font/woff2' : 'font/ttf'
      parts.push(`@font-face{font-family:'${f.family}';font-weight:${f.weight};font-style:normal;`
        + `font-display:block;src:url(data:${mime};base64,${b64}) format('${f.fmt}');}`)
    } catch {
      authentic = false
    }
  }
  cached = { css: parts.join(''), authentic }
  return cached
}

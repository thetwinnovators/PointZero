// daemon/src/integrations/poschi/reports/brand.ts
//
// The two marks on a Poschi intelligence report, and the rule about which is
// which.
//
// ── Whose document is this ───────────────────────────────────────────────────
//
// It carries Poschi's name because it is about Poschi's business, and
// FlowAgent's because FlowAgent wrote it. Those are different claims and the
// page has to keep them apart: Poschi in the masthead as the subject, FlowAgent
// in the footer under "prepared by", in words. A reader who cannot tell which
// company analysed and which was analysed is one misunderstanding away from
// attributing a finding to the wrong party.
//
// ── The palette is Poschi's own, read from their app ─────────────────────────
//
// Every value below is copied out of src/styles/index.css in their repository,
// not chosen to look right. A report that invents its own palette is a report
// that looks like somebody else's company talking about them.
//
// This file was first written against src/styles/theme.css, which no longer
// exists, and it inherited three values that are now wrong — the detail is on
// each constant. Re-derive from index.css, not from here, if their brand moves
// again: the point of the comments is that the next person can check.
//
// ── The typefaces ────────────────────────────────────────────────────────────
//
// League Spartan for display, Inter for everything else. League Spartan is the
// wordmark — AppHeader, PoschiWordmark, Footer, Navbar, HeroSection,
// MaintenancePage and both auth layouts all set it by hand, always letter-spaced
// — and `brandFonts.ts` marks it the Poschi default heading with the vibe
// "POSCHI brand". Inter is the body face on `body` in index.css.
//
// Their UI headings (h1–h6) are Manrope, which is a third tier this document
// does not have a file for: Poschi loads every face from Google Fonts and ships
// no font binaries, so there is nothing to embed. Display falls to League
// Spartan rather than to a serif that is not theirs at all.
//
// Nanum Myeongjo used to be set here as the heading face. It is not a Poschi
// face and never was — it appears in their tree only inside `loadBrandFonts.ts`,
// the loader for the catalogue a *provider* picks their own microsite fonts
// from. A provider's option had been mistaken for the brand's own.
//
// All faces are embedded as data URIs rather than linked. The renderer runs in
// a headless browser with no network, and a missing webfont fails silently into
// whatever the fallback is: the one failure mode nobody notices until a client
// has the document.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))

/** `--brand` on light. Also their theme colour in public/manifest.json. */
export const POSCHI_GREEN = '#5A6E4A'
/** `--brand` under `.dark`, and what every component pairs with the light one:
 *  `text-[#5A6E4A] dark:text-[#8A9E7A]`.
 *
 *  Was #7CAF6C here, which their tree does not contain at all any more. */
export const POSCHI_GREEN_ON_DARK = '#8A9E7A'
/** The tints either side of the brand green: `--brand-light` for a muted mark,
 *  `--brand-lighter` and `--brand-subtle` for a filled surface that still reads
 *  as the brand rather than as grey. */
export const POSCHI_GREEN_LIGHT = '#8FA880'
export const POSCHI_GREEN_WASH = '#E8EDE5'
export const POSCHI_GREEN_SUBTLE = '#F4F6F2'
/** `--color-accent-lime`. Their fluorescent accent, used sparingly and never
 *  as a text colour on white — it does not carry meaning on its own here. */
export const POSCHI_LIME = '#C0FE03'
/** The focus gold from index.css. Kept because it is the one colour that marks
 *  "this is the thing you asked about" in their UI. */
export const POSCHI_GOLD = '#C9A84C'
/** The FlowAgent violet, as the mark uses everywhere else in the product. */
export const FLOWAGENT_VIOLET = '#863bff'

// Their surface palette, from the `:root` and `.dark` token blocks.
export const INK = '#0A0A0A'          // --foreground, and the dark --background
export const PAGE_LIGHT = '#FAFAF8'   // --background: an off-white, not #fff
export const SURFACE_DARK = '#1A1A1A' // --card under .dark
export const BORDER_DARK = '#27272a'  // --border under .dark; was #333333
/** `--border`. A hairline at 8% rather than a grey line: their cards separate
 *  by fill and shadow, and a heavier edge reads as an error state. */
export const BORDER_LIGHT = 'rgba(0, 0, 0, 0.08)'
export const BORDER_STRONG = 'rgba(0, 0, 0, 0.15)'
/** `--muted-foreground`. #595966, not the #717182 this file used to carry:
 *  index.css records that they raised it deliberately because the old value was
 *  ~4.48:1 on their page and only borderline AA. Shipping the old one would put
 *  a contrast failure they had already fixed back into their own document. */
export const MUTED = '#595966'
export const MUTED_ON_DARK = '#c4c4cc'
/** `--radius: 0`. Their surfaces are square, and rounding them is the single
 *  most visible way a document stops looking like it came from them. */
export const RADIUS = '0'

export const COVER_INK = INK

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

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
// ── The typefaces are Poschi's own, read from their app ──────────────────────
//
// Not chosen to look right: taken from src/styles/theme.css in their
// repository, which sets Nanum Myeongjo for headings and Inter for everything
// else, and from their components, which use #5A6E4A on light and #7CAF6C on
// dark. The wordmark is the name in League Spartan, which is what their mark
// is. A report that invents its own palette is a report that looks like
// somebody else's company talking about them.
//
// There is no Poschi logo image anywhere — their app is "House of Style", its
// manifest names icons at /icons/icon-*.png, and that directory does not exist
// in the repository — so the mark is typographic, which is what it is anyway.
//
// All faces are embedded as data URIs rather than linked. The renderer runs in
// a headless browser with no network, and a missing webfont fails silently into
// whatever the fallback is: the one failure mode nobody notices until a client
// has the document.
//
// Latin subsets, as woff2. Nanum Myeongjo's full face carries Korean and runs
// to 3 MB a weight; the Latin subset is 21 KB and is all a report in English
// can use.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))

/** Their theme colour — public/manifest.json, and the light-mode accent their
 *  components use. */
export const POSCHI_GREEN = '#5A6E4A'
/** Their OWN dark-mode green, not a lightened guess: every component that uses
 *  the accent pairs `text-[#5A6E4A]` with `dark:text-[#7CAF6C]`. */
export const POSCHI_GREEN_ON_DARK = '#7CAF6C'
/** The FlowAgent violet, as the mark uses everywhere else in the product. */
export const FLOWAGENT_VIOLET = '#863bff'

// Their surface palette, from the Admin portal's own classes.
export const INK = '#0A0A0A'          // page ink, and the dark background
export const SURFACE_DARK = '#1A1A1A' // a card on a dark page
export const BORDER_DARK = '#333333'
export const BORDER_LIGHT = '#E5E7EB' // tailwind gray-200, which they use
export const MUTED = '#717182'        // --muted-foreground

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
  { family: 'Nanum Myeongjo', weight: 400, file: 'NanumMyeongjo-400.woff2', fmt: 'woff2' },
  { family: 'Nanum Myeongjo', weight: 700, file: 'NanumMyeongjo-700.woff2', fmt: 'woff2' },
  { family: 'League Spartan', weight: 700, file: 'LeagueSpartan-Bold.ttf', fmt: 'truetype' },
]

let cached: { css: string; authentic: boolean } | null = null

/**
 * Poschi's typefaces as inline @font-face rules.
 *
 * `authentic` is false when any face is missing, and the caller is told rather
 * than left to notice: a report set in Arial where the brand expects Nanum
 * Myeongjo still renders, still says everything true, and looks like it came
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

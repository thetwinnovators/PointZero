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

import type { Severity } from './types.js'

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
 * Two hues, and steps within them.
 *
 * ── Why a duotone rather than a palette ──────────────────────────────────────
 *
 * The version before this gave every section its own hue from FlowAgent's
 * node-type accents — cyan, blue, green, violet, indigo, purple, pink — and set
 * severity on a second scale of rose, red, amber and indigo. Every page carried
 * four or five unrelated colours, and a document about security findings that
 * looks like a colour chart is a document nobody takes seriously. Worse, with
 * that many hues in play none of them meant anything: a reader cannot learn
 * seven colours across eighty pages.
 *
 * So: magenta for everything that wants attention, teal for everything that is
 * fine, and steps within each for degree. Two hues is few enough that a reader
 * picks up the rule in a page and never has to be told it.
 *
 * `--color-accent` (#d946ef) and `--color-success` (#2dd4bf) are the middles of
 * these two ramps and are FlowAgent's own; the steps either side are the same
 * hues lighter and darker.
 */
const MAGENTA = {
  300: '#f0abfc', 400: '#e879f9', 500: '#d946ef',
  600: '#c026d3', 700: '#a21caf', 800: '#86198f',
}
const TEAL = {
  300: '#5eead4', 400: '#2dd4bf', 500: '#14b8a6', 600: '#0d9488', 700: '#0f766e',
}
/** The one neutral, for the step that means "noted, not a problem". */
const SLATE = { dark: '#94a3b8', light: '#475569' }

/**
 * The severity ramp, across the duotone rather than within one half of it.
 *
 * ── Five steps of one hue was too few distinctions ───────────────────────────
 *
 * This ran all five down the magenta ramp. At the size severities are actually
 * set — a 10pt chip, a 9pt table cell — four adjacent steps of one hue read as
 * one colour repeated, and "high" and "medium" were distinguishable only by the
 * word beside them. One hue carries about three steps at that size, not five.
 *
 * So the top three take the magenta, spread wide enough to separate — light,
 * mid, deep — and the bottom two leave it. Low takes the teal, which is the
 * duotone's "this is fine" colour and is the honest reading of a low-severity
 * finding; informational takes slate, because it is a note rather than a lesser
 * problem.
 *
 * Both polarities are ordered so the graver a finding is the more it stands off
 * its background: light on the dark cover, dark on the printed page.
 */
export const SEVERITY_COLOUR: Record<Severity, { dark: string; light: string }> = {
  critical: { dark: '#f5d0fe', light: MAGENTA[800] },
  high: { dark: MAGENTA[400], light: MAGENTA[700] },
  medium: { dark: MAGENTA[600], light: MAGENTA[500] },
  low: { dark: TEAL[400], light: TEAL[600] },
  info: SLATE,
}

/** `--color-success`, and its on-paper sibling. The only thing teal is used
 *  for: a score in the top band, and a section with nothing wrong in it. */
export const SUCCESS = { dark: TEAL[400], light: TEAL[600] }
export const SUCCESS_SOFT = { dark: TEAL[300], light: TEAL[700] }

/**
 * The accent for a section.
 *
 * There used to be ten of these, one per section. They are one now — see the
 * note on the duotone above. A section is told apart by its number, its icon
 * and its name, which is how every other numbered document does it, and the
 * colour is free to mean something instead.
 *
 * Kept as a function rather than inlined so the call sites still read as
 * "the accent for this section", and so a future decision to differentiate
 * again has one place to do it.
 */
export const accentFor = (_category?: string): { dark: string; light: string } =>
  ({ dark: ACCENT, light: ACCENT_ON_LIGHT })

/**
 * The type stacks.
 *
 * ── Why not the application's own faces ──────────────────────────────────────
 *
 * `src/index.css` asks for Plus Jakarta Sans and Manrope, which the browser
 * fetches from Google Fonts. A PDF renderer cannot: it loads the page with no
 * network, so a face has to be on disk and embedded, and neither of those is.
 * Every export carried a warning saying it had been set in something else.
 *
 * Aptos ships with current Windows and Office; Helvetica is one of the fourteen
 * faces every PDF reader is required to have, and Chromium resolves it to Arial
 * or Liberation Sans where it is not installed. Between them there is no
 * machine that falls through to a serif, which is the failure worth avoiding —
 * a report set in Times looks like it came from somewhere else entirely.
 *
 * One stack for headings and body, differentiated by weight and size rather
 * than by family. A display face the reader does not have is worse than no
 * display face.
 */
export const HEADING_STACK = `Aptos, Helvetica, Arial, 'Liberation Sans', sans-serif`
export const BODY_STACK = `Aptos, Helvetica, Arial, 'Liberation Sans', sans-serif`
export const MONO_STACK = `'Aptos Mono', Consolas, 'Courier New', monospace`

/**
 * The `@font-face` rules to inline. There are none.
 *
 * Kept as a function rather than deleted so the exporter still has one place to
 * ask, and so `missing` stays part of the contract: if a brand face is ever
 * bundled, this is where it goes, and the caller already knows how to report
 * one that is absent.
 */
export function flowAgentFontFace(): { css: string; missing: string[] } {
  return { css: '', missing: [] }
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

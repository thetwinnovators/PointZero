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
 * The severity ramp, at both polarities.
 *
 * ── Five real tokens, not an invented ramp ───────────────────────────────────
 *
 * The first version of this picked five reds and ambers that looked right and
 * belonged to nothing. Every step below is one of FlowAgent's own tokens from
 * `src/index.css`, so a severity in a report is the same colour the application
 * would use for it:
 *
 *   critical  --color-signal    #f43f5e   rose
 *   high      --color-danger    #f87171   red
 *   medium    --color-warning   #fbbf24   amber
 *   low       --color-info      #a5b4fc   indigo
 *   info      --color-concept   #94a3b8   slate
 *
 * The `light` value of each is that same hue taken several steps darker, which
 * is what the hue needs to hold at 9pt on white. It is the same colour, not a
 * different one: red-400 becomes red-600, amber-400 becomes amber-700. A ramp
 * tuned for #05070f fails on paper — #f87171 on white is a pink smear.
 */
export const SEVERITY_COLOUR: Record<Severity, { dark: string; light: string }> = {
  critical: { dark: '#f43f5e', light: '#be123c' },
  high: { dark: '#f87171', light: '#dc2626' },
  medium: { dark: '#fbbf24', light: '#b45309' },
  low: { dark: '#a5b4fc', light: '#4f46e5' },
  info: { dark: '#94a3b8', light: '#475569' },
}

/** `--color-success`, teal, and its on-paper sibling. */
export const SUCCESS = { dark: '#2dd4bf', light: '#0d9488' }

/**
 * A colour per section, from FlowAgent's node-type accents.
 *
 * ── Why a section has a colour at all ────────────────────────────────────────
 *
 * This document runs to eighty-odd pages. A reader who opens it in the middle
 * needs to know which section they are in before they read a word, and a colour
 * carried by the divider, the contents row and every field label inside the
 * section does that without another line of chrome.
 *
 * The values are `--color-topic`, `--color-tool`, `--color-company` and the
 * rest — the accents the application already uses to distinguish one kind of
 * thing from another. Reusing them means the report and the product agree, and
 * that nobody has to invent a tenth colour that sits oddly beside the nine.
 *
 * These never carry severity. Severity has the ramp above, and a reader who
 * sees two colour systems cannot tell which one means "urgent".
 */
export const SECTION_ACCENT: Record<string, { dark: string; light: string }> = {
  error_log: { dark: '#f43f5e', light: '#be123c' }, // signal
  product_intel: { dark: '#d946ef', light: '#a21caf' }, // topic
  engineering_quality: { dark: '#06b6d4', light: '#0e7490' }, // tool
  monetization: { dark: '#10b981', light: '#047857' }, // learning
  seo: { dark: '#3b82f6', light: '#1d4ed8' }, // company
  marketplace_health: { dark: '#14b8a6', light: '#0f766e' }, // creator
  role_journeys: { dark: '#8b5cf6', light: '#6d28d9' }, // social post
  competitive_gaps: { dark: '#6366f1', light: '#4338ca' }, // article
  compliance: { dark: '#a855f7', light: '#7e22ce' }, // memory
  security_qa: { dark: '#ec4899', light: '#be185d' }, // video
}

/** The fallback for a category with no accent, so an interpolation never
 *  produces `undefined` in a stylesheet. */
export const SECTION_ACCENT_FALLBACK = { dark: '#d946ef', light: '#b81fd1' }

export const accentFor = (category: string): { dark: string; light: string } =>
  SECTION_ACCENT[category] ?? SECTION_ACCENT_FALLBACK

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

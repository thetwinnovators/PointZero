/**
 * Tokens are computed, not written.
 *
 * Spec §4.3: the model supplies *parameters* — a base size, a ratio, five named
 * colours, a motion stance — and code turns them into the token system. The
 * reason is consistency. A model asked to write thirty CSS custom properties
 * produces a scale with a wrong step in the middle, a shadow that does not
 * belong to the ramp, and two greys that differ by one hex digit. Given a ratio
 * and a base, arithmetic produces a scale that is right by construction.
 *
 * It also makes the contrast guarantee possible: every semantic pair is checked
 * against WCAG here, and a failing one is moved in OKLCH lightness until it
 * passes, with the adjustment recorded. A model cannot be asked to do that
 * reliably, and a design system where the text sometimes fails on the surface
 * is not a design system.
 */

import { ensureContrast, readableOn, parseHex, toHex, rgbToOklch, oklchToRgb, type ContrastFix } from './color.js'

export interface TypeParams {
  /** Base body size in px at the small viewport. */
  basePx: number
  /** Modular scale ratio — 1.2 minor third, 1.25 major third, 1.333 perfect fourth. */
  ratio: number
  /** Families by role. */
  sans: string
  display?: string
  mono?: string
}

export interface PaletteParams {
  surface: string
  text: string
  accent: string
  support?: string
  danger?: string
  success?: string
}

export interface DesignParams {
  name: string
  palette: PaletteParams
  type: TypeParams
  /** Base spacing step in px. */
  spacingBasePx?: number
  spacingRatio?: number
  radiusPx?: number
  /** 'calm' | 'crisp' | 'none' — decides durations and whether anything moves. */
  motion?: 'calm' | 'crisp' | 'none'
  dark?: boolean
}

export interface TokenEntry {
  name: string
  value: string
  category: 'color' | 'type' | 'space' | 'radius' | 'elevation' | 'motion' | 'breakpoint'
}

export interface CompiledTokens {
  tokens: TokenEntry[]
  css: string
  json: Record<string, Record<string, string>>
  /** Every contrast pair that had to be moved, and by how much. */
  adjustments: Array<{ pair: string; note: string; achieved: number }>
  /** Pairs that could not be made to pass. Never empty silently. */
  failures: string[]
}

const VIEWPORT_MIN = 360
const VIEWPORT_MAX = 1440

/**
 * A `clamp()` that grows from `minPx` at 360px to `maxPx` at 1440px.
 *
 * Written out rather than approximated: the slope is in vw units so the value
 * tracks the viewport continuously, and the preferred term carries the
 * intercept so the line actually passes through both endpoints.
 */
function fluid(minPx: number, maxPx: number): string {
  const slope = (maxPx - minPx) / (VIEWPORT_MAX - VIEWPORT_MIN)
  const intercept = minPx - slope * VIEWPORT_MIN
  const vw = round(slope * 100, 4)
  const rem = round(intercept / 16, 4)
  return `clamp(${round(minPx / 16, 4)}rem, ${rem}rem + ${vw}vw, ${round(maxPx / 16, 4)}rem)`
}

const round = (n: number, dp = 3): number => Number(n.toFixed(dp))

/** Steps below and above the base, named for their role rather than numbered. */
const TYPE_STEPS: Array<{ name: string; step: number }> = [
  { name: 'xs', step: -2 },
  { name: 'sm', step: -1 },
  { name: 'base', step: 0 },
  { name: 'lg', step: 1 },
  { name: 'xl', step: 2 },
  { name: '2xl', step: 3 },
  { name: '3xl', step: 4 },
  { name: '4xl', step: 5 },
]

const MOTION: Record<NonNullable<DesignParams['motion']>, { fast: number; base: number; slow: number; ease: string }> = {
  calm:  { fast: 160, base: 260, slow: 420, ease: 'cubic-bezier(0.22, 0.61, 0.36, 1)' },
  crisp: { fast: 90,  base: 150, slow: 240, ease: 'cubic-bezier(0.4, 0, 0.2, 1)' },
  none:  { fast: 0,   base: 0,   slow: 0,   ease: 'linear' },
}

/** Tint or shade a colour by moving OKLCH lightness, keeping hue and chroma. */
function shift(hex: string, delta: number): string {
  const rgb = parseHex(hex)
  if (!rgb) return hex
  const lch = rgbToOklch(rgb)
  return toHex(oklchToRgb({ ...lch, l: Math.min(1, Math.max(0, lch.l + delta)) }))
}

export function compileTokens(params: DesignParams): CompiledTokens {
  const tokens: TokenEntry[] = []
  const adjustments: CompiledTokens['adjustments'] = []
  const failures: string[] = []
  const add = (name: string, value: string, category: TokenEntry['category']): void => {
    tokens.push({ name, value, category })
  }

  // ── Colour, with contrast enforced ───────────────────────────────────────
  const surface = params.palette.surface
  const dark = params.dark ?? false
  const surfaceRaised = shift(surface, dark ? 0.045 : -0.028)
  const surfaceSunken = shift(surface, dark ? -0.035 : -0.055)
  const border = shift(surface, dark ? 0.12 : -0.14)

  const check = (label: string, fg: string, bg: string, target: number): string => {
    const fix: ContrastFix = ensureContrast(fg, bg, target)
    if (fix.adjustedFrom) {
      if (fix.achieved < target) failures.push(`${label}: ${fix.note}`)
      else adjustments.push({ pair: label, note: fix.note, achieved: fix.achieved })
    }
    return fix.hex
  }

  const text = check('text on surface', params.palette.text, surface, 4.5)
  const textMuted = check('muted text on surface', shift(text, dark ? -0.16 : 0.16), surface, 4.5)
  const accent = check('accent on surface', params.palette.accent, surface, 3)
  const accentText = check('text on accent', readableOn(params.palette.accent), params.palette.accent, 4.5)
  const danger = check('danger on surface', params.palette.danger ?? '#c0362c', surface, 3)
  const success = check('success on surface', params.palette.success ?? '#1f7a4d', surface, 3)
  const support = params.palette.support ? check('support on surface', params.palette.support, surface, 3) : accent

  add('--color-surface', surface, 'color')
  add('--color-surface-raised', surfaceRaised, 'color')
  add('--color-surface-sunken', surfaceSunken, 'color')
  add('--color-border', border, 'color')
  add('--color-text', text, 'color')
  add('--color-text-muted', textMuted, 'color')
  add('--color-accent', accent, 'color')
  add('--color-accent-contrast', accentText, 'color')
  add('--color-support', support, 'color')
  add('--color-danger', danger, 'color')
  add('--color-success', success, 'color')

  // ── Type ─────────────────────────────────────────────────────────────────
  const { basePx, ratio } = params.type
  for (const { name, step } of TYPE_STEPS) {
    const min = basePx * ratio ** step
    // Larger steps grow more between viewports; body text barely moves, which
    // is what keeps a long line readable on a phone.
    const growth = step <= 0 ? 1 : 1 + step * 0.06
    add(`--font-size-${name}`, fluid(round(min, 2), round(min * growth, 2)), 'type')
  }
  add('--font-family-sans', params.type.sans, 'type')
  if (params.type.display) add('--font-family-display', params.type.display, 'type')
  add('--font-family-mono', params.type.mono ?? 'ui-monospace, SFMono-Regular, Menlo, monospace', 'type')
  add('--line-height-tight', '1.15', 'type')
  add('--line-height-body', '1.6', 'type')
  add('--measure', '68ch', 'type')
  for (const [name, weight] of [['regular', '400'], ['medium', '500'], ['semibold', '600'], ['bold', '700']]) {
    add(`--font-weight-${name}`, weight as string, 'type')
  }

  // ── Space ────────────────────────────────────────────────────────────────
  const spaceBase = params.spacingBasePx ?? 4
  const spaceRatio = params.spacingRatio ?? 1.5
  for (let i = 0; i <= 8; i++) {
    const px = i === 0 ? 0 : spaceBase * spaceRatio ** (i - 1)
    add(`--space-${i}`, i === 0 ? '0' : `${round(px / 16, 4)}rem`, 'space')
  }

  // ── Radius ───────────────────────────────────────────────────────────────
  const r = params.radiusPx ?? 8
  add('--radius-sm', `${round(r / 2 / 16, 4)}rem`, 'radius')
  add('--radius-md', `${round(r / 16, 4)}rem`, 'radius')
  add('--radius-lg', `${round((r * 2) / 16, 4)}rem`, 'radius')
  add('--radius-full', '9999px', 'radius')

  // ── Elevation: shadow and z-index as one paired scale ────────────────────
  // Paired on purpose (spec §8.2): a level means "this floats above content and
  // sits at this z-index", so the two cannot drift apart.
  const shadowTint = dark ? '0, 0, 0' : '15, 23, 42'
  const levels: Array<[string, string, number]> = [
    ['flat', 'none', 0],
    ['raised', `0 1px 2px rgba(${shadowTint}, ${dark ? 0.5 : 0.08}), 0 1px 3px rgba(${shadowTint}, ${dark ? 0.4 : 0.06})`, 10],
    ['overlay', `0 8px 24px rgba(${shadowTint}, ${dark ? 0.55 : 0.12})`, 100],
    ['modal', `0 24px 60px rgba(${shadowTint}, ${dark ? 0.65 : 0.20})`, 1000],
  ]
  for (const [name, shadow, z] of levels) {
    add(`--shadow-${name}`, shadow, 'elevation')
    add(`--z-${name}`, String(z), 'elevation')
  }

  // ── Motion, with a reduced-motion strategy ───────────────────────────────
  const m = MOTION[params.motion ?? 'crisp']
  add('--duration-fast', `${m.fast}ms`, 'motion')
  add('--duration-base', `${m.base}ms`, 'motion')
  add('--duration-slow', `${m.slow}ms`, 'motion')
  add('--ease', m.ease, 'motion')

  // ── Breakpoints ──────────────────────────────────────────────────────────
  // Custom properties cannot be used in media queries, so these are documented
  // constants rather than usable tokens — recorded so nothing invents its own.
  for (const [name, px] of [['sm', 480], ['md', 768], ['lg', 1024], ['xl', 1440]]) {
    add(`--bp-${name}`, `${px}px`, 'breakpoint')
  }

  const byCategory: Record<string, Record<string, string>> = {}
  for (const t of tokens) {
    byCategory[t.category] ??= {}
    ;(byCategory[t.category] as Record<string, string>)[t.name] = t.value
  }

  return { tokens, css: renderCss(tokens, params), json: byCategory, adjustments, failures }
}

function renderCss(tokens: TokenEntry[], params: DesignParams): string {
  const group = (category: TokenEntry['category'], heading: string): string => {
    const rows = tokens.filter((t) => t.category === category)
    if (!rows.length) return ''
    return `\n  /* ${heading} */\n${rows.map((t) => `  ${t.name}: ${t.value};`).join('\n')}\n`
  }

  return `/* ${params.name} — generated from design parameters. Do not edit by hand:
   re-compile from the direction instead, or the scale stops being a scale. */
:root {${group('color', 'Colour')}${group('type', 'Type')}${group('space', 'Space')}`
    + `${group('radius', 'Radius')}${group('elevation', 'Elevation — shadow and z-index are one scale')}`
    + `${group('motion', 'Motion')}${group('breakpoint', 'Breakpoints (documented; custom properties do not work in media queries)')}}

/* Motion is opt-out, not opt-in: anything that moves must stop moving here. */
@media (prefers-reduced-motion: reduce) {
  :root {
    --duration-fast: 0ms;
    --duration-base: 0ms;
    --duration-slow: 0ms;
  }
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
`
}

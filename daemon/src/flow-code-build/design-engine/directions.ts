/**
 * The brief, the three directions, and the check that they are actually three.
 *
 * Spec §4.2 asks for directions that "differ on real axes (not three color
 * swaps of one layout)". A model asked for three options will reliably produce
 * one option in three colourways unless something measures the difference, so
 * this file measures it: five axes, at least three of which must differ.
 *
 * Two of the axes are computed rather than taken on trust. Palette temperature
 * comes from the accent's hue and contrast strategy from the surface/text
 * luminance gap — both are facts about the colours, and a model that labels two
 * identical palettes "warm" and "cool" cannot move the number.
 */

import { z } from 'zod'
import { parseHex, rgbToOklch, relativeLuminance } from './color.js'

export const Brief = z.object({
  /** What the product is, in one concrete sentence. */
  subject: z.string().min(1),
  /** Who uses it, in what context, on what device. */
  audience: z.string().min(1),
  /** The one thing the first screen must accomplish. */
  primaryJob: z.string().min(1),
  /** Materials, artifacts, language and visual culture of this domain. */
  vernacular: z.array(z.string().min(1)).min(2).max(8),
})
export type Brief = z.infer<typeof Brief>

export const Direction = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** One line, tied to the brief's vernacular. */
  concept: z.string().min(1),
  palette: z.object({
    surface: z.string().min(4),
    text: z.string().min(4),
    accent: z.string().min(4),
    support: z.string().min(4).optional(),
    danger: z.string().min(4).optional(),
    success: z.string().min(4).optional(),
    /** Why these colours, from the subject. */
    logic: z.string().min(1),
  }),
  type: z.object({
    sans: z.string().min(1),
    display: z.string().optional(),
    mono: z.string().optional(),
    basePx: z.number().min(13).max(20),
    ratio: z.number().min(1.1).max(1.6),
    logic: z.string().min(1),
  }),
  layout: z.object({
    /** One sentence. */
    concept: z.string().min(1),
    /** ASCII wireframe of the primary screen. */
    wireframe: z.string().min(1),
    alignment: z.string().min(1),
    /** Drives the spacing scale, and is one of the distinctness axes. */
    density: z.enum(['compact', 'comfortable', 'spacious']),
  }),
  /** The one memorable thing. Everything else stays quiet. */
  signature: z.object({
    kind: z.enum(['typography', 'data-visualisation', 'interaction', 'layout', 'material']),
    what: z.string().min(1),
  }),
  motion: z.object({
    stance: z.enum(['calm', 'crisp', 'none']),
    what: z.string().min(1),
  }),
  radiusPx: z.number().min(0).max(32).default(8),
  /** Rule ids from the anti-slop linter this direction deliberately asks for. */
  allowedPatterns: z.array(z.string()).default([]),
})
export type Direction = z.infer<typeof Direction>

export const DirectionSet = z.object({
  directions: z.array(Direction).length(3),
})

// ── Distinctness ────────────────────────────────────────────────────────────

export type Axis = 'type family' | 'layout concept' | 'palette' | 'density' | 'signature element'

export interface DistinctnessReport {
  distinct: boolean
  /** Which pair is too close, when they are. */
  problems: Array<{ a: string; b: string; shared: Axis[]; differing: Axis[] }>
}

const REQUIRED_DIFFERING_AXES = 3

/** warm | cool | neutral, from the accent's hue. */
export function paletteTemperature(accentHex: string): 'warm' | 'cool' | 'neutral' {
  const rgb = parseHex(accentHex)
  if (!rgb) return 'neutral'
  const { c, h } = rgbToOklch(rgb)
  if (c < 0.04) return 'neutral'
  // Warm through red/orange/yellow; cool through green/blue/violet.
  return (h < 100 || h > 330) ? 'warm' : 'cool'
}

/** How far apart surface and text are — a light, a dark, or a low-contrast look. */
export function contrastStrategy(surfaceHex: string, textHex: string): 'light' | 'dark' | 'low' {
  const s = parseHex(surfaceHex)
  const t = parseHex(textHex)
  if (!s || !t) return 'light'
  const ls = relativeLuminance(s)
  const lt = relativeLuminance(t)
  if (Math.abs(ls - lt) < 0.35) return 'low'
  return ls > lt ? 'light' : 'dark'
}

const firstFamily = (stack: string): string =>
  (stack.split(',')[0] ?? '').replace(/['"]/g, '').trim().toLowerCase()

/** The normalised value of each axis, for comparison. */
function axes(d: Direction): Record<Axis, string> {
  return {
    'type family': [firstFamily(d.type.sans), firstFamily(d.type.display ?? '')].filter(Boolean).join('+'),
    'layout concept': d.layout.concept.toLowerCase().replace(/[^a-z ]/g, '').split(/\s+/).slice(0, 6).sort().join(' '),
    palette: `${paletteTemperature(d.palette.accent)}/${contrastStrategy(d.palette.surface, d.palette.text)}`,
    density: d.layout.density,
    'signature element': d.signature.kind,
  }
}

const ALL_AXES: Axis[] = ['type family', 'layout concept', 'palette', 'density', 'signature element']

export function checkDistinctness(directions: Direction[]): DistinctnessReport {
  const problems: DistinctnessReport['problems'] = []

  for (let i = 0; i < directions.length; i++) {
    for (let j = i + 1; j < directions.length; j++) {
      const a = directions[i]
      const b = directions[j]
      if (!a || !b) continue
      const ax = axes(a)
      const bx = axes(b)
      const differing = ALL_AXES.filter((k) => ax[k] !== bx[k])
      if (differing.length >= REQUIRED_DIFFERING_AXES) continue
      problems.push({
        a: a.name,
        b: b.name,
        shared: ALL_AXES.filter((k) => ax[k] === bx[k]),
        differing,
      })
    }
  }

  return { distinct: problems.length === 0, problems }
}

/** What the designer is told when a pair is too close, in its own terms. */
export function describeProblems(report: DistinctnessReport): string {
  return report.problems.map((p) =>
    `"${p.a}" and "${p.b}" are the same design in different colours: they share ${p.shared.join(', ')}`
    + `${p.differing.length ? `, differing only in ${p.differing.join(' and ')}` : ''}. `
    + 'Replace one of them with a direction that takes a genuinely different approach to the layout and the type, '
    + 'not a different palette.',
  ).join('\n')
}

/** Density decides the spacing scale, so it is read from the direction. */
export function spacingFor(density: Direction['layout']['density']): { basePx: number; ratio: number } {
  switch (density) {
    case 'compact': return { basePx: 4, ratio: 1.4 }
    case 'spacious': return { basePx: 6, ratio: 1.6 }
    default: return { basePx: 4, ratio: 1.5 }
  }
}

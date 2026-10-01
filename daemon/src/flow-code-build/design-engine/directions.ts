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

export type Axis =
  | 'type family'
  /** Read from the wireframe, not from the sentence describing it. */
  | 'layout shape'
  | 'palette'
  | 'density'
  | 'signature element'
  | 'radius'

export interface DistinctnessReport {
  distinct: boolean
  /** Which pair is too close, when they are. */
  problems: Array<{
    a: string
    b: string
    shared: Axis[]
    differing: Axis[]
    /** Set when the fault is about the whole lineup rather than a pair. */
    setWide?: string
  }>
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
/**
 * The shape of a screen, read from its wireframe rather than its description.
 *
 * ── Why the description cannot be an axis ────────────────────────────────
 *
 * It used to be: `layout.concept`, lowercased and reduced to six sorted
 * words. That is prose the model writes, so it differed whenever the model
 * chose different words — which is always. Every pair collected a free point
 * towards the three it needed, and three directions that were the same design
 * in three different sentences passed as distinct.
 *
 * The wireframe is ASCII art of the actual screen, so it can be measured. Two
 * layouts with the same number of columns, the same depth and the same
 * furniture are the same layout however differently they are described.
 */
export function layoutShape(wireframe: string): string {
  const lines = String(wireframe).split('\n').map((l) => l.trimEnd()).filter((l) => l.trim().length > 0)
  if (lines.length === 0) return 'empty'

  // Columns: the most vertical bars on any row is the clearest signal of how
  // many columns the thing is divided into.
  const columns = Math.max(0, ...lines.map((l) => (l.match(/\|/g) ?? []).length))
  const rows = lines.length <= 6 ? 'short' : lines.length <= 14 ? 'medium' : 'tall'
  const widest = Math.max(...lines.map((l) => l.length))
  const width = widest <= 30 ? 'narrow' : widest <= 60 ? 'medium' : 'wide'

  // Furniture the wireframe names, which is structure rather than adjective.
  const text = wireframe.toLowerCase()
  const parts = ['sidebar', 'nav', 'header', 'footer', 'grid', 'table', 'timeline', 'calendar', 'card', 'list']
    .filter((p) => text.includes(p))

  return `${columns}col/${rows}/${width}/${parts.join('+') || 'plain'}`
}

/** Sharp, soft or round — the corner is a visible decision, so it counts. */
export function radiusBand(px: number): 'sharp' | 'soft' | 'round' {
  if (px <= 2) return 'sharp'
  if (px <= 10) return 'soft'
  return 'round'
}

/**
 * How far apart two accents are, perceptually.
 *
 * The temperature bucket said `#4a90e2` and `#3498db` were both "cool" and
 * therefore the same, which is true and useless: they are both mid blues a
 * person could not tell apart on a button. OKLCH is near enough perceptually
 * uniform that a plain weighted distance separates "two blues" from "a blue
 * and a yellow" the way an eye does.
 */
export function accentDistance(a: string, b: string): number {
  const ra = parseHex(a)
  const rb = parseHex(b)
  if (!ra || !rb) return 0

  const oa = rgbToOklch(ra)
  const ob = rgbToOklch(rb)

  // Hue is circular, and only meaningful when there is chroma to carry it.
  let dh = Math.abs(oa.h - ob.h) % 360
  if (dh > 180) dh = 360 - dh
  const chromaWeight = Math.min(oa.c, ob.c) / 0.15
  const hueTerm = (dh / 180) * Math.min(1, chromaWeight)

  return Math.sqrt(
    ((oa.l - ob.l) ** 2) + ((oa.c - ob.c) ** 2) * 4 + (hueTerm ** 2),
  )
}

/** Below this, two accents read as the same colour choice. */
const MIN_ACCENT_DISTANCE = 0.18

function axes(d: Direction): Record<Axis, string> {
  return {
    'type family': [firstFamily(d.type.sans), firstFamily(d.type.display ?? '')].filter(Boolean).join('+'),
    'layout shape': layoutShape(d.layout.wireframe),
    palette: `${paletteTemperature(d.palette.accent)}/${contrastStrategy(d.palette.surface, d.palette.text)}`,
    density: d.layout.density,
    'signature element': d.signature.kind,
    radius: radiusBand(d.radiusPx),
  }
}

const ALL_AXES: Axis[] = [
  'type family', 'layout shape', 'palette', 'density', 'signature element', 'radius',
]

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
      const shared = ALL_AXES.filter((k) => ax[k] === bx[k])

      /*
       * Two blues are not two palettes.
       *
       * The temperature bucket passed `#4a90e2` and `#3498db` as different
       * enough to count, because one axis compared strings and both strings
       * said "cool/light". A person looking at the two buttons sees one
       * colour, so a pair whose accents are that close has not differed on
       * palette whatever the buckets say.
       */
      const accentsTooClose = accentDistance(a.palette.accent, b.palette.accent) < MIN_ACCENT_DISTANCE
      const effectivelyDiffering = accentsTooClose
        ? differing.filter((k) => k !== 'palette')
        : differing

      if (effectivelyDiffering.length >= REQUIRED_DIFFERING_AXES) continue
      problems.push({
        a: a.name,
        b: b.name,
        shared: accentsTooClose && !shared.includes('palette') ? [...shared, 'palette'] : shared,
        differing: effectivelyDiffering,
      })
    }
  }

  /*
   * ── And one rule about the set, not the pairs ────────────────────────────
   *
   * Three directions came back in Inter, Inter and Inter. Every pair passed,
   * because each had three *other* axes to differ on, and nothing was looking
   * at the set as a whole — so the single most visible sameness in the lineup
   * went unremarked.
   *
   * Type is the loudest decision a design makes. Three of them may not all be
   * the same one.
   */
  if (directions.length >= 3) {
    const families = new Set(directions.map((d) => firstFamily(d.type.sans).toLowerCase()).filter(Boolean))
    if (families.size === 1) {
      const only = [...families][0]
      problems.push({
        a: directions[0]?.name ?? 'all',
        b: directions[directions.length - 1]?.name ?? 'all',
        shared: ['type family'],
        differing: [],
        setWide: `all ${directions.length} directions use ${only}; type is the loudest decision a design `
          + 'makes and they may not all make the same one',
      })
    }
  }

  return { distinct: problems.length === 0, problems }
}

/** What the designer is told when a pair is too close, in its own terms. */
export function describeProblems(report: DistinctnessReport): string {
  return report.problems.map((p) => {
    // A fault about the whole lineup needs different words from one about a
    // pair: "replace one of them" means nothing when all three share it.
    if (p.setWide) {
      return `${p.setWide}. Give this one a different typeface, and let the rest of its `
        + 'decisions follow from it.'
    }
    return `"${p.a}" and "${p.b}" are the same design in different colours: they share ${p.shared.join(', ')}`
      + `${p.differing.length ? `, differing only in ${p.differing.join(' and ')}` : ''}. `
      + 'Replace one of them with a direction that takes a genuinely different approach to the layout and the type, '
      + 'not a different palette.'
  }).join('\n')
}

/** Density decides the spacing scale, so it is read from the direction. */
export function spacingFor(density: Direction['layout']['density']): { basePx: number; ratio: number } {
  switch (density) {
    case 'compact': return { basePx: 4, ratio: 1.4 }
    case 'spacious': return { basePx: 6, ratio: 1.6 }
    default: return { basePx: 4, ratio: 1.5 }
  }
}

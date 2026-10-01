/**
 * Three directions have to be three directions.
 *
 * ── The set that got through ─────────────────────────────────────────────
 *
 * On 2026-10-01 the picker offered: identical white surfaces, three
 * near-identical near-blacks, Inter in all three, two of three radii the same,
 * two of three densities the same, and accents #4a90e2, #3498db and #f1c40f —
 * two mid blues nobody could tell apart, and a yellow. The panel said they
 * "differ in layout, density, type and signature — not just colour". They
 * differed in nothing but colour, and barely that.
 *
 * Two holes let it past:
 *
 *  · `layout concept` was an axis, and it is prose the model writes. It
 *    differed whenever the model chose different words — which is always — so
 *    every pair collected a free point towards the three it needed.
 *  · `palette` compared temperature buckets, and both blues bucketed as
 *    "cool". True, and useless: a bucket cannot tell two blues from a blue
 *    and a yellow.
 *
 * And one thing nothing was looking at: the set as a whole. Every pair had
 * three *other* axes to differ on, so Inter/Inter/Inter went unremarked.
 */

import { describe, it, expect } from 'vitest'
import {
  checkDistinctness, describeProblems, layoutShape, radiusBand, accentDistance,
  type Direction,
} from '../directions.js'

/** A direction with everything specified, so a test varies one thing at a time. */
const make = (over: Partial<Direction> & { id: string; name: string }): Direction => ({
  concept: 'a concept',
  palette: { surface: '#ffffff', text: '#1a1a1a', accent: '#4a90e2', logic: 'because' },
  type: { sans: 'Inter, system-ui, sans-serif', basePx: 16, ratio: 1.25, logic: 'because' },
  layout: {
    concept: 'a layout',
    wireframe: '+------+\n| list |\n+------+',
    alignment: 'left',
    density: 'comfortable',
  },
  signature: { kind: 'typography', what: 'big headings' },
  motion: { stance: 'calm', what: 'fades' },
  radiusPx: 8,
  allowedPatterns: [],
  ...over,
} as Direction)

// ── The real set ───────────────────────────────────────────────────────────

describe('the three directions that were actually offered', () => {
  /** Reconstructed from the tokens read out of the running picker. */
  const offered: Direction[] = [
    make({
      id: 'a',
      name: 'Real-Time Shift Dashboard',
      palette: { surface: '#ffffff', text: '#1c1b20', accent: '#4a90e2', logic: 'x' },
      type: { sans: 'Inter, system-ui, sans-serif', basePx: 16, ratio: 1.25, logic: 'x' },
      layout: {
        concept: 'Compact and efficient, focusing on real-time data.',
        wireframe: '+------+\n| rows |\n+------+',
        alignment: 'left',
        density: 'compact',
      },
      signature: { kind: 'typography', what: 'bold clean headings' },
      radiusPx: 8,
    }),
    make({
      id: 'b',
      name: 'Dynamic Shift Schedule',
      palette: { surface: '#ffffff', text: '#1a202c', accent: '#3498db', logic: 'x' },
      type: { sans: 'Inter, system-ui, sans-serif', basePx: 16, ratio: 1.25, logic: 'x' },
      layout: {
        concept: 'A fluid layout that adjusts to the screen size.',
        wireframe: '+------+\n| rows |\n+------+',
        alignment: 'left',
        density: 'comfortable',
      },
      signature: { kind: 'interaction', what: 'smooth animations' },
      radiusPx: 4,
    }),
    make({
      id: 'c',
      name: 'Shift Status Timeline',
      palette: { surface: '#ffffff', text: '#1a1a1a', accent: '#f1c40f', logic: 'x' },
      type: { sans: 'Inter, system-ui, sans-serif', basePx: 16, ratio: 1.25, logic: 'x' },
      layout: {
        concept: 'A single large timeline that shows shift statuses over time.',
        wireframe: '+------+\n| rows |\n+------+',
        alignment: 'left',
        density: 'comfortable',
      },
      signature: { kind: 'layout', what: 'chronological timeline' },
      radiusPx: 4,
    }),
  ]

  it('is refused, where before it was offered to the user', () => {
    const report = checkDistinctness(offered)
    expect(report.distinct).toBe(false)
  })

  it('names the two blues as one palette decision', () => {
    const said = describeProblems(checkDistinctness(offered))
    expect(said).toMatch(/palette/)
  })

  it('names the typeface, which nothing was looking at', () => {
    const said = describeProblems(checkDistinctness(offered))
    expect(said).toMatch(/Inter/i)
    expect(said).toMatch(/typeface/i)
  })
})

// ── The measures, each on its own ──────────────────────────────────────────

describe('accent distance', () => {
  it('calls two mid blues the same choice', () => {
    expect(accentDistance('#4a90e2', '#3498db')).toBeLessThan(0.18)
  })

  it('calls a blue and a yellow different ones', () => {
    expect(accentDistance('#4a90e2', '#f1c40f')).toBeGreaterThan(0.18)
  })

  it('is zero for a colour against itself, and symmetric', () => {
    expect(accentDistance('#4a90e2', '#4a90e2')).toBe(0)
    expect(accentDistance('#4a90e2', '#f1c40f')).toBeCloseTo(accentDistance('#f1c40f', '#4a90e2'), 10)
  })

  it('separates two greys by lightness, where hue says nothing', () => {
    // Hue is meaningless without chroma, so the weighting has to fall back on
    // lightness rather than reporting two greys as wildly different.
    expect(accentDistance('#111111', '#eeeeee')).toBeGreaterThan(0.18)
    expect(accentDistance('#777777', '#7a7a7a')).toBeLessThan(0.18)
  })

  it('returns 0 rather than guessing when a colour will not parse', () => {
    expect(accentDistance('not-a-colour', '#4a90e2')).toBe(0)
  })
})

describe('layout shape', () => {
  it('reads structure out of the wireframe, not adjectives out of prose', () => {
    const sidebar = layoutShape('+---+------------+\n| n | main       |\n+---+------------+')
    const stacked = layoutShape('+----------------+\n| header         |\n| list           |\n+----------------+')
    expect(sidebar).not.toBe(stacked)
  })

  it('calls two identically-shaped screens the same shape', () => {
    // However differently they are described — which is the point.
    expect(layoutShape('+------+\n| rows |\n+------+')).toBe(layoutShape('+------+\n| rows |\n+------+'))
  })

  it('notices the furniture a wireframe names', () => {
    expect(layoutShape('| timeline |')).toContain('timeline')
    expect(layoutShape('| calendar |')).toContain('calendar')
  })

  it('survives an empty wireframe', () => {
    expect(layoutShape('')).toBe('empty')
  })
})

describe('radius band', () => {
  it('groups the corners a person would group', () => {
    expect(radiusBand(0)).toBe('sharp')
    expect(radiusBand(2)).toBe('sharp')
    expect(radiusBand(8)).toBe('soft')
    expect(radiusBand(16)).toBe('round')
  })
})

// ── What must still pass ───────────────────────────────────────────────────

describe('three genuinely different directions', () => {
  const distinct: Direction[] = [
    make({
      id: 'a',
      name: 'Editorial',
      palette: { surface: '#fffdf7', text: '#1a1a1a', accent: '#b5341f', logic: 'x' },
      type: { sans: 'Söhne, sans-serif', display: 'Canela, serif', basePx: 17, ratio: 1.33, logic: 'x' },
      layout: {
        concept: 'wide measure, one column',
        wireframe: '+--------------------------------+\n| header                         |\n| long text column               |\n+--------------------------------+',
        alignment: 'left',
        density: 'spacious',
      },
      signature: { kind: 'typography', what: 'a display serif' },
      radiusPx: 0,
    }),
    make({
      id: 'b',
      name: 'Console',
      palette: { surface: '#0d1117', text: '#e6edf3', accent: '#2ea043', logic: 'x' },
      type: { sans: 'IBM Plex Sans, sans-serif', mono: 'IBM Plex Mono', basePx: 14, ratio: 1.2, logic: 'x' },
      layout: {
        concept: 'dense table with a sidebar',
        wireframe: '+---+----------+\n| s | table    |\n| i | grid     |\n+---+----------+',
        alignment: 'left',
        density: 'compact',
      },
      signature: { kind: 'data-visualisation', what: 'sparklines' },
      radiusPx: 4,
    }),
    make({
      id: 'c',
      name: 'Soft Cards',
      palette: { surface: '#f4f1ea', text: '#2d2a26', accent: '#7c5cff', logic: 'x' },
      type: { sans: 'Work Sans, sans-serif', basePx: 16, ratio: 1.25, logic: 'x' },
      layout: {
        concept: 'a grid of cards',
        wireframe: '+------+------+------+\n| card | card | card |\n| card | card | card |\n+------+------+------+',
        alignment: 'centre',
        density: 'comfortable',
      },
      signature: { kind: 'material', what: 'soft shadows' },
      radiusPx: 16,
    }),
  ]

  it('passes', () => {
    const report = checkDistinctness(distinct)
    expect(report.distinct, describeProblems(report)).toBe(true)
  })

  it('still passes when only two are compared', () => {
    expect(checkDistinctness(distinct.slice(0, 2)).distinct).toBe(true)
  })
})

describe('the set-wide typeface rule', () => {
  it('does not fire on a pair, where a shared typeface may be deliberate', () => {
    const two = [make({ id: 'a', name: 'A' }), make({
      id: 'b', name: 'B', radiusPx: 0, layout: {
        concept: 'x', wireframe: '+---+---+\n| a | b |\n+---+---+', alignment: 'l', density: 'compact',
      },
      signature: { kind: 'material', what: 'x' },
      palette: { surface: '#111111', text: '#eeeeee', accent: '#f1c40f', logic: 'x' },
    })]
    const report = checkDistinctness(two)
    expect(report.problems.some((p) => p.setWide)).toBe(false)
  })
})

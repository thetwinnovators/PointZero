/**
 * Colour maths, the token compiler and ingestion.
 *
 * These are the parts of the Design Quality Engine that must be right whatever
 * model is behind it. A weak model produces a dull palette; a wrong contrast
 * calculation produces an inaccessible one and reports that it passed.
 */
import { describe, it, expect } from 'vitest'
import {
  parseHex, toHex, rgbToOklch, oklchToRgb, contrastRatio, ensureContrast, relativeLuminance,
} from '../color.js'
import { compileTokens } from '../tokenCompiler.js'
import { ingestTokens, parseCustomProperties, resolveAliases } from '../tokenIngest.js'

describe('colour round trips', () => {
  it('parses the hex forms it will actually meet', () => {
    expect(parseHex('#fff')).toEqual({ r: 1, g: 1, b: 1 })
    expect(parseHex('000000')).toEqual({ r: 0, g: 0, b: 0 })
    expect(parseHex('not a colour')).toBeNull()
  })

  it('survives sRGB → OKLCH → sRGB', () => {
    for (const hex of ['#1d3f6e', '#c0362c', '#f5f0e6', '#2dd4bf', '#101014']) {
      const rgb = parseHex(hex)!
      expect(toHex(oklchToRgb(rgbToOklch(rgb)))).toBe(hex)
    }
  })

  it('agrees with the WCAG reference values', () => {
    // Black on white is 21:1 by definition; these are the anchors everything
    // else is judged against, so a drifting implementation shows up here.
    expect(contrastRatio(parseHex('#000')!, parseHex('#fff')!)).toBeCloseTo(21, 1)
    expect(contrastRatio(parseHex('#fff')!, parseHex('#fff')!)).toBeCloseTo(1, 2)
    expect(relativeLuminance(parseHex('#fff')!)).toBeCloseTo(1, 3)
    expect(relativeLuminance(parseHex('#000')!)).toBeCloseTo(0, 3)
  })
})

describe('ensureContrast', () => {
  it('leaves a passing pair alone', () => {
    const fix = ensureContrast('#111111', '#ffffff', 4.5)
    expect(fix.adjustedFrom).toBeNull()
    expect(fix.hex).toBe('#111111')
  })

  it('lightens a foreground on a dark background until it passes', () => {
    const fix = ensureContrast('#3a3a3a', '#101014', 4.5)
    expect(fix.adjustedFrom).toBe('#3a3a3a')
    expect(fix.achieved).toBeGreaterThanOrEqual(4.5)
    expect(relativeLuminance(parseHex(fix.hex)!)).toBeGreaterThan(relativeLuminance(parseHex('#3a3a3a')!))
  })

  it('darkens a foreground on a light background until it passes', () => {
    const fix = ensureContrast('#c9c9c9', '#ffffff', 4.5)
    expect(fix.achieved).toBeGreaterThanOrEqual(4.5)
    expect(relativeLuminance(parseHex(fix.hex)!)).toBeLessThan(relativeLuminance(parseHex('#c9c9c9')!))
  })

  it('keeps the hue, so a brand colour stays that colour', () => {
    const before = rgbToOklch(parseHex('#c0362c')!)
    const after = rgbToOklch(parseHex(ensureContrast('#c0362c', '#ffffff', 4.5).hex)!)
    expect(Math.abs(after.h - before.h)).toBeLessThan(2)
  })

  it('says so when the target is unreachable instead of pretending', () => {
    // Nothing reaches 21:1 against mid-grey, in either direction.
    const fix = ensureContrast('#808080', '#808080', 21)
    expect(fix.achieved).toBeLessThan(21)
    expect(fix.note).toMatch(/could not reach/)
  })
})

describe('the token compiler', () => {
  const params = {
    name: 'Test',
    palette: { surface: '#ffffff', text: '#6b7280', accent: '#8ab4f8' },
    type: { basePx: 16, ratio: 1.25, sans: 'Inter, sans-serif' },
  }

  it('produces every required category', () => {
    const out = compileTokens(params)
    const categories = new Set(out.tokens.map((t) => t.category))
    for (const c of ['color', 'type', 'space', 'radius', 'elevation', 'motion', 'breakpoint']) {
      expect(categories.has(c as never), c).toBe(true)
    }
  })

  it('fixes the contrast pairs that fail, and records each one', () => {
    const out = compileTokens(params)
    // #6b7280 on white is about 4.0:1 — under AA, so it must have been moved.
    expect(out.adjustments.length).toBeGreaterThan(0)
    expect(out.failures).toEqual([])

    const text = out.tokens.find((t) => t.name === '--color-text')!.value
    expect(contrastRatio(parseHex(text)!, parseHex('#ffffff')!)).toBeGreaterThanOrEqual(4.5)
  })

  it('makes every semantic pair meet AA, not just the ones it was asked about', () => {
    const out = compileTokens({
      ...params,
      palette: { surface: '#101014', text: '#3a3a44', accent: '#1e3a8a' },
      type: params.type,
    })
    const get = (n: string): string => out.tokens.find((t) => t.name === n)!.value
    const surface = parseHex(get('--color-surface'))!
    expect(contrastRatio(parseHex(get('--color-text'))!, surface)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(parseHex(get('--color-text-muted'))!, surface)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(parseHex(get('--color-accent'))!, surface)).toBeGreaterThanOrEqual(3)
  })

  it('builds a type scale on the ratio it was given', () => {
    const out = compileTokens(params)
    // Every size is a clamp() spanning two viewport widths.
    const sizes = out.tokens.filter((t) => t.name.startsWith('--font-size-'))
    expect(sizes).toHaveLength(8)
    for (const s of sizes) expect(s.value).toMatch(/^clamp\(.+rem, .+rem \+ .+vw, .+rem\)$/)
  })

  it('pairs shadow and z-index so layering cannot drift', () => {
    const out = compileTokens(params)
    for (const level of ['flat', 'raised', 'overlay', 'modal']) {
      expect(out.tokens.find((t) => t.name === `--shadow-${level}`), level).toBeTruthy()
      expect(out.tokens.find((t) => t.name === `--z-${level}`), level).toBeTruthy()
    }
  })

  it('always emits a reduced-motion escape', () => {
    const out = compileTokens(params)
    expect(out.css).toMatch(/@media \(prefers-reduced-motion: reduce\)/)
    expect(out.css).toMatch(/--duration-base: 0ms/)
  })

  it('spaces on a scale rather than by eye', () => {
    const out = compileTokens({ ...params, spacingBasePx: 4, spacingRatio: 2 })
    const space = (n: number): string => out.tokens.find((t) => t.name === `--space-${n}`)!.value
    expect(space(0)).toBe('0')
    expect(space(1)).toBe('0.25rem')   // 4px
    expect(space(2)).toBe('0.5rem')    // 8px
    expect(space(3)).toBe('1rem')      // 16px
  })
})

describe('ingesting a supplied system', () => {
  it('reads custom properties from any block', () => {
    const props = parseCustomProperties(':root { --a: 1px; }\n[data-theme="dark"] { --b: #000; }')
    expect(props.get('--a')).toBe('1px')
    expect(props.get('--b')).toBe('#000')
  })

  it('resolves var() chains to a terminal value', () => {
    const raw = new Map([['--brand', '#ff0000'], ['--button-bg', 'var(--brand)'], ['--cta', 'var(--button-bg)']])
    const { resolved, unresolved } = resolveAliases(raw)
    expect(resolved.get('--cta')).toBe('#ff0000')
    expect(unresolved).toEqual([])
  })

  it('takes the fallback when a chain points at nothing', () => {
    const { resolved } = resolveAliases(new Map([['--x', 'var(--missing, 12px)']]))
    expect(resolved.get('--x')).toBe('12px')
  })

  it('reports a cycle rather than looping on it', () => {
    const { unresolved } = resolveAliases(new Map([['--a', 'var(--b)'], ['--b', 'var(--a)']]))
    expect(unresolved.sort()).toEqual(['--a', '--b'])
  })

  it('classifies by name, and falls back to the value when the name is odd', () => {
    const out = ingestTokens([{ path: 'tokens.css', content: ':root { --color-bg: #fff; --ink: #111; --gap-1: 8px; --quick: 120ms; }' }])
    const cat = (n: string): string => out.tokens.find((t) => t.name === n)!.category
    expect(cat('--color-bg')).toBe('color')
    expect(cat('--ink')).toBe('color')     // named nothing useful, but it is a colour
    expect(cat('--gap-1')).toBe('space')
    expect(cat('--quick')).toBe('motion')
  })

  it('names the categories a supplied system is missing', () => {
    const out = ingestTokens([{ path: 't.css', content: ':root { --color-bg: #fff; }' }])
    expect(out.gaps).toContain('space')
    expect(out.gaps).toContain('motion')
    expect(out.gaps).not.toContain('color')
  })

  it('does not rewrite the user\'s colours to pass a check they did not ask for', () => {
    const out = ingestTokens([{ path: 't.css', content: ':root { --color-text: #cccccc; --color-bg: #ffffff; }' }])
    expect(out.tokens.find((t) => t.name === '--color-text')?.value).toBe('#cccccc')
    expect(out.adjustments).toEqual([])
  })
})

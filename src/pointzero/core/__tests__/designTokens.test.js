import { describe, it, expect } from 'vitest'
import { parseTokens, tokensJson, contrast, resolveColour, typeScale } from '../designTokens.js'

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cwd } from 'node:process'

const css = readFileSync(resolve(cwd(), 'src/pointzero/design/tokens.css'), 'utf8')

describe('design tokens as data', () => {
  const tokens = parseTokens(css)

  it('reads every colour, type, radius and scale token', () => {
    const names = tokens.map((t) => t.name)
    expect(names).toContain('--color-primary')
    expect(names).toContain('--color-teal-500')
    expect(names).toContain('--radius-md')
    expect(names).toContain('--space-4')
    expect(names).toContain('--z-dialog')
    expect(names).toContain('--duration-fast')
    expect(names).not.toContain('--text-h1--line-height')
  })

  it('labels derived values Derived and the rest Defined', () => {
    const by = Object.fromEntries(tokens.map((t) => [t.name, t]))
    expect(by['--color-teal-600'].source).toBe('Defined')
    expect(by['--color-teal-500'].source).toBe('Derived')
    expect(by['--color-data-3'].source).toBe('Derived')
    expect(by['--color-primary'].source).toBe('Defined')
    expect(by['--text-h4'].source).toBe('Derived')
  })

  it('has a full 50 to 900 ramp for each hue', () => {
    for (const hue of ['teal', 'cyan', 'magenta', 'neutral', 'red', 'amber', 'green', 'blue']) {
      const steps = tokens.filter((t) => t.name.startsWith(`--color-${hue}-`)).map((t) => Number(t.name.split('-').pop()))
      expect(steps).toEqual([50, 100, 200, 300, 400, 500, 600, 700, 800, 900])
    }
  })

  it('follows aliases to a colour', () => {
    expect(resolveColour(tokens, '--color-agent')).toBe('#881E87')
  })

  it('computes contrast like the design check', () => {
    expect(contrast('#006E74', '#FFFFFF')).toBeCloseTo(6.03, 1)
    expect(contrast('#027081', '#F3F7F7')).toBeGreaterThan(4.5)
    expect(contrast('nope', '#FFFFFF')).toBeNull()
  })

  it('exports valid JSON with sources', () => {
    const j = JSON.parse(tokensJson(css))
    expect(j.groups.color['--color-primary']).toMatchObject({ value: '#006E74', source: 'Defined' })
  })

  it('reads the type scale with line height and weight', () => {
    const h1 = typeScale(css).find((t) => t.name === 'h1')
    expect(h1).toMatchObject({ size: '32px', lineHeight: '40px', weight: '600' })
  })
})

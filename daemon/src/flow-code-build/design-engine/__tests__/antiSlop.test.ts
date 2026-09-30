/**
 * The anti-slop linter.
 *
 * A fixture per rule, positive and negative (spec §11). The negative cases are
 * the ones that matter most: a detector that fires on correct code blocks
 * builds and teaches the loop to ignore it, which is worse than missing the
 * pattern it was written for.
 */
import { describe, it, expect } from 'vitest'
import { lintSource, formatForCoder, type LintFile } from '../antiSlop.js'
import { checkDistinctness, paletteTemperature, contrastStrategy, type Direction } from '../directions.js'

const css = (content: string): LintFile[] => [{ path: 'src/app.css', content }]
const jsx = (content: string): LintFile[] => [{ path: 'src/App.jsx', content }]
const rules = (files: LintFile[], opts = {}): string[] =>
  lintSource(files, opts).findings.map((f) => f.rule)

describe('T1 — raw colour', () => {
  it('catches hex, rgb, hsl and named colours outside token files', () => {
    expect(rules(css('.a { color: #ff0000; }'))).toContain('T1')
    expect(rules(css('.a { background: rgba(0,0,0,.5); }'))).toContain('T1')
    expect(rules(css('.a { color: hsl(200 50% 50%); }'))).toContain('T1')
    expect(rules(css('.a { color: red; }'))).toContain('T1')
  })

  it('leaves token files alone — that is where values live', () => {
    expect(rules([{ path: 'tokens/tokens.css', content: ':root { --color-accent: #ff0000; }' }])).not.toContain('T1')
  })

  it('accepts a var() reference', () => {
    expect(rules(css('.a { color: var(--color-text); }'))).not.toContain('T1')
  })

  it('does not fire inside a comment', () => {
    expect(rules(css('/* was #ff0000 */\n.a { color: var(--color-text); }'))).not.toContain('T1')
  })
})

describe('T2 — raw sizes', () => {
  it('catches padding, font-size, radius and duration', () => {
    expect(rules(css('.a { padding: 13px; }'))).toContain('T2')
    expect(rules(css('.a { font-size: 22px; }'))).toContain('T2')
    expect(rules(css('.a { border-radius: 6px; }'))).toContain('T2')
    expect(rules(css('.a { transition-duration: 300ms; }'))).toContain('T2')
  })

  it('allows the literals the spec allows', () => {
    expect(rules(css('.a { padding: 0; width: 100%; height: auto; max-width: none; }'))).not.toContain('T2')
    expect(rules(css('.a { border-radius: var(--radius-md); }'))).not.toContain('T2')
  })

  it('allows a 1px hairline, which the token system may not have', () => {
    expect(rules(css('.a { padding: 1px; }'))).not.toContain('T2')
  })
})

describe('T3 and T4', () => {
  it('catches arbitrary Tailwind values', () => {
    expect(rules(jsx('<div className="bg-[#1a1a1a] p-[13px]" />'))).toContain('T3')
  })

  it('leaves a grid template alone — that is a shape, not a value', () => {
    expect(rules(jsx('<div className="grid-cols-[1fr_auto]" />'))).not.toContain('T3')
  })

  it('catches an inline style', () => {
    expect(rules(jsx('<div style={{ color: "red" }} />'))).toContain('T4')
  })

  it('allows an inline custom property from a runtime value', () => {
    expect(rules(jsx("<div style={{ '--progress': pct }} />"))).not.toContain('T4')
  })
})

describe('G — the generic tells', () => {
  it('G1: three identical cards with no hierarchy', () => {
    const card = '<div className="rounded-lg shadow-md p-6">x</div>'
    expect(rules(jsx(card.repeat(3)))).toContain('G1')
    expect(rules(jsx(card.repeat(2)))).not.toContain('G1')
  })

  it('G2: one radius on everything', () => {
    expect(rules(css('.a{border-radius:8px}.b{border-radius:8px}.c{border-radius:8px}'
      + '.d{border-radius:8px}.e{border-radius:8px}.f{border-radius:8px}'))).toContain('G2')
  })

  it('G2 does not fire when the radius scale is actually used', () => {
    expect(rules(css('.a{border-radius:4px}.b{border-radius:8px}.c{border-radius:16px}'
      + '.d{border-radius:4px}.e{border-radius:8px}.f{border-radius:16px}'))).not.toContain('G2')
  })

  it('G3: the same soft grey shadow everywhere', () => {
    const shadow = '.x{box-shadow:0 1px 2px rgba(0,0,0,.08)}'
    expect(rules(css(shadow.repeat(3)))).toContain('G3')
  })

  it('G5: an all-caps tracked eyebrow', () => {
    expect(rules(jsx('<p className="uppercase tracking-widest text-xs">Features</p>'))).toContain('G5')
  })

  it('G6: one word of a headline picked out', () => {
    expect(rules(jsx('<h1>Build something <span className="text-accent">remarkable</span></h1>'))).toContain('G6')
  })

  it('G6 does not fire on an ordinary headline', () => {
    expect(rules(jsx('<h1>Book a belay test</h1>'))).not.toContain('G6')
  })

  it('G7: 01 / 02 / 03 markers', () => {
    expect(rules(jsx('<span>01</span><span>02</span><span>03</span>'))).toContain('G7')
  })

  it('G8: an arrow glued to a link', () => {
    expect(rules(jsx('<a href="/x">Read the guide →</a>'))).toContain('G8')
  })

  it('G12: emoji used as an icon', () => {
    expect(rules(jsx('<span>🚀</span>'))).toContain('G12')
  })

  it('G13: a measure nobody can read', () => {
    expect(rules(css('.prose{max-width:120ch}'))).toContain('G13')
    expect(rules(css('.prose{max-width:68ch}'))).not.toContain('G13')
  })
})

describe('C — copy', () => {
  it('catches filler, placeholders, vague buttons and apologies', () => {
    expect(rules(jsx('<p>Unlock the power of seamless workflows</p>'))).toContain('C1')
    expect(rules(jsx('<td>John Doe</td>'))).toContain('C2')
    expect(rules(jsx('<button>Submit</button>'))).toContain('C3')
    expect(rules(jsx('<p>Oops! Something went wrong.</p>'))).toContain('C4')
  })

  it('leaves specific copy alone', () => {
    expect(rules(jsx('<button>Book the session</button>'))).not.toContain('C3')
  })
})

describe('escalation and whitelisting', () => {
  it('escalates when three different generic tells fire', () => {
    const result = lintSource(jsx(
      '<p className="uppercase tracking-widest">Features</p>'
      + '<span>01</span><span>02</span><span>03</span>'
      + '<a href="/x">More →</a>',
    ))
    expect(result.distinctGenericRules.length).toBeGreaterThanOrEqual(3)
    expect(result.escalated).toBe(true)
  })

  it('does not escalate on a single tell', () => {
    expect(lintSource(jsx('<span>01</span><span>02</span><span>03</span>')).escalated).toBe(false)
  })

  it('honours a pattern the direction explicitly asked for', () => {
    const files = jsx('<span>01</span><span>02</span><span>03</span>')
    expect(rules(files)).toContain('G7')
    expect(rules(files, { whitelist: ['G7'] })).not.toContain('G7')
  })

  it('gives the coder something it can act on', () => {
    const text = formatForCoder(lintSource(css('.a { color: #ff0000; }')))
    expect(text).toMatch(/blocking/)
    expect(text).toMatch(/var\(--color-/)
  })
})

// ── Direction distinctness ──────────────────────────────────────────────────

const direction = (over: Partial<Direction> & { id: string }): Direction => ({
  name: over.name ?? over.id,
  concept: 'a concept',
  palette: { surface: '#ffffff', text: '#111111', accent: '#c0362c', logic: 'from the subject' },
  type: { sans: 'Inter, sans-serif', basePx: 16, ratio: 1.25, logic: 'because' },
  layout: { concept: 'a dense table of sessions', wireframe: '[]', alignment: 'left', density: 'comfortable' },
  signature: { kind: 'typography', what: 'big numerals' },
  motion: { stance: 'crisp', what: 'nothing much' },
  radiusPx: 8,
  allowedPatterns: [],
  ...over,
} as Direction)

describe('direction distinctness', () => {
  it('rejects three colourways of one design', () => {
    const report = checkDistinctness([
      direction({ id: 'a', palette: { surface: '#fff', text: '#111', accent: '#c0362c', logic: 'x' } }),
      direction({ id: 'b', palette: { surface: '#fff', text: '#111', accent: '#1d4ed8', logic: 'x' } }),
      direction({ id: 'c', palette: { surface: '#fff', text: '#111', accent: '#15803d', logic: 'x' } }),
    ])
    expect(report.distinct).toBe(false)
    expect(report.problems.length).toBeGreaterThan(0)
  })

  it('accepts three that differ in layout, density, type and signature', () => {
    const report = checkDistinctness([
      direction({ id: 'a' }),
      direction({
        id: 'b',
        type: { sans: 'Georgia, serif', basePx: 17, ratio: 1.33, logic: 'x' },
        layout: { concept: 'one large timeline down the page', wireframe: '[]', alignment: 'centre', density: 'spacious' },
        signature: { kind: 'data-visualisation', what: 'the timeline' },
      }),
      direction({
        id: 'c',
        type: { sans: 'IBM Plex Mono, monospace', basePx: 14, ratio: 1.2, logic: 'x' },
        layout: { concept: 'a compact operator console', wireframe: '[]', alignment: 'left', density: 'compact' },
        signature: { kind: 'interaction', what: 'keyboard-first' },
        palette: { surface: '#101014', text: '#f7f7f8', accent: '#2dd4bf', logic: 'x' },
      }),
    ])
    expect(report.distinct).toBe(true)
  })

  it('reads temperature and contrast strategy from the colours, not the label', () => {
    expect(paletteTemperature('#c0362c')).toBe('warm')
    expect(paletteTemperature('#1d4ed8')).toBe('cool')
    expect(paletteTemperature('#808080')).toBe('neutral')
    expect(contrastStrategy('#ffffff', '#111111')).toBe('light')
    expect(contrastStrategy('#101014', '#f7f7f8')).toBe('dark')
    expect(contrastStrategy('#777777', '#8a8a8a')).toBe('low')
  })
})

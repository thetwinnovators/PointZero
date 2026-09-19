// The venture loop: what it may promote, and what it must say when it cannot.
//
// The risk in an intelligence loop is not that it finds too little. It is that
// a thin run presents as a confident one — four weak candidates read as "the
// product is fine" when they actually mean "one kind of source is connected".
// So most of these tests are about the ceiling and the refusals.

import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runVentureLoop } from '../analyse.js'
import { collectPoschiSignals } from '../collect.js'
import { ventureDocSpec } from '../venturePdf.js'
import { buildDocMarkdown } from '../../reports/findingsMarkdown.js'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

function configDir(checklist: Record<string, unknown> = {}): string {
  const d = mkdtempSync(join(tmpdir(), 'poschi-venture-'))
  dirs.push(d)
  writeFileSync(join(d, 'poschi-error-checklist.json'), JSON.stringify(checklist), 'utf8')
  return d
}

const OPEN_ROW = {
  'booking-500': {
    state: 'open', note: 'Booking confirm returns 500', ref: '', by: 'flowagent',
    updatedAt: '2026-09-18T09:00:00.000Z', startedAt: null,
  },
}

const ANALYSES = {
  root: '/checkout',
  analysedAt: '2026-09-18T09:00:00.000Z',
  quality: { findings: [{ id: 'q1', title: 'No tests', detail: 'none found', severity: 'high' }] },
  monetization: { findings: [] }, seo: { findings: [] },
  marketplace: { findings: [] }, journeys: { findings: [] },
  opportunities: [{ id: 'o1', title: 'An opportunity', need: 'a need', area: 'Product' }],
} as never

const run = (dir: string, over: Partial<Parameters<typeof runVentureLoop>[0]> = {}) =>
  runVentureLoop({
    configDir: dir,
    trustCheckout: false,
    provenanceDetail: 'test',
    now: new Date('2026-09-18T10:00:00.000Z'),
    dbPath: join(dir, 'test.db'),
    ...over,
  })

describe('what may become evidence', () => {
  // The failure this whole gate exists for: a set of reports produced from a
  // Figma export read as findings about the product.
  it('admits no derived finding while the checkout is unverified', () => {
    const c = collectPoschiSignals({
      configDir: configDir(OPEN_ROW), trustCheckout: false, analyses: ANALYSES,
    })
    expect(c.signals.every((s) => s.source === 'app_error')).toBe(true)
    expect(c.excluded.join(' ')).toMatch(/evidence about a folder/)
  })

  it('admits them once it is verified, as ONE family and not five', () => {
    const c = collectPoschiSignals({
      configDir: configDir(OPEN_ROW), trustCheckout: true, analyses: ANALYSES,
    })
    // Five reports from one folder are one source repeating itself.
    const derived = c.signals.filter((s) => s.source === 'business_document')
    expect(derived.length).toBeGreaterThan(0)
    expect(new Set(derived.map((s) => s.source)).size).toBe(1)
  })

  it('leaves closed checklist rows out — history is not a live complaint', () => {
    const c = collectPoschiSignals({
      configDir: configDir({
        a: { ...OPEN_ROW['booking-500'], state: 'done' },
        b: { ...OPEN_ROW['booking-500'], state: 'wont_fix' },
      }),
      trustCheckout: false,
    })
    expect(c.signals).toHaveLength(0)
  })
})

describe('the ceiling', () => {
  it('says nothing is connected rather than claiming one family', () => {
    const r = run(configDir())
    expect(r.familiesPresent).toEqual([])
    expect(r.ceiling.rung).toBe('single_observation')
    expect(r.ceiling.because).toMatch(/No source is feeding the loop/)
    // And it must not be reported as a fact about the product.
    expect(r.ceiling.because).toMatch(/not about the product/)
  })

  it('caps at recurring on one family, however much arrives', () => {
    const rows: Record<string, unknown> = {}
    for (let i = 0; i < 20; i += 1) {
      rows[`booking-500-${i}`] = {
        ...OPEN_ROW['booking-500'],
        updatedAt: `2026-09-${String(i % 27 + 1).padStart(2, '0')}T09:00:00.000Z`,
      }
    }
    const r = run(configDir(rows))
    expect(r.familiesPresent).toEqual(['telemetry'])
    expect(r.ceiling.rung).toBe('recurring_signal')
    for (const c of r.candidates) {
      expect(['single_observation', 'recurring_signal']).toContain(c.maturity)
    }
  })

  it('names the families nothing feeds, with what each would answer', () => {
    const r = run(configDir(OPEN_ROW))
    const missing = r.familiesMissing.map((f) => f.family)
    expect(missing).toContain('user')
    expect(missing).toContain('market')
    expect(r.familiesMissing.find((f) => f.family === 'user')!.why).toMatch(/what people want/)
  })
})

describe('the document', () => {
  it('puts the ceiling on the cover, not in a footnote', () => {
    const r = run(configDir(OPEN_ROW))
    const spec = ventureDocSpec(r, { root: '/checkout', analysedAt: r.ranAt })
    expect(spec.standfirst).toContain(r.ceiling.because)
    expect(spec.before![0]!.md!.join('\n')).toMatch(/nothing feeds it/)
  })

  it('states an empty run rather than rendering as a clean result', () => {
    const r = run(configDir())
    const md = buildDocMarkdown(ventureDocSpec(r, { root: '/checkout', analysedAt: r.ranAt }))
    expect(r.candidates).toHaveLength(0)
    expect(md).toMatch(/produced no findings|No source is feeding/)
    expect(md).toMatch(/not a clean bill of health|not about the product/)
  })

  it('never claims a competitive gap while no market source is connected', () => {
    const r = run(configDir(OPEN_ROW))
    const md = buildDocMarkdown(ventureDocSpec(r, { root: '/checkout', analysedAt: r.ranAt }))
    // Wrapped across lines in the rendered markdown, so the whitespace is loose.
    expect(md.replace(/\s+/g, ' ')).toContain('no candidate here is a competitive gap')
  })

  it('renders identically for one run', () => {
    const r = run(configDir(OPEN_ROW))
    const spec = () => ventureDocSpec(r, { root: '/checkout', analysedAt: r.ranAt })
    expect(buildDocMarkdown(spec())).toBe(buildDocMarkdown(spec()))
  })
})

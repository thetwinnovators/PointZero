// What leaves the building as a file.
//
// A PDF is the hardest artefact to recall. It gets attached, downloaded,
// forwarded, and sits in somebody's Drive long after the report record it came
// from was superseded. So the tests here are mostly about refusal, and about
// the one property that makes the document trustworthy on its own: a section
// with nothing in it has to SAY so, because a reader cannot otherwise tell an
// unreviewed report from one whose review was quietly dropped.

import { describe, it, expect } from 'vitest'
import { renderReportMarkdown } from '../markdown.js'
import { renderReportPdf, wrapText, toWinAnsi } from '../pdf.js'
import { exportReportPdf, exportFilename, exportMatches } from '../export.js'
import { POSCHI_SCOPE, type PoschiIntelligenceReport } from '../types.js'

const REPORT = (over: Partial<PoschiIntelligenceReport> = {}): PoschiIntelligenceReport => ({
  id: 'prep_1',
  domainScope: POSCHI_SCOPE,
  version: 3,
  title: 'Weekly Poschi Intelligence Report',
  period: { start: '2026-09-06', end: '2026-09-13', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence',
  privacyLevel: 'aggregate_only',
  executiveSummary: 'Activation fell to 42% for providers who joined this month, from 61%.',
  observations: [{
    title: 'Activation is down for the newest cohort',
    summary: 'Of providers who registered in the last 30 days, 42% reached a first booking.',
    confidence: 0.6,
    evidenceLevel: 'observation',
    metric: 'provider_activation_rate',
    currentValue: 0.42,
    comparisonValue: 0.61,
    trend: 'down',
    sampleSize: 318,
  }],
  recommendations: [{ action: 'Trial a guided activation checklist', priority: 'high', requiresApproval: true }],
  limitations: ['Product data records what providers did, not why.'],
  possibleConfounders: ['Cohort maturity - the newest cohort is always the least activated.'],
  affectedGroups: ['Providers who registered between 2026-08-14 and 2026-09-13'],
  evidenceSummary: ['3 independent observational sources', '1 product-data extract'],
  dataQuality: ['Bookings made outside the app are not counted.'],
  criticReview: {
    recommendation: 'revise',
    confidence: 0.66,
    checks: [
      { name: 'sample size', passed: true, detail: '318 records stand behind the rate.' },
      { name: 'causal claim is earned', passed: false, detail: 'Nobody intervened, so cause is not available.' },
    ],
    causalConfidence: 'correlational',
    framing: 'association',
    nextBestTest: 'Change one thing for a randomly chosen group and compare against one left alone.',
  },
  sourceResourceKeys: ['provider_activation'],
  state: 'ready_for_owner_review',
  createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-13T00:00:00.000Z',
  updatedAt: '2026-09-13T00:00:00.000Z',
  ...over,
})

/**
 * The text actually inside the document.
 *
 * ── Why a real PDF parser and not a byte scan ────────────────────────────────
 *
 * The previous helper looked for `stream`, sliced to the next `endstream`, and
 * inflated. That worked while pdf-lib drew the pages and stopped working the
 * moment Chromium did: compressed bytes can contain those nine characters, so
 * the slice truncates, the inflate throws, and the page is silently skipped.
 * It reported a six-page document as twenty-five characters of text — every
 * assertion below then passing or failing on content it had never read, which
 * is worse than no test at all.
 *
 * pdfjs reads the page objects the way a reader does. Slower, and it cannot be
 * defeated by a byte pattern.
 */
async function textOf(bytes: Buffer): Promise<string> {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes), useSystemFonts: true,
    // The report embeds every face it uses, so nothing should need fetching —
    // and the tests must not reach the network to find out.
    disableFontFace: true, isEvalSupported: false,
  }).promise
  const out: string[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent()
    // `hasEOL` marks where a line ended. Joining items edge to edge without it
    // welds the last word of one line to the first of the next — "fits the"
    // plus "same numbers" becomes "fits thesame numbers", and an assertion
    // about a sentence that IS in the document fails.
    out.push(content.items.map((it: any) => (it.hasEOL ? `${it.str}\n` : it.str)).join(''))
  }
  await doc.destroy()
  // Where a line wraps is a layout decision, so a phrase has to match whether
  // or not the renderer broke it across two lines.
  return out.join('\n').replace(/\s+/g, ' ')
}

describe('rendering a finished report', () => {
  it('produces a real PDF', async () => {
    const r = await renderReportPdf(REPORT())
    expect(r.ok, r.ok ? '' : JSON.stringify(r.rejections)).toBe(true)
    if (!r.ok) return
    expect(r.bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(r.bytes.length).toBeGreaterThan(1000)
    expect(r.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(r.pages).toBeGreaterThanOrEqual(1)
  })

  it('is byte-identical for the same report, so a hash means something', async () => {
    // Determinism is what lets an approval bind to a file. pdf-lib stamps no
    // creation date unless asked, which is what makes this hold.
    const a = await renderReportPdf(REPORT())
    const b = await renderReportPdf(REPORT())
    expect(a.ok && b.ok && a.sha256).toBe(b.ok ? b.sha256 : 'different')
  })

  it('changes when the report changes', async () => {
    const a = await renderReportPdf(REPORT())
    const b = await renderReportPdf(REPORT({ version: 4 }))
    expect(a.ok && b.ok && a.sha256 === b.sha256).toBe(false)
  })
})

describe('what the document has to contain', () => {
  it('carries every section the spec names', async () => {
    const r = await renderReportPdf(REPORT())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const text = await textOf(r.bytes)
    for (const required of [
      'Weekly Poschi Intelligence Report',   // title
      'prep_1',                              // report id
      'version 3',                           // version
      '2026-09-06',                          // period
      'EXECUTIVE SUMMARY',
      'KEY OBSERVATIONS',
      'AFFECTED AGGREGATE GROUPS',
      'EVIDENCE SUMMARY',
      'DATA QUALITY',
      'FLOW CRITIC REVIEW',
      'POSSIBLE CONFOUNDERS',
      'LIMITATIONS',
      'RECOMMENDATIONS',
      'CLAIM STRENGTH',
      'PROVENANCE',
      'internal business intelligence',      // classification
      'aggregate only',                      // privacy level
      'poschi-intelligence',                 // provenance
    ]) {
      expect(text, required).toContain(required)
    }
  })

  it('states the sample size, and says "not stated" rather than zero', async () => {
    const withSize = await renderReportPdf(REPORT())
    expect(withSize.ok && await textOf(withSize.bytes)).toContain('318')

    const without = await renderReportPdf(REPORT({
      observations: [{ ...REPORT().observations[0]!, sampleSize: null }],
    }))
    expect(without.ok).toBe(true)
    // Null is unstated, which is not zero and must not render as it.
    if (without.ok) {
      expect(await textOf(without.bytes)).toContain('not stated')
      expect(await textOf(without.bytes)).not.toContain('sample size: 0')
    }
  })

  it('labels the claim strength, and says cause is not available', async () => {
    const r = await renderReportPdf(REPORT())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const text = await textOf(r.bytes)
    expect(text).toContain('Correlational')
    expect(text).toContain('not shown to cause')
    expect(text).toContain('Nobody intervened')
  })

  it('drops the causal warning only for a controlled comparison', async () => {
    // Matched on the renderer's own wording, not on a phrase the fixture's
    // Critic-check detail also happens to contain — the first version of this
    // test found its own input and reported a bug that was not there.
    const CAVEAT = 'every explanation that fits the same numbers'
    const correlational = await renderReportPdf(REPORT())
    expect(correlational.ok && await textOf(correlational.bytes)).toContain(CAVEAT)

    const controlled = await renderReportPdf(REPORT({
      criticReview: {
        ...REPORT().criticReview!,
        causalConfidence: 'controlled',
        framing: 'likely_cause',
        checks: [{ name: 'causal claim is earned', passed: true, detail: 'A controlled comparison was run.' }],
      },
    }))
    expect(controlled.ok).toBe(true)
    if (controlled.ok) expect(await textOf(controlled.bytes)).not.toContain(CAVEAT)
  })

  it('puts the classification on every page', async () => {
    // Pages get separated from each other — printed, screenshotted, pasted
    // into a deck — so the marking cannot live only on the first one.
    const long = REPORT({
      limitations: Array.from({ length: 120 }, (_, i) => `Limitation ${i}: the data cannot say what happened offline.`),
    })
    const r = await renderReportPdf(long)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.pages).toBeGreaterThan(1)
    const marks = (await textOf(r.bytes)).split('page ').length - 1
    expect(marks).toBeGreaterThanOrEqual(r.pages)
  })
})

// The property that makes the document honest on its own.
describe('an empty section says so', () => {
  it('says when no Critic review exists, rather than omitting the heading', async () => {
    const r = await renderReportPdf(REPORT({ criticReview: undefined }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const text = await textOf(r.bytes)
    // The heading survives...
    expect(text).toContain('FLOW CRITIC REVIEW')
    // ...and says what is missing, so an unreviewed report cannot pass for a
    // clean one.
    expect(text).toContain('No Critic review is recorded')
  })

  it('says when there are no limitations, because that is unusual', async () => {
    const r = await renderReportPdf(REPORT({ limitations: [] }))
    expect(r.ok && await textOf(r.bytes)).toContain('No limitations were recorded')
  })

  it('says when no affected group was named', async () => {
    const r = await renderReportPdf(REPORT({ affectedGroups: undefined }))
    expect(r.ok && await textOf(r.bytes)).toContain('AFFECTED AGGREGATE GROUPS')
    expect(r.ok && await textOf(r.bytes)).toContain('not yet a finding about anyone')
  })

  it('says when data quality was not recorded', async () => {
    const r = await renderReportPdf(REPORT({ dataQuality: undefined }))
    expect(r.ok && await textOf(r.bytes)).toContain('not evidence that the data is complete')
  })
})

describe('refusing rather than redacting', () => {
  it('refuses an email address written into the summary', async () => {
    const r = await renderReportPdf(REPORT({
      executiveSummary: 'Activation fell. Contact aisha@salon.example for detail.',
    }))
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.rejections[0]!.path).toBe('executiveSummary')
  })

  it('refuses a phone number in an observation', async () => {
    const r = await renderReportPdf(REPORT({
      observations: [{ ...REPORT().observations[0]!, summary: 'Providers reported this on +44 7700 900123.' }],
    }))
    expect(r.ok === false && r.rejections.some((x) => x.path.includes('observations[0]'))).toBe(true)
  })

  it('refuses a credential anywhere it can appear', async () => {
    const r = await renderReportPdf(REPORT({
      limitations: ['Pulled with Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 over the window.'],
    }))
    expect(r.ok).toBe(false)
  })

  it('refuses a report scoped somewhere other than Poschi', async () => {
    const r = await renderReportPdf(REPORT({ domainScope: 'personal.memory' as any }))
    expect(r.ok === false && r.rejections.some((x) => x.path === 'domainScope')).toBe(true)
  })

  it('leaves ordinary reporting alone', async () => {
    // A guard that rejects real metrics is a guard that gets switched off.
    const r = await renderReportPdf(REPORT({
      executiveSummary: 'Activation moved from 61% to 42% across 318 providers between 2026-09-06 and 2026-09-13.',
    }))
    expect(r.ok, r.ok ? '' : JSON.stringify(r.rejections)).toBe(true)
  })
})

// pdf-lib's standard fonts encode WinAnsi and THROW on anything outside it.
// Report prose comes from people and models, which produce arrows and bullets
// routinely — an unsanitised draw would crash the export at the last step,
// after the analysis and the review had already happened.
describe('characters the font cannot encode', () => {
  it('maps the ones that carry meaning', () => {
    expect(toWinAnsi('42% → 61%')).toBe('42% -> 61%')
    expect(toWinAnsi('“quoted” and ‘single’')).toBe('"quoted" and \'single\'')
    expect(toWinAnsi('a — b – c')).toBe('a -- b - c')
    expect(toWinAnsi('n ≥ 30')).toBe('n >= 30')
  })

  it('replaces the rest visibly, so a gap shows up in the document', () => {
    expect(toWinAnsi('emoji 🎉 here')).toContain('?')
  })

  it('renders a report full of them without throwing', async () => {
    const r = await renderReportPdf(REPORT({
      executiveSummary: 'Activation → down ≥ 19 points • cohort “newest” — see ✓ notes 🎉',
      limitations: ['Offline bookings ✗ counted', '中文 characters in a note'],
    }))
    expect(r.ok, r.ok ? '' : JSON.stringify(r.rejections)).toBe(true)
  })
})

describe('text layout', () => {
  it('breaks a long line to the column width', async () => {
    const { PDFDocument, StandardFonts } = await import('pdf-lib')
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const lines = wrapText('word '.repeat(80), font, 9.5, 200)
    expect(lines.length).toBeGreaterThan(1)
    for (const l of lines) expect(font.widthOfTextAtSize(l, 9.5)).toBeLessThanOrEqual(200)
  })

  it('hard-breaks a single word wider than the column, rather than overflowing', async () => {
    const { PDFDocument, StandardFonts } = await import('pdf-lib')
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const lines = wrapText('x'.repeat(400), font, 9.5, 120)
    expect(lines.length).toBeGreaterThan(1)
    for (const l of lines) expect(font.widthOfTextAtSize(l, 9.5)).toBeLessThanOrEqual(120)
  })
})

describe('the export record', () => {
  it('names the file from the period and version, never from input', () => {
    expect(exportFilename(REPORT(), 'pdf')).toBe('poschi-intelligence-report-2026-09-13-v3.pdf')
  })

  it('is deterministic, so the same version exports to the same name', () => {
    // "today" would rename a file simply for being exported on another day.
    expect(exportFilename(REPORT(), 'pdf')).toBe(exportFilename(REPORT(), 'pdf'))
  })

  it('survives a malformed period without producing a path', () => {
    const name = exportFilename({ period: { start: '', end: '../../etc/passwd', timezone: 'UTC' }, version: 1 }, 'pdf')
    expect(name).toBe('poschi-intelligence-report-undated-v1.pdf')
    expect(name).not.toContain('/')
    expect(name).not.toContain('..')
  })

  it('records the hash, size and filename beside the bytes', async () => {
    const r = await exportReportPdf({ report: REPORT() })
    expect(r.ok, r.ok ? '' : JSON.stringify(r.rejections)).toBe(true)
    if (!r.ok) return
    expect(r.record.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(r.record.bytes).toBe(r.bytes.length)
    expect(r.record.filename).toBe('poschi-intelligence-report-2026-09-13-v3.pdf')
    expect(r.record.domainScope).toBe(POSCHI_SCOPE)
    expect(r.record.status).toBe('generated')
    expect(r.record.generatedBy).toBe('poschi-report-export')
  })

  it('refuses to export a report nobody has reviewed', async () => {
    for (const state of ['draft', 'generated', 'under_critic_review'] as const) {
      const r = await exportReportPdf({ report: REPORT({ state }) })
      expect(r.ok, state).toBe(false)
      expect(r.ok === false && r.rejections.some((x) => x.code === 'report_not_exportable'), state).toBe(true)
    }
  })

  it('exports an archived report, which has been reviewed', async () => {
    expect((await exportReportPdf({ report: REPORT({ state: 'archived' }) })).ok).toBe(true)
  })

  it('surfaces a content refusal as a restricted-content rejection', async () => {
    const r = await exportReportPdf({ report: REPORT({ executiveSummary: 'ring 555-123-4567' }) })
    expect(r.ok === false && r.rejections.every((x) => x.code === 'restricted_content')).toBe(true)
  })
})

describe('proving a file is the file that was approved', () => {
  it('matches the bytes it was made from', async () => {
    const r = await exportReportPdf({ report: REPORT() })
    expect(r.ok && exportMatches(r.record, r.bytes)).toBe(true)
  })

  it('rejects a different document of the same length', async () => {
    const r = await exportReportPdf({ report: REPORT() })
    if (!r.ok) throw new Error('fixture failed')
    const tampered = Buffer.from(r.bytes)
    tampered[tampered.length - 40] = tampered[tampered.length - 40]! ^ 0xff
    expect(exportMatches(r.record, tampered)).toBe(false)
  })

  it('rejects a record with no hash, rather than passing it', async () => {
    const r = await exportReportPdf({ report: REPORT() })
    if (!r.ok) throw new Error('fixture failed')
    expect(exportMatches({ ...r.record, sha256: undefined }, r.bytes)).toBe(false)
  })
})

describe('the decision section in the PDF', () => {
  const DECISION = () => ({
    metric: 'provider_activation',
    headline: 'provider activation: 61% to 42% (previous_30_days n=294, last_30_days n=318)',
    explanations: [
      { kind: 'composition', liveness: 'live', isDefault: true, reason: 'The comparison is between two different groups, not the same one measured twice.' },
    ],
    bestDiagnostic: {
      kind: 'diagnostic', branch: 'composition', settles: ['composition'],
      text: 'Recompute for the earlier cohort restricted to the channels present in both windows.',
      executor: 'claude_code', effort: 'hours', reversible: null,
      leverId: null, repoPaths: [], featureFlag: null, priorAttempt: null,
    },
    actionsByBranch: [], causalUpgrade: null, leverGapNote: null,
  })

  it('renders the section', async () => {
    const r = await renderReportPdf(REPORT({ decisions: [DECISION()] as any }))
    expect(r.ok, r.ok ? '' : JSON.stringify(r.rejections)).toBe(true)
    if (!r.ok) return
    const t = await textOf(r.bytes)
    expect(t.toUpperCase()).toContain('WHAT TO CONSIDER NEXT')
    expect(t).toContain('Cheapest way to find out which one it is')
  })

  it('states the absence rather than dropping the heading', async () => {
    const r = await renderReportPdf(REPORT({ decisions: undefined }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect((await textOf(r.bytes)).toUpperCase()).toContain('WHAT TO CONSIDER NEXT')
  })

  // A property holding in one format and not the other holds in neither.
  it('renders the same section headings as the markdown', async () => {
    const report = REPORT({ decisions: [DECISION()] as any })
    const md = renderReportMarkdown(report)
    expect(md.ok).toBe(true)
    if (!md.ok) return
    // The PDF draws headings uppercased, so the comparison is on the words.
    const headings = [...md.markdown.matchAll(/^## (.+)$/gm)].map((m) => m[1]!.toUpperCase())
    const r = await renderReportPdf(report)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const t = (await textOf(r.bytes)).toUpperCase()
    for (const h of headings) expect(t, h).toContain(h)
  })

  it('refuses personal data that arrived through the decision section', async () => {
    const r = await renderReportPdf(
      REPORT({
        decisions: [{
          ...DECISION(),
          explanations: [{ kind: 'mechanism', liveness: 'live', isDefault: false, reason: 'Ask aisha@salon.example.' }],
        }] as any,
      }),
    )
    expect(r.ok).toBe(false)
  })
})

// ── What the live export carries ─────────────────────────────────────────────
//
// The sections are built in `reportHtml`, and `renderReportPdf` is the only
// path a client's copy comes down. A section that exists in the builder and
// never reaches this function is a section nobody outside the test suite has
// ever seen, so the wiring is asserted on the real bytes rather than on the
// HTML string.

describe('the exported document carries the plan and the usability sections', () => {
  const FUNNEL = {
    metricId: 'provider_activation', title: 'Provider activation',
    steps: [
      { id: 'a', name: 'Signed up', reached: 1000, instrumented: true, event: 'signed_up', note: '',
        shareOfEntry: 1, dropFromPrevious: null, afterBlind: false },
      { id: 'b', name: 'Photo entered', reached: null, instrumented: false, event: null, note: '',
        shareOfEntry: null, dropFromPrevious: null, afterBlind: false },
      { id: 'c', name: 'First booking', reached: 400, instrumented: true, event: 'booked', note: '',
        shareOfEntry: 0.4, dropFromPrevious: null, afterBlind: true },
    ],
    reading: {
      drops: [], largestDrop: null,
      blindSegments: [{ afterId: 'a', afterName: 'Signed up', stageIds: ['b'],
        stageNames: ['Photo entered'], beforeId: 'c', beforeName: 'First booking' }],
      instrumentedCount: 2, stageCount: 3, hasBlindSpot: true,
    },
    surfaces: [{ path: '/book/:id', name: 'Booking page', visits: 900, exits: 300, exitRate: 0.33,
      stalls: null, stallRate: null, medianDwellMs: 4000, clickThroughRate: 0.4, note: '' }],
    stallDefinition: null, hasBlindSpot: true,
  }

  it('prints the recommended actions, the thirty days and the measures', async () => {
    const r = await renderReportPdf(REPORT({ usability: [FUNNEL] } as any))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const t = (await textOf(r.bytes)).toUpperCase()
    for (const heading of [
      'RECOMMENDED ACTIONS', 'PRIORITIES', 'THE NEXT THIRTY DAYS', 'HOW YOU WOULD KNOW IT WORKED',
      'WHERE PEOPLE STOP', 'WHERE PEOPLE STALL', 'CONTENTS',
    ]) expect(t, heading).toContain(heading)
  }, 120_000)

  it('draws the untracked step as untracked in the exported file', async () => {
    const r = await renderReportPdf(REPORT({ usability: [FUNNEL] } as any))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const t = await textOf(r.bytes)
    expect(t).toContain('not tracked')
    expect(t).toContain('Photo entered')
  }, 120_000)

  // The gate was written before these sections existed, so until it was told
  // about them the step names, the screen names and the route patterns were
  // the one part of the document reaching a client unchecked.
  it('refuses personal data that arrived through a funnel step name', async () => {
    const r = await renderReportPdf(REPORT({
      usability: [{
        ...FUNNEL,
        steps: [{ ...FUNNEL.steps[0]!, name: 'Chased by aisha@salon.example' }, ...FUNNEL.steps.slice(1)],
      }],
    } as any))
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejections.some((x) => x.path.includes('usability'))).toBe(true)
  }, 120_000)

  it('refuses an identifier that arrived through a screen route', async () => {
    const r = await renderReportPdf(REPORT({
      usability: [{
        ...FUNNEL,
        surfaces: [{ ...FUNNEL.surfaces[0]!, path: '/client/stylist/+447700900123' }],
      }],
    } as any))
    expect(r.ok).toBe(false)
  }, 120_000)

  it('leaves an ordinary funnel alone', async () => {
    const r = await renderReportPdf(REPORT({ usability: [FUNNEL] } as any))
    expect(r.ok).toBe(true)
  }, 120_000)
})

// A filed PDF is looked things up in. Letter-spacing makes Chromium write one
// positioned glyph at a time, which every reader extracts with a space between
// every letter — the heading is on the page and cannot be found by searching
// for it. This locks the property for the words most likely to be searched.
describe('the exported text can be searched', () => {
  it('keeps section and chart headings as words, not as spaced glyphs', async () => {
    const r = await renderReportPdf(REPORT())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const t = await textOf(r.bytes)
    // Section labels are set in caps by CSS, so they extract in caps. What
    // matters is that they extract as words at all.
    expect(t).toContain('EXECUTIVE SUMMARY')
    expect(t).toContain('RECOMMENDED ACTIONS')
    expect(t).not.toContain('E X E C U T I V E')
    // And the running head, which is genuinely tracked, still is — so this
    // test is checking the spacing rather than the extractor.
    expect(t).toContain('P O S C H I')
  }, 120_000)
})

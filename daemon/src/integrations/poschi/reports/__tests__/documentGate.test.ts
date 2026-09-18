// The gate that screens a document rather than a list of its fields.
//
// Two failures are possible here and they pull in opposite directions. The gate
// can miss something — which is what happened, for every diagram in every one
// of these reports. Or it can refuse a document over nothing, which is worse
// than it sounds: a review that cries wolf on its own statistics is one that
// gets switched off.
//
// So the tests come in pairs. Something real inside a diagram must be caught,
// and the ordinary contents of these documents must go through untouched.

import { describe, it, expect } from 'vitest'
import { htmlTextRuns } from '../reportHtml.js'
import { documentStrings, screen } from '../documentGate.js'
import { renderFindingsPdf, findingsStrings } from '../findingsPdf.js'
import type { DocSpec, DocFinding } from '../findingsDoc.js'
import { analyseSeo } from '../../seo/analyse.js'
import { seoDocSpec } from '../../seo/seoPdf.js'

import { analyseQuality } from '../../quality/analyse.js'
import { renderQualityReportPdf } from '../../quality/qualityPdf.js'
import { analyseMonetization } from '../../monetization/analyse.js'
import { renderMoneyReportPdf } from '../../monetization/moneyPdf.js'

const META = { at: '2026-09-18T09:00:00.000Z', title: 'T', subject: 'S', what: 'test report' }
const QMETA = { root: '/checkout', analysedAt: META.at, newest: null }

const finding = (over: Partial<DocFinding> = {}): DocFinding => ({
  id: 'f1', title: 'A title', area: 'Area', severity: 'high', confidence: 'verified',
  detail: 'What was found', files: ['src/a.ts'], because: 'Because', next: 'Next',
  ...over,
})

const spec = (over: Partial<DocSpec> = {}): DocSpec => ({
  kicker: 'Kicker', h1: 'Headline', standfirst: 'Standfirst', period: '/checkout',
  meta: [{ k: 'A', v: '1' }], runHead: 'Run head', handling: 'handling',
  at: META.at, title: 'Title', tocDeck: 'Deck',
  tocBand: { k: 'K', v: 'V' }, findings: [finding()], ...over,
})

describe('reading a document back', () => {
  it('returns one run per element, not one string per document', () => {
    expect(htmlTextRuns('<p>one</p><p>two</p>')).toEqual(['one', 'two'])
  })

  // The failure this whole design turns on. Flattened, a metric strip reads
  // "148 24,123 0" — nine digits with punctuation, which the phone heuristic
  // calls a number somebody wrote down to be called.
  it('does not join two numbers into a phone number', () => {
    const strip = '<div class="strip-v">148</div><div class="strip-v">24,123</div>'
      + '<div class="strip-v">0</div>'
    expect(screen(documentStrings(strip), () => 'x')).toEqual([])
  })

  it('still catches a number that really is one, inside a single element', () => {
    const hits = screen(documentStrings('<text>call +44 20 7946 0958</text>'), (l) => l)
    expect(hits).toHaveLength(1)
    expect(hits[0]!.detail).toBe('a phone number')
  })

  // These documents embed their fonts as base64, and base64 carries long digit
  // runs between non-word characters — the shape of a card number.
  it('drops style and script content entirely', () => {
    const html = '<style>@font-face{src:url(data:font/woff2;base64,AAA+1234567890123456+BBB)}</style>'
      + '<p>visible</p>'
    expect(htmlTextRuns(html)).toEqual(['visible'])
    expect(screen(documentStrings(html), () => 'x')).toEqual([])
  })

  it('decodes an ampersand last, so an escaped entity stays escaped', () => {
    // What `esc` produces for the literal text "&lt;b&gt;".
    expect(htmlTextRuns('<p>&amp;lt;b&amp;gt;</p>')).toEqual(['&lt;b&gt;'])
  })

  it('decodes after splitting tags, so escaped markup cannot eat the text', () => {
    expect(htmlTextRuns('<p>&lt;script&gt;</p><p>kept</p>')).toEqual(['<script>', 'kept'])
  })

  it('reports one value once, under the first path that found it', () => {
    const hits = screen(
      [['f1.detail', 'write to sam@example.com'], ['document.text[9]', 'write to sam@example.com']],
      (l) => l,
    )
    expect(hits).toHaveLength(1)
    expect(hits[0]!.path).toBe('f1.detail')
  })

  it('never repeats the value it is refusing', () => {
    const hits = screen([['f1.detail', 'sam@example.com']], (l) => `contains what looks like ${l}.`)
    expect(JSON.stringify(hits)).not.toContain('sam@example.com')
  })
})

describe('an address that only appears inside a diagram', () => {
  // The gap this closes. A sheet body is one string built from a dozen values,
  // and no field list ever named it.
  it('is refused, though no field of the spec carries it', async () => {
    const s = spec({
      before: [{
        name: 'The loop', h2: 'H',
        body: '<svg><text>owner sam.brown@example.com</text></svg>',
      }],
    })
    const r = await renderFindingsPdf(s, META)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejections[0]!.path).toMatch(/^before\[0\]\.body\[/)
    expect(r.rejections[0]!.detail).toMatch(/test report is assembled from a source tree/)
  })

  it('is refused from a closing sheet too, not only an opening one', async () => {
    const r = await renderFindingsPdf(
      spec({ after: [{ name: 'After', h2: 'H', body: '<p>sam.brown@example.com</p>' }] }),
      META,
    )
    expect(r.ok).toBe(false)
  })

  // The band and the heading are prose we write, except where they are not:
  // the journey report counts roles in a band and names stages in a heading.
  it('is refused from a band, which reads like our own words but is not always', async () => {
    const r = await renderFindingsPdf(
      spec({
        before: [{
          name: 'S', h2: 'H', body: '<p>fine</p>',
          band: { k: 'Owner', v: 'ask sam.brown@example.com' },
        }],
      }),
      META,
    )
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejections[0]!.path).toBe('before[0].band')
  })

  // The concrete case that started this. The SEO audit prints a table of what
  // it read out of somebody's index.html, and the meta description reaches the
  // page through that table and through nothing else — no finding quotes it.
  it('covers the meta description, which arrives only through the table', () => {
    const report = analyseSeo(
      [{
        path: 'index.html',
        text: '<html lang="en"><head><title>Book</title>'
          + '<meta name="description" content="Bookings: sam.brown@example.com"></head></html>',
      }],
      { publicRoutes: 0 },
    )
    const strings = findingsStrings(seoDocSpec(report, { root: '/checkout', analysedAt: META.at }))
    const found = (where: (p: string) => boolean) => strings
      .filter(([p]) => where(p))
      .some(([, t]) => t.includes('sam.brown@example.com'))

    // It reaches the page through the sheet, in the table and in that table's
    // text form.
    expect(found((p) => /^before\[0\]\.body\[/.test(p))).toBe(true)
    expect(found((p) => /^before\[0\]\.md\[/.test(p))).toBe(true)
    // And through nothing the old field list covered, which is how it got out.
    expect(found((p) => !/^(before|after)\[/.test(p))).toBe(false)
  })

  it('leaves an ordinary diagram alone', async () => {
    const s = spec({
      before: [{
        name: 'The loop', h2: 'H',
        body: '<svg><text>Supply</text><text>3 routes</text><text>/client/dashboard</text></svg>',
      }],
      findings: [],
    })
    const r = await renderFindingsPdf(s, { ...META, at: '2026-09-18T09:00:00.000Z' })
    expect(r.ok).toBe(true)
  })
})

describe('the other two documents', () => {
  it('quality: refuses an address in a finding’s reason, which was never listed', async () => {
    const report = analyseQuality([{ path: 'src/a.tsx', text: 'export const x = 1' }])
    expect(report.findings.length).toBeGreaterThan(0)
    report.findings[0]!.because = 'raised by sam.brown@example.com'
    const r = await renderQualityReportPdf(report, QMETA)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejections[0]!.path).toMatch(/\.because$/)
  })

  // The snippet is a line of somebody's payment code, quoted verbatim — the
  // likeliest place in any of these reports for a real address to appear.
  it('money: refuses an address that reaches the page only through a snippet', async () => {
    const text = [
      'export async function createSubscription() {',
      '  const amount = 4900',
      '  // TODO: demo payment only, ask sam.brown@example.com before shipping',
      '}',
    ].join('\n')
    const report = analyseMonetization([{ path: 'src/billing.ts', text }], {})
    expect(report.surfaces.placeholders.length).toBeGreaterThan(0)

    const r = await renderMoneyReportPdf(report, { root: '/checkout', analysedAt: META.at, stale: false })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejections[0]!.detail).toMatch(/quotes lines from payment code/)
  })

  it('quality: passes an ordinary review, statistics and all', async () => {
    const report = analyseQuality([
      { path: 'src/a.tsx', text: 'export const x = 1\n'.repeat(900) },
      { path: 'src/b.ts', text: 'export const y = 2' },
    ])
    const r = await renderQualityReportPdf(report, QMETA)
    expect(r.ok).toBe(true)
  }, 60_000)
})

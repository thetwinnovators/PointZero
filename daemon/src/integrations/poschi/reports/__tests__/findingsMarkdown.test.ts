// The Markdown export, for all six reports.
//
// Two artefacts of one analysis can fail in a way neither can fail alone: they
// can disagree. So most of what is tested here is agreement — the same
// findings, the same two labels, the same absence marks — and the rest is the
// one thing Markdown can do that a PDF cannot, which is carry a prompt somebody
// pastes.
//
// The tests that matter most are the ones checking that nothing went QUIET on
// the way out. A diagram with no text form has to say so; a report with no
// findings has to say so. Silence in an export reads exactly like a clean
// result.

import { describe, it, expect } from 'vitest'
import {
  renderDocMarkdown, buildDocMarkdown, findingLines, docMarkdownStrings,
} from '../findingsMarkdown.js'
import { buildFindingsDoc, type DocSpec, type DocFinding } from '../findingsDoc.js'

import { analyseSeo } from '../../seo/analyse.js'
import { analyseMarketplace } from '../../marketplace/analyse.js'
import { analyseJourneys } from '../../journeys/analyse.js'
import { seoDocSpec, renderSeoReportMarkdown } from '../../seo/seoPdf.js'
import { marketDocSpec, renderMarketReportMarkdown } from '../../marketplace/marketPdf.js'
import { journeyDocSpec, renderJourneyReportMarkdown } from '../../journeys/journeyPdf.js'

import { analyseQuality } from '../../quality/analyse.js'
import { buildQualityReportHtml, qualityCover } from '../../quality/qualityReportHtml.js'
import { renderQualityReportMarkdown } from '../../quality/qualityMarkdown.js'

import { analyseMonetization } from '../../monetization/analyse.js'
import { buildMoneyReportHtml, moneyCover } from '../../monetization/moneyReportHtml.js'
import { renderMoneyReportMarkdown } from '../../monetization/moneyMarkdown.js'

const META = { root: '/checkout', analysedAt: '2026-09-18T09:00:00.000Z' }
const QMETA = { ...META, newest: '2026-09-15T00:00:00.000Z' }

const finding = (over: Partial<DocFinding> = {}): DocFinding => ({
  id: 'f1', title: 'A title', area: 'Area', severity: 'high', confidence: 'verified',
  detail: 'What was found', files: ['src/a.ts'], because: 'Because', next: 'Next',
  ...over,
})

const spec = (findings: DocFinding[], over: Partial<DocSpec> = {}): DocSpec => ({
  kicker: 'Kicker', h1: 'Headline', standfirst: 'Standfirst', period: '/checkout',
  meta: [{ k: 'A', v: '1' }], runHead: 'Run head', handling: 'handling',
  at: META.analysedAt, title: 'Title', tocDeck: 'Deck',
  tocBand: { k: 'K', v: 'V' }, findings, ...over,
})

const BARE = [{ path: 'index.html', text: '<html lang="en"><head><title>T</title></head></html>' }]
const API = [{
  path: 'api/index.ts',
  text: 'app.get("/client/stylists/available")\napp.post("/invitations/send")\n'
    + "const a = 'client_cancelled'\nconst b = 'COMPLETED'",
}]
const ROLES = { '/login': { role: 'unknown' }, '/client/dashboard': { role: 'client' } }

describe('the conventions survive the format change', () => {
  it('keeps severity and confidence as two labels', () => {
    const md = buildDocMarkdown(spec([finding()]))
    expect(md).toContain('Severity: High')
    expect(md).toContain('Confidence: Verified')
  })

  it('marks a finding that rests on an absence, and says it has nothing to open', () => {
    const md = buildDocMarkdown(spec([finding({ isAbsence: true, files: [] })]))
    expect(md).toContain('Rests on an absence')
    expect(md).toMatch(/Nothing to open/)
    expect(buildDocMarkdown(spec([finding()]))).not.toContain('Rests on an absence')
  })

  // A prompt somebody has to reconstruct is one they will write themselves,
  // differently — and this is the format they would paste from.
  it('prints a prompt in full, in a fence', () => {
    const p = 'Line one\nLine two\nAcceptance: something'
    const md = buildDocMarkdown(spec([finding({ prompt: p })]))
    expect(md).toContain('```text\nLine one\nLine two\nAcceptance: something\n```')
  })

  it('names the third label rather than leaving a bare word in the row', () => {
    const md = buildDocMarkdown(spec([finding({ tag: 'link previews' })], { tagLabel: 'Audience' }))
    expect(md).toContain('Audience: link previews')
  })

  it('reads the same severity table as the PDF', () => {
    const f = finding({ severity: 'info' })
    expect(buildDocMarkdown(spec([f]))).toContain('Severity: Context')
    expect(buildFindingsDoc(spec([f])).html).toContain('>Context<')
  })
})

describe('what must not go quiet', () => {
  it('says a section has no text form rather than dropping it', () => {
    const withDiagram = spec([finding()], {
      before: [{ name: 'Picture', h2: 'H', body: '<svg></svg>' }],
    })
    const md = buildDocMarkdown(withDiagram)
    expect(md).toContain('Picture')
    expect(md).toMatch(/no text form of it was written.*PDF only/s)
    expect(md).toMatch(/gap in this export rather than a section with nothing in it/)
  })

  it('uses the text form where one is given, and does not warn', () => {
    const md = buildDocMarkdown(spec([finding()], {
      before: [{ name: 'Picture', h2: 'H', body: '<svg></svg>', md: ['| a | b |'] }],
    }))
    expect(md).toContain('| a | b |')
    expect(md).not.toContain('no text form')
  })

  it('states an empty findings list instead of printing nothing', () => {
    const md = buildDocMarkdown(spec([]))
    expect(md).toMatch(/produced no findings/)
    expect(md).toMatch(/not a clean bill of health/)
  })
})

describe('the gate', () => {
  it('scans a diagram’s text form, which the caller could otherwise smuggle past', () => {
    const keys = docMarkdownStrings(spec([finding()], {
      before: [{ name: 'S', h2: 'H', body: '', md: ['a line'] }],
      after: [{ name: 'T', h2: 'H', body: '', md: ['another'] }],
    })).map(([k]) => k)
    // Labelled by which end of the document the sheet sits at, so a refusal
    // points at one sheet rather than at a list somebody has to count through.
    expect(keys).toContain('before[0].md[0]')
    expect(keys).toContain('after[0].md[0]')
  })

  it('refuses a document whose evidence carries an address', () => {
    const r = renderDocMarkdown(
      spec([finding({ files: ['src/fixtures/sam.brown@example.com.ts'] })]),
      { what: 'test report' },
    )
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejections[0]!.detail).toMatch(/test report is assembled from a source tree/)
    expect(r.rejections[0]!.detail).toMatch(/easier format to paste elsewhere/)
  })

  it('refuses an address that only appears inside a diagram', () => {
    const r = renderDocMarkdown(
      spec([finding()], {
        before: [{ name: 'S', h2: 'H', body: '', md: ['| owner | sam.brown@example.com |'] }],
      }),
      { what: 'test report' },
    )
    expect(r.ok).toBe(false)
  })
})

describe('the three diagram reports', () => {
  it('seo: prints the head table as rows a reader can check', () => {
    const r = renderSeoReportMarkdown(analyseSeo(BARE, { publicRoutes: 0 }), META)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.markdown).toContain('| Open Graph tags | none |')
    expect(r.markdown).toContain('| Title | T |')
    expect(r.markdown).toMatch(/Link previews are the half that matters/)
  })

  it('marketplace: orders the table by the loop, not by how bad each row is', () => {
    const r = renderMarketReportMarkdown(
      analyseMarketplace(API, { routes: ['/client/dashboard'] }), META,
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const at = (s: string) => r.markdown.indexOf(`| ${s} |`)
    expect(at('Supply')).toBeGreaterThan(-1)
    expect(at('Supply')).toBeLessThan(at('Demand'))
    expect(at('Demand')).toBeLessThan(at('Matching'))
    expect(at('Matching')).toBeLessThan(at('Transaction'))
    expect(at('Transaction')).toBeLessThan(at('Repeat'))
    expect(r.markdown).toMatch(/no screen reaches it/)
  })

  it('journeys: keeps a hole as a cell reading "nothing", never a blank', () => {
    const r = renderJourneyReportMarkdown(analyseJourneys(API, { roles: ROLES }), META)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const row = r.markdown.split('\n').find((l) => l.startsWith('| client |'))
    expect(row).toBeDefined()
    expect(row).toContain('nothing')
    expect(row).not.toMatch(/\|\s*\|/)
    // Every stage is a column, including the ones nothing serves.
    for (const stage of ['Arrive', 'Sign up', 'Core value', 'Leave']) {
      expect(r.markdown).toContain(stage)
    }
  })

  it('carries every finding the PDF spec carries, for all three', () => {
    const specs = [
      seoDocSpec(analyseSeo(BARE, { publicRoutes: 0 }), META),
      marketDocSpec(analyseMarketplace(API, { routes: [] }), META),
      journeyDocSpec(analyseJourneys(API, { roles: ROLES }), META),
    ]
    for (const s of specs) {
      const md = buildDocMarkdown(s)
      expect(s.findings.length).toBeGreaterThan(0)
      for (const f of s.findings) expect(md).toContain(f.title)
    }
  })
})

describe('the three reports with their own documents', () => {
  const QBASE = [{ path: 'src/a.tsx', text: 'export const x = 1' }]
  const MONEY = [{
    path: 'src/billing.ts',
    text: 'app.post("/subscribe")\nconst PRICE = 4900\n// TODO: demo only, no real charge',
  }]

  it('quality: puts the staleness before the findings, as the PDF does', () => {
    const report = analyseQuality(QBASE)
    const r = renderQualityReportMarkdown(report, QMETA)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.markdown.indexOf('## What this was read from'))
      .toBeLessThan(r.markdown.indexOf('## Findings'))
  })

  it('quality: prints the same cover sentence as the PDF, from one source', () => {
    const report = analyseQuality(QBASE)
    const cover = qualityCover(report, QMETA)
    const r = renderQualityReportMarkdown(report, QMETA)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.markdown).toContain(cover.standfirst)
    expect(buildQualityReportHtml(report, QMETA).html).toContain(cover.h1)
  })

  // Both formats, because two artefacts of one review may not disagree about
  // what it contains. Markdown carried these first; the PDF now prints them.
  it('quality: carries the prompts, and so does the PDF', () => {
    const report = analyseQuality(QBASE)
    const withPrompt = report.findings.find((f) => f.prompt)
    expect(withPrompt).toBeDefined()

    const r = renderQualityReportMarkdown(report, QMETA)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.markdown).toContain(withPrompt!.prompt!)
    expect(buildQualityReportHtml(report, QMETA).html).toContain('Claude Code prompt')
  })

  it('money: states the answer before the inventory, and both formats state the same one', () => {
    const report = analyseMonetization(MONEY, {})
    const meta = { ...META, stale: false }
    const r = renderMoneyReportMarkdown(report, meta)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.markdown.indexOf('## Does money move'))
      .toBeLessThan(r.markdown.indexOf('## Findings'))

    // Whatever the answer is, it is one sentence — on the Markdown cover, as
    // the heading of the section that shows its evidence, and on the PDF cover.
    const answer = moneyCover(report, meta).h1
    expect(answer).toMatch(/\S/)
    expect(r.markdown.split(answer).length - 1).toBe(2)
    expect(buildMoneyReportHtml(report, meta).html).toContain(answer)
  })

  it('money: quotes an unfinished money path as evidence rather than summarising it', () => {
    const r = renderMoneyReportMarkdown(analyseMonetization(MONEY, {}), { ...META, stale: false })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.markdown).toMatch(/marked unfinished/)
    expect(r.markdown).toContain('demo only')
  })

  it('money: every finding reaches the text', () => {
    const report = analyseMonetization(MONEY, {})
    const r = renderMoneyReportMarkdown(report, { ...META, stale: false })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(report.findings.length).toBeGreaterThan(0)
    for (const f of report.findings) expect(r.markdown).toContain(f.title)
  })
})

describe('determinism', () => {
  it('renders identical text for one analysis, across every kind', () => {
    const quality = analyseQuality([{ path: 'src/a.tsx', text: 'export const x = 1' }])
    const money = analyseMonetization([{ path: 'src/b.ts', text: 'app.post("/subscribe")' }], {})

    const runs = [
      () => renderSeoReportMarkdown(analyseSeo(BARE, { publicRoutes: 0 }), META),
      () => renderMarketReportMarkdown(analyseMarketplace(API, { routes: [] }), META),
      () => renderJourneyReportMarkdown(analyseJourneys(API, { roles: ROLES }), META),
      () => renderQualityReportMarkdown(quality, QMETA),
      () => renderMoneyReportMarkdown(money, { ...META, stale: false }),
    ]

    for (const run of runs) {
      const one = run()
      const two = run()
      expect(one.ok).toBe(true)
      if (!one.ok || !two.ok) return
      expect(two.sha256).toBe(one.sha256)
      expect(one.markdown.startsWith('# ')).toBe(true)
      expect(one.markdown.endsWith('\n')).toBe(true)
    }
  })

  it('never leaves a blank run of three lines, which renders as a lost section', () => {
    const md = buildDocMarkdown(spec([finding({ prompt: 'p' })], {
      before: [{ name: 'S', h2: 'H', body: '', md: [] }],
    }))
    expect(md).not.toMatch(/\n{3}/)
  })
})

describe('a finding block on its own', () => {
  it('numbers findings from one, so a reader can refer to "finding 3"', () => {
    expect(findingLines(finding(), 3).join('\n')).toMatch(/^### 3\. /)
  })

  it('escapes nothing it does not have to, so a path stays pasteable', () => {
    const md = findingLines(finding({ files: ['src/a_b-c.ts'] }), 1).join('\n')
    expect(md).toContain('`src/a_b-c.ts`')
  })
})

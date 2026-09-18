// The shared findings document, and the three reports built on it.
//
// The reason this builder exists is that three copies would drift — one would
// start printing severity without confidence, another would lose the absence
// marker — and a reader comparing two reports would be comparing two
// conventions. So the conventions are tested once, here, and each report is
// tested for the things only it can get wrong.

import { describe, it, expect } from 'vitest'
import { buildFindingsDoc, type DocSpec, type DocFinding } from '../findingsDoc.js'
import { renderFindingsPdf, findingsStrings } from '../findingsPdf.js'
import { analyseSeo } from '../../seo/analyse.js'
import { analyseMarketplace } from '../../marketplace/analyse.js'
import { analyseJourneys } from '../../journeys/analyse.js'
import { seoDocSpec } from '../../seo/seoPdf.js'
import { marketDocSpec } from '../../marketplace/marketPdf.js'
import { journeyDocSpec } from '../../journeys/journeyPdf.js'

const META = { root: '/checkout', analysedAt: '2026-09-18T09:00:00.000Z' }

const finding = (over: Partial<DocFinding> = {}): DocFinding => ({
  id: 'f1', title: 'A title', area: 'Area', severity: 'high', confidence: 'verified',
  detail: 'What was found', files: ['src/a.ts'], because: 'Because', next: 'Next',
  ...over,
})

const spec = (findings: DocFinding[]): DocSpec => ({
  kicker: 'Kicker', h1: 'Headline', standfirst: 'Standfirst', period: '/checkout',
  meta: [{ k: 'A', v: '1' }], runHead: 'Run head', handling: 'handling',
  at: META.analysedAt, title: 'Title', tocDeck: 'Deck',
  tocBand: { k: 'K', v: 'V' }, findings,
})

describe('the shared conventions', () => {
  it('prints severity and confidence as two labels', () => {
    const html = buildFindingsDoc(spec([finding()])).html
    expect(html).toContain('>High<')
    expect(html).toContain('>Verified<')
  })

  it('marks a finding that rests on an absence', () => {
    expect(buildFindingsDoc(spec([finding({ isAbsence: true })])).html).toContain('absence')
    expect(buildFindingsDoc(spec([finding({ isAbsence: false })])).html).not.toContain('>absence<')
  })

  // A prompt somebody has to reconstruct is one they will write themselves,
  // differently.
  it('prints a prompt in full rather than summarising it', () => {
    const p = 'Line one\nLine two\nAcceptance: something'
    const html = buildFindingsDoc(spec([finding({ prompt: p })])).html
    expect(html).toContain('Acceptance: something')
    expect(html).toContain('Line two')
  })

  it('shows the extra tag where a report supplies one', () => {
    expect(buildFindingsDoc(spec([finding({ tag: 'link previews' })])).html)
      .toContain('link previews')
  })

  it('numbers the contents and the sheets together', () => {
    const html = buildFindingsDoc({
      ...spec([finding()]),
      before: [{ name: 'First', h2: 'H', body: '<p>b</p>' }],
    }).html
    expect(html).toContain('Contents')
    expect(html).toContain('First')
    // One finding on a sheet is "Finding 1", not the range "1–1".
    expect(html).toMatch(/Finding 1</)
  })

  // Findings are packed to a height budget, so how many share a sheet is not
  // fixed — and a sheet of one must not be labelled as a range.
  it('names a sheet by what is on it', () => {
    const light = (id: string) => finding({ id, title: `T${id}` })
    const html = buildFindingsDoc(spec([light('a'), light('b')])).html
    expect(html).toMatch(/Findings 1–2/)

    const heavy = (id: string) => finding({ id, title: `T${id}`, prompt: 'x'.repeat(1800) })
    const split = buildFindingsDoc(spec([heavy('a'), heavy('b')])).html
    expect(split).toMatch(/Finding 1</)
    expect(split).toMatch(/Finding 2</)
    expect(split).not.toMatch(/Findings 1–2/)
  })
})

describe('what may be printed', () => {
  it('scans every field of every finding, including the prompt and the paths', () => {
    const keys = findingsStrings(spec([finding({ prompt: 'p' })])).map(([k]) => k)
    for (const suffix of ['.title', '.detail', '.because', '.next', '.prompt', '.files[0]']) {
      expect(keys.some((k) => k.endsWith(suffix))).toBe(true)
    }
  })

  it('refuses a document whose evidence carries an address', async () => {
    const r = await renderFindingsPdf(
      spec([finding({ files: ['src/fixtures/sam.brown@example.com.ts'] })]),
      { at: META.analysedAt, title: 'T', subject: 'S', what: 'test report' },
    )
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejections[0]!.detail).toMatch(/test report is assembled from a source tree/)
  })
})

describe('the three reports', () => {
  const BARE = [{ path: 'index.html', text: '<html lang="en"><head><title>T</title></head></html>' }]
  const API = [{
    path: 'api/index.ts',
    text: 'app.get("/client/stylists/available")\napp.post("/invitations/send")\n'
      + "const a = 'client_cancelled'\nconst b = 'COMPLETED'",
  }]
  const ROLES = { '/login': { role: 'unknown' }, '/client/dashboard': { role: 'client' } }

  it('seo: the cover names which half matters when nothing is indexable', () => {
    const s = seoDocSpec(analyseSeo(BARE, { publicRoutes: 0 }), META)
    expect(s.standfirst).toMatch(/Link previews are the half that matters/)
    expect(buildFindingsDoc(s).html).toMatch(/Read from the entry HTML/)
  })

  // The table is what lets a reader check the prose.
  it('seo: prints what it read, row by row', () => {
    const html = buildFindingsDoc(seoDocSpec(analyseSeo(BARE, { publicRoutes: 0 }), META)).html
    expect(html).toContain('Open Graph tags')
    expect(html).toContain('robots.txt')
    expect(html).toMatch(/>T</)
  })

  it('marketplace: draws the loop in order, with a legend naming all three states', () => {
    const html = buildFindingsDoc(
      marketDocSpec(analyseMarketplace(API, { routes: ['/client/dashboard'] }), META),
    ).html
    for (const side of ['Supply', 'Demand', 'Matching', 'Transaction', 'Repeat']) {
      expect(html).toContain(side)
    }
    expect(html).toMatch(/no screen reaches it/)
    expect(html).toMatch(/not in the code/)
  })

  it('marketplace: refuses liquidity on the cover, not in a footnote', () => {
    const s = marketDocSpec(analyseMarketplace(API, { routes: [] }), META)
    expect(s.standfirst).toMatch(/ceiling on liquidity, never a level/)
  })

  it('journeys: draws a chain per role with the holes kept in', () => {
    const html = buildFindingsDoc(
      journeyDocSpec(analyseJourneys(API, { roles: ROLES }), META),
    ).html
    expect(html).toContain('client')
    expect(html).toContain('nothing')
    // Every stage appears, including the ones with no surface.
    for (const stage of ['Arrive', 'Sign up', 'Core value', 'Leave']) {
      expect(html).toContain(stage)
    }
  })

  it('journeys: says a shared gap is still several problems', () => {
    const s = journeyDocSpec(analyseJourneys(API, { roles: ROLES }), META)
    expect(JSON.stringify(s.before)).toMatch(/three conversations with three different people/i)
  })

  it('renders each one to identical bytes across two runs', async () => {
    const specs = [
      seoDocSpec(analyseSeo(BARE, { publicRoutes: 0 }), META),
      marketDocSpec(analyseMarketplace(API, { routes: [] }), META),
      journeyDocSpec(analyseJourneys(API, { roles: ROLES }), META),
    ]
    for (const s of specs) {
      const m = { at: META.analysedAt, title: s.title, subject: 'S', what: s.kicker }
      const one = await renderFindingsPdf(s, m)
      const two = await renderFindingsPdf(s, m)
      expect(one.ok).toBe(true)
      if (!one.ok || !two.ok) return
      expect(one.bytes.subarray(0, 5).toString()).toBe('%PDF-')
      expect(two.sha256).toBe(one.sha256)
    }
  }, 180_000)
})

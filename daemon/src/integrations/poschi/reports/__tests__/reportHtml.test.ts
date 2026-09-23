// The client-facing report: what the page must carry, and what it must not.
//
// The layout is checked here rather than by eye because the failures that
// matter are not visual. A section that silently vanishes when it is empty, an
// unescaped angle bracket that eats the rest of a page, a chart drawn without
// its footnote — each of those renders beautifully and misleads the reader, and
// none of them look wrong in a screenshot.

import { describe, it, expect } from 'vitest'
import { buildReportHtml } from '../reportHtml.js'
import { chartSvg } from '../chartSvg.js'
import { poschiFontFace, POSCHI_GREEN, POSCHI_GREEN_ON_DARK } from '../brand.js'
import { icon } from '../icons.js'

const REPORT = (over: Record<string, unknown> = {}): any => ({
  id: 'poschi_weekly_1', domainScope: 'business:poschi', version: 2,
  title: 'Weekly Intelligence',
  period: { start: '2026-09-07', end: '2026-09-13', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  executiveSummary: 'Activation fell across the two reported cohorts.',
  observations: [{ statement: 'Activation fell', sampleSize: 1432 }],
  recommendations: [{ action: 'Repair availability save', rationale: 'It blocks activation.', priority: 'high' }],
  limitations: ['Cohorts differ'], possibleConfounders: ['Seasonality'],
  affectedGroups: ['Providers registering in the last 30 days'],
  evidenceSummary: ['3 sources'], dataQuality: ['One metric lacks a denominator'],
  criticReview: {
    causalConfidence: 'correlational', framing: 'association',
    recommendation: 'publish_with_caveats', confidence: 0.6, checks: [],
  },
  sourceResourceKeys: ['provider_activation'], state: 'owner_review',
  createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-14T02:00:00.000Z', updatedAt: '2026-09-14T02:00:00.000Z',
  decisions: [], charts: [],
  ...over,
})

const html = (over = {}) => buildReportHtml(REPORT(over)).html

describe('the document carries its whole record', () => {
  // Every named section, present whether or not it has content. A heading that
  // disappears when its section is empty tells the reader nothing was missing.
  it('names every section the contract requires', () => {
    const h = html()
    for (const heading of [
      'Executive summary', 'Claim strength', 'Key observations',
      'Affected aggregate groups', 'Evidence summary', 'Data quality',
      'Flow Critic review', 'Possible confounders', 'Limitations',
      'Recommendations', 'Provenance',
    ]) expect(h, heading).toContain(heading)
  })

  it('states an absence instead of dropping the heading', () => {
    const h = html({ limitations: [], affectedGroups: [], dataQuality: [], criticReview: null })
    expect(h).toContain('No limitations were recorded')
    expect(h).toContain('not yet a finding about anyone')
    expect(h).toContain('not evidence that the data is complete')
    expect(h).toContain('No Critic review is recorded')
  })

  it('says "not stated" for a sample size rather than zero', () => {
    expect(html({ observations: [{ statement: 'x', sampleSize: null }] })).toContain('not stated')
    expect(html()).toContain('1432')
  })

  // The wording that governs how every finding may be read.
  it('labels the claim strength and keeps the causal caveat', () => {
    const h = html()
    expect(h).toContain('Correlational')
    expect(h).toContain('not shown to cause')
    expect(h).toContain('Nobody intervened')
  })

  it('drops the caveat only for a controlled comparison', () => {
    const controlled = html({
      criticReview: { ...REPORT().criticReview, causalConfidence: 'controlled', framing: 'likely_cause' },
    })
    expect(controlled).not.toContain('Nobody intervened')
  })

  // A page separated from the others still has to say what it is.
  it('repeats the handling marking and the version on every sheet', () => {
    const h = html()
    const sheets = h.split('<section class="sheet').length - 1
    const marks = h.split('internal business intelligence').length - 1
    expect(sheets).toBeGreaterThan(2)
    expect(marks).toBeGreaterThanOrEqual(sheets - 1)  // the cover states it in its own block
    expect(h).toContain('poschi_weekly_1')
  })
})

describe('escaping', () => {
  // Every string here came from an LLM or an inbound report. One unescaped
  // bracket would eat the rest of a section and the reader would never know a
  // sentence had gone.
  it('escapes markup in report prose', () => {
    const h = html({ executiveSummary: 'Activation <script>alert(1)</script> fell & rose' })
    expect(h).not.toContain('<script>')
    expect(h).toContain('&lt;script&gt;')
    expect(h).toContain('&amp; rose')
  })

  it('escapes a quote inside an attribute-adjacent string', () => {
    expect(html({ title: 'Weekly "Intelligence"' })).toContain('&quot;Intelligence&quot;')
  })
})

describe('brand', () => {
  // Read from Poschi's own repository, not chosen to look right: index.css
  // sets Inter on body, their wordmark is League Spartan everywhere they draw
  // it, and their components pair #5A6E4A with #8A9E7A on dark.
  it('uses Poschi\'s own typefaces and accents', () => {
    const h = html()
    expect(h).toContain('League Spartan')
    expect(h).toContain('Inter')
    expect(h).toContain(POSCHI_GREEN)
    expect(h).toContain(POSCHI_GREEN_ON_DARK)
  })

  // Nanum Myeongjo was set here as the heading face for months. It is not
  // theirs: it reaches their tree only through loadBrandFonts.ts, the
  // catalogue a *provider* picks their own microsite fonts from. Asserting its
  // absence is what stops a provider's option being read as the brand again.
  it('does not set a face Poschi never chose', () => {
    expect(html()).not.toContain('Nanum')
  })

  // This asserted `border-radius: 0` — POSCHI's square corners — for as long as
  // these documents carried POSCHI's palette. They carry FlowAgent's now, and
  // the corners went with it. The assertion is kept rather than deleted so the
  // radius stays a decision somebody made instead of whatever the last edit
  // left behind.
  it('rounds its surfaces the way Flow Reports does', () => {
    expect(html()).toContain('border-radius: 1mm')
  })

  // The visual signal of who analysed whom went when the palette did, so the
  // masthead is now the only thing carrying it. If this fails, a reader has no
  // way left to tell the subject from the author.
  it('still says in words whose product this is about', () => {
    expect(html()).toMatch(/POSCHI/)
  })

  it('embeds the faces rather than linking them', () => {
    // The renderer has no network. A linked webfont fails silently into the
    // fallback, which is the one defect nobody notices before a client does.
    const face = poschiFontFace()
    expect(face.authentic).toBe(true)
    expect(face.css).toContain('data:font/woff2;base64,')
    expect(html()).not.toContain('https://fonts.googleapis.com')
  })

  it('names both companies and says which one wrote it', () => {
    const h = html()
    expect(h).toContain('POSCHI')
    expect(h).toContain('Prepared by FlowAgent')
  })

  it('shows page boundaries on screen without affecting print', () => {
    const h = html()
    expect(h).toContain('@media screen')
    expect(h).toContain('@media print')
    expect(h).toMatch(/@media screen \{[^}]*background: #E8E9EB/)
  })
})

describe('charts', () => {
  const spec: any = {
    chartId: 'c1', kind: 'grouped_bar', title: 'Provider activation', subtitle: 'Share reaching first booking',
    metric: { metricId: 'provider_activation', title: 'Activation', unit: 'rate', directionality: 'higher_is_better' },
    points: [
      { label: 'Previous 30 days', value: 0.595, n: 1368, numerator: 814, interval: { low: 0.569, high: 0.621 } },
      { label: 'Last 30 days', value: 0.469, n: 1432, numerator: 671, interval: null },
    ],
    connectPoints: false, breakAfterIndex: null, warnings: [{ code: 'different_cohorts' }],
    footnote: 'Observational data; no causal inference.',
    provenance: {},
  }

  // The one chart lie that survives fact-checking: every number correct and the
  // bar lengths telling a different story.
  it('starts every bar at zero', () => {
    const svg = chartSvg(spec)
    const xs = [...svg.matchAll(/<rect x="([\d.]+)"/g)].map((m) => Number(m[1]))
    expect(new Set(xs).size).toBe(1)
  })

  it('never draws a bar past the axis', () => {
    const svg = chartSvg({ ...spec, points: [{ label: 'a', value: 1, n: 10, numerator: 10, interval: null }] })
    expect(svg).toContain('100.0%')
  })

  it('carries the footnote under the chart, always', () => {
    expect(chartSvg(spec)).toContain('Observational data; no causal inference.')
  })

  it('shows the warning in words', () => {
    expect(chartSvg(spec)).toContain('Different cohorts')
  })

  // An absent interval is not a precise one.
  it('draws an interval only where one exists', () => {
    const svg = chartSvg(spec)
    // One point has an interval, the other does not: two whisker end-caps, not four.
    expect((svg.match(/stroke-opacity="\.55"/g) ?? []).length).toBe(3)
  })

  it('says so rather than drawing an empty frame when there are no points', () => {
    const svg = chartSvg({ ...spec, points: [] })
    expect(svg).toContain('would suggest a measurement of zero')
    expect(svg).not.toContain('<rect')
  })
})

describe('icons', () => {
  it('uses the product\'s own Lucide glyphs', () => {
    expect(icon('triangleAlert')).toContain('m21.73 18-8-14a2 2 0 0 0-3.48 0')
  })

  // Reinforcement only. This is the artefact most likely to be photocopied.
  it('never appears without the word it illustrates', () => {
    const h = html()
    expect(h).toContain('HIGH')
    expect(h).toMatch(/<svg[^>]*>[\s\S]*?<\/svg>\s*HIGH/)
  })
})

// ── The usability sections ───────────────────────────────────────────────────
//
// These were ingested, validated, scanned for personal fields and then read by
// nothing, so a report about a product answered neither of the two questions
// its owner asks. What matters in the drawing is the same thing that matters in
// the data: an unmeasured step must not look like an empty one.

const USABILITY = (over: Record<string, unknown> = {}) => ({
  metricId: 'booking_funnel', title: 'Booking funnel',
  steps: [
    { id: 'a', name: 'Viewed', reached: 1000, instrumented: true, event: 'viewed', note: '',
      shareOfEntry: 1, dropFromPrevious: null, afterBlind: false },
    { id: 'b', name: 'Photo entered', reached: null, instrumented: false, event: null, note: '',
      shareOfEntry: null, dropFromPrevious: null, afterBlind: false },
    { id: 'c', name: 'Booked', reached: 400, instrumented: true, event: 'booked', note: '',
      shareOfEntry: 0.4, dropFromPrevious: null, afterBlind: true },
  ],
  reading: {
    drops: [], largestDrop: null,
    blindSegments: [{ afterId: 'a', afterName: 'Viewed', stageIds: ['b'], stageNames: ['Photo entered'],
      beforeId: 'c', beforeName: 'Booked' }],
    instrumentedCount: 2, stageCount: 3, hasBlindSpot: true,
  },
  surfaces: [
    { path: '/book/:id', name: 'Booking page', visits: 1000, exits: 300, exitRate: 0.3,
      stalls: null, stallRate: null, medianDwellMs: 5000, clickThroughRate: 0.4, note: '' },
    { path: '/book/:id/pay', name: 'Payment', visits: 400, exits: null, exitRate: null,
      stalls: null, stallRate: null, medianDwellMs: null, clickThroughRate: null, note: '' },
  ],
  stallDefinition: null, hasBlindSpot: true,
  ...over,
})

describe('the funnel says what it cannot see', () => {
  it('draws an uninstrumented step as unmeasured rather than as zero', () => {
    const h = html({ usability: [USABILITY()] })
    expect(h).toContain('not tracked — this step sends back no data')
    // The hatch, not a bar. A bar of any length is a count, and there is none.
    expect(h).toContain('fill="url(#unmeasured)"')
  })

  it('refuses a drop across a blind step, in words', () => {
    const h = html({ usability: [USABILITY()] })
    expect(h).toContain('drop-off cannot be measured across an untracked step')
    expect(h).toContain('No two steps in a row both send back data')
  })

  it('caps what the largest measured drop may be read as', () => {
    const h = html({ usability: [USABILITY()] })
    expect(h).toContain('among the steps being watched')
  })

  it('tells the reader to instrument before acting', () => {
    expect(html({ usability: [USABILITY()] }))
      .toContain('Add tracking to the untracked steps before acting on any of these numbers')
  })
})

describe('the surfaces section', () => {
  it('leaves a missing rate as missing', () => {
    const h = html({ usability: [USABILITY()] })
    expect(h).toContain('exit rate not tracked on this screen')
    expect(h).toContain('main-action rate not tracked on this screen')
  })

  it('withholds stalls when nobody said what a stall is', () => {
    const h = html({ usability: [USABILITY()] })
    expect(h).toContain('Nobody said how long someone has to sit on a screen')
  })

  it('names the threshold when there is one', () => {
    const h = html({ usability: [USABILITY({ stallDefinition: 'over 90 seconds without acting' })] })
    expect(h).toContain('A visit counts as &quot;stalled&quot; when it is over 90 seconds without acting.')
  })
})

describe('the document can be navigated', () => {
  // "I don't see the recommendations" in a twenty-page document is a
  // navigation failure before it is anything else.
  it('carries a contents page naming every section', () => {
    const h = html()
    expect(h).toContain('Contents')
    expect(h).toContain('What is in this report.')
    for (const name of ['Executive readout', 'Business recommendations', 'What to consider next'])
      expect(h, name).toContain(`class="toc-name">${name}`)
  })

  it('calls the recommendations what they are', () => {
    expect(html()).toContain('BUSINESS RECOMMENDATIONS'.toLowerCase().replace(/^./, 'B'))
    expect(html()).toContain('Business recommendations')
  })
})

describe('nothing is silently dropped', () => {
  // It used to be `recommendations.slice(0, 4)`, which threw the rest away
  // without a word — the same failure as a sheet with `overflow: hidden`.
  it('prints every recommendation, however many there are', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({
      action: `Recommendation number ${i}`, rationale: 'x', priority: 'medium', requiresApproval: true,
    }))
    const h = html({ recommendations: many })
    for (const r of many) expect(h, r.action).toContain(r.action)
    expect(h).toContain('Business recommendations (continued)')
  })

  it('says how many there are rather than leaving it to be counted', () => {
    expect(html({ recommendations: [{ action: 'a' }, { action: 'b' }] }))
      .toContain('2 recommendations')
  })
})

describe('a pair of figures is labelled with what it is', () => {
  const chart = (design: string) => ({
    chartId: 'chart_booking_funnel', kind: 'grouped_bar', title: 'Booking',
    subtitle: '', points: [
      { label: 'Mobile web', value: 0.127, n: 100, numerator: 13, interval: null },
      { label: 'Desktop web', value: 0.183, n: 100, numerator: 18, interval: null },
    ],
    metric: { metricId: 'booking_funnel', title: 'Booking', unit: 'rate',
      directionality: 'higher_is_better', comparisonDesign: design },
    connectPoints: false, breakAfterIndex: null, warnings: [], footnote: 'f', provenance: {},
  })
  const withChart = (design: string) => html({
    charts: [chart(design)],
    decisions: [{ metric: 'booking_funnel', headline: 'Held at 15.1%.', explanations: [],
      bestDiagnostic: null, actionsByBranch: [], causalUpgrade: null, leverGapNote: null,
      measurementGaps: [] }],
  })

  // The defect this replaced: two segments drawn as "before" and "now", under a
  // headline saying the metric was flat.
  it('refuses to call two segments a change over time', () => {
    const h = withChart('different_segments')
    expect(h).toContain('two different groups, not a change over time')
    expect(h).toContain('Mobile web')
    expect(h).not.toContain('than before')
  })

  it('calls a movement a movement when the design supports one', () => {
    expect(withChart('same_population_over_time')).toContain('than before')
  })
})

// Nothing on a sheet may be hidden by the sheet.
//
// ── Why this is measured rather than reviewed ────────────────────────────────
//
// Two different ways of losing content have already shipped from this file. A
// sheet with `overflow: hidden` silently threw away whatever ran past 210mm; a
// sheet with `min-height` kept the content but printed as two pages, and the
// second page carried none of the handling markings that sit in the footer.
// Both looked completely correct in a screenshot of page one.
//
// The third way is the one this file catches: the band and the footer are
// pinned to the foot of the sheet, so a body that grows tall enough simply
// runs underneath them. The text is in the DOM, it is in the PDF, and it is
// unreadable — a reader sees a sentence stop mid-clause with a green box on
// top of it.
//
// None of the three is visible to a test that reads the HTML string, which is
// why this one opens a browser and measures.

import { describe, it, expect, afterAll } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { buildReportHtml } from '../reportHtml.js'
import { repaginate } from '../htmlPdf.js'
import { REPORT_WITH_EVERYTHING } from './fixtures.js'

let browser: Browser | null = null
const open = async () => (browser ??= await chromium.launch())
afterAll(async () => { await browser?.close() })

interface SheetFit {
  index: number
  name: string
  /** How far the tallest piece of content runs past the band or the footer. */
  hiddenBy: number
  /** How far the whole sheet runs past one printed page. */
  pageOverflow: number
  culprit: string
}

async function measure(html: string): Promise<SheetFit[]> {
  const page = await (await open()).newPage({ viewport: { width: 1200, height: 900 } })
  try {
    await page.setContent(html, { waitUntil: 'load' })
    await page.emulateMedia({ media: 'print' })
    // The document that gets PRINTED, not the one the builder emitted. The fit
    // happens in `repaginate` — sheets flow, charts tighten, and what still
    // cannot fit is scaled — so measuring the raw HTML tests an artefact
    // nobody ever sees. Skipping this step is why a fixture that overflows by
    // 64px passed every assertion in this file.
    await repaginate(page)
    return await page.evaluate(() => {
      const PAGE_H = 210 * (96 / 25.4)
      return [...document.querySelectorAll<HTMLElement>('.sheet')].map((s, index) => {
        const name = (s.querySelector('.sec')?.textContent ?? 'cover').trim().slice(0, 48)
        const pinned = ['.band', '.foot']
          .map((sel) => s.querySelector(sel)?.getBoundingClientRect().top)
          .filter((v): v is number => typeof v === 'number')
        const ceiling = pinned.length ? Math.min(...pinned) : Infinity
        let hiddenBy = 0
        let culprit = ''
        s.querySelectorAll<HTMLElement>('h2, p, li, .blk, .chart, .rows, .record, svg, .rec-item')
          .forEach((el) => {
            if (el.closest('.band') || el.closest('.foot')) return
            const r = el.getBoundingClientRect()
            if (r.height === 0) return
            const over = r.bottom - ceiling
            if (over > hiddenBy) { hiddenBy = over; culprit = (el.textContent ?? '').trim().slice(0, 70) }
          })
        return {
          index, name, culprit,
          hiddenBy: Math.round(hiddenBy),
          pageOverflow: Math.round(s.getBoundingClientRect().height - PAGE_H),
        }
      })
    })
  } finally {
    await page.close().catch(() => {})
  }
}

describe('every sheet shows everything on it', () => {
  it('hides nothing under the band or the footer', async () => {
    const sheets = await measure(buildReportHtml(REPORT_WITH_EVERYTHING()).html)
    expect(sheets.length).toBeGreaterThan(5)
    const hidden = sheets.filter((s) => s.hiddenBy > 1)
    expect(hidden, JSON.stringify(hidden, null, 1)).toEqual([])
  }, 120_000)

  // The other half of the same property. A sheet is one printed page, and the
  // classification, the report id and the version live in its footer — so a
  // sheet that spills onto a second page produces a page that says nothing
  // about what it is or how it may be handled.
  it('keeps every sheet inside one printed page', async () => {
    const sheets = await measure(buildReportHtml(REPORT_WITH_EVERYTHING()).html)
    const tall = sheets.filter((s) => s.pageOverflow > 2)
    expect(tall, JSON.stringify(tall, null, 1)).toEqual([])
  }, 120_000)

  // A funnel with more steps than the page has room for must tighten its rows
  // rather than grow, for the same reason.
  it('fits a funnel however many steps it has', async () => {
    const many = REPORT_WITH_EVERYTHING()
    const u = many.usability![0]!
    u.steps = Array.from({ length: 12 }, (_, i) => ({
      id: `s${i}`, name: `Step number ${i}`, reached: 1000 - i * 60, instrumented: true,
      event: `e${i}`, note: '', shareOfEntry: (1000 - i * 60) / 1000,
      dropFromPrevious: i === 0 ? null : { lost: 60, rate: 0.06 }, afterBlind: false,
    }))
    u.reading = { ...u.reading, instrumentedCount: 12, stageCount: 12 }
    const hidden = (await measure(buildReportHtml(many).html)).filter((s) => s.hiddenBy > 1)
    expect(hidden, JSON.stringify(hidden, null, 1)).toEqual([])
  }, 120_000)

  it('fits a surface list however many screens it has', async () => {
    const many = REPORT_WITH_EVERYTHING()
    many.usability![0]!.surfaces = Array.from({ length: 10 }, (_, i) => ({
      path: `/screen/${i}/:id`, name: `Screen number ${i}`, visits: 5000 - i * 100,
      exits: 900 - i * 20, exitRate: 0.18, stalls: null, stallRate: null,
      medianDwellMs: 30_000, clickThroughRate: 0.3, note: '',
    }))
    const hidden = (await measure(buildReportHtml(many).html)).filter((s) => s.hiddenBy > 1)
    expect(hidden, JSON.stringify(hidden, null, 1)).toEqual([])
  }, 120_000)
})

// ── The case the sample fixture was too small to expose ──────────────────────
//
// Everything above passed against a report with two metrics and one funnel.
// The first real one — five metrics, four funnels, eleven recommendations —
// had nineteen of its fifty sheets running past the band pinned to their foot,
// with the tail of each sitting underneath it: in the file, invisible on the
// page. A fixture that cannot overflow cannot test the thing that stops
// overflow.
describe('a dense report still fits', () => {
  const dense = () => {
    const r = REPORT_WITH_EVERYTHING()
    r.decisions = Array.from({ length: 5 }, (_, i) => ({
      ...r.decisions[0],
      metric: `metric_number_${i}`,
      headline: `Metric number ${i} moved this period, and here is a headline long enough to wrap.`,
      explanations: Array.from({ length: 6 }, (_, j) => ({
        kind: 'mechanism', liveness: 'live', isDefault: false,
        reason: `Explanation ${j} for metric ${i}, written at the length these actually arrive at when `
          + 'the decision engine has a business context file to draw levers from.',
      })),
      measurementGaps: Array.from({ length: 5 }, (_, j) =>
        `Gap ${j}: a step in this flow sends back no data, so anyone who gives up there is counted `
        + 'against the last step that does report, which makes that step look better than it is.'),
    }))
    r.recommendations = Array.from({ length: 11 }, (_, i) => ({
      action: `Recommendation number ${i}, phrased the way the decision engine phrases them`,
      rationale: 'A rationale long enough to wrap onto a second line in the column it lands in.',
      priority: i % 2 ? 'high' : 'medium', requiresApproval: true, owner: 'Product / Engineering',
      metric: `metric_number_${i % 5}`,
    }))
    r.charts = Array.from({ length: 5 }, (_, i) => ({
      ...r.charts[0],
      chartId: `chart_metric_number_${i}`,
      metric: { ...r.charts[0].metric, metricId: `metric_number_${i}`, title: `Metric number ${i}`,
        comparisonDesign: 'same_population_over_time' },
      points: Array.from({ length: 9 }, (_, j) => ({
        label: `A category label number ${j}`, value: 0.5 - j * 0.04, n: 1000 - j * 50,
        numerator: 400, interval: null,
      })),
    }))
    return r
  }

  it('hides nothing, however much the report carries', async () => {
    const sheets = await measure(buildReportHtml(dense()).html)
    expect(sheets.length).toBeGreaterThan(10)
    const hidden = sheets.filter((s) => s.hiddenBy > 1)
    expect(hidden, JSON.stringify(hidden, null, 1)).toEqual([])
  }, 180_000)

  it('keeps a dense report to one printed page per sheet', async () => {
    const sheets = await measure(buildReportHtml(dense()).html)
    const tall = sheets.filter((s) => s.pageOverflow > 2)
    expect(tall, JSON.stringify(tall, null, 1)).toEqual([])
  }, 180_000)
})

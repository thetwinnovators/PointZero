// Nothing on a POSCHI sheet may be hidden by the sheet.
//
// ── Why these documents needed their own file ────────────────────────────────
//
// `layout.test.ts` measures the weekly intelligence report and nothing else, so
// the six source-derived documents have never been measured at all. Three of
// them print a Claude Code prompt inside every finding, and a prompt is the
// tallest thing any of these pages carries — several hundred characters of
// preformatted text that cannot wrap its way smaller.
//
// The failure that matters is specific: a sheet carries the handling line and
// the page number in a footer pinned to its foot. A sheet that grows past one
// printed page produces a second page with no footer, and a page separated from
// its document then says nothing about what it is or how it may be handled. The
// other half of the same failure is quieter — the body runs UNDER the pinned
// footer, so the text is in the file and invisible on the page.
//
// Neither is visible to a test that reads the HTML string, so this one opens a
// browser and measures what `repaginate` leaves behind.

import { describe, it, expect, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Browser } from 'playwright'
import { repaginate } from '../htmlPdf.js'
import { buildFindingsDoc } from '../findingsDoc.js'

import { analyseLocal } from '../../product/fromLocal.js'
import { opportunitiesFrom, sortOpportunities } from '../../product/opportunities.js'
import { structuralOpportunities } from '../../product/structural.js'
import { buildRoadmap } from '../../product/roadmap.js'
import { buildProductReportHtml } from '../../product/productReportHtml.js'

import { analyseQuality, type SourceFile } from '../../quality/analyse.js'
import { buildQualityReportHtml } from '../../quality/qualityReportHtml.js'
import { analyseMonetization } from '../../monetization/analyse.js'
import { buildMoneyReportHtml } from '../../monetization/moneyReportHtml.js'
import { analyseSeo } from '../../seo/analyse.js'
import { seoDocSpec } from '../../seo/seoPdf.js'
import { analyseMarketplace } from '../../marketplace/analyse.js'
import { marketDocSpec } from '../../marketplace/marketPdf.js'
import { analyseJourneys } from '../../journeys/analyse.js'
import { journeyDocSpec } from '../../journeys/journeyPdf.js'

let browser: Browser | null = null
const open = async () => (browser ??= await chromium.launch())
afterAll(async () => { await browser?.close() })

interface SheetFit {
  index: number
  name: string
  hiddenBy: number
  pageOverflow: number
  culprit: string
}

async function measure(html: string): Promise<SheetFit[]> {
  const page = await (await open()).newPage({
    // The size it prints at. Measuring at a browser default and printing at
    // 297mm wraps text onto different lines in the two, so a sheet measured as
    // fitting can still print as two pages.
    viewport: { width: Math.round(297 * (96 / 25.4)), height: Math.round(210 * (96 / 25.4)) },
  })
  try {
    await page.setContent(html, { waitUntil: 'load' })
    await page.emulateMedia({ media: 'print' })
    // The document that gets PRINTED. The fit happens here — sheets that cannot
    // flow are scaled — so measuring the builder's output tests an artefact
    // nobody ever sees.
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
        // The same list `repaginate` fits against, plus `.brief` — a whole
        // finding sliding under the footer is the shape of this failure, and
        // `pre` is on it because a prompt is a `pre`.
        s.querySelectorAll<HTMLElement>(
          'h2, p, li, pre, .blk, .chart, .rows, .record, .brief, svg, table, .rec-item',
        ).forEach((el) => {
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

/** Both halves of the property, reported together so a failure names the sheet. */
async function expectFits(html: string, atLeast = 3) {
  const sheets = await measure(html)
  expect(sheets.length).toBeGreaterThanOrEqual(atLeast)
  const hidden = sheets.filter((s) => s.hiddenBy > 1)
  expect(hidden, `hidden under the band or footer:\n${JSON.stringify(hidden, null, 1)}`).toEqual([])
  const tall = sheets.filter((s) => s.pageOverflow > 2)
  expect(tall, `spilling onto a second page:\n${JSON.stringify(tall, null, 1)}`).toEqual([])
  return sheets
}

const META = { root: '/checkout', analysedAt: '2026-09-18T09:00:00.000Z' }
const QMETA = { ...META, newest: '2026-09-15T00:00:00.000Z' }

const f = (path: string, text = 'export const x = 1'): SourceFile => ({ path, text })

// Long enough to be the tallest thing on a sheet, which is what the real ones
// are. A fixture whose prompts fit cannot test the case that put them here.
const LONG_PROMPT = [
  'Add an error boundary to this application.',
  '',
  'Nothing in this checkout catches a render error, so one throwing component takes the whole',
  'screen to blank. Confirm that is still true of the deployed code before changing anything.',
  '',
  '1. Add a boundary at the router root, and one per routed area so a failure in one area does',
  '   not take the navigation with it.',
  '2. Render something a person can act on: what broke, and a way back to the last working',
  '   screen. Not a stack trace.',
  '3. Report the error to whatever the product already uses. If nothing exists, say so in your',
  '   summary rather than adding a new dependency.',
  '',
  'Acceptance: a component that throws shows the fallback rather than a blank page; the rest of',
  'the interface still works; the error reaches the console with its component stack.',
].join('\n')

describe('the engineering review, now that it prints prompts', () => {
  const REPORT = () => {
    const r = analyseQuality([f('src/a.tsx'), f('src/b.ts'), f('src/c.tsx')])
    // Every finding carries the tallest prompt the real ones reach, which is
    // the worst case two-to-a-sheet has to survive.
    for (const finding of r.findings) finding.prompt = LONG_PROMPT
    return r
  }

  it('prints the prompt inside the finding', () => {
    const html = buildQualityReportHtml(REPORT(), QMETA).html
    expect(html).toContain('Claude Code prompt')
    expect(html).toContain('Acceptance: a component that throws shows the fallback')
  })

  it('keeps every sheet on one page, with the footer still on it', async () => {
    await expectFits(buildQualityReportHtml(REPORT(), QMETA).html)
  }, 180_000)

  it('still fits when a finding has no prompt, and prints no empty block', () => {
    const r = REPORT()
    for (const finding of r.findings) finding.prompt = null
    expect(buildQualityReportHtml(r, QMETA).html).not.toContain('Claude Code prompt')
  })
})

// These three have printed prompts since they were written and had never been
// measured. Including them here is the point of having the file.
describe('the three documents built on the shared spec', () => {
  const BARE = [{ path: 'index.html', text: '<html lang="en"><head><title>T</title></head></html>' }]
  const API = [{
    path: 'api/index.ts',
    text: 'app.get("/client/stylists/available")\napp.post("/invitations/send")\n'
      + "const a = 'client_cancelled'\nconst b = 'COMPLETED'",
  }]
  const ROLES = {
    '/login': { role: 'unknown' },
    '/client/dashboard': { role: 'client' },
    '/stylist/calendar': { role: 'stylist' },
    '/admin/users': { role: 'admin' },
  }

  it('seo fits', async () => {
    await expectFits(buildFindingsDoc(seoDocSpec(analyseSeo(BARE, { publicRoutes: 0 }), META)).html)
  }, 180_000)

  it('marketplace fits', async () => {
    await expectFits(
      buildFindingsDoc(marketDocSpec(analyseMarketplace(API, { routes: [] }), META)).html,
    )
  }, 180_000)

  it('journeys fits, with a chain drawn per role', async () => {
    await expectFits(
      buildFindingsDoc(journeyDocSpec(analyseJourneys(API, { roles: ROLES }), META)).html,
    )
  }, 180_000)
})

describe('the monetization inventory', () => {
  it('fits, including the snippets it quotes', async () => {
    const text = [
      'export async function createSubscription() {',
      '  const amount = 4900',
      '  // TODO: demo payment only, no real charge is made here',
      '}',
    ].join('\n')
    await expectFits(
      buildMoneyReportHtml(analyseMonetization([{ path: 'src/billing.ts', text }], {}),
        { ...META, stale: true }).html,
    )
  }, 180_000)
})

// ── The product report, including the sitemap ────────────────────────────────
//
// The map used to be the one sheet that could not fit: at 34 screens it ran
// 166px past its page and 92px under its own footer, at the smallest size the
// fitter will scale to, so the report printed 23 pages for 22 sheets and the
// extra one carried no header and no handling footer. `siteMapSvg` now picks
// the roomiest of several layouts that fits a measured height budget, so the
// fixture below is deliberately at that scale.
describe('the product report', () => {
  const ROUTER = `export const router = createBrowserRouter([
    { element: <Root />, children: [
      ${Array.from({ length: 34 }, (_, i) => {
    const area = ['client', 'stylist', 'admin', ''][i % 4]!
    const p = area ? `/${area}/screen-${i}` : `/screen-${i}`
    return `{ path: "${p}", Component: Screen${i} },`
  }).join('\n      ')}
    ]},
  ])`

  const ANALYSIS = () => {
    const root = mkdtempSync(join(tmpdir(), 'poschi-layout-'))
    mkdirSync(join(root, 'src', 'app'), { recursive: true })
    writeFileSync(join(root, 'src', 'app', 'routes.tsx'), ROUTER, 'utf8')
    return analyseLocal(root, { now: new Date(META.analysedAt) })
  }

  const full = () => {
    const a = ANALYSIS()
    const routes = a.map.sitemap.map((s) => ({ route: s.route, element: s.name }))
    const opps = sortOpportunities([
      ...opportunitiesFrom(a.audit, null),
      ...structuralOpportunities(routes, a.map.roles, a.map.guardsFound, 'src/app/routes.tsx'),
    ])
    return buildProductReportHtml(a, opps, buildRoadmap(opps)).html
  }

  it('hides nothing, sitemap included', async () => {
    const sheets = await measure(full())
    expect(sheets.length).toBeGreaterThan(8)
    await expectFits(full(), 8)
  }, 240_000)

  // The map must still carry every screen. A diagram that fits by drawing fewer
  // of them is the one outcome worse than a diagram that does not fit.
  it('draws every screen the router declared', async () => {
    const a = ANALYSIS()
    const html = full()
    const boxes = (html.match(/<rect /g) ?? []).length
    expect(a.map.sitemap.length).toBe(34)
    expect(boxes).toBeGreaterThanOrEqual(34)
  }, 120_000)

  it('fits every opportunity sheet, which is what packing them decides', async () => {
    const sheets = await measure(full())
    const opportunitySheets = sheets.filter((s) => /Opportunit/.test(s.name))
    expect(opportunitySheets.length).toBeGreaterThan(1)
    const bad = opportunitySheets.filter((s) => s.hiddenBy > 1 || s.pageOverflow > 2)
    expect(bad, JSON.stringify(bad, null, 1)).toEqual([])
  }, 240_000)
})

// src/data-flow/__tests__/share.test.ts
//
// What leaves the application. The rules: a copied chart stands on its own with
// no CSS from here, it carries the same context the panel showed, and every
// piece of text that came from somebody's file is escaped on the way into HTML.

import { describe, it, expect } from 'vitest'
import { parseDelimited } from '../data/parseDelimited.js'
import { inferFields } from '../data/inferFieldTypes.js'
import { normalizeDataset } from '../data/normalizeDataset.js'
import { recommendCharts, bestChart, unavailableCharts } from '../charts/recommend.js'
import { buildSpec } from '../charts/buildSpec.js'
import { prepareData } from '../charts/prepareData.js'
import { chartAsHtml, chartAsHtmlDocument, chartAsText, chartSvg } from '../export/shareChart.js'
import { csvCell, exportDatasetCsv } from '../export/exportChart.js'
import { CHART_TYPES } from '../schemas/chartSpec.js'
import type { ECharts } from 'echarts'
import type { Dataset } from '../types/dataset.js'

const build = (csv: string, name = 'test'): Dataset => {
  const t = parseDelimited(csv)
  const fields = inferFields(t.headers, t.rows)
  return normalizeDataset({ name, sourceType: 'paste', headers: t.headers, rows: t.rows, fields })
}

const DS = build('Region,Revenue\nNorth,100\nSouth,200\nEast,300')
const SPEC = (() => {
  const r = buildSpec(bestChart(DS)!, DS)
  if (!r.ok) throw new Error('could not build')
  return r.spec
})()
const DATA = prepareData(SPEC, DS)

/** Stands in for a rendered chart. The real one is an ECharts instance; all
 *  this module asks of it is `renderToSVGString`. */
const fakeChart = (svg: string): ECharts =>
  ({ renderToSVGString: () => svg } as unknown as ECharts)

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="320">'
  + '<rect width="10" height="10"/></svg>'

describe('the SVG a chart hands over', () => {
  it('is returned when the renderer can produce one', () => {
    expect(chartSvg(fakeChart(SVG))).toBe(SVG)
  })

  // A canvas-rendered instance has no such method, and a caller that gets null
  // says so rather than copying an empty figure.
  it('is null when it cannot', () => {
    expect(chartSvg({} as ECharts)).toBeNull()
    expect(chartSvg(fakeChart('not svg at all'))).toBeNull()
  })
})

describe('copying a chart as HTML', () => {
  const html = chartAsHtml(fakeChart(SVG), SPEC, DATA)!

  it('produces something', () => {
    expect(html).toBeTruthy()
  })

  // It lands somewhere with none of this application's CSS and no idea what
  // --color-accent is.
  it('depends on nothing from this application', () => {
    expect(html).not.toMatch(/var\(--/)
    expect(html).not.toMatch(/class="/)
    expect(html).not.toMatch(/localhost/)
  })

  it('embeds the picture rather than linking to it', () => {
    expect(html).toContain('<svg')
    expect(html).not.toMatch(/<img\b/)
  })

  it('carries the title, the summary and the notes', () => {
    expect(html).toContain(SPEC.title)
    expect(html).toContain('Bar chart')
    for (const note of DATA.notes) expect(html).toContain(note)
  })

  it('keeps the accessible label on the figure', () => {
    expect(html).toContain(`aria-label="${SPEC.accessibility.ariaLabel}"`)
  })

  it('sizes the chart to whatever it is pasted into', () => {
    expect(html).toMatch(/<svg style="width:100%/)
    expect(html).toMatch(/viewBox="0 0 600 320"/)
  })

  // Column names reach the title and the notes, and they come out of somebody's
  // file. An ampersand is the case that actually gets this far: it is not markup,
  // so the spec validator passes it, and unescaped it would corrupt the HTML.
  it('escapes text that came from the data', () => {
    const named = build('Region,Revenue & Costs\nNorth,100\nSouth,200')
    const spec = buildSpec(bestChart(named)!, named)
    expect(spec.ok).toBe(true)
    if (!spec.ok) return
    const out = chartAsHtml(fakeChart(SVG), spec.spec, prepareData(spec.spec, named))!
    expect(out).toContain('Revenue &amp; Costs')
    expect(out).not.toMatch(/Revenue & Costs/)
  })

  // The markup case never gets this far, because the spec validator refuses a
  // title carrying it. This asserts that barrier holds, so the escaping above
  // stays the second of two rather than the only one.
  it('never gets a spec whose title carries markup in the first place', () => {
    const nasty = build('<script>alert(1)</script>,Revenue\nNorth,100\nSouth,200')
    const rec = bestChart(nasty)
    if (!rec) return
    const spec = buildSpec(rec, nasty)
    expect(spec.ok).toBe(false)
  })

  it('returns null rather than an empty figure when there is no picture', () => {
    expect(chartAsHtml({} as ECharts, SPEC, DATA)).toBeNull()
  })

  it('can be asked for a light background without changing the chart', () => {
    const light = chartAsHtml(fakeChart(SVG), SPEC, DATA, { forLightBackground: true })!
    expect(light).toContain('#ffffff')
    expect(light).toContain('<svg')
  })

  // Dropping them is a choice somebody makes, not a default.
  it('includes the notes unless asked not to', () => {
    const without = chartAsHtml(fakeChart(SVG), SPEC, DATA, { omitNotes: true })!
    for (const note of DATA.notes) expect(without).not.toContain(note)
  })
})

describe('the downloadable page', () => {
  const doc = chartAsHtmlDocument(fakeChart(SVG), SPEC, DATA)!

  it('is a whole document', () => {
    expect(doc.startsWith('<!doctype html>')).toBe(true)
    expect(doc).toContain('<meta charset="utf-8">')
    expect(doc).toContain('</html>')
  })

  it('titles the page after the chart', () => {
    expect(doc).toContain(`<title>${SPEC.title}</title>`)
  })
})

describe('copying as text', () => {
  const text = chartAsText(SPEC, DATA)

  it('leads with the title and the summary', () => {
    expect(text.startsWith(SPEC.title)).toBe(true)
    expect(text).toContain('Bar chart')
  })

  it('includes the numbers, so it is not just a description', () => {
    expect(text).toContain('East 300')
    expect(text).toContain('North 100')
  })

  it('shows a gap as a dash rather than as nothing', () => {
    const split = build('Month,Channel,Revenue\n2026-01-15,Web,100\n2026-02-15,Shop,80')
    const rec = recommendCharts(split).find((r) => r.chartType === 'multiLine')!
    const s = buildSpec(rec, split)
    if (!s.ok) throw new Error('build failed')
    expect(chartAsText(s.spec, prepareData(s.spec, split))).toContain('—')
  })
})

describe('the CSV that goes with it', () => {
  it('exports what arrived, not what was derived from it', () => {
    const money = build('Region,Revenue\nNorth,"$12,400"\nSouth,$980')
    expect(exportDatasetCsv(money)).toContain('"$12,400"')
  })

  it('can be asked for the normalized copy instead', () => {
    const money = build('Region,Revenue\nNorth,"$12,400"\nSouth,$980')
    expect(exportDatasetCsv(money, { normalized: true })).toContain('"12400"')
  })

  // The case the whole safeCell rule exists for: harmless here, dangerous in
  // the spreadsheet somebody opens the export in.
  it('defuses a formula so the export cannot run one', () => {
    expect(csvCell('=cmd|\'/c calc\'!A1')).toBe(`"'=cmd|'/c calc'!A1"`)
    expect(csvCell('+1')).toBe(`"'+1"`)
  })

  it('doubles a quote rather than ending the field early', () => {
    expect(csvCell('She said "hi"')).toBe('"She said ""hi"""')
  })

  it('writes an empty cell as empty, not as the word null', () => {
    expect(csvCell(null)).toBe('""')
  })
})

describe('the chart types this data cannot support', () => {
  // A chart type simply missing from the picker looks like an application that
  // does not have it. Present with a reason is something somebody can act on.
  it('accounts for every chart type, either offered or explained', () => {
    const offered = new Set(recommendCharts(DS).map((r) => r.chartType))
    const explained = new Set(unavailableCharts(DS).map((u) => u.chartType))
    for (const t of CHART_TYPES) {
      expect(offered.has(t) || explained.has(t), `${t} is neither offered nor explained`).toBe(true)
    }
  })

  it('never both offers and blocks the same type', () => {
    const offered = new Set(recommendCharts(DS).map((r) => r.chartType))
    for (const u of unavailableCharts(DS)) expect(offered.has(u.chartType)).toBe(false)
  })

  it('names what is missing rather than saying it is unavailable', () => {
    const bubble = unavailableCharts(DS).find((u) => u.chartType === 'bubble')!
    expect(bubble.reason).toMatch(/three numeric columns/)
    const line = unavailableCharts(DS).find((u) => u.chartType === 'line')!
    expect(line.reason).toMatch(/date column/)
  })

  it('blocks nothing that the data does support', () => {
    const rich = build([
      'Month,Region,Revenue,Spend,Reach',
      '2026-01-15,North,100,50,10', '2026-02-15,South,200,80,20',
      '2026-03-15,East,300,90,30',
    ].join('\n'))
    const blocked = unavailableCharts(rich).map((u) => u.chartType)
    expect(blocked).not.toContain('line')
    expect(blocked).not.toContain('scatter')
    expect(blocked).not.toContain('bubble')
  })
})

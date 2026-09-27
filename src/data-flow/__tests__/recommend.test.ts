// src/data-flow/__tests__/recommend.test.ts
//
// The rules that pick charts, and the builder that turns a pick into a spec.
//
// What these guard: the recommendation matches the shape of the data, every
// recommendation carries a reason a person can argue with, a chart that will
// read badly is offered *with* the reason it will read badly rather than
// silently withheld, and every built spec passes its own gate with real
// accessible text in it.

import { describe, it, expect } from 'vitest'
import { parseDelimited } from '../data/parseDelimited.js'
import { inferFields } from '../data/inferFieldTypes.js'
import { normalizeDataset } from '../data/normalizeDataset.js'
import { recommendCharts, bestChart, describeShape, MAX_READABLE_LINES } from '../charts/recommend.js'
import { buildSpec, titleFor, summaryFor } from '../charts/buildSpec.js'
import { validateChartSpec } from '../schemas/chartSpec.js'
import type { Dataset } from '../types/dataset.js'

const build = (csv: string, name = 'test'): Dataset => {
  const t = parseDelimited(csv)
  const fields = inferFields(t.headers, t.rows)
  return normalizeDataset({ name, sourceType: 'paste', headers: t.headers, rows: t.rows, fields })
}

const types = (ds: Dataset): string[] => recommendCharts(ds).map((r) => r.chartType)

const CATEGORY_MEASURE = build([
  'Region,Revenue',
  'North,1200', 'South,980', 'East,1450', 'West,1100',
].join('\n'))

const TIME_MEASURE = build([
  'Month,Revenue',
  '2026-01-15,1200', '2026-02-15,1350', '2026-03-15,1180', '2026-04-15,1600',
].join('\n'))

const TWO_MEASURES = build([
  'Spend,Revenue,Reach',
  '100,1200,50', '200,1400,80', '150,1300,65', '300,1900,120',
].join('\n'))

describe('reading the shape of a dataset', () => {
  it('separates measures from categories and times', () => {
    const s = describeShape(TIME_MEASURE)
    expect(s.times.map((f) => f.id)).toEqual(['month'])
    expect(s.measures.map((f) => f.id)).toEqual(['revenue'])
  })

  it('keeps an identifier out of the measures', () => {
    const s = describeShape(build('order_id,Revenue\n1001,5\n1002,6\n1003,7'))
    expect(s.measures.map((f) => f.id)).not.toContain('order_id')
    expect(s.identifiers.map((f) => f.id)).toContain('order_id')
  })
})

describe('what gets recommended', () => {
  it('leads with a bar for one category and one measure', () => {
    expect(bestChart(CATEGORY_MEASURE)!.chartType).toBe('bar')
  })

  it('leads with a line when there is a date', () => {
    expect(bestChart(TIME_MEASURE)!.chartType).toBe('line')
  })

  it('offers a scatter for two measures', () => {
    expect(types(TWO_MEASURES)).toContain('scatter')
  })

  it('offers a bubble only once there is a third number to size by', () => {
    expect(types(TWO_MEASURES)).toContain('bubble')
    const two = build('Spend,Revenue\n100,1200\n200,1400')
    expect(types(two)).not.toContain('bubble')
  })

  it('offers a heatmap for two categories and a measure', () => {
    const ds = build([
      'Region,Channel,Revenue',
      'North,Web,100', 'North,Shop,80', 'South,Web,120', 'South,Shop,90',
    ].join('\n'))
    expect(types(ds)).toContain('heatmap')
  })

  it('offers a figure rather than a chart for a single number', () => {
    expect(bestChart(build('Revenue\n1200'))!.chartType).toBe('kpi')
  })

  it('always offers the table, because sometimes a reader wants to look one up', () => {
    expect(types(CATEGORY_MEASURE)).toContain('table')
  })

  it('returns nothing at all when there are no rows', () => {
    expect(recommendCharts(build('Region,Revenue\n'))).toEqual([])
  })

  it('ranks with the most direct reading of the data first', () => {
    const scores = recommendCharts(CATEGORY_MEASURE).map((r) => r.score)
    for (let i = 1; i < scores.length; i++) {
      expect(scores[i]!).toBeLessThanOrEqual(scores[i - 1]!)
    }
  })
})

describe('the reasons', () => {
  it('gives every recommendation a reason naming the actual fields', () => {
    for (const r of recommendCharts(CATEGORY_MEASURE)) {
      expect(r.reason.length).toBeGreaterThan(20)
    }
    const bar = recommendCharts(CATEGORY_MEASURE).find((r) => r.chartType === 'bar')!
    expect(bar.reason).toMatch(/Region/)
    expect(bar.reason).toMatch(/Revenue/)
    expect(bar.reason).toMatch(/4 values/)
  })

  it('counts the periods it saw when recommending a line', () => {
    const line = recommendCharts(TIME_MEASURE).find((r) => r.chartType === 'line')!
    expect(line.reason).toMatch(/4 points in time/)
  })
})

describe('caveats travel with the recommendation', () => {
  // Offered, not withheld — and offered carrying the reason it reads badly.
  it('still offers a pie past the readable number of slices, and says why not to', () => {
    const rows = Array.from({ length: 12 }, (_, i) => `Region${i},${100 + i}`).join('\n')
    const recs = recommendCharts(build(`Region,Revenue\n${rows}`))
    const pie = recs.find((r) => r.chartType === 'pie')!
    expect(pie).toBeTruthy()
    expect(pie.caveats.join(' ')).toMatch(/colour-matching exercise/)
    // And it sinks below the bar, which answers the same question readably.
    const bar = recs.find((r) => r.chartType === 'bar' || r.chartType === 'horizontalBar')!
    expect(bar.score).toBeGreaterThan(pie.score)
  })

  it('warns that a pie is the wrong chart for comparing sizes even when it fits', () => {
    const pie = recommendCharts(CATEGORY_MEASURE).find((r) => r.chartType === 'pie')!
    expect(pie.caveats.join(' ')).toMatch(/share of the whole/)
  })

  it('warns past the number of lines anybody can follow', () => {
    const rows: string[] = []
    for (let s = 0; s < MAX_READABLE_LINES + 3; s++) {
      for (const month of ['2026-01-15', '2026-02-15', '2026-03-15']) {
        rows.push(`${month},Series${s},${100 + s}`)
      }
    }
    const recs = recommendCharts(build(`Month,Series,Revenue\n${rows.join('\n')}`))
    const multi = recs.find((r) => r.chartType === 'multiLine')!
    expect(multi.caveats.join(' ')).toMatch(/read as texture/)
  })

  it('says a two-point line is not a trend', () => {
    const line = recommendCharts(build('Month,Revenue\n2026-01-15,100\n2026-02-15,200'))
      .find((r) => r.chartType === 'line')!
    expect(line.caveats.join(' ')).toMatch(/two readings cannot establish/)
  })

  it('says a distribution of a handful of rows is the buckets, not the data', () => {
    const hist = recommendCharts(CATEGORY_MEASURE).find((r) => r.chartType === 'histogram')!
    expect(hist.caveats.join(' ')).toMatch(/too few for a distribution/)
    expect(hist.score).toBeLessThan(50)
  })

  it('says a scatter cannot show causation', () => {
    const sc = recommendCharts(TWO_MEASURES).find((r) => r.chartType === 'scatter')!
    expect(sc.caveats.join(' ')).toMatch(/cannot show that one causes the other/)
  })

  it('says a funnel is an assertion about the data, not a reading of it', () => {
    const f = recommendCharts(CATEGORY_MEASURE).find((r) => r.chartType === 'funnel')!
    expect(f.caveats.join(' ')).toMatch(/only you know that/)
  })
})

describe('long labels', () => {
  it('lays the bars on their side when the labels would not fit upright', () => {
    const ds = build([
      'Department,Headcount',
      'Research and Development,40', 'Customer Operations,25', 'Finance and Legal,12',
    ].join('\n'))
    const best = bestChart(ds)!
    expect(best.chartType).toBe('horizontalBar')
    expect(best.reason).toMatch(/characters/)
  })

  it('keeps them upright when they are short', () => {
    expect(bestChart(CATEGORY_MEASURE)!.chartType).toBe('bar')
  })
})

describe('building a spec from a recommendation', () => {
  const built = buildSpec(bestChart(CATEGORY_MEASURE)!, CATEGORY_MEASURE)

  it('produces something that passes its own gate', () => {
    expect(built.ok).toBe(true)
  })

  it('never produces an invalid spec for any recommendation of any shape', () => {
    for (const ds of [CATEGORY_MEASURE, TIME_MEASURE, TWO_MEASURES, build('Revenue\n1200')]) {
      for (const rec of recommendCharts(ds)) {
        const r = buildSpec(rec, ds)
        expect(r.ok, `${rec.chartType} on ${ds.name}: `
          + (r.ok ? '' : JSON.stringify(r.problems))).toBe(true)
        if (r.ok) expect(validateChartSpec(r.spec, ds.fields).ok).toBe(true)
      }
    }
  })

  it('titles it in words rather than numbering it', () => {
    expect(titleFor(bestChart(CATEGORY_MEASURE)!, CATEGORY_MEASURE)).toBe('Revenue by Region')
  })

  it('names the split in the title when there is one', () => {
    const ds = build([
      'Month,Channel,Revenue',
      '2026-01-15,Web,100', '2026-01-15,Shop,80', '2026-02-15,Web,120', '2026-02-15,Shop,95',
    ].join('\n'))
    const multi = recommendCharts(ds).find((r) => r.chartType === 'multiLine')!
    expect(titleFor(multi, ds)).toBe('Revenue by Month, split by Channel')
  })

  // The summary is the chart for anybody who cannot see it, so it has to say
  // something — not restate the title with "bar chart" in front of it.
  it('writes a summary carrying the range, the grouping and the row count', () => {
    const s = summaryFor(bestChart(CATEGORY_MEASURE)!, CATEGORY_MEASURE)
    expect(s).toMatch(/Bar chart/)
    expect(s).toMatch(/980/)
    expect(s).toMatch(/1,450/)
    expect(s).toMatch(/Region, which has 4 values/)
    expect(s).toMatch(/Based on 4 rows/)
  })

  it('gives the period covered for a time axis', () => {
    const s = summaryFor(bestChart(TIME_MEASURE)!, TIME_MEASURE)
    expect(s).toMatch(/from 2026-01-15 to 2026-04-15/)
  })

  it('lists the columns for a table', () => {
    const table = recommendCharts(CATEGORY_MEASURE).find((r) => r.chartType === 'table')!
    expect(summaryFor(table, CATEGORY_MEASURE)).toMatch(/Region, Revenue/)
  })

  it('carries the caveats into the long description', () => {
    const pie = recommendCharts(CATEGORY_MEASURE).find((r) => r.chartType === 'pie')!
    const r = buildSpec(pie, CATEGORY_MEASURE)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.spec.accessibility.longDescription).toMatch(/share of the whole/)
  })

  it('starts a bar chart at zero without being asked', () => {
    expect(built.ok).toBe(true)
    if (built.ok) expect(built.spec.axis?.y?.zeroBaseline).toBe(true)
  })

  it('labels a heatmap, because colour alone cannot carry a number', () => {
    const ds = build([
      'Region,Channel,Revenue',
      'North,Web,100', 'North,Shop,80', 'South,Web,120', 'South,Shop,90',
    ].join('\n'))
    const heat = recommendCharts(ds).find((r) => r.chartType === 'heatmap')!
    const r = buildSpec(heat, ds)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.spec.style.showDataLabels).toBe(true)
  })

  it('records how the numbers should be formatted from the field type', () => {
    const ds = build('Region,Revenue\nNorth,"$1,200"\nSouth,$980')
    const r = buildSpec(bestChart(ds)!, ds)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.spec.encoding.y?.format).toBe('currency')
  })

  it('says where the data came from, and that it was transformed', () => {
    const ds = build('Region,Revenue\nNorth,"$1,200"\nSouth,$980')
    const r = buildSpec(bestChart(ds)!, ds)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.spec.sourceNote).toBeTruthy()
      expect(r.spec.methodologyNote).toMatch(/transformation/)
    }
  })
})

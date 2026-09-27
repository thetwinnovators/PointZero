// src/data-flow/__tests__/prepareData.test.ts
//
// The computing layer. Everything else describes data; this is where a wrong
// number would come from, so these are the tests that matter most.
//
// The three rules: an empty group is null and not zero, a dropped row is counted
// and said, and every reduction produces a note the reader sees.

import { describe, it, expect } from 'vitest'
import { parseDelimited } from '../data/parseDelimited.js'
import { inferFields } from '../data/inferFieldTypes.js'
import { normalizeDataset } from '../data/normalizeDataset.js'
import { prepareData, aggregate, bucketize, MAX_PLOTTED_CATEGORIES } from '../charts/prepareData.js'
import { buildSpec } from '../charts/buildSpec.js'
import { recommendCharts, bestChart } from '../charts/recommend.js'
import type { ChartSpec } from '../schemas/chartSpec.js'
import type { Dataset } from '../types/dataset.js'

const build = (csv: string, name = 'test'): Dataset => {
  const t = parseDelimited(csv)
  const fields = inferFields(t.headers, t.rows)
  return normalizeDataset({ name, sourceType: 'paste', headers: t.headers, rows: t.rows, fields })
}

/** A spec for the given chart type, built the way the product builds them. */
const specFor = (ds: Dataset, chartType: string, over: Partial<ChartSpec> = {}): ChartSpec => {
  const rec = recommendCharts(ds).find((r) => r.chartType === chartType)
    ?? bestChart(ds)!
  const r = buildSpec(rec, ds)
  if (!r.ok) throw new Error(`could not build ${chartType}: ${JSON.stringify(r.problems)}`)
  return { ...r.spec, ...over }
}

describe('aggregating', () => {
  it('sums, averages and takes a median', () => {
    expect(aggregate([1, 2, 3], 'sum')).toBe(6)
    expect(aggregate([1, 2, 3], 'average')).toBe(2)
    expect(aggregate([1, 3, 2, 4], 'median')).toBe(2.5)
    expect(aggregate([5, 1], 'min')).toBe(1)
    expect(aggregate([5, 1], 'max')).toBe(5)
  })

  it('skips gaps rather than treating them as zero', () => {
    expect(aggregate([2, null, 4], 'average')).toBe(3)
    expect(aggregate([2, null, 4], 'sum')).toBe(6)
  })

  // An empty bar and a zero bar say different things and only one of them is true.
  it('returns null for nothing at all, not zero', () => {
    expect(aggregate([], 'sum')).toBeNull()
    expect(aggregate([null, null], 'average')).toBeNull()
  })

  it('counts rows including the empty ones, because nothing counted really is zero', () => {
    expect(aggregate([], 'count')).toBe(0)
    expect(aggregate([1, null, null], 'count')).toBe(3)
  })
})

describe('bucketing a distribution', () => {
  it('picks a width a person would have chosen', () => {
    const { width } = bucketize([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
    expect([10, 20, 25].includes(width)).toBe(true)
  })

  it('puts every value in a bucket and loses none', () => {
    const values = Array.from({ length: 97 }, (_, i) => i * 3)
    const { counts } = bucketize(values)
    expect(counts.reduce((a, n) => a + n, 0)).toBe(97)
  })

  it('survives every value being the same', () => {
    const { counts } = bucketize([5, 5, 5])
    expect(counts).toEqual([3])
  })

  it('survives nothing at all', () => {
    expect(bucketize([]).counts).toEqual([])
  })
})

describe('a category chart', () => {
  const ds = build([
    'Region,Revenue',
    'North,100', 'South,200', 'North,50', 'East,300',
  ].join('\n'))

  it('aggregates a repeated category instead of plotting it twice', () => {
    const p = prepareData(specFor(ds, 'bar'), ds)
    expect(p.categories).toHaveLength(3)
    const i = p.categories.indexOf('North')
    expect(p.series[0]!.values[i]).toBe(150)
  })

  // East 300, South 200, North 100+50. Ranked by the aggregated total, not by
  // the first value seen for each category.
  it('puts the largest first so the ranking is readable without scanning', () => {
    const p = prepareData(specFor(ds, 'bar'), ds)
    expect(p.categories).toEqual(['East', 'South', 'North'])
  })

  it('says what it did, in the words of the fields', () => {
    const p = prepareData(specFor(ds, 'bar'), ds)
    expect(p.notes.join(' ')).toMatch(/Totalled Revenue by Region/)
  })

  it('leaves a gap where a series has no row, rather than drawing a zero', () => {
    const split = build([
      'Month,Channel,Revenue',
      '2026-01-15,Web,100',
      '2026-02-15,Web,120', '2026-02-15,Shop,80',
    ].join('\n'))
    const p = prepareData(specFor(split, 'multiLine'), split)
    const shop = p.series.find((s) => s.name === 'Shop')!
    const jan = p.categories.indexOf('2026-01-15T00:00:00.000Z')
    expect(shop.values[jan]).toBeNull()
    expect(shop.values[jan]).not.toBe(0)
  })

  it('counts and reports rows with no category', () => {
    const messy = build('Region,Revenue\nNorth,100\n,200\nSouth,50')
    const p = prepareData(specFor(messy, 'bar'), messy)
    expect(p.droppedRows).toBe(1)
    expect(p.notes.join(' ')).toMatch(/1 row has no Region/)
  })

  it('reads time left to right rather than by size', () => {
    const t = build([
      'Month,Revenue',
      '2026-03-15,50', '2026-01-15,300', '2026-02-15,100',
    ].join('\n'))
    const p = prepareData(specFor(t, 'line'), t)
    expect(p.categories).toEqual([...p.categories].sort())
  })
})

describe('reductions are always stated', () => {
  const many = build(['Label,Value',
    ...Array.from({ length: 40 }, (_, i) => `Item${i},${40 - i}`)].join('\n'))

  it('caps an unreadable number of categories and says how many were left off', () => {
    const p = prepareData(specFor(many, 'bar'), many)
    expect(p.categories).toHaveLength(MAX_PLOTTED_CATEGORIES)
    expect(p.notes.join(' ')).toMatch(/Showing 30 of 40 values of Label/)
    expect(p.notes.join(' ')).toMatch(/other 10/)
  })

  // A pie whose slices do not add up to the whole misreports every percentage
  // on it, so the remainder becomes a slice rather than vanishing.
  it('folds the remainder into one slice for a pie, so the shares still add up', () => {
    const p = prepareData(specFor(many, 'pie'), many)
    expect(p.categories).toContain('Other')
    const total = p.series[0]!.values.reduce((a, v) => a! + (v ?? 0), 0)
    expect(total).toBe(Array.from({ length: 40 }, (_, i) => 40 - i).reduce((a, n) => a + n, 0))
    expect(p.notes.join(' ')).toMatch(/combined into "Other", so the shares still add up/)
  })

  it('honours an explicit limit and says what it hid', () => {
    const p = prepareData(specFor(many, 'bar', { transforms: { limit: 5 } }), many)
    expect(p.categories).toHaveLength(5)
    expect(p.notes.join(' ')).toMatch(/Showing 5 of 40/)
  })

  it('says how many rows a filter removed', () => {
    const ds = build('Region,Revenue\nNorth,100\nSouth,200\nEast,300')
    const p = prepareData(specFor(ds, 'bar', {
      transforms: { filters: [{ field: 'revenue', operator: 'greaterThan', value: 150 }] },
    }), ds)
    expect(p.categories).toHaveLength(2)
    expect(p.notes.join(' ')).toMatch(/1 of 3 rows are filtered out/)
  })
})

describe('filters', () => {
  const ds = build([
    'Region,Revenue',
    'North,100', 'South,200', 'East,300', 'West,400',
  ].join('\n'))
  const run = (op: string, value: unknown): string[] =>
    prepareData(specFor(ds, 'bar', {
      transforms: { filters: [{ field: 'revenue', operator: op as never, value: value as never }] },
    }), ds).categories

  it('applies each operator from the fixed list', () => {
    expect(run('greaterThanOrEqual', 300).sort()).toEqual(['East', 'West'])
    expect(run('lessThan', 200)).toEqual(['North'])
    expect(run('between', [150, 350]).sort()).toEqual(['East', 'South'])
    expect(run('equals', 200)).toEqual(['South'])
    expect(run('notEquals', 200).sort()).toEqual(['East', 'North', 'West'])
  })

  it('matches text operators on the region itself', () => {
    const byText = (op: string, value: unknown): string[] =>
      prepareData(specFor(ds, 'bar', {
        transforms: { filters: [{ field: 'region', operator: op as never, value: value as never }] },
      }), ds).categories
    expect(byText('contains', 'or')).toEqual(['North'])
    expect(byText('in', ['North', 'East']).sort()).toEqual(['East', 'North'])
  })

  it('excludes a row with no value rather than treating the gap as a match', () => {
    const messy = build('Region,Revenue\nNorth,100\nSouth,\nEast,300')
    const p = prepareData(specFor(messy, 'bar', {
      transforms: { filters: [{ field: 'revenue', operator: 'greaterThan', value: 50 }] },
    }), messy)
    expect(p.categories.sort()).toEqual(['East', 'North'])
  })
})

describe('points', () => {
  const ds = build([
    'Spend,Revenue,Reach',
    '100,1200,50', '200,1400,80', '150,1300,65', '300,1900,120',
  ].join('\n'))

  it('plots one point per row', () => {
    const p = prepareData(specFor(ds, 'scatter'), ds)
    expect(p.points).toHaveLength(4)
    expect(p.points[0]).toMatchObject({ x: 100, y: 1200 })
  })

  it('carries a size when the chart has one', () => {
    const p = prepareData(specFor(ds, 'bubble'), ds)
    expect(p.points[0]!.size).toBe(50)
  })

  it('drops a row missing either coordinate and says how many', () => {
    const messy = build('Spend,Revenue\n100,1200\n,1400\n150,')
    const p = prepareData(specFor(messy, 'scatter'), messy)
    expect(p.points).toHaveLength(1)
    expect(p.notes.join(' ')).toMatch(/2 of 3 rows are missing a value/)
  })
})

describe('a single figure', () => {
  it('totals the column and says over how many rows', () => {
    const ds = build('Revenue\n100\n200\n300')
    const p = prepareData(specFor(ds, 'kpi'), ds)
    expect(p.value).toBe(600)
    expect(p.notes.join(' ')).toMatch(/Totalled Revenue across 3 rows/)
  })

  it('excludes an empty row from the figure and says so', () => {
    const ds = build('Revenue\n100\n\n300')
    const p = prepareData(specFor(ds, 'kpi'), ds)
    expect(p.value).toBe(400)
    expect(p.usedRows).toBe(2)
  })
})

describe('a distribution', () => {
  const ds = build(['Score', ...Array.from({ length: 40 }, (_, i) => String(i * 2))].join('\n'))

  it('buckets the values and keeps all of them', () => {
    const p = prepareData(specFor(ds, 'histogram'), ds)
    expect(p.series[0]!.values.reduce((a, v) => a! + (v ?? 0), 0)).toBe(40)
  })

  // The bucket width changes the shape, so a histogram that hides it hides its
  // own method.
  it('states the bucket width', () => {
    const p = prepareData(specFor(ds, 'histogram'), ds)
    expect(p.notes.join(' ')).toMatch(/Buckets are .* wide/)
  })

  it('labels each bucket with its range', () => {
    const p = prepareData(specFor(ds, 'histogram'), ds)
    expect(p.categories[0]).toMatch(/^0–/)
  })
})

describe('every recommended chart prepares without throwing', () => {
  const datasets = [
    build('Region,Revenue\nNorth,100\nSouth,200\nEast,300'),
    build('Month,Revenue\n2026-01-15,100\n2026-02-15,200'),
    build('Month,Channel,Revenue\n2026-01-15,Web,100\n2026-02-15,Shop,200'),
    build('Spend,Revenue,Reach\n100,1200,50\n200,1400,80\n150,1300,65'),
    build('Revenue\n1200'),
    build('Region,Channel,Revenue\nNorth,Web,100\nSouth,Shop,80'),
  ]

  it('produces a result for each, with notes and no NaN', () => {
    for (const ds of datasets) {
      for (const rec of recommendCharts(ds)) {
        const r = buildSpec(rec, ds)
        expect(r.ok).toBe(true)
        if (!r.ok) continue
        const p = prepareData(r.spec, ds)
        for (const s of p.series) {
          for (const v of s.values) {
            expect(Number.isNaN(v as number), `${rec.chartType} produced NaN`).toBe(false)
          }
        }
        for (const pt of p.points) {
          expect(Number.isNaN(pt.x) || Number.isNaN(pt.y)).toBe(false)
        }
        expect(Number.isNaN(p.value as number)).toBe(false)
      }
    }
  })
})

// src/data-flow/__tests__/chartSpec.test.ts
//
// The gate. Every specification that reaches a renderer has been through
// `validateChartSpec`, so what this file proves is the whole list of things a
// chart cannot be — including the things a language model is most likely to
// produce: a field that does not exist, a sum of an order number, and markup in
// a title.

import { describe, it, expect } from 'vitest'
import { validateChartSpec, CHART_TYPES } from '../schemas/chartSpec.js'
import type { ChartSpec } from '../schemas/chartSpec.js'
import type { DataField } from '../data/inferFieldTypes.js'

const field = (over: Partial<DataField> & { id: string }): DataField => ({
  name: over.id,
  originalName: over.id,
  type: 'string',
  role: 'dimension',
  nullable: false,
  inferredBy: 'system',
  ...over,
})

const FIELDS: DataField[] = [
  field({ id: 'region', type: 'category', role: 'category', uniqueCount: 4 }),
  field({ id: 'revenue', type: 'currency', role: 'measure' }),
  field({ id: 'order_id', name: 'Order ID', type: 'identifier', role: 'identifier' }),
  field({ id: 'month', type: 'date', role: 'time' }),
]

const valid = (over: Partial<ChartSpec> = {}): Record<string, unknown> => ({
  id: 'c1',
  chartType: 'bar',
  datasetId: 'ds1',
  title: 'Revenue by region',
  encoding: {
    x: { field: 'region', type: 'nominal' },
    y: { field: 'revenue', type: 'quantitative', aggregate: 'sum' },
  },
  style: { theme: 'flowagent', palette: 'default' },
  accessibility: { summary: 'Revenue by region.', ariaLabel: 'Bar chart of revenue by region' },
  ...over,
})

const check = (spec: unknown) => validateChartSpec(spec, FIELDS)
const paths = (spec: unknown): string[] => {
  const r = check(spec)
  return r.ok ? [] : r.problems.map((p) => p.path)
}

describe('a specification that is fine', () => {
  it('passes, with nothing to warn about', () => {
    const r = check(valid())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.warnings).toEqual([])
  })

  it('accepts every chart type it lists', () => {
    for (const chartType of CHART_TYPES) {
      const r = check(valid({ chartType }))
      expect(r.ok, `${chartType} should be accepted`).toBe(true)
    }
  })
})

describe('fields that do not exist', () => {
  it('rejects an encoding naming a missing field, and says what there is', () => {
    const r = check(valid({
      encoding: { x: { field: 'territory', type: 'nominal' } },
    } as Partial<ChartSpec>))
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.problems[0]!.message).toMatch(/no field called "territory"/)
      expect(r.problems[0]!.message).toMatch(/region/)
    }
  })

  it('rejects a filter, a sort and a groupBy on a missing field', () => {
    expect(paths(valid({ transforms: { filters: [{ field: 'nope', operator: 'equals', value: 1 }] } })))
      .toContain('transforms.filters[0].field')
    expect(paths(valid({ transforms: { sort: { field: 'nope', direction: 'asc' } } })))
      .toContain('transforms.sort.field')
    expect(paths(valid({ transforms: { groupBy: ['nope'] } })))
      .toContain('transforms.groupBy[0]')
  })
})

describe('aggregates that would produce a meaningless number', () => {
  // The single most expensive mistake in the whole feature: a summed order
  // number is a number, it renders, and it means nothing.
  it('refuses to sum an identifier and says why', () => {
    const r = check(valid({
      encoding: {
        x: { field: 'region', type: 'nominal' },
        y: { field: 'order_id', type: 'quantitative', aggregate: 'sum' },
      },
    } as Partial<ChartSpec>))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problems[0]!.message).toMatch(/identifier.*means nothing/)
  })

  it('refuses to average text', () => {
    expect(paths(valid({
      encoding: { y: { field: 'region', type: 'quantitative', aggregate: 'average' } },
    } as Partial<ChartSpec>))).toContain('encoding.y.aggregate')
  })

  it('allows counting an identifier, because a count of orders is real', () => {
    const r = check(valid({
      encoding: {
        x: { field: 'region', type: 'nominal' },
        y: { field: 'order_id', type: 'quantitative', aggregate: 'count' },
      },
    } as Partial<ChartSpec>))
    expect(r.ok).toBe(true)
  })
})

describe('text that must never be executable', () => {
  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    'javascript:alert(1)',
    '<iframe src="http://x"></iframe>',
  ])('rejects %s in a title', (title) => {
    expect(paths(valid({ title }))).toContain('title')
  })

  it('rejects markup in an accessible summary too', () => {
    expect(paths(valid({
      accessibility: { summary: '<script>x</script>', ariaLabel: 'ok' },
    }))).toContain('accessibility.summary')
  })

  it('leaves ordinary punctuation alone', () => {
    expect(check(valid({ title: 'Revenue > £1m (Q1 & Q2)' })).ok).toBe(true)
  })
})

describe('what a chart cannot go without', () => {
  it('needs a title', () => {
    expect(paths(valid({ title: '   ' }))).toContain('title')
  })

  it('needs an accessible summary and label', () => {
    const r = check({ ...valid(), accessibility: undefined })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problems.some((p) => /text alternative/.test(p.message))).toBe(true)
  })

  it('needs a style, so nothing renders half-themed', () => {
    expect(paths({ ...valid(), style: undefined })).toContain('style')
  })

  it('needs a chart type from the list, and names the list', () => {
    const r = check(valid({ chartType: 'barchart' as never }))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problems[0]!.message).toMatch(/must be one of bar, horizontalBar/)
  })

  it('rejects something that is not an object at all', () => {
    expect(check('bar').ok).toBe(false)
    expect(check(null).ok).toBe(false)
  })
})

describe('the axis that misleads', () => {
  // Allowed, because sometimes it is deliberate. Warned about every time,
  // because a reader will not check the axis.
  it('warns when a bar chart does not start at zero', () => {
    const r = check(valid({ axis: { y: { zeroBaseline: false } } }))
    expect(r.ok).toBe(true)
    expect(r.warnings.some((w) => /look larger than it is/.test(w.message))).toBe(true)
  })

  it('warns about a truncated domain, which is the same trick', () => {
    const r = check(valid({ axis: { y: { domain: [900, 1300] } } }))
    expect(r.warnings.some((w) => w.path === 'axis.y')).toBe(true)
  })

  it('does not warn about a line chart, where a zero baseline is not expected', () => {
    const r = check(valid({ chartType: 'line', axis: { y: { domain: [900, 1300] } } }))
    expect(r.warnings).toEqual([])
  })

  it('rejects a backwards domain', () => {
    expect(paths(valid({ axis: { y: { domain: [1300, 900] } } }))).toContain('axis.y.domain')
  })
})

describe('transforms', () => {
  it('needs two values for a between filter', () => {
    expect(paths(valid({
      transforms: { filters: [{ field: 'revenue', operator: 'between', value: 5 }] },
    }))).toContain('transforms.filters[0].value')
  })

  it('needs a list for an in filter', () => {
    expect(paths(valid({
      transforms: { filters: [{ field: 'region', operator: 'in', value: 'North' }] },
    }))).toContain('transforms.filters[0].value')
  })

  it('rejects an unknown operator', () => {
    expect(paths(valid({
      transforms: { filters: [{ field: 'region', operator: 'startsWith' as never, value: 'N' }] },
    }))).toContain('transforms.filters[0].operator')
  })

  it('rejects a limit that is not a whole positive number', () => {
    expect(paths(valid({ transforms: { limit: 0 } }))).toContain('transforms.limit')
    expect(paths(valid({ transforms: { limit: 2.5 } }))).toContain('transforms.limit')
  })
})

describe('reporting problems', () => {
  it('collects every problem rather than stopping at the first', () => {
    const r = check({
      chartType: 'nope',
      title: '',
      encoding: { x: { field: 'missing', type: 'nominal' } },
      style: { theme: 'neon', palette: '' },
      accessibility: {},
    })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problems.length).toBeGreaterThanOrEqual(6)
  })

  it('gives every problem a path somebody can act on', () => {
    const r = check({ ...valid(), style: { theme: 'neon', palette: 'x' } })
    expect(r.ok).toBe(false)
    if (!r.ok) for (const p of r.problems) expect(p.path).not.toBe('')
  })
})

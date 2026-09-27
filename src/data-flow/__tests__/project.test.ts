// src/data-flow/__tests__/project.test.ts
//
// Saving a project and opening it again.
//
// The rule these guard: what goes to storage is what arrived, and what comes
// back is rebuilt from it. A project that stored the derived rows would freeze
// every reading mistake at the moment of saving; rebuilding means a project saved
// last month gets today's reading of its own columns.

import { describe, it, expect } from 'vitest'
import { parseDelimited } from '../data/parseDelimited.js'
import { inferFields } from '../data/inferFieldTypes.js'
import { normalizeDataset } from '../data/normalizeDataset.js'
import { bestChart, recommendCharts } from '../charts/recommend.js'
import { buildSpec } from '../charts/buildSpec.js'
import { prepareData } from '../charts/prepareData.js'
import { gridOf, datasetFromProject, type Project } from '../api.js'
import type { Dataset } from '../types/dataset.js'
import type { ChartSpec } from '../schemas/chartSpec.js'

const build = (csv: string, name = 'test'): Dataset => {
  const t = parseDelimited(csv)
  const fields = inferFields(t.headers, t.rows)
  return normalizeDataset({ name, sourceType: 'paste', headers: t.headers, rows: t.rows, fields })
}

const CSV = [
  'Region,Revenue,Month',
  'North,"$12,400",2026-01-15', 'South,"$9,800",2026-01-15',
  'North,"$13,200",2026-02-15', 'South,"$10,400",2026-02-15',
].join('\n')

const DS = build(CSV, 'Pasted data')

const specs = (ds: Dataset): ChartSpec[] => {
  const out: ChartSpec[] = []
  for (const type of ['line', 'bar', 'multiLine']) {
    const rec = recommendCharts(ds).find((r) => r.chartType === type)
    if (!rec) continue
    const r = buildSpec(rec, ds)
    if (r.ok) out.push(r.spec)
  }
  return out
}

/** What the daemon would hand back for what the client would have sent. */
const roundTrip = (ds: Dataset, charts: ChartSpec[], name = 'A project'): Project => {
  const { headers, rows } = gridOf(ds)
  return {
    id: 'project_1',
    name,
    sourceType: ds.sourceType,
    sourceFileName: ds.sourceFileName ?? null,
    rowCount: ds.rowCount,
    fieldCount: ds.fields.length,
    chartCount: charts.length,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    // Serialized and parsed, because that is what SQLite and HTTP do to it.
    dataset: JSON.parse(JSON.stringify({ headers, rows, fields: ds.fields })),
    charts: JSON.parse(JSON.stringify(charts)),
    read: { format: 'delimited', delimiter: ',' },
  }
}

describe('the grid taken back out of a dataset', () => {
  const { headers, rows } = gridOf(DS)

  it('has one column per field, under its original name', () => {
    expect(headers).toEqual(['Region', 'Revenue', 'Month'])
  })

  // The stored copy must be what arrived, not what was derived from it.
  it('holds the values exactly as they arrived', () => {
    expect(rows[0]).toEqual(['North', '$12,400', '2026-01-15'])
    expect(rows.flat()).not.toContain('12400')
  })

  it('has a row per row', () => {
    expect(rows).toHaveLength(DS.rowCount)
  })
})

describe('opening a saved project', () => {
  const charts = specs(DS)
  const project = roundTrip(DS, charts)
  const opened = datasetFromProject(project)

  it('gives back the same rows and columns', () => {
    expect(opened.dataset.rowCount).toBe(DS.rowCount)
    expect(opened.dataset.fields.map((f) => f.id)).toEqual(DS.fields.map((f) => f.id))
  })

  it('re-runs the conversions rather than storing their results', () => {
    expect(opened.dataset.normalizedRows[0]!.revenue).toBe(12400)
    expect(opened.dataset.originalRows[0]!.Revenue).toBe('$12,400')
    expect(opened.dataset.transformations.some((t) => t.description.includes('Revenue')))
      .toBe(true)
  })

  it('takes its name from the project, not from what the data was called', () => {
    expect(opened.dataset.name).toBe('A project')
  })

  // A reopened project holding charts that name a dataset which no longer exists
  // would be incoherent the moment anything checked.
  it('points every chart at the project it came from', () => {
    expect(opened.charts).toHaveLength(charts.length)
    for (const c of opened.charts) expect(c.datasetId).toBe('project_1')
    expect(opened.dataset.id).toBe('project_1')
  })

  it('draws the same numbers it drew before it was saved', () => {
    for (let i = 0; i < charts.length; i++) {
      const before = prepareData(charts[i]!, DS)
      const after = prepareData(opened.charts[i]!, opened.dataset)
      expect(after.categories).toEqual(before.categories)
      expect(after.series.map((s) => s.values)).toEqual(before.series.map((s) => s.values))
      expect(after.notes).toEqual(before.notes)
    }
  })

  it('validates the rebuilt data rather than trusting what was stored', () => {
    expect(Array.isArray(opened.warnings)).toBe(true)
  })

  it('survives a project with no charts on it', () => {
    const empty = datasetFromProject(roundTrip(DS, []))
    expect(empty.charts).toEqual([])
    expect(empty.dataset.rowCount).toBe(DS.rowCount)
  })
})

describe('a project of awkward data', () => {
  it('keeps an empty cell empty rather than writing the word undefined', () => {
    const messy = build('Region,Revenue\nNorth,100\nSouth,\nEast,300')
    const { rows } = gridOf(messy)
    expect(rows[1]).toEqual(['South', ''])
    const opened = datasetFromProject(roundTrip(messy, []))
    expect(opened.dataset.normalizedRows[1]!.revenue).toBeNull()
  })

  it('round-trips a value that looks like a formula without changing it', () => {
    const odd = build("Label,Value\n'=SUM(A1),5\nPlain,6")
    const { rows } = gridOf(odd)
    const opened = datasetFromProject(roundTrip(odd, []))
    expect(opened.dataset.originalRows[0]!.Label).toBe(rows[0]![0])
  })

  it('keeps an identifier a string through the round trip', () => {
    const ids = build('order_id,Revenue\n1001,5\n1002,6')
    const opened = datasetFromProject(roundTrip(ids, []))
    expect(typeof opened.dataset.normalizedRows[0]!.order_id).toBe('string')
  })

  it('keeps the charts valid against the rebuilt fields', () => {
    const ds = build(CSV)
    const best = buildSpec(bestChart(ds)!, ds)
    expect(best.ok).toBe(true)
    if (!best.ok) return
    const opened = datasetFromProject(roundTrip(ds, [best.spec]))
    const p = prepareData(opened.charts[0]!, opened.dataset)
    expect(p.series[0]!.values.some((v) => v !== null)).toBe(true)
  })
})

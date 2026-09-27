// src/data-flow/__tests__/store.test.ts
//
// The reducer, tested without React — it is a pure function and deserves to be
// checked as one.
//
// What these guard: the gate applies to an edit as well as to a new chart, a
// refused edit says what was wrong rather than appearing to do nothing, undo
// really restores, and a new dataset does not leave charts of fields that are
// gone.

import { describe, it, expect } from 'vitest'
import { reducer, initialState, type DataFlowState } from '../state/dataFlowStore.js'
import { parseDelimited } from '../data/parseDelimited.js'
import { inferFields } from '../data/inferFieldTypes.js'
import { normalizeDataset } from '../data/normalizeDataset.js'
import { validateDataset } from '../data/validateDataset.js'
import { bestChart, recommendCharts } from '../charts/recommend.js'
import { buildSpec } from '../charts/buildSpec.js'
import type { Dataset } from '../types/dataset.js'
import type { ChartSpec } from '../schemas/chartSpec.js'

const build = (csv: string, name = 'test'): Dataset => {
  const t = parseDelimited(csv)
  const fields = inferFields(t.headers, t.rows)
  return normalizeDataset({ name, sourceType: 'paste', headers: t.headers, rows: t.rows, fields })
}

const DS = build('Region,Revenue\nNorth,100\nSouth,200\nEast,300')
const OTHER = build('Country,Population\nFrance,68\nSpain,48\nItaly,59', 'other')

const specIn = (ds: Dataset, chartType?: string): ChartSpec => {
  const rec = chartType
    ? recommendCharts(ds).find((r) => r.chartType === chartType) ?? bestChart(ds)!
    : bestChart(ds)!
  const r = buildSpec(rec, ds)
  if (!r.ok) throw new Error(JSON.stringify(r.problems))
  return r.spec
}

/** A state with a dataset loaded and one chart on it. */
const loaded = (ds: Dataset = DS): { state: DataFlowState; spec: ChartSpec } => {
  const spec = specIn(ds)
  let s = reducer(initialState, {
    type: 'loadDataset', dataset: ds, warnings: validateDataset(ds),
  })
  s = reducer(s, { type: 'addChart', spec })
  return { state: s, spec }
}

describe('loading a dataset', () => {
  it('keeps the warnings alongside it', () => {
    // Deliberately messy: duplicate headers, so there is something to carry.
    const messy = build('Region,Region\nNorth,South')
    const warnings = validateDataset(messy)
    expect(warnings.length).toBeGreaterThan(0)
    const s = reducer(initialState, { type: 'loadDataset', dataset: messy, warnings })
    expect(s.dataset).toBe(messy)
    expect(s.warnings).toEqual(warnings)
  })

  it('carries an empty list for clean data rather than inventing a warning', () => {
    const s = reducer(initialState, {
      type: 'loadDataset', dataset: DS, warnings: validateDataset(DS),
    })
    expect(s.warnings).toEqual([])
  })

  // Keeping them would leave charts of fields that no longer exist, rendering
  // either nothing or something wrong.
  it('starts clean, so no chart survives that described the old fields', () => {
    const { state } = loaded()
    expect(state.charts).toHaveLength(1)
    const s = reducer(state, {
      type: 'loadDataset', dataset: OTHER, warnings: [],
    })
    expect(s.charts).toEqual([])
    expect(s.past).toEqual([])
    expect(s.selectedChartId).toBeNull()
  })
})

describe('adding and removing charts', () => {
  it('selects what was just added', () => {
    const { state, spec } = loaded()
    expect(state.selectedChartId).toBe(spec.id)
  })

  it('can add without stealing the selection', () => {
    const { state, spec } = loaded()
    const second = specIn(DS, 'pie')
    const s = reducer(state, { type: 'addChart', spec: second, select: false })
    expect(s.selectedChartId).toBe(spec.id)
    expect(s.charts).toHaveLength(2)
  })

  it('moves the selection off a removed chart rather than leaving it dangling', () => {
    const { state } = loaded()
    const second = specIn(DS, 'pie')
    let s = reducer(state, { type: 'addChart', spec: second })
    s = reducer(s, { type: 'removeChart', chartId: second.id })
    expect(s.selectedChartId).toBe(state.charts[0]!.id)
  })

  it('ignores a removal of something that is not there', () => {
    const { state } = loaded()
    expect(reducer(state, { type: 'removeChart', chartId: 'nope' })).toBe(state)
  })
})

describe('the gate applies to edits too', () => {
  it('accepts a valid edit', () => {
    const { state, spec } = loaded()
    const s = reducer(state, {
      type: 'replaceChart', spec: { ...spec, title: 'Something else' },
    })
    expect(s.charts[0]!.title).toBe('Something else')
    expect(s.lastRefusal).toBeNull()
  })

  it('refuses an edit naming a field that does not exist, and keeps the old chart', () => {
    const { state, spec } = loaded()
    const s = reducer(state, {
      type: 'replaceChart',
      spec: { ...spec, encoding: { x: { field: 'territory', type: 'nominal' } } },
    })
    expect(s.charts[0]).toBe(spec)
    expect(s.lastRefusal!.problems[0]!.message).toMatch(/no field called "territory"/)
  })

  it('refuses markup in a title, which is the same gate', () => {
    const { state, spec } = loaded()
    const s = reducer(state, {
      type: 'replaceChart', spec: { ...spec, title: '<script>alert(1)</script>' },
    })
    expect(s.lastRefusal).toBeTruthy()
    expect(s.charts[0]!.title).toBe(spec.title)
  })

  // A refusal that leaves no trace looks like a broken button.
  it('a refusal does not count as a step, so undo does not undo nothing', () => {
    const { state, spec } = loaded()
    const s = reducer(state, {
      type: 'replaceChart', spec: { ...spec, title: '' },
    })
    expect(s.past).toEqual(state.past)
  })

  it('clears the refusal once something valid happens', () => {
    const { state, spec } = loaded()
    let s = reducer(state, { type: 'replaceChart', spec: { ...spec, title: '' } })
    expect(s.lastRefusal).toBeTruthy()
    s = reducer(s, { type: 'replaceChart', spec: { ...spec, title: 'Fine' } })
    expect(s.lastRefusal).toBeNull()
  })
})

describe('undo and redo', () => {
  it('restores the previous version of the charts', () => {
    const { state, spec } = loaded()
    const edited = reducer(state, { type: 'replaceChart', spec: { ...spec, title: 'Changed' } })
    const back = reducer(edited, { type: 'undo' })
    expect(back.charts[0]!.title).toBe(spec.title)
    const forward = reducer(back, { type: 'redo' })
    expect(forward.charts[0]!.title).toBe('Changed')
  })

  it('undoes an addition and a removal as readily as an edit', () => {
    const { state } = loaded()
    const second = specIn(DS, 'pie')
    const added = reducer(state, { type: 'addChart', spec: second })
    expect(reducer(added, { type: 'undo' }).charts).toHaveLength(1)
    const removed = reducer(added, { type: 'removeChart', chartId: second.id })
    expect(reducer(removed, { type: 'undo' }).charts).toHaveLength(2)
  })

  it('does nothing when there is nothing to undo', () => {
    expect(reducer(initialState, { type: 'undo' })).toBe(initialState)
    expect(reducer(initialState, { type: 'redo' })).toBe(initialState)
  })

  // Stepping forward into a version that no longer follows from what is on
  // screen would produce a chart nobody asked for.
  it('a new edit ends the redo branch', () => {
    const { state, spec } = loaded()
    const edited = reducer(state, { type: 'replaceChart', spec: { ...spec, title: 'A' } })
    const back = reducer(edited, { type: 'undo' })
    expect(back.future).toHaveLength(1)
    const diverged = reducer(back, { type: 'replaceChart', spec: { ...spec, title: 'B' } })
    expect(diverged.future).toEqual([])
  })

  it('keeps the selection pointing at something that exists', () => {
    const { state } = loaded()
    const second = specIn(DS, 'pie')
    const added = reducer(state, { type: 'addChart', spec: second })
    const back = reducer(added, { type: 'undo' })
    expect(back.charts.some((c) => c.id === back.selectedChartId)).toBe(true)
  })

  it('does not let history grow without limit', () => {
    let s = loaded().state
    const spec = s.charts[0]!
    for (let i = 0; i < 80; i++) {
      s = reducer(s, { type: 'replaceChart', spec: { ...spec, title: `Title ${i}` } })
    }
    expect(s.past.length).toBeLessThanOrEqual(40)
  })
})

describe('reordering', () => {
  it('puts the charts in the order given', () => {
    const { state } = loaded()
    const second = specIn(DS, 'pie')
    const s = reducer(reducer(state, { type: 'addChart', spec: second }), {
      type: 'reorderCharts', ids: [second.id, state.charts[0]!.id],
    })
    expect(s.charts.map((c) => c.id)).toEqual([second.id, state.charts[0]!.id])
  })

  it('keeps anything left out of the list rather than dropping it', () => {
    const { state } = loaded()
    const second = specIn(DS, 'pie')
    const s = reducer(reducer(state, { type: 'addChart', spec: second }), {
      type: 'reorderCharts', ids: [second.id],
    })
    expect(s.charts).toHaveLength(2)
  })
})

// src/data-flow/__tests__/dataset.test.ts
//
// Normalization and validation. The rule these guard is that nothing happens to
// somebody's data without a record of it, and nothing is invented to fill a gap.

import { describe, it, expect } from 'vitest'
import { parseDelimited } from '../data/parseDelimited.js'
import { inferFields } from '../data/inferFieldTypes.js'
import { normalizeDataset } from '../data/normalizeDataset.js'
import { validateDataset } from '../data/validateDataset.js'
import type { Dataset } from '../types/dataset.js'

const build = (csv: string, name = 'test'): { ds: Dataset; ragged: number[] } => {
  const t = parseDelimited(csv)
  const fields = inferFields(t.headers, t.rows)
  return {
    ds: normalizeDataset({
      name, sourceType: 'paste', headers: t.headers, rows: t.rows, fields,
    }),
    ragged: t.raggedRows,
  }
}

describe('normalizing a dataset', () => {
  const { ds } = build([
    'Region,Revenue,Growth,Month',
    'North,"$12,400",12%,2026-01-15',
    'South,$980,4%,2026-02-15',
  ].join('\n'))

  it('keeps the original rows exactly as they arrived', () => {
    expect(ds.originalRows[0]!.Revenue).toBe('$12,400')
    expect(ds.originalRows[0]!.Growth).toBe('12%')
  })

  it('converts the normalized copy', () => {
    expect(ds.normalizedRows[0]!.revenue).toBe(12400)
    expect(ds.normalizedRows[0]!.growth).toBe(12)
  })

  it('records every conversion it made, with a count', () => {
    const currency = ds.transformations.find((t) => t.description.includes('Revenue'))
    expect(currency).toBeTruthy()
    expect(currency!.affectedCount).toBe(2)
    expect(currency!.description).toMatch(/\$12,400/)
    expect(currency!.reversible).toBe(true)
  })

  it('leaves an identifier as text so nothing can sum it', () => {
    const { ds: withId } = build('order_id,Revenue\n1001,$5\n1002,$6')
    expect(withId.normalizedRows[0]!.order_id).toBe('1001')
    expect(typeof withId.normalizedRows[0]!.order_id).toBe('string')
  })

  // Zero is a number somebody might have meant.
  it('leaves an unreadable value empty rather than calling it zero', () => {
    // Enough good values that the column is read as currency in the first
    // place. One bad value in three means it is never typed as a measure at
    // all, so nothing tries to convert it and there is nothing to test.
    const values = ['$100', '$200', '$300', '$400', '$500', '$600', '$700', '$800', 'n/a']
    const csv = ['Region,Revenue', ...values.map((v, i) => `R${i},"${v}"`)].join('\n')
    const { ds: messy } = build(csv)
    expect(messy.fields.find((f) => f.id === 'revenue')!.type).toBe('currency')
    expect(messy.normalizedRows[8]!.revenue).toBeNull()
    expect(messy.normalizedRows.map((r) => r.revenue)).not.toContain(0)
  })

  it('drops a wholly blank row and says how many', () => {
    const { ds: blanks } = build('a,b\n1,2\n,\n3,4')
    expect(blanks.rowCount).toBe(2)
    const t = blanks.transformations.find((x) => x.type === 'remove-empty-row')
    expect(t!.affectedCount).toBe(1)
  })
})

describe('what validation says', () => {
  const titles = (ds: Dataset, ragged: number[] = []) =>
    validateDataset(ds, ragged).map((w) => w.title)

  it('calls an empty dataset an error and stops there', () => {
    const { ds } = build('a,b\n')
    const w = validateDataset(ds)
    expect(w[0]!.severity).toBe('error')
    expect(w).toHaveLength(1)
  })

  it('notices two columns sharing a name', () => {
    const { ds } = build('Region,Region\nNorth,South')
    expect(titles(ds)).toContain('Two columns share a name')
  })

  it('reports a ragged row without dropping it', () => {
    const { ds, ragged } = build('a,b,c\n1,2,3\n4,5')
    expect(titles(ds, ragged)).toContain('Some rows have the wrong number of values')
    expect(ds.rowCount).toBe(2)
  })

  it('names the field and the count when values will not convert', () => {
    const values = ['$100', '$200', '$300', '$400', '$500', '$600', '$700', '$800', 'n/a', 'oops']
    const csv = ['Region,Revenue', ...values.map((v, i) => `R${i},"${v}"`)].join('\n')
    const { ds } = build(csv)
    const w = validateDataset(ds).find((x) => x.title.includes('could not be read'))
    expect(w!.affectedRows).toBe(2)
    expect(w!.affectedFields).toEqual(['revenue'])
  })

  it('flags identifiers so nobody expects to sum them', () => {
    const { ds } = build('order_id,Revenue\n1001,$5\n1002,$6')
    expect(titles(ds)).toContain('Some columns look like identifiers')
  })

  it('says so when there is no measure at all', () => {
    const { ds } = build('Region,City\nNorth,Leeds\nSouth,Bath')
    expect(titles(ds)).toContain('Nothing here looks like a number to measure')
  })

  it('warns about a category with too many distinct values', () => {
    const rows = Array.from({ length: 60 }, (_, i) => `id${i},1`).join('\n')
    const { ds } = build(`Label,Value\n${rows}`)
    expect(titles(ds).some((t) => /too many distinct values/.test(t))).toBe(true)
  })

  it('warns about a very large dataset rather than refusing it', () => {
    const rows = Array.from({ length: 5100 }, (_, i) => `North,${i}`).join('\n')
    const { ds } = build(`Region,Value\n${rows}`)
    const w = validateDataset(ds).find((x) => x.title.includes('a lot of rows'))
    expect(w!.severity).toBe('warning')
  })

  it('counts duplicate rows as information, not a fault', () => {
    const { ds } = build('Region,Value\nNorth,1\nNorth,1\nSouth,2')
    const w = validateDataset(ds).find((x) => x.title === 'Some rows are identical')
    expect(w!.severity).toBe('info')
    expect(w!.affectedRows).toBe(1)
  })

  it('puts the worst first', () => {
    const { ds } = build('Region,Region\nNorth,South')
    const w = validateDataset(ds)
    const rank = { error: 0, warning: 1, info: 2 }
    for (let i = 1; i < w.length; i++) {
      expect(rank[w[i]!.severity]).toBeGreaterThanOrEqual(rank[w[i - 1]!.severity])
    }
  })
})

// src/data-flow/__tests__/structured.test.ts
//
// JSON and spreadsheet ingestion. The rules these guard: every format arrives as
// the same table, nothing is guessed when the input is ambiguous, and nothing
// formula-shaped survives as something a spreadsheet would execute.

import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import { parseJson, parseXlsx, safeCell } from '../data/parseStructured.js'

describe('reading JSON', () => {
  it('takes an array of records as a table', () => {
    const t = parseJson('[{"region":"North","revenue":10},{"region":"South","revenue":20}]')
    expect(t.headers).toEqual(['region', 'revenue'])
    expect(t.rows).toEqual([['North', '10'], ['South', '20']])
  })

  it('unwraps an object with one array inside it', () => {
    const t = parseJson('{"meta":{"page":1},"data":[{"a":1},{"a":2}]}')
    expect(t.headers).toEqual(['a'])
    expect(t.rows).toHaveLength(2)
  })

  // Refusing is the honest answer: picking one would be a guess presented as a
  // reading of the file.
  it('refuses to choose when there are two arrays', () => {
    expect(() => parseJson('{"rows":[{"a":1}],"errors":[{"b":2}]}'))
      .toThrow(/more than one array/)
  })

  it('treats an array of plain values as one column', () => {
    const t = parseJson('[1,2,3]')
    expect(t.headers).toEqual(['value'])
    expect(t.rows).toEqual([['1'], ['2'], ['3']])
  })

  it('keeps a nested object visible as text rather than dropping it', () => {
    const t = parseJson('[{"name":"a","tags":["x","y"]}]')
    expect(t.rows[0]![1]).toBe('["x","y"]')
  })

  it('takes the union of keys so a missing field does not shorten the table', () => {
    const t = parseJson('[{"a":1},{"b":2}]')
    expect(t.headers).toEqual(['a', 'b'])
    expect(t.rows).toEqual([['1', ''], ['', '2']])
    expect(t.raggedRows).toEqual([0, 1])
  })

  it('says what is wrong with unparseable text instead of returning nothing', () => {
    expect(() => parseJson('{oops')).toThrow(/not valid JSON/)
  })

  it('calls a bare object what it is', () => {
    expect(() => parseJson('{"a":1}')).toThrow(/not a list of records/)
  })

  it('returns an empty table for an empty array', () => {
    const t = parseJson('[]')
    expect(t.rows).toEqual([])
    expect(t.headers).toEqual([])
  })
})

describe('defusing formulas', () => {
  // The risk is not this application, which evaluates nothing. It is the CSV
  // somebody exports and opens in Excel.
  it.each(['=1+1', '+A1', '-2+3', '@SUM(A1)', '=cmd|\'/c calc\'!A1'])(
    'prefixes %s so a spreadsheet reads it as text', (v) => {
      expect(safeCell(v)).toBe(`'${v}`)
    })

  it('leaves ordinary values alone', () => {
    expect(safeCell('North')).toBe('North')
    expect(safeCell(1200)).toBe('1200')
    expect(safeCell('$12,400')).toBe('$12,400')
  })

  it('reads an empty cell as empty text, not the word null', () => {
    expect(safeCell(null)).toBe('')
    expect(safeCell(undefined)).toBe('')
  })

  it('carries a date through as a normalized string', () => {
    expect(safeCell(new Date('2026-01-15T00:00:00Z'))).toBe('2026-01-15T00:00:00.000Z')
  })

  it('defuses a formula that arrives inside JSON', () => {
    const t = parseJson('[{"note":"=HYPERLINK(\\"http://x\\")"}]')
    expect(t.rows[0]![0]!.startsWith("'=")).toBe(true)
  })
})

describe('reading a spreadsheet', () => {
  const workbook = (rows: unknown[][], name = 'Sheet1'): ArrayBuffer => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name)
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  }

  it('reads the first row as headers and the rest as rows', () => {
    const t = parseXlsx(workbook([['Region', 'Revenue'], ['North', 1200], ['South', 980]]))
    expect(t.headers).toEqual(['Region', 'Revenue'])
    expect(t.rows).toEqual([['North', '1200'], ['South', '980']])
  })

  it('names every sheet so the interface can say which one it read', () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a'], ['1']]), 'First')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['b'], ['2']]), 'Second')
    const t = parseXlsx(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
    expect(t.sheetNames).toEqual(['First', 'Second'])
    expect(t.headers).toEqual(['a'])
  })

  // header:1 rather than objects keyed by the header row, so two columns called
  // the same thing stay two columns and validation can warn about them.
  it('keeps a duplicate header visible instead of collapsing two columns', () => {
    const t = parseXlsx(workbook([['Region', 'Region'], ['North', 'South']]))
    expect(t.headers).toEqual(['Region', 'Region'])
    expect(t.rows[0]).toEqual(['North', 'South'])
  })

  it('defuses a formula-shaped cell value', () => {
    const t = parseXlsx(workbook([['Note'], ['=1+1']]))
    expect(t.rows[0]![0]).toBe("'=1+1")
  })

  // A worksheet declares its own extent, so a row with nothing in the last
  // column has an empty cell there rather than a missing one. Padding it to the
  // grid width is reading the file, not guessing — and it is why this parser
  // never reports a ragged row while the delimited one does.
  it('pads a short row to the grid the file declares', () => {
    const t = parseXlsx(workbook([['a', 'b', 'c'], ['1', '2']]))
    expect(t.rows).toEqual([['1', '2', '']])
    expect(t.raggedRows).toEqual([])
  })

  // The case that does go wrong: data past the last header. The header row is
  // padded too, so it arrives as an unnamed column, which validation warns about.
  it('leaves a column past the last header unnamed rather than dropping it', () => {
    const t = parseXlsx(workbook([['a', 'b'], ['1', '2', '3']]))
    expect(t.headers).toEqual(['a', 'b', ''])
    expect(t.rows[0]).toEqual(['1', '2', '3'])
  })
})

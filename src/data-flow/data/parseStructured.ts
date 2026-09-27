// src/data-flow/data/parseStructured.ts
//
// JSON and spreadsheets, reduced to the same table the delimited parser makes.
//
// ── Everything becomes headers and rows ──────────────────────────────────────
//
// Four input formats, one shape out. Type inference, normalization and
// validation then have one thing to understand instead of four, and adding a
// fifth format later means writing a parser rather than teaching three other
// modules about it.
//
// ── Spreadsheet formulas are never executed ──────────────────────────────────
//
// A cell can contain `=cmd|'/c calc'!A1`, which some spreadsheet applications
// will run on open. This reads values only, and any string that starts like a
// formula is prefixed so nothing downstream — including an exported CSV a
// person opens in Excel — can be talked into executing it.

import * as XLSX from 'xlsx'

export interface ParsedTable {
  headers: string[]
  rows: string[][]
  delimiter: string
  raggedRows: number[]
}

/** Characters that make a spreadsheet treat a cell as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/

/**
 * A value as text, with anything formula-shaped defused.
 *
 * The leading apostrophe is the spreadsheet convention for "this is text", and
 * it survives a round trip through CSV into Excel, which is where the risk
 * actually lives: not in this application, which never evaluates anything, but
 * in the file somebody exports and opens somewhere that does.
 */
export function safeCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString()
  const s = String(value)
  return FORMULA_START.test(s) ? `'${s}` : s
}

/**
 * JSON, as a table.
 *
 * Accepts an array of objects, or an object with a single array inside it —
 * which is what most APIs return, and asking somebody to unwrap it by hand
 * before pasting would be a strange thing to demand.
 */
export function parseJson(text: string): ParsedTable {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (e) {
    throw new Error(`That is not valid JSON: ${(e as Error).message}`)
  }

  let rows: unknown[] | null = null
  if (Array.isArray(parsed)) {
    rows = parsed
  } else if (parsed && typeof parsed === 'object') {
    // The common API shape: { data: [...] }, { results: [...] }, { items: [...] }.
    const arrays = Object.values(parsed as Record<string, unknown>)
      .filter((v): v is unknown[] => Array.isArray(v))
    if (arrays.length === 1) rows = arrays[0]!
    else if (arrays.length > 1) {
      throw new Error(
        'That JSON object contains more than one array, so it is not clear which is the data. '
        + 'Paste the array itself.')
    }
  }

  if (!rows) {
    throw new Error('That JSON is not a list of records, so there are no rows to chart.')
  }
  if (rows.length === 0) {
    return { headers: [], rows: [], delimiter: 'json', raggedRows: [] }
  }

  const objects = rows.filter((r): r is Record<string, unknown> =>
    r !== null && typeof r === 'object' && !Array.isArray(r))

  if (objects.length === 0) {
    // An array of primitives is still data: one column of values.
    return {
      headers: ['value'],
      rows: rows.map((v) => [safeCell(v)]),
      delimiter: 'json',
      raggedRows: [],
    }
  }

  // Union of keys in order of first appearance, so a record missing a field
  // does not shorten the table and a later field is not lost.
  const headers: string[] = []
  for (const o of objects) {
    for (const k of Object.keys(o)) if (!headers.includes(k)) headers.push(k)
  }

  const ragged: number[] = []
  const out = objects.map((o, i) => {
    if (Object.keys(o).length !== headers.length) ragged.push(i)
    return headers.map((h) => {
      const v = o[h]
      // A nested object or array has no place in a cell. Kept as JSON so it is
      // visible rather than dropped, and it will read as text.
      if (v !== null && typeof v === 'object') return safeCell(JSON.stringify(v))
      return safeCell(v)
    })
  })

  return { headers, rows: out, delimiter: 'json', raggedRows: ragged }
}

/**
 * The first sheet of a workbook, as a table.
 *
 * First sheet only for now, and the caller is told which sheets existed so the
 * interface can say "read Sheet1 of 3" rather than silently picking one.
 */
export function parseXlsx(data: ArrayBuffer): ParsedTable & { sheetNames: string[] } {
  const wb = XLSX.read(data, { type: 'array', cellDates: true })
  const sheetNames = wb.SheetNames ?? []
  if (sheetNames.length === 0) {
    throw new Error('That workbook has no sheets in it.')
  }

  const sheet = wb.Sheets[sheetNames[0]!]
  if (!sheet) throw new Error(`The sheet ${sheetNames[0]} could not be read.`)

  // `header: 1` gives rows of raw values rather than objects keyed by the first
  // row, which keeps a duplicate header visible instead of silently collapsing
  // two columns into one.
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1, raw: false, defval: '', blankrows: false,
  })

  if (grid.length === 0) {
    return { headers: [], rows: [], delimiter: 'xlsx', raggedRows: [], sheetNames }
  }

  const headers = (grid[0] ?? []).map((h) => safeCell(h).trim())
  const rows = grid.slice(1).map((r) => (r ?? []).map(safeCell))

  // No ragged rows, and not because none were looked for: a worksheet is a
  // rectangular grid. The file declares its own extent (`!ref` = A1:C2), so a
  // row with nothing in column C has an empty C, not a missing one, and
  // `defval` fills it to the declared width. Ragged-ness is a property of
  // delimited text, where a row is however long its separators say.
  //
  // A column of data past the last header is the case that does go wrong here,
  // and it is caught: the header row is padded too, so the extra column arrives
  // unnamed and validation says so.
  return { headers, rows, delimiter: 'xlsx', raggedRows: [], sheetNames }
}

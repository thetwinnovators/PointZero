// src/data-flow/data/parseDelimited.ts
//
// CSV and TSV, parsed properly rather than split on a comma.
//
// ── Why this is not `text.split(',')` ────────────────────────────────────────
//
// Real exported data contains commas inside quoted fields, quotes inside quoted
// fields written as doubled quotes, and newlines inside quoted fields. A split
// mangles all three silently: the row count comes out right, the columns shift,
// and nobody notices until a chart is wrong. Nothing downstream can recover
// from it, because by then the damage looks like data.
//
// ── The delimiter is detected, not assumed ───────────────────────────────────
//
// Somebody pasting from a spreadsheet gets tabs; somebody pasting from a CSV
// gets commas; somebody pasting from a European export gets semicolons. Asking
// which is a question they should not have to answer about their own clipboard.

export interface ParsedTable {
  headers: string[]
  rows: string[][]
  /** What the delimiter turned out to be, so the UI can say what it assumed. */
  delimiter: string
  /** Rows whose length did not match the header. Kept, never dropped: a ragged
   *  row is a fact about the file and the reader decides what it means. */
  raggedRows: number[]
}

const CANDIDATES = [',', '\t', ';', '|'] as const

/**
 * Which delimiter this text uses.
 *
 * Decided by which one splits the first few lines into the same number of
 * fields most consistently — not by which is most common, because a text column
 * full of commas beats a real tab delimiter on raw count every time.
 */
export function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 10)
  if (lines.length === 0) return ','

  let best = ','
  let bestScore = -1
  for (const d of CANDIDATES) {
    const counts = lines.map((l) => splitLine(l, d).length)
    const first = counts[0]!
    if (first < 2) continue
    // Consistent across lines and more than one column: that is a delimiter.
    const consistent = counts.filter((c) => c === first).length / counts.length
    const score = consistent * 10 + Math.min(first, 20) / 20
    if (score > bestScore) { bestScore = score; best = d }
  }
  return best
}

/** One line, respecting quotes. Used only for detection, where embedded
 *  newlines cannot appear because the text has already been split. */
function splitLine(line: string, delimiter: string): string[] {
  const out: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') { field += '"'; i++ } else { quoted = false }
      } else field += c
      continue
    }
    if (c === '"') { quoted = true; continue }
    if (c === delimiter) { out.push(field); field = ''; continue }
    field += c
  }
  out.push(field)
  return out
}

/**
 * The whole text, as a table.
 *
 * A single pass over the characters rather than a split into lines first,
 * because a quoted field may contain the newline that a line split would
 * treat as the end of a record.
 */
export function parseDelimited(text: string, delimiter?: string): ParsedTable {
  const d = delimiter ?? detectDelimiter(text)
  const records: string[][] = []
  let field = ''
  let record: string[] = []
  let quoted = false

  const endField = () => { record.push(field); field = '' }
  const endRecord = () => {
    endField()
    // A trailing newline produces one empty field, which is not a record.
    if (!(record.length === 1 && record[0] === '')) records.push(record)
    record = []
  }

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else { quoted = false }
      } else field += c
      continue
    }
    if (c === '"' && field === '') { quoted = true; continue }
    if (c === d) { endField(); continue }
    if (c === '\r') continue
    if (c === '\n') { endRecord(); continue }
    field += c
  }
  if (field !== '' || record.length > 0) endRecord()

  if (records.length === 0) {
    return { headers: [], rows: [], delimiter: d, raggedRows: [] }
  }

  const headers = (records[0] ?? []).map((h) => h.trim())
  const rows = records.slice(1)
  const ragged: number[] = []
  rows.forEach((r, i) => { if (r.length !== headers.length) ragged.push(i) })

  return { headers, rows, delimiter: d, raggedRows: ragged }
}

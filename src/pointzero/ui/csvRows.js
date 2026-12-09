// src/pointzero/ui/csvRows.js — a CSV file's rows, for the file viewer (DocLayout).

/** A CSV's rows (quoted fields, commas and new lines in quotes), at most `max`. */
export function csvRows(text, max = 2000) {
  const rows = []
  let row = [], cell = '', q = false
  const s = String(text ?? '').replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length && rows.length < max; i += 1) {
    const c = s[i]
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i += 1 } else if (c === '"') q = false; else cell += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i += 1
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  if ((cell || row.length) && rows.length < max) { row.push(cell); rows.push(row) }
  return rows
}

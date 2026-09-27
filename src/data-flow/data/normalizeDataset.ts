// src/data-flow/data/normalizeDataset.ts
//
// Turning a parsed table into a dataset, with a record of what was done to it.
//
// ── Nothing happens silently ─────────────────────────────────────────────────
//
// Every conversion produces a `DataTransformation` saying what changed, how
// many values it touched, and whether it can be undone. A tool that quietly
// turns "$12,400" into 12400 is doing the right thing; a tool that does it
// without saying so is one nobody can check, and the first time it guesses
// wrong the number is simply wrong with no way to find out why.
//
// ── A value that will not convert stays null, and is counted ────────────────
//
// Not zero. Zero is a number somebody might have meant, and a chart that plots
// failed conversions as zero reports a fact that is not in the data.

import { toNumber, toDate, type DataField } from './inferFieldTypes.js'
import type {
  Dataset, DataTransformation, DatasetSourceType,
} from '../types/dataset.js'

let seq = 0
const id = (prefix: string): string => `${prefix}_${Date.now().toString(36)}_${(seq++).toString(36)}`

const now = (): string => new Date().toISOString()

const note = (
  type: DataTransformation['type'],
  description: string,
  extra: Partial<DataTransformation> = {},
): DataTransformation => ({
  id: id('tr'),
  type,
  description,
  createdAt: now(),
  createdBy: 'system',
  reversible: true,
  ...extra,
})

/** The value for one cell, converted to whatever its field's type says. */
export function normalizeValue(raw: unknown, field: DataField): unknown {
  if (raw === null || raw === undefined) return null
  const s = typeof raw === 'string' ? raw.trim() : raw
  if (s === '') return null

  switch (field.type) {
    case 'number':
    case 'currency':
    case 'percentage':
      return toNumber(s)
    case 'date': {
      const d = toDate(s)
      return d ? d.toISOString() : null
    }
    case 'boolean': {
      const t = String(s).trim().toLowerCase()
      if (['true', 'yes', 'y', '1'].includes(t)) return true
      if (['false', 'no', 'n', '0'].includes(t)) return false
      return null
    }
    // Identifiers stay as text on purpose. An order number that becomes a
    // number is one `sum()` away from being nonsense.
    case 'identifier':
      return String(s)
    default:
      return String(s)
  }
}

export interface NormalizeInput {
  name: string
  sourceType: DatasetSourceType
  sourceFileName?: string
  headers: string[]
  rows: string[][]
  fields: DataField[]
}

/**
 * A parsed table, as a dataset.
 *
 * Rows that are entirely blank are removed — they are an artefact of how
 * spreadsheets export, not data — and the removal is recorded with a count.
 * Nothing else is dropped.
 */
export function normalizeDataset(input: NormalizeInput): Dataset {
  const { headers, rows, fields } = input
  const transformations: DataTransformation[] = []

  const isBlankRow = (r: string[]): boolean =>
    r.every((c) => c === null || c === undefined || String(c).trim() === '')

  const kept = rows.filter((r) => !isBlankRow(r))
  const removed = rows.length - kept.length
  if (removed > 0) {
    transformations.push(note('remove-empty-row',
      `Removed ${removed} row${removed === 1 ? '' : 's'} with no values in any column.`,
      { affectedCount: removed }))
  }

  const originalRows = kept.map((r) => {
    const o: Record<string, unknown> = {}
    headers.forEach((h, i) => { o[h] = r[i] ?? '' })
    return o
  })

  // Counted per field so the record can say how much was converted rather than
  // that conversion happened.
  const converted = new Map<string, number>()
  const failed = new Map<string, number>()

  const normalizedRows = originalRows.map((row) => {
    const o: Record<string, unknown> = {}
    for (const f of fields) {
      const raw = row[f.originalName]
      const value = normalizeValue(raw, f)
      o[f.id] = value
      const wasText = typeof raw === 'string' && raw.trim() !== ''
      if (wasText && value === null) {
        failed.set(f.id, (failed.get(f.id) ?? 0) + 1)
      } else if (wasText && typeof value !== 'string') {
        converted.set(f.id, (converted.get(f.id) ?? 0) + 1)
      }
    }
    return o
  })

  for (const f of fields) {
    const c = converted.get(f.id) ?? 0
    if (c === 0) continue
    const what =
      f.type === 'currency' ? 'currency text such as "$12,400" into the number 12400'
      : f.type === 'percentage' ? 'percentage text such as "45%" into the number 45'
      : f.type === 'date' ? 'date text into a normalized date'
      : f.type === 'boolean' ? 'yes and no values into true and false'
      : 'text into numbers'
    transformations.push(note('format-normalization',
      `Converted ${c} value${c === 1 ? '' : 's'} in ${f.name}: ${what}.`,
      { inputFields: [f.id], outputFields: [f.id], affectedCount: c }))
  }

  return {
    id: id('ds'),
    name: input.name,
    sourceType: input.sourceType,
    ...(input.sourceFileName ? { sourceFileName: input.sourceFileName } : {}),
    originalRows,
    normalizedRows,
    fields,
    transformations,
    warnings: [],
    rowCount: normalizedRows.length,
    createdAt: now(),
    updatedAt: now(),
  }
}

/** Values that would not convert, per field. Used by validation to warn, and
 *  kept here because normalization is what knows. */
export function countUnconvertible(ds: Dataset): Map<string, number> {
  const out = new Map<string, number>()
  for (const f of ds.fields) {
    if (!['number', 'currency', 'percentage', 'date', 'boolean'].includes(f.type)) continue
    let n = 0
    ds.originalRows.forEach((row, i) => {
      const raw = row[f.originalName]
      const had = typeof raw === 'string' && raw.trim() !== ''
      if (had && ds.normalizedRows[i]?.[f.id] === null) n += 1
    })
    if (n > 0) out.set(f.id, n)
  }
  return out
}

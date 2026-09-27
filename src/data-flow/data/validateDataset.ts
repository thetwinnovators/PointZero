// src/data-flow/data/validateDataset.ts
//
// What is wrong with this data, said before anything is drawn from it.
//
// ── Warnings do not block; errors do ─────────────────────────────────────────
//
// Almost everything here is a warning. Data is usually imperfect and refusing
// to chart it would make the feature useless — the point is that the reader
// knows what they are looking at. An error is reserved for the cases where
// there is genuinely nothing to draw, or where drawing it would state something
// false.
//
// ── Every warning names what it affects ──────────────────────────────────────
//
// A warning that says "some dates could not be read" is a shrug. One that says
// which field and how many rows is something somebody can act on, and is the
// difference between a reader fixing their data and ignoring the panel.

import type { Dataset, DatasetWarning } from '../types/dataset.js'
import { countUnconvertible } from './normalizeDataset.js'
import { toNumber } from './inferFieldTypes.js'

/** Past this, a browser rendering every point becomes the bottleneck. Not a
 *  refusal — a warning, with aggregation offered. */
export const LARGE_ROW_COUNT = 5000

/** A pie beyond this many slices is a colour-matching exercise, not a chart. */
export const MAX_PIE_SLICES = 7

/** Beyond this, a category axis is unreadable and grouping is the real answer. */
export const HIGH_CARDINALITY = 50

let seq = 0
const warn = (
  severity: DatasetWarning['severity'],
  title: string,
  description: string,
  extra: Partial<DatasetWarning> = {},
): DatasetWarning => ({
  id: `w_${(seq++).toString(36)}`,
  severity, title, description, ...extra,
})

/**
 * Everything worth saying about a dataset before it is charted.
 *
 * Ordered by severity so the panel reads worst-first without the caller
 * sorting it.
 */
export function validateDataset(ds: Dataset, raggedRows: number[] = []): DatasetWarning[] {
  const out: DatasetWarning[] = []

  if (ds.rowCount === 0) {
    out.push(warn('error', 'There is no data here',
      'The file or pasted text contained headers or nothing at all, but no rows to chart.'))
    return out
  }

  if (ds.fields.length === 0) {
    out.push(warn('error', 'No columns were found',
      'Nothing in the input looked like a header row, so there are no fields to map to a chart.'))
    return out
  }

  // ── Headers ──
  const unnamed = ds.fields.filter((f) => f.originalName.trim() === '')
  if (unnamed.length > 0) {
    out.push(warn('warning', 'Some columns have no name',
      `${unnamed.length} column${unnamed.length === 1 ? ' has' : 's have'} an empty header. `
      + 'They can still be charted, but nothing will label them.',
      { affectedFields: unnamed.map((f) => f.id) }))
  }

  const seen = new Map<string, number>()
  for (const f of ds.fields) {
    const k = f.name.toLowerCase()
    seen.set(k, (seen.get(k) ?? 0) + 1)
  }
  const duplicated = [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k)
  if (duplicated.length > 0) {
    out.push(warn('warning', 'Two columns share a name',
      `${duplicated.join(', ')} appear${duplicated.length === 1 ? 's' : ''} more than once. `
      + 'Selecting one of them for a chart is ambiguous — rename them to tell them apart.',
      { affectedFields: duplicated }))
  }

  // ── Rows ──
  if (raggedRows.length > 0) {
    out.push(warn('warning', 'Some rows have the wrong number of values',
      `${raggedRows.length} row${raggedRows.length === 1 ? '' : 's'} did not have one value per `
      + 'column. Nothing was dropped; the missing cells are empty and the extra ones are ignored.',
      { affectedRows: raggedRows.length }))
  }

  const fingerprint = (r: Record<string, unknown>): string =>
    ds.fields.map((f) => String(r[f.id] ?? '')).join('\u0001')
  const counts = new Map<string, number>()
  for (const r of ds.normalizedRows) {
    const k = fingerprint(r)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const duplicateRows = [...counts.values()].filter((n) => n > 1).reduce((a, n) => a + n - 1, 0)
  if (duplicateRows > 0) {
    out.push(warn('info', 'Some rows are identical',
      `${duplicateRows} row${duplicateRows === 1 ? ' is a duplicate' : 's are duplicates'} of `
      + 'another. They are kept — a repeated row is sometimes real — but a total will count them twice.',
      { affectedRows: duplicateRows }))
  }

  // ── Values that would not convert ──
  for (const [fieldId, n] of countUnconvertible(ds)) {
    const f = ds.fields.find((x) => x.id === fieldId)!
    out.push(warn('warning', `Some values in ${f.name} could not be read`,
      `${n} value${n === 1 ? '' : 's'} did not parse as ${f.type} and are empty in the chart. `
      + 'They are left blank rather than counted as zero, because zero is a number somebody '
      + 'might have meant.',
      { affectedFields: [fieldId], affectedRows: n }))
  }

  // ── Missing values ──
  for (const f of ds.fields) {
    const missing = ds.normalizedRows.filter((r) => r[f.id] === null).length
    if (missing === 0) continue
    const share = missing / ds.rowCount
    if (share >= 0.5) {
      out.push(warn('warning', `${f.name} is mostly empty`,
        `${Math.round(share * 100)}% of rows have no value. Charting it will show gaps rather `
        + 'than a trend.',
        { affectedFields: [f.id], affectedRows: missing }))
    }
  }

  // ── Shapes that make a chart misleading ──
  for (const f of ds.fields) {
    // Category or dimension. A label column with sixty distinct values infers
    // as a dimension rather than a category — too many values to be one — and
    // is exactly as unplottable, so checking only categories missed the case
    // the warning exists for.
    if (f.role !== 'category' && f.role !== 'dimension') continue
    if ((f.uniqueCount ?? 0) > HIGH_CARDINALITY) {
      out.push(warn('warning', `${f.name} has too many distinct values to plot directly`,
        `${f.uniqueCount} different values. A bar or pie per value is unreadable — group them, `
        + 'or chart the top few and label the rest as other.',
        { affectedFields: [f.id] }))
    }
  }

  const identifiers = ds.fields.filter((f) => f.role === 'identifier')
  if (identifiers.length > 0) {
    out.push(warn('info', 'Some columns look like identifiers',
      `${identifiers.map((f) => f.name).join(', ')} look like reference numbers rather than `
      + 'quantities, so they are not offered as measures. Summing them would produce a number '
      + 'that means nothing. Change the type if that reading is wrong.',
      { affectedFields: identifiers.map((f) => f.id) }))
  }

  // ── A column that nearly became a number ──
  //
  // The most confusing thing this feature can show: a column of numbers sitting
  // in the "text" row of the summary with nothing saying why. It happens when
  // one value in ten will not parse, which is below the threshold to type the
  // column as a measure — and from the outside it looks like FlowAgent simply
  // failed to notice a numeric column.
  for (const f of ds.fields) {
    if (f.type !== 'string' && f.type !== 'category') continue
    const values = ds.originalRows
      .map((r) => r[f.originalName])
      .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    if (values.length < 3) continue
    const numeric = values.filter((v) => toNumber(v) !== null)
    const share = numeric.length / values.length
    if (share < 0.5 || share === 1) continue
    const offenders = values.filter((v) => toNumber(v) === null).slice(0, 3)
    out.push(warn('warning', `${f.name} is mostly numbers but is being treated as text`,
      `${numeric.length} of ${values.length} values are numbers, which is not enough to read the `
      + `whole column as one. ${offenders.length === 1 ? 'The value' : 'Values'} `
      + `${offenders.map((v) => `"${v}"`).join(', ')} ${offenders.length === 1 ? 'is' : 'are'} `
      + 'what stopped it. Correct or clear them and read it again to chart this as a quantity.',
      { affectedFields: [f.id], affectedRows: values.length - numeric.length }))
  }

  if (!ds.fields.some((f) => f.role === 'measure')) {
    out.push(warn('warning', 'Nothing here looks like a number to measure',
      'No column was read as a quantity, so most charts have nothing to plot. A count of rows '
      + 'by category still works, and changing a column type may be what is needed.'))
  }

  if (ds.rowCount > LARGE_ROW_COUNT) {
    out.push(warn('warning', 'This is a lot of rows to draw at once',
      `${ds.rowCount.toLocaleString()} rows. Drawing every one will be slow and mostly `
      + 'illegible — grouping or sampling will read better, and any sampling will be shown.',
      { affectedRows: ds.rowCount }))
  }

  const rank = { error: 0, warning: 1, info: 2 }
  return out.sort((a, b) => rank[a.severity] - rank[b.severity])
}

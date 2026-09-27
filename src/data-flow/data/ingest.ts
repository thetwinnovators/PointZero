// src/data-flow/data/ingest.ts
//
// One call from what somebody handed over to a dataset with warnings on it.
//
// ── The limits are here because this is the only door ────────────────────────
//
// Every path into Data Flow goes through this file: paste, drop, file picker.
// So the size limit, the accepted types and the filename handling live here and
// nowhere else, and there is one place to read to know what can get in.
//
// ── The filename is never a path ─────────────────────────────────────────────
//
// A browser `File.name` cannot contain a directory in practice, but it is
// attacker-influenced text that ends up in a title, an export filename and a
// stored record. It is reduced to a basename with no separators and no control
// characters before any of that, because the cost of being wrong once is worse
// than the cost of doing it always.

import { parseDelimited } from './parseDelimited.js'
import { parseJson, parseXlsx } from './parseStructured.js'
import { inferFields } from './inferFieldTypes.js'
import { normalizeDataset } from './normalizeDataset.js'
import { validateDataset } from './validateDataset.js'
import type { Dataset, DatasetWarning, DatasetSourceType } from '../types/dataset.js'

/** Past this a browser tab is the bottleneck rather than the parser. Refused
 *  with the actual size in the message, not a generic "too large". */
export const MAX_BYTES = 25 * 1024 * 1024

/** What can be read. A type not on this list is refused by name rather than
 *  attempted and failed halfway through. */
export const ACCEPTED = {
  '.csv': 'delimited',
  '.tsv': 'delimited',
  '.txt': 'delimited',
  '.json': 'json',
  '.xlsx': 'xlsx',
  '.xls': 'xlsx',
} as const

export type SourceFormat = (typeof ACCEPTED)[keyof typeof ACCEPTED]

export const ACCEPT_ATTRIBUTE = Object.keys(ACCEPTED).join(',')

export interface IngestResult {
  dataset: Dataset
  warnings: DatasetWarning[]
  /** How the input was read, so the interface can say "read as TSV" rather than
   *  leaving somebody to wonder why their columns split oddly. */
  format: SourceFormat
  delimiter: string
  /** Present for a workbook: which sheets were in the file. Only the first is
   *  read, and saying so is better than appearing to have read all of them. */
  sheetNames?: string[]
}

/** A basename with no separators, no control characters and no leading dots. */
export function safeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? ''
  const cleaned = base
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/^\.+/, '')
    .trim()
  return cleaned.slice(0, 120) || 'data'
}

/** The extension, lowercased, or '' when there is none. */
const extensionOf = (name: string): string => {
  const i = name.lastIndexOf('.')
  return i === -1 ? '' : name.slice(i).toLowerCase()
}

/** A name for the dataset from the filename: no extension, separators as spaces. */
export function datasetNameFrom(fileName: string): string {
  const base = safeFileName(fileName).replace(/\.[^.]+$/, '')
  return base.replace(/[_-]+/g, ' ').trim() || 'Untitled data'
}

/** JSON or delimited, decided by looking rather than by asking. */
export function looksLikeJson(text: string): boolean {
  const t = text.trimStart()
  return t.startsWith('[') || t.startsWith('{')
}

/**
 * Pasted or typed text, as a dataset.
 *
 * Detects JSON by its first character and otherwise hands it to the delimited
 * parser, which works out the separator by consistency across rows.
 */
export function ingestText(
  text: string,
  name = 'Pasted data',
  sourceType: DatasetSourceType = 'paste',
): IngestResult {
  if (text.trim() === '') {
    throw new Error('There is nothing to read — the text is empty.')
  }
  const bytes = new Blob([text]).size
  if (bytes > MAX_BYTES) {
    throw new Error(`That is ${(bytes / 1024 / 1024).toFixed(1)}MB, past the `
      + `${MAX_BYTES / 1024 / 1024}MB this can read in a browser tab.`)
  }

  const isJson = looksLikeJson(text)
  const table = isJson ? parseJson(text) : parseDelimited(text)
  const fields = inferFields(table.headers, table.rows)
  const dataset = normalizeDataset({
    name, sourceType, headers: table.headers, rows: table.rows, fields,
  })

  return {
    dataset,
    warnings: validateDataset(dataset, table.raggedRows),
    format: isJson ? 'json' : 'delimited',
    delimiter: table.delimiter,
  }
}

/**
 * A file, as a dataset.
 *
 * Refuses by extension before reading anything, so an unsupported file costs a
 * message rather than a parse that fails in the middle with something unhelpful.
 */
export async function ingestFile(file: File): Promise<IngestResult> {
  const name = safeFileName(file.name)
  const ext = extensionOf(name)
  const format = ACCEPTED[ext as keyof typeof ACCEPTED]

  if (!format) {
    throw new Error(`${ext || 'That file'} is not something this reads. `
      + `It handles ${Object.keys(ACCEPTED).join(', ')}.`)
  }
  if (file.size > MAX_BYTES) {
    throw new Error(`${name} is ${(file.size / 1024 / 1024).toFixed(1)}MB, past the `
      + `${MAX_BYTES / 1024 / 1024}MB this can read in a browser tab.`)
  }
  if (file.size === 0) {
    throw new Error(`${name} is empty.`)
  }

  const datasetName = datasetNameFrom(name)

  if (format === 'xlsx') {
    const table = parseXlsx(await file.arrayBuffer())
    const fields = inferFields(table.headers, table.rows)
    const dataset = normalizeDataset({
      name: datasetName,
      sourceType: 'upload',
      sourceFileName: name,
      headers: table.headers,
      rows: table.rows,
      fields,
    })
    return {
      dataset,
      warnings: validateDataset(dataset, table.raggedRows),
      format,
      delimiter: table.delimiter,
      sheetNames: table.sheetNames,
    }
  }

  const text = await file.text()
  const result = ingestText(text, datasetName, 'upload')
  return {
    ...result,
    dataset: { ...result.dataset, sourceFileName: name },
    // A .json extension that does not contain JSON was read as delimited, and
    // the caller is told what actually happened rather than what was expected.
    format: result.format,
  }
}

/** How the input was read, in a sentence for the interface. */
export function describeRead(r: ReadDescription): string {
  if (r.format === 'json') return 'Read as JSON.'
  if (r.format === 'xlsx') {
    const n = r.sheetNames?.length ?? 1
    return n > 1
      ? `Read the first of ${n} sheets, "${r.sheetNames![0]}".`
      : `Read the sheet "${r.sheetNames?.[0] ?? 'Sheet1'}".`
  }
  const named: Record<string, string> = {
    ',': 'commas', '\t': 'tabs', ';': 'semicolons', '|': 'pipes',
  }
  return `Read as text separated by ${named[r.delimiter] ?? `"${r.delimiter}"`}.`
}

/** The shape `describeRead` needs — less than a full result, so a caller can
 *  describe a read it stored without keeping the rows. */
export interface ReadDescription {
  format: SourceFormat
  delimiter: string
  sheetNames?: string[]
}

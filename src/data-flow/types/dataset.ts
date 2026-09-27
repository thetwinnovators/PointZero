// src/data-flow/types/dataset.ts
//
// What a dataset is once FlowAgent has read it.
//
// ── The original rows are never touched ──────────────────────────────────────
//
// `originalRows` is what arrived. `normalizedRows` is what was made of it.
// Keeping both is the difference between a tool somebody can trust with their
// only copy of something and one they cannot: every transformation is
// reversible because the input to it still exists, and a reader who disagrees
// with a conversion can see what it was before.

import type { DataField } from '../data/inferFieldTypes.js'

export type { DataField, DataFieldType, DataFieldRole } from '../data/inferFieldTypes.js'

export type TransformationType =
  | 'rename-field' | 'convert-type' | 'remove-empty-row' | 'deduplicate'
  | 'filter' | 'sort' | 'group' | 'aggregate' | 'derive-field'
  | 'format-normalization'

export interface DataTransformation {
  id: string
  type: TransformationType
  /** Plain language, and specific. "Converted 3 values in Revenue from text
   *  like $12,400 to the number 12400" beats "normalised currency". */
  description: string
  createdAt: string
  createdBy: 'system' | 'user' | 'ai'
  reversible: boolean
  inputFields?: string[]
  outputFields?: string[]
  /** How many rows or values it touched. A transformation that says what it did
   *  but not how much of the data it did it to is half a record. */
  affectedCount?: number
}

export interface DatasetWarning {
  id: string
  severity: 'info' | 'warning' | 'error'
  title: string
  description: string
  affectedFields?: string[]
  affectedRows?: number
}

export type DatasetSourceType = 'paste' | 'upload' | 'manual' | 'generated'

export interface Dataset {
  id: string
  name: string
  sourceType: DatasetSourceType
  sourceFileName?: string
  /** Exactly what arrived, by header name. Never modified. */
  originalRows: Record<string, unknown>[]
  /** Typed and cleaned, derived from the above. */
  normalizedRows: Record<string, unknown>[]
  fields: DataField[]
  transformations: DataTransformation[]
  warnings: DatasetWarning[]
  rowCount: number
  createdAt: string
  updatedAt: string
}

/** An error blocks rendering; a warning does not. Separated here so no caller
 *  has to remember which severities mean which. */
export const blocks = (w: DatasetWarning): boolean => w.severity === 'error'

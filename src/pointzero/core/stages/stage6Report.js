// src/pointzero/core/stages/stage6Report.js

import { stripFences, extractFirstBlock, repairTruncated } from './parseUtils.js'

function tryParseObject(rawBlock) {
  const trimmed = rawBlock.trim()

  try { return { parsed: JSON.parse(trimmed) } } catch { /* nothing to do: best effort */ }

  const fenceStripped = stripFences(trimmed)
  try { return { parsed: JSON.parse(fenceStripped) } } catch { /* nothing to do: best effort */ }

  const objBlock = extractFirstBlock(fenceStripped, '{')
  if (objBlock) {
    try { return { parsed: JSON.parse(objBlock) } } catch { /* nothing to do: best effort */ }
  }

  // Last resort: repair truncated JSON — small models (3B) often omit the
  // final closing brace when they hit their token limit mid-object.
  const repaired = repairTruncated(fenceStripped)
  if (repaired !== fenceStripped) {
    try { return { parsed: JSON.parse(repaired) } } catch { /* nothing to do: best effort */ }
    const repairedBlock = extractFirstBlock(repaired, '{')
    if (repairedBlock) {
      try { return { parsed: JSON.parse(repairedBlock) } } catch { /* nothing to do: best effort */ }
    }
  }

  return null
}

/**
 * Validate the Stage 6 report structure.
 * @param {any} data
 * @returns {boolean}
 */
function isValidStage6(data) {
  if (!data || typeof data !== 'object') return false
  if (typeof data.conceptTitle !== 'string' || !data.conceptTitle) return false
  if (typeof data.shortSummary !== 'string') return false
  if (!Array.isArray(data.next30Days) || data.next30Days.length === 0) return false
  if (!Array.isArray(data.assumptions)) return false
  return true
}

/**
 * Extract and validate Stage 6: Sprint Report.
 *
 * @param {string} rawBlock  Text between <<<STAGE_6_REPORT>>> and <<<END_STAGE_6>>>
 * @returns {{ data: object | null, status: 'success' | 'parse-failed' | 'model-incomplete' }}
 */
export function extractStage6(rawBlock) {
  if (!rawBlock || !rawBlock.trim()) {
    return { data: null, status: 'parse-failed' }
  }

  const result = tryParseObject(rawBlock)
  if (!result) return { data: null, status: 'parse-failed' }

  const { parsed } = result

  if (!isValidStage6(parsed)) {
    return { data: parsed, status: 'model-incomplete' }
  }

  return { data: parsed, status: 'success' }
}

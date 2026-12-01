// src/pointzero/core/stages/stage3Solutions.js

import { stripFences, extractFirstBlock, repairTruncated, greedyExtractObjects } from './parseUtils.js'

/**
 * Why every `catch {}` below is empty on purpose.
 *
 * A local model is asked for JSON and does not reliably produce it. So this is
 * a cascade: parse it directly, then with code fences stripped, then the first
 * balanced block pulled out by regex, then that block repaired if it was cut
 * off mid-token. Each `catch` means "that strategy did not apply, try the next
 * one" — an error there is the expected outcome for every attempt but the one
 * that works, and reporting it would report nothing but the shape of the
 * cascade.
 *
 * What is NOT swallowed is the cascade running out. When no strategy parses,
 * the caller returns a `parse-failed` or `model-incomplete` status with the raw
 * tail attached, and that reaches the Error Log as `sprint.stage-parse`.
 * The failure that matters is reported once, at the end, rather than four times
 * on the way there.
 */
function tryParseArray(rawBlock) {
  const trimmed = rawBlock.trim()

  try {
    const p = JSON.parse(trimmed)
    if (Array.isArray(p)) return { parsed: p }
  } catch { /* nothing to do: best effort */ }

  const fenceStripped = stripFences(trimmed)
  try {
    const p = JSON.parse(fenceStripped)
    if (Array.isArray(p)) return { parsed: p }
  } catch { /* nothing to do: best effort */ }

  const arrBlock = extractFirstBlock(fenceStripped, '[')
  if (arrBlock) {
    try {
      const p = JSON.parse(arrBlock)
      if (Array.isArray(p)) return { parsed: p }
    } catch { /* nothing to do: best effort */ }
  }

  // Repair truncated JSON
  const repaired = repairTruncated(fenceStripped)
  if (repaired !== fenceStripped) {
    try {
      const p = JSON.parse(repaired)
      if (Array.isArray(p)) return { parsed: p }
    } catch { /* nothing to do: best effort */ }
    const repairedBlock = extractFirstBlock(repaired, '[')
    if (repairedBlock) {
      try {
        const p = JSON.parse(repairedBlock)
        if (Array.isArray(p)) return { parsed: p }
      } catch { /* nothing to do: best effort */ }
    }
  }

  // Greedy extraction: return all complete {…} objects even if array brackets are broken
  const objects = greedyExtractObjects(fenceStripped)
  if (objects.length > 0) return { parsed: objects }

  return null
}

/**
 * Validate a single solution concept entry.
 * @param {any} sc
 * @returns {boolean}
 */
function isValidSolutionConcept(sc) {
  if (!sc || typeof sc !== 'object') return false
  if (typeof sc.id !== 'string' || !sc.id) return false
  if (typeof sc.title !== 'string' || !sc.title) return false
  if (typeof sc.pitch !== 'string') return false
  if (!Array.isArray(sc.addressesPainIds) || sc.addressesPainIds.length === 0) return false
  return true
}

/**
 * Extract and validate Stage 3: Solution Concepts.
 *
 * @param {string} rawBlock  Text between <<<STAGE_3_SOLUTION_CONCEPTS>>> and <<<END_STAGE_3>>>
 * @returns {{ data: object[] | null, status: 'success' | 'parse-failed' | 'model-incomplete' }}
 */
export function extractStage3(rawBlock) {
  if (!rawBlock || !rawBlock.trim()) {
    return { data: null, status: 'parse-failed' }
  }

  const result = tryParseArray(rawBlock)
  if (!result) return { data: null, status: 'parse-failed' }

  const { parsed } = result

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { data: parsed, status: 'model-incomplete' }
  }

  const allValid = parsed.every(isValidSolutionConcept)
  if (!allValid) {
    return { data: parsed, status: 'model-incomplete' }
  }

  return { data: parsed, status: 'success' }
}

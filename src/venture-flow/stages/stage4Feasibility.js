// src/venture-flow/stages/stage4Feasibility.js

import { stripFences, extractFirstBlock, repairTruncated, greedyExtractObjects } from './parseUtils.js'

function tryParseArray(rawBlock) {
  const trimmed = rawBlock.trim()

  try {
    const p = JSON.parse(trimmed)
    if (Array.isArray(p)) return { parsed: p }
  } catch {}

  const fenceStripped = stripFences(trimmed)
  try {
    const p = JSON.parse(fenceStripped)
    if (Array.isArray(p)) return { parsed: p }
  } catch {}

  const arrBlock = extractFirstBlock(fenceStripped, '[')
  if (arrBlock) {
    try {
      const p = JSON.parse(arrBlock)
      if (Array.isArray(p)) return { parsed: p }
    } catch {}
  }

  // Repair truncated JSON
  const repaired = repairTruncated(fenceStripped)
  if (repaired !== fenceStripped) {
    try {
      const p = JSON.parse(repaired)
      if (Array.isArray(p)) return { parsed: p }
    } catch {}
    const repairedBlock = extractFirstBlock(repaired, '[')
    if (repairedBlock) {
      try {
        const p = JSON.parse(repairedBlock)
        if (Array.isArray(p)) return { parsed: p }
      } catch {}
    }
  }

  // Greedy extraction: return all complete {…} objects even if array brackets are broken
  const objects = greedyExtractObjects(fenceStripped)
  if (objects.length > 0) return { parsed: objects }

  return null
}

/**
 * Validate a single feasibility factor entry.
 * @param {any} ff
 * @returns {boolean}
 */
function isValidFactor(ff) {
  if (!ff || typeof ff !== 'object') return false
  if (typeof ff.name !== 'string' || !ff.name) return false
  if (typeof ff.weightPct !== 'number') return false
  if (typeof ff.modelScore !== 'number') return false
  return true
}

/**
 * Normalise factors: ensure userScore is always null (model-only field on first run)
 * and coerce modelScore to a number if the model emitted it as a string.
 * @param {object[]} factors
 * @returns {object[]}
 */
function normaliseFactor(ff) {
  return {
    ...ff,
    modelScore: typeof ff.modelScore === 'number' ? ff.modelScore : Number(ff.modelScore) || null,
    userScore:  null,   // always null on first run — user overrides live in UI state
  }
}

/**
 * Extract and validate Stage 4: Feasibility Matrix.
 *
 * @param {string} rawBlock  Text between <<<STAGE_4_FEASIBILITY_MATRIX>>> and <<<END_STAGE_4>>>
 * @returns {{ data: object[] | null, status: 'success' | 'parse-failed' | 'model-incomplete' }}
 */
export function extractStage4(rawBlock) {
  if (!rawBlock || !rawBlock.trim()) {
    return { data: null, status: 'parse-failed' }
  }

  const result = tryParseArray(rawBlock)
  if (!result) return { data: null, status: 'parse-failed' }

  const { parsed } = result

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { data: parsed, status: 'model-incomplete' }
  }

  const allValid = parsed.every(isValidFactor)
  if (!allValid) {
    return { data: parsed.map(normaliseFactor), status: 'model-incomplete' }
  }

  return { data: parsed.map(normaliseFactor), status: 'success' }
}

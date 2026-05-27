// src/venture-flow/stages/stage5Scorecard.js

import { stripFences, extractFirstBlock, repairTruncated } from './parseUtils.js'

/**
 * Pre-process raw text before JSON parsing to fix known model quirks:
 *
 * 1. compositeScore formula: the model sometimes outputs the calculation
 *    expression rather than just the final number, e.g.
 *    `"compositeScore": (5×25 + ...) / 100 × 10 = 64`
 *    → replace with `"compositeScore": 64`
 *
 * 2. Wrong closer inside scoreAudit inner objects: the model uses `]` to
 *    close an object that was opened with `{`, e.g.
 *    `"mostUncertain": { "name": "...", "whatWouldResolveIt": "..." ]`
 *    → replace the rogue `]` with `}` when it appears directly after a
 *    quoted string value (not inside an array).
 */
function preprocessStage5(s) {
  // Fix 1: compositeScore formula  e.g.  (5×25 + 5×25 + ...) / 100 × 10 = 64
  s = s.replace(
    /"compositeScore"\s*:\s*[^,\n"{}[\]]*?=\s*(\d+(?:\.\d+)?)/g,
    '"compositeScore": $1'
  )

  // Fix 2: wrong closer — "string value" ]  →  "string value" }
  // Only when ] is the next non-whitespace char after a closing string quote
  // AND is immediately followed by whitespace + } (i.e. closing the parent).
  s = s.replace(
    /(:\s*"(?:[^"\\]|\\.)*")\s*\]\s*(\n\s*\})/g,
    '$1 }$2'
  )

  return s
}

function tryParseObject(rawBlock) {
  const trimmed = rawBlock.trim()

  try { return { parsed: JSON.parse(trimmed) } } catch {}

  const fenceStripped = stripFences(trimmed)
  try { return { parsed: JSON.parse(fenceStripped) } } catch {}

  // Pre-process to fix known model quirks (formula, wrong closer)
  const cleaned = preprocessStage5(fenceStripped)
  if (cleaned !== fenceStripped) {
    try { return { parsed: JSON.parse(cleaned) } } catch {}
  }

  const objBlock = extractFirstBlock(cleaned, '{')
  if (objBlock) {
    try { return { parsed: JSON.parse(objBlock) } } catch {}
  }

  // Repair truncated JSON (missing closing brace)
  const repaired = repairTruncated(cleaned)
  if (repaired !== cleaned) {
    try { return { parsed: JSON.parse(repaired) } } catch {}
    const repairedBlock = extractFirstBlock(repaired, '{')
    if (repairedBlock) {
      try { return { parsed: JSON.parse(repairedBlock) } } catch {}
    }
  }

  return null
}

const EXPECTED_PILLARS = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']

/**
 * Validate the scorecard structure.
 * @param {any} data
 * @returns {boolean}
 */
function isValidScorecard(data) {
  if (!data || typeof data !== 'object') return false
  if (typeof data.compositeScore !== 'number') return false
  if (data.compositeScore < 0 || data.compositeScore > 100) return false
  if (!data.pillars || typeof data.pillars !== 'object') return false
  // At least 3 of the 5 expected pillars present
  const presentPillars = EXPECTED_PILLARS.filter((p) => data.pillars[p])
  if (presentPillars.length < 3) return false
  return true
}

/**
 * Cap compositeScore at 88 to enforce honesty constraint from the prompt.
 * @param {object} data
 * @returns {object}
 */
function enforceScoreCap(data) {
  if (!data) return data
  const score = typeof data.compositeScore === 'number' ? data.compositeScore : null
  if (score !== null && score > 88) {
    return { ...data, compositeScore: 88 }
  }
  return data
}

/**
 * Extract and validate Stage 5: Idea Scorecard.
 *
 * @param {string} rawBlock  Text between <<<STAGE_5_SCORECARD>>> and <<<END_STAGE_5>>>
 * @returns {{ data: object | null, status: 'success' | 'parse-failed' | 'model-incomplete' }}
 */
export function extractStage5(rawBlock) {
  if (!rawBlock || !rawBlock.trim()) {
    return { data: null, status: 'parse-failed' }
  }

  const result = tryParseObject(rawBlock)
  if (!result) return { data: null, status: 'parse-failed' }

  const { parsed } = result
  const capped = enforceScoreCap(parsed)

  if (!isValidScorecard(capped)) {
    return { data: capped, status: 'model-incomplete' }
  }

  return { data: capped, status: 'success' }
}

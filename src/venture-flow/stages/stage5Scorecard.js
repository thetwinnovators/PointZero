// src/venture-flow/stages/stage5Scorecard.js

function stripFences(s) {
  return s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
}

function extractFirstBlock(s, openChar = '{') {
  const closeChar = openChar === '{' ? '}' : ']'
  const start = s.indexOf(openChar)
  if (start === -1) return null
  let depth = 0
  let inString = false
  let escape = false
  for (let i = start; i < s.length; i++) {
    const ch = s[i]
    if (escape) { escape = false; continue }
    if (ch === '\\' && inString) { escape = true; continue }
    if (ch === '"') { inString = !inString; continue }
    if (inString) continue
    if (ch === openChar) depth++
    else if (ch === closeChar) {
      depth--
      if (depth === 0) return s.slice(start, i + 1)
    }
  }
  return null
}

function tryParseObject(rawBlock) {
  const trimmed = rawBlock.trim()

  try { return { parsed: JSON.parse(trimmed) } } catch {}

  const fenceStripped = stripFences(trimmed)
  try { return { parsed: JSON.parse(fenceStripped) } } catch {}

  const objBlock = extractFirstBlock(fenceStripped, '{')
  if (objBlock) {
    try { return { parsed: JSON.parse(objBlock) } } catch {}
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

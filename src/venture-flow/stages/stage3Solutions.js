// src/venture-flow/stages/stage3Solutions.js

function stripFences(s) {
  return s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
}

function extractFirstBlock(s, openChar = '[') {
  const closeChar = openChar === '[' ? ']' : '}'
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

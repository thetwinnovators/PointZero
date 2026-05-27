// src/venture-flow/stages/stage6Report.js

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

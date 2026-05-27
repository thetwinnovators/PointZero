// src/venture-flow/stages/stage1ProblemDecon.js

/**
 * Strip markdown fences (```json ... ```) from a raw block string.
 * @param {string} s
 * @returns {string}
 */
function stripFences(s) {
  return s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
}

/**
 * Try to extract the first top-level JSON object or array from a string using a
 * simple bracket-depth scan. Returns the matched substring or null.
 * @param {string} s
 * @param {'{' | '['} openChar
 * @returns {string | null}
 */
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

/**
 * Attempt to parse a JSON object from rawBlock using three strategies:
 *  1. Direct JSON.parse
 *  2. Strip markdown fences, retry
 *  3. Regex-extract first {...} block, retry
 * @param {string} rawBlock
 * @returns {{ parsed: any, strategy: string } | null}
 */
function tryParseObject(rawBlock) {
  const trimmed = rawBlock.trim()

  // Strategy 1: direct parse
  try { return { parsed: JSON.parse(trimmed), strategy: 'direct' } } catch {}

  // Strategy 2: strip fences
  const fenceStripped = stripFences(trimmed)
  try { return { parsed: JSON.parse(fenceStripped), strategy: 'fence-stripped' } } catch {}

  // Strategy 3: extract first {...} block
  const objBlock = extractFirstBlock(fenceStripped, '{')
  if (objBlock) {
    try { return { parsed: JSON.parse(objBlock), strategy: 'regex-extracted' } } catch {}
  }

  return null
}

/**
 * Validate the shape of a Stage 1 result.
 * @param {any} data
 * @returns {boolean}
 */
function isValidStage1(data) {
  if (!data || typeof data !== 'object') return false
  if (typeof data.what !== 'string') return false
  if (!data.who || typeof data.who !== 'object') return false
  return true
}

/**
 * Extract and validate Stage 1: Problem Deconstruction.
 *
 * @param {string} rawBlock  Text between <<<STAGE_1_PROBLEM_DECONSTRUCTION>>> and <<<END_STAGE_1>>>
 * @returns {{ data: object | null, status: 'success' | 'parse-failed' | 'model-incomplete' }}
 */
export function extractStage1(rawBlock) {
  if (!rawBlock || !rawBlock.trim()) {
    return { data: null, status: 'parse-failed' }
  }

  const result = tryParseObject(rawBlock)
  if (!result) return { data: null, status: 'parse-failed' }

  const { parsed } = result
  if (!isValidStage1(parsed)) {
    return { data: parsed, status: 'model-incomplete' }
  }

  return { data: parsed, status: 'success' }
}

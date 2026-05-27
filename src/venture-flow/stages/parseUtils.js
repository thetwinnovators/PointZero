// src/venture-flow/stages/parseUtils.js
// Shared JSON-extraction helpers used by all stage extractor files.

/**
 * Strip markdown fences (```json ... ```) from a raw block string.
 * @param {string} s
 * @returns {string}
 */
export function stripFences(s) {
  return s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
}

/**
 * Extract the first top-level JSON object or array from a string using a
 * bracket-depth scan. Returns the matched substring or null.
 * @param {string} s
 * @param {'{' | '['} openChar
 * @returns {string | null}
 */
export function extractFirstBlock(s, openChar = '[') {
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

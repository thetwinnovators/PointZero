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
 * Repair a truncated JSON string by appending any missing closing delimiters.
 * Handles strings, escape sequences, and nested brackets/braces.
 * Safe to call on already-valid JSON — returns it unchanged when nothing
 * is missing.  Common cause: small models (3B) hit their token limit before
 * outputting the final closing brace.
 *
 * @param {string} s
 * @returns {string}
 */
export function repairTruncated(s) {
  let inString = false
  let escape   = false
  const stack  = []   // expected closing chars in LIFO order
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (escape)                         { escape = false; continue }
    if (ch === '\\' && inString)        { escape = true;  continue }
    if (ch === '"')                     { inString = !inString; continue }
    if (inString)                       continue
    if      (ch === '{')                stack.push('}')
    else if (ch === '[')                stack.push(']')
    else if (ch === '}' || ch === ']') {
      if (stack.length && stack[stack.length - 1] === ch) stack.pop()
    }
  }
  // If we ended mid-string, close the string literal first
  let result = s
  if (inString) result += '"'
  // Append missing closing delimiters in LIFO order
  return result + stack.reverse().join('')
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

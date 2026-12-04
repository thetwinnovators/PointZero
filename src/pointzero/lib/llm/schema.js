// src/pointzero/lib/llm/schema.js — the part of JSON Schema the model-call
// layer needs: enough to describe an answer to Ollama (`format`) and to check
// what came back against the same description.
//
// Supported: type (object, array, string, number, integer, boolean, null, or a
// list of them), properties, required, items, enum, minItems, maxItems,
// minLength. Anything else is passed to Ollama and ignored here.
//
// The server has the same checker (daemon/src/pointzero/llm/schema.ts); the
// tests on each side hold the two to the same answers.

function typeOf(v) {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number'
  return typeof v
}

const typeMatches = (want, got) => want === got || (want === 'number' && got === 'integer')

/** Problems with `value` against `schema`, as short paths ("$.who: missing"). Empty when it fits. */
export function validateSchema(value, schema, path = '$') {
  const errors = []
  const got = typeOf(value)
  if (schema.type) {
    const wants = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!wants.some((w) => typeMatches(w, got))) return [`${path}: expected ${wants.join(' or ')}, got ${got}`]
  }
  if (schema.enum && !schema.enum.some((e) => e === value)) errors.push(`${path}: must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}`)
  if (got === 'string' && typeof schema.minLength === 'number' && value.length < schema.minLength) {
    errors.push(`${path}: shorter than ${schema.minLength} characters`)
  }
  if (got === 'object') {
    for (const key of schema.required ?? []) {
      if (!(key in value) || value[key] === undefined) errors.push(`${path}.${key}: missing`)
    }
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      if (key in value && value[key] !== undefined) errors.push(...validateSchema(value[key], sub, `${path}.${key}`))
    }
  }
  if (got === 'array') {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) errors.push(`${path}: fewer than ${schema.minItems} items`)
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) errors.push(`${path}: more than ${schema.maxItems} items`)
    if (schema.items) value.forEach((item, i) => errors.push(...validateSchema(item, schema.items, `${path}[${i}]`)))
  }
  return errors
}

function firstBalanced(s) {
  const start = s.search(/[[{]/)
  if (start < 0) return null
  const open = s[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let inString = false
  let escape = false
  for (let i = start; i < s.length; i++) {
    const ch = s[i]
    if (escape) { escape = false; continue }
    if (ch === '\\' && inString) { escape = true; continue }
    if (ch === '"') { inString = !inString; continue }
    if (inString) continue
    if (ch === open) depth++
    else if (ch === close && --depth === 0) return s.slice(start, i + 1)
  }
  return null
}

/**
 * The JSON in a model's answer: the whole text, the text inside a ``` fence,
 * or the first balanced {...} / [...] block. Throws a SyntaxError naming what
 * was wrong when none of those parse.
 */
export function parseModelJson(text) {
  const raw = String(text ?? '').trim()
  if (!raw) throw new SyntaxError('the answer was empty')
  try { return JSON.parse(raw) } catch { /* try the next reading */ }
  const fenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
  try { return JSON.parse(fenced) } catch { /* try the next reading */ }
  const block = firstBalanced(fenced)
  if (block) {
    try { return JSON.parse(block) } catch (e) { throw new SyntaxError(`the JSON did not parse: ${e.message}`, { cause: e }) }
  }
  throw new SyntaxError('the answer held no JSON object or array')
}

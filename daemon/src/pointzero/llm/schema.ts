// daemon/src/pointzero/llm/schema.ts — the part of JSON Schema the model-call
// layer needs: enough to describe a stage's answer to Ollama (`format`) and to
// check what came back against the same description.
//
// Supported: type (object, array, string, number, integer, boolean, null, or a
// list of them), properties, required, items, enum, minItems, maxItems,
// minLength. Anything else in a schema is passed to Ollama and ignored here.
//
// The browser has the same checker (src/pointzero/lib/llm/schema.js); the two
// are kept in step by the tests on each side.

export interface JsonSchema {
  type?: string | string[]
  properties?: Record<string, JsonSchema>
  required?: string[]
  items?: JsonSchema
  enum?: unknown[]
  minItems?: number
  maxItems?: number
  minLength?: number
  [k: string]: unknown
}

function typeOf(v: unknown): string {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number'
  return typeof v
}

function typeMatches(want: string, got: string): boolean {
  return want === got || (want === 'number' && got === 'integer')
}

/** Problems with `value` against `schema`, as short paths ("claims[0].sources: expected array"). Empty when it fits. */
export function validateSchema(value: unknown, schema: JsonSchema, path = '$'): string[] {
  const errors: string[] = []
  const got = typeOf(value)
  if (schema.type) {
    const wants = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!wants.some((w) => typeMatches(w, got))) return [`${path}: expected ${wants.join(' or ')}, got ${got}`]
  }
  if (schema.enum && !schema.enum.some((e) => e === value)) errors.push(`${path}: must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}`)
  if (got === 'string' && typeof schema.minLength === 'number' && (value as string).length < schema.minLength) {
    errors.push(`${path}: shorter than ${schema.minLength} characters`)
  }
  if (got === 'object') {
    const obj = value as Record<string, unknown>
    for (const key of schema.required ?? []) {
      if (!(key in obj) || obj[key] === undefined) errors.push(`${path}.${key}: missing`)
    }
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      if (key in obj && obj[key] !== undefined) errors.push(...validateSchema(obj[key], sub, `${path}.${key}`))
    }
  }
  if (got === 'array') {
    const arr = value as unknown[]
    if (typeof schema.minItems === 'number' && arr.length < schema.minItems) errors.push(`${path}: fewer than ${schema.minItems} items`)
    if (typeof schema.maxItems === 'number' && arr.length > schema.maxItems) errors.push(`${path}: more than ${schema.maxItems} items`)
    if (schema.items) arr.forEach((item, i) => errors.push(...validateSchema(item, schema.items!, `${path}[${i}]`)))
  }
  return errors
}

/**
 * The JSON in a model's answer: the whole text, or the text inside a ``` fence,
 * or the first balanced {...} / [...] block. Throws a SyntaxError naming what
 * was wrong when none of those parse.
 */
export function parseModelJson(text: string): unknown {
  const raw = String(text ?? '').trim()
  if (!raw) throw new SyntaxError('the answer was empty')
  try { return JSON.parse(raw) } catch { /* try the next reading */ }
  const fenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
  try { return JSON.parse(fenced) } catch { /* try the next reading */ }
  const block = firstBalanced(fenced)
  if (block) {
    try { return JSON.parse(block) } catch (e) { throw new SyntaxError(`the JSON did not parse: ${(e as Error).message}`, { cause: e }) }
  }
  throw new SyntaxError('the answer held no JSON object or array')
}

function firstBalanced(s: string): string | null {
  const start = s.search(/[[{]/)
  if (start < 0) return null
  const open = s[start]!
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

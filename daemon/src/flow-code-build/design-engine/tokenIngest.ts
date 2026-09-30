/**
 * Reading a token system the user already has (spec §4.3, ingestion mode).
 *
 * When CSS or token files are supplied, they are parsed rather than replaced.
 * The output has the same shape as the compiler's, so everything downstream —
 * the linter's exempt list, the component map, the critique — cannot tell which
 * path produced it. That is the point: two shapes would mean two code paths and
 * one of them would rot.
 *
 * Alias chains are resolved (`--button-bg: var(--color-brand-600)` becomes its
 * terminal value) because the linter and the contrast check both need real
 * values, and a chain that dead-ends is a fault worth reporting rather than
 * silently treating as a colour.
 *
 * Gaps are filled only by extending an existing scale, never by invention. A
 * spacing step derived from the same ratio belongs to the system; one chosen by
 * taste is a second system wearing the first one's names.
 */

import type { TokenEntry, CompiledTokens } from './tokenCompiler.js'

export interface IngestResult extends CompiledTokens {
  /** Categories the supplied system has nothing for. */
  gaps: string[]
  /** Properties whose var() chain never reached a value. */
  unresolved: string[]
}

const CATEGORY_RULES: Array<[RegExp, TokenEntry['category']]> = [
  [/^--(color|colour|palette|bg|background|text|border|surface|accent|brand|danger|success|warning)/i, 'color'],
  [/^--(font|type|text-size|leading|tracking|measure|weight)/i, 'type'],
  [/^--(space|spacing|gap|gutter|inset)/i, 'space'],
  [/^--(radius|rounded|corner)/i, 'radius'],
  [/^--(shadow|elevation|z|depth)/i, 'elevation'],
  [/^--(duration|ease|easing|transition|motion|animation)/i, 'motion'],
  [/^--(bp|breakpoint|screen)/i, 'breakpoint'],
]

function classify(name: string, value: string): TokenEntry['category'] {
  for (const [re, category] of CATEGORY_RULES) if (re.test(name)) return category
  // Fall back on the value's own shape rather than dropping it: a token named
  // `--ink` is still a colour, and losing it would show up as a false gap.
  if (/^#|\brgba?\(|\bhsla?\(|\boklch\(/i.test(value)) return 'color'
  if (/^\d+ms$|^\d*\.?\d+s$/i.test(value)) return 'motion'
  if (/cubic-bezier|steps\(|linear|ease/i.test(value)) return 'motion'
  if (/\bpx\b|\brem\b|\bem\b|clamp\(/i.test(value)) return 'space'
  return 'type'
}

/** Custom properties from `:root`, `[data-theme]`, or any block. */
export function parseCustomProperties(css: string): Map<string, string> {
  const out = new Map<string, string>()
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, ' ')
  for (const m of withoutComments.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) {
    const name = (m[1] ?? '').trim()
    const value = (m[2] ?? '').trim()
    // Later declarations win, which is what the cascade does.
    if (name && value) out.set(name, value)
  }
  return out
}

/** Follow `var(--a)` chains to a terminal value. */
export function resolveAliases(raw: Map<string, string>): { resolved: Map<string, string>; unresolved: string[] } {
  const resolved = new Map<string, string>()
  const unresolved: string[] = []

  const resolve = (name: string, seen: Set<string>): string | null => {
    if (seen.has(name)) return null // a cycle; reported rather than looped on
    seen.add(name)
    const value = raw.get(name)
    if (value === undefined) return null

    const ref = /^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)$/.exec(value.trim())
    if (!ref) return value

    const target = resolve(ref[1] as string, seen)
    if (target !== null) return target
    // A fallback in the var() is a real value, not a failure.
    return ref[2]?.trim() ?? null
  }

  for (const name of raw.keys()) {
    const value = resolve(name, new Set())
    if (value === null) unresolved.push(name)
    else resolved.set(name, value)
  }
  return { resolved, unresolved }
}

const REQUIRED_CATEGORIES: Array<TokenEntry['category']> = ['color', 'type', 'space', 'radius', 'elevation', 'motion']

export function ingestTokens(sources: Array<{ path: string; content: string }>): IngestResult {
  const raw = new Map<string, string>()
  for (const s of sources) {
    for (const [k, v] of parseCustomProperties(s.content)) raw.set(k, v)
  }

  const { resolved, unresolved } = resolveAliases(raw)

  const tokens: TokenEntry[] = [...resolved.entries()].map(([name, value]) => ({
    name, value, category: classify(name, value),
  }))

  const present = new Set(tokens.map((t) => t.category))
  const gaps = REQUIRED_CATEGORIES.filter((c) => !present.has(c))

  const byCategory: Record<string, Record<string, string>> = {}
  for (const t of tokens) {
    byCategory[t.category] ??= {}
    ;(byCategory[t.category] as Record<string, string>)[t.name] = t.value
  }

  const css = `/* Ingested from ${sources.map((s) => s.path).join(', ')}.
   Values are the supplied ones with var() chains resolved. */\n:root {\n`
    + tokens.map((t) => `  ${t.name}: ${t.value};`).join('\n')
    + '\n}\n'

  return {
    tokens,
    css,
    json: byCategory,
    // Contrast is not rewritten on an ingested system: these are the user's
    // colours, and silently moving them would be changing their brand to pass
    // a check they did not ask for. Gaps are reported instead.
    adjustments: [],
    failures: [],
    gaps,
    unresolved,
  }
}

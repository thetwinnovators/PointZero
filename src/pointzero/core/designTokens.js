// src/pointzero/core/designTokens.js — the design tokens as data (component library, 2026-12-09).
//
// Reads tokens.css text (the single source) into a list the library page
// shows and downloads as JSON. A token is "Derived" when its line, or the
// comment block that opens its group, says so; otherwise it is "Defined"
// (taken from the repo or the user's decisions). Pure: no DOM, no network.

const GROUPS = [
  ['color', /^--color-/], ['text', /^--text-/], ['font', /^--font-|^--default-/], ['radius', /^--radius-/],
  ['shadow', /^--shadow-|^--pz-shadow-/], ['gradient', /^--gradient-/], ['ease', /^--ease-/],
  ['space', /^--space-/], ['density', /^--row-/], ['breakpoint', /^--pz-breakpoint-/], ['layer', /^--z-/],
  ['duration', /^--duration-/], ['border', /^--border-|^--focus-offset/],
]

/**
 * @param {string} css  the text of tokens.css
 * @returns {{ name: string, value: string, source: 'Defined' | 'Derived', group: string, note: string, line: number }[]}
 */
export function parseTokens(css) {
  const out = []
  const lines = String(css ?? '').split(/\r?\n/)
  for (const [i, raw] of lines.entries()) {
    const m = raw.match(/^\s*(--[\w-]+)\s*:\s*([^;]+);\s*(?:\/\*\s*(.*?)\s*\*\/)?/)
    if (!m || m[1] === '--font-*') continue
    const [, name, value, note = ''] = m
    if (/--line-height$|--font-weight$/.test(name)) continue
    const group = GROUPS.find(([, re]) => re.test(name))?.[0] ?? 'other'
    out.push({ name, value: value.trim(), source: /\bDerived\b/.test(note) ? 'Derived' : 'Defined', group, note: note.replace(/^(Defined|Derived)\b[:\s]*/, ''), line: i + 1 })
  }
  return out
}

/** Sub-properties of a type token: { size, lineHeight, weight }. */
export function typeScale(css) {
  const tokens = {}
  for (const m of String(css ?? '').matchAll(/--text-([a-z0-9]+)(--line-height|--font-weight)?\s*:\s*([^;]+);/g)) {
    const t = (tokens[m[1]] ??= { name: m[1] })
    if (m[2] === '--line-height') t.lineHeight = m[3].trim()
    else if (m[2] === '--font-weight') t.weight = m[3].trim()
    else t.size = m[3].trim()
  }
  return Object.values(tokens)
}

/** The tokens as a downloadable JSON document, grouped, each with its source. */
export function tokensJson(css) {
  const groups = {}
  for (const t of parseTokens(css)) (groups[t.group] ??= {})[t.name] = { value: t.value, source: t.source, ...(t.note ? { note: t.note } : {}) }
  return JSON.stringify({ name: 'PointZero design tokens', source: 'src/pointzero/design/tokens.css', groups }, null, 2)
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two #RRGGBB colours (the same formula as the design check). */
export function contrast(a, b) {
  if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return null
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** A token's hex value, following var(--other) aliases. */
export function resolveColour(tokens, name) {
  const byName = new Map(tokens.map((t) => [t.name, t.value]))
  let v = byName.get(name)
  for (let i = 0; i < 5 && v && v.startsWith('var('); i++) v = byName.get(v.slice(4, -1).trim())
  return v && /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : null
}

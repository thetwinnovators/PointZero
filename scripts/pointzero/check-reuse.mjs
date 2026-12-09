// scripts/pointzero/check-reuse.mjs — screens build from the component library (phase 6, 2026-12-09).
//
//   npm run check:pointzero-reuse            check
//   npm run check:pointzero-reuse -- --shrink  lower the allow list to today's counts (never raises them)
//
// Over every screen file (src/pointzero/views and src/pointzero/ui, .jsx),
// outside the library itself (design/components and views/design-system),
// counts the one-off controls the library already provides:
//
//   button    a raw <button>          use Button, or a library control
//   input     a raw <input>           use TextField, SearchField, Checkbox …
//             (file and colour pickers do not count: the library has none)
//   select    a raw <select>          use SelectField
//   textarea  a raw <textarea>        use TextArea
//   card      a hand-styled card: one class list with bg-page and shadow-card,
//             which is what Card draws
//
// Files that had them when the library landed are on reuseAllowList.mjs with
// their counts. The list only shrinks: the check fails when a file has more
// than its allowance (a new one-off), when an unlisted file has any, and when
// a file has fewer than its allowance (lower the list with --shrink, so the
// one-off cannot quietly come back).

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REUSE_ALLOW } from './reuseAllowList.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const SRC = join(root, 'src', 'pointzero')
const SKIP = ['design/components/', 'views/design-system/', '__tests__/']

const KINDS = {
  button: /<button\b/g,
  input: /<input\b/g,
  select: /<select\b/g,
  textarea: /<textarea\b/g,
  card: /className=(?:"|{`)[^"`]*\bbg-page\b[^"`]*\bshadow-card\b|className=(?:"|{`)[^"`]*\bshadow-card\b[^"`]*\bbg-page\b/g,
}

// A file or colour picker has no library control: a file input stays hidden
// behind a Button, and the colour input is the browser's own picker. Neither
// counts (screen rollout, 2026-12-09).
function exemptInputs(text) {
  let n = 0
  for (const m of text.matchAll(/<input\b/g)) {
    const tag = text.slice(m.index, text.indexOf('/>', m.index) + 2)
    if (/\btype="(file|color)"/.test(tag)) n++
  }
  return n
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.jsx')) out.push(p)
  }
  return out
}

export function countReuse() {
  const counts = {}
  for (const base of ['views', 'ui']) {
    for (const file of walk(join(SRC, base))) {
      const rel = relative(SRC, file).split('\\').join('/')
      if (SKIP.some((s) => rel.includes(s))) continue
      const text = readFileSync(file, 'utf8')
      const c = {}
      for (const [k, re] of Object.entries(KINDS)) {
        let n = (text.match(re) ?? []).length
        if (k === 'input') n -= exemptInputs(text)
        if (n) c[k] = n
      }
      if (Object.keys(c).length) counts[rel] = c
    }
  }
  return counts
}

const counts = countReuse()
const errors = []
const lower = []
for (const [rel, c] of Object.entries(counts)) {
  const allow = REUSE_ALLOW[rel] ?? {}
  for (const [k, n] of Object.entries(c)) {
    const max = allow[k] ?? 0
    if (n > max) errors.push(`${rel}: ${n} raw ${k}${n > 1 ? 's' : ''}, ${max} allowed. Use the library's ${k === 'card' ? 'Card' : k === 'button' ? 'Button' : 'field'} instead (see /design-system).`)
  }
}
for (const [rel, allow] of Object.entries(REUSE_ALLOW)) {
  for (const [k, max] of Object.entries(allow)) {
    const n = counts[rel]?.[k] ?? 0
    if (n < max) lower.push(`${rel}: ${k} ${max} → ${n}`)
  }
}

const total = (o) => Object.values(o).reduce((s, c) => s + Object.values(c).reduce((a, b) => a + b, 0), 0)
const byKind = (o) => Object.fromEntries(Object.keys(KINDS).map((k) => [k, Object.values(o).reduce((s, c) => s + (c[k] ?? 0), 0)]))

// --seed fills an empty list once, from today's counts; it refuses to touch a list that has entries.
const seed = process.argv.includes('--seed')
if (seed && Object.keys(REUSE_ALLOW).length) { console.error('The allow list already has entries; it can only shrink.'); process.exit(1) }
if (process.argv.includes('--shrink') || seed) {
  const next = {}
  for (const [rel, allow] of Object.entries(seed ? counts : REUSE_ALLOW)) {
    const kept = {}
    for (const [k, max] of Object.entries(allow)) { const n = Math.min(max, counts[rel]?.[k] ?? 0); if (n) kept[k] = n }
    if (Object.keys(kept).length) next[rel] = kept
  }
  const body = Object.entries(next).sort(([a], [b]) => a.localeCompare(b)).map(([rel, c]) => `  '${rel}': ${JSON.stringify(c).replace(/"(\w+)":/g, '$1: ').replace(/,/g, ', ')},`).join('\n')
  const file = join(here, 'reuseAllowList.mjs')
  const head = readFileSync(file, 'utf8').split('export const REUSE_ALLOW')[0]
  writeFileSync(file, `${head}export const REUSE_ALLOW = {\n${body}\n}\n`)
  console.log(seed ? `Reuse allow list seeded: ${total(next)} one-offs in ${Object.keys(next).length} files.` : `Reuse allow list lowered: ${total(REUSE_ALLOW)} → ${total(next)} one-offs.`)
  process.exit(0)
}

const k = byKind(counts)
console.log(`PointZero reuse: ${total(counts)} one-off controls in ${Object.keys(counts).length} screen files (${Object.entries(k).map(([a, b]) => `${b} ${a}`).join(', ')}); allow list ${total(REUSE_ALLOW)}.`)
if (lower.length) {
  console.error(`FAIL — these files now have fewer one-offs than the allow list. Run npm run check:pointzero-reuse -- --shrink:\n  ${lower.join('\n  ')}`)
}
if (errors.length) console.error(`FAIL — new one-off controls outside the library:\n  ${errors.join('\n  ')}`)
if (errors.length || lower.length) process.exit(1)
console.log('PASS — no new one-off controls; the allow list matches.')

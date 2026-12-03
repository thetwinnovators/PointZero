// scripts/pointzero/check-words.mjs — a word budget for what people read
// (usability test 2026-12-03, F9: wording, repeats and jargon), as a gate.
//
//   npm run check:pointzero-words              check
//   npm run check:pointzero-words -- --update  write the baseline (only after cutting)
//
// Two rules, over the same readable text as check-terms.mjs (JSX text and
// quoted strings with a space, in src/pointzero, tests left out):
//
//   long     one string over BUDGET words. Long help belongs behind "Why?"
//            or in the guide, not on the screen.
//   repeat   one sentence of REPEAT_MIN words or more written out in more
//            than one file. Say it once (a shared helper or constant), so
//            the copies cannot drift apart: the evidence sentence the test
//            found was in five files.
//
// Existing cases are recorded in docs/pointzero/usability/word-budget-baseline.json;
// the check fails when any count grows, so the baseline can only shrink (a ratchet).

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = join(ROOT, 'src', 'pointzero')
const BASELINE = join(ROOT, 'docs', 'pointzero', 'usability', 'word-budget-baseline.json')
export const BUDGET = 45
export const REPEAT_MIN = 8

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (n === '__tests__' || n === 'node_modules' || n === 'manifest') continue
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.jsx?$/.test(n)) out.push(p)
  }
  return out
}

/** Strings a person could read: JSX text, and quoted strings with a space that look like prose. */
function readable(file) {
  const s = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')            // comments are for developers
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
  const parts = []
  for (const m of s.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)) parts.push(m[1])
  for (const m of s.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*\s(?:(?!\1)[^\\\n]|\\.)*)\1/g)) parts.push(m[2])
  // Prose only: placeholders become X; then it starts with a capital, has
  // letters, and is not code or a class list (semicolons are prose here).
  return parts.map((p) => p.replace(/\$\{[^}]*\}/g, 'X').replace(/\s+/g, ' ').trim())
    .filter((p) => /^[A-Z"“(]/.test(p) && /[a-z]{3}/.test(p) && !/[={}]|=>|\b(px|py|text|bg|border|flex|rounded)-/.test(p))
}

const words = (t) => t.split(/\s+/).filter(Boolean)

/** Sentences of REPEAT_MIN words or more, normalised so trivial differences do not hide a copy. */
function sentences(t) {
  return t.split(/(?<=[.!?;])\s+/)
    .map((x) => x.toLowerCase().replace(/[^a-z0-9x ]+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((x) => x.split(' ').length >= REPEAT_MIN)
}

const counts = {}
const where = new Map()                                  // sentence -> Set(files)
for (const file of walk(SRC)) {
  const rel = relative(ROOT, file).replace(/\\/g, '/')
  for (const t of readable(file)) {
    if (words(t).length > BUDGET) counts[`long | ${rel}`] = (counts[`long | ${rel}`] ?? 0) + 1
    for (const x of sentences(t)) {
      if (!where.has(x)) where.set(x, new Set())
      where.get(x).add(rel)
    }
  }
}
for (const [x, files] of where) if (files.size > 1) counts[`repeat | ${x}`] = files.size

if (process.argv.includes('--update')) {
  mkdirSync(dirname(BASELINE), { recursive: true })
  writeFileSync(BASELINE, `${JSON.stringify({ about: `Known long strings (over ${BUDGET} words) per file, and sentences written out in more than one file (count of files). They may only go down (usability test 2026-12-03, F9).`, counts }, null, 2)}\n`)
  console.log(`Wrote the word-budget baseline: ${Object.keys(counts).length} entries.`)
  process.exit(0)
}

const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')).counts : {}
const grew = Object.entries(counts).filter(([k, n]) => n > (base[k] ?? 0))
const sum = (o) => Object.values(o).reduce((a, n) => a + n, 0)
console.log(`PointZero word budget: ${BUDGET} words a string; ${sum(counts)} known cases (baseline ${sum(base)}).`)
if (grew.length) {
  for (const [k, n] of grew) {
    const [kind, what] = k.split(' | ')
    console.log(kind === 'long'
      ? `  ${what}: ${n} strings over ${BUDGET} words (was ${base[k] ?? 0}); cut them, or move the detail behind "Why?" or into the guide`
      : `  "${what}" is written out in ${n} files (was ${base[k] ?? 0}); say it once, in a shared helper or constant`)
  }
  console.log('\nFAIL — new long strings or repeated sentences.')
  process.exit(1)
}
console.log('PASS — no new long strings or repeated sentences.')

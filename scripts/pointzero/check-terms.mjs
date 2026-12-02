// scripts/pointzero/check-terms.mjs — one name per concept (Client Discovery
// update UX-18), as a gate.
//
//   npm run check:pointzero-terms            check
//   npm run check:pointzero-terms -- --update  write the baseline (only after removing uses)
//
// Reads src/pointzero/manifest/terminology.json and looks for each term's
// `avoid` patterns in what people read: JSX text, quoted strings that contain
// a space (sentences, labels), and the guide's text fields. Existing uses are
// recorded in docs/pointzero/usability/terminology-baseline.json; the check
// fails when any count grows, so the baseline can only shrink (a ratchet).

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = join(ROOT, 'src', 'pointzero')
const TERMS = JSON.parse(readFileSync(join(SRC, 'manifest', 'terminology.json'), 'utf8')).terms
const BASELINE = join(ROOT, 'docs', 'pointzero', 'usability', 'terminology-baseline.json')

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (n === '__tests__' || n === 'node_modules') continue
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(jsx?|json)$/.test(n) && n !== 'terminology.json' && n !== 'whatsnew.json') out.push(p)
  }
  return out
}

/** The text a person could read in a file. */
function readable(file) {
  const s = readFileSync(file, 'utf8')
  if (file.endsWith('.json')) {
    const parts = []
    for (const m of s.matchAll(/"(label|title|description|does|affects|help|explain|definition|explanation|purpose|text|intro|term|question|why)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) parts.push(m[2])
    return parts
  }
  const parts = []
  for (const m of s.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)) parts.push(m[1])
  for (const m of s.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*\s(?:(?!\1)[^\\\n]|\\.)*)\1/g)) parts.push(m[2])
  return parts
}

const counts = {}
for (const file of walk(SRC)) {
  const rel = relative(ROOT, file).replace(/\\/g, '/')
  const text = readable(file).join('\n')
  for (const t of TERMS) {
    for (const a of t.avoid ?? []) {
      const n = [...text.matchAll(new RegExp(`\\b${a}\\b`, 'g'))].length
      if (n) counts[`${t.id} | ${a} | ${rel}`] = n
    }
  }
}

if (process.argv.includes('--update')) {
  mkdirSync(dirname(BASELINE), { recursive: true })
  writeFileSync(BASELINE, `${JSON.stringify({ about: 'Known uses of words the terminology file says to avoid, per file. They may only go down (usability issues PZ-UX-005, PZ-UX-008).', counts }, null, 2)}\n`)
  console.log(`Wrote the terminology baseline: ${Object.keys(counts).length} entries.`)
  process.exit(0)
}

const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')).counts : {}
const grew = Object.entries(counts).filter(([k, n]) => n > (base[k] ?? 0))
const known = Object.values(counts).reduce((a, n) => a + n, 0)
console.log(`PointZero terminology: ${TERMS.length} terms, ${known} known uses of words to avoid (baseline ${Object.values(base).reduce((a, n) => a + n, 0)}).`)
if (grew.length) {
  for (const [k, n] of grew) {
    const [id, word, file] = k.split(' | ')
    const use = TERMS.find((t) => t.id === id)?.use
    console.log(`  ${file}: "${word}" ${n}× (was ${base[k] ?? 0}); say "${use}" instead`)
  }
  console.log('\nFAIL — new uses of words the terminology file says to avoid.')
  process.exit(1)
}
console.log('PASS — one name per concept; no new uses of words to avoid.')

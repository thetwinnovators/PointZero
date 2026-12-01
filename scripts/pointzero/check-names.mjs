#!/usr/bin/env node
// scripts/pointzero/check-names.mjs — the retired-name scan (PRD §2, FR-30).
//
//   npm run check:pointzero-names     (build first: npm run build:pointzero)
//
// Fails if a retired name appears in
//   1. PointZero's source: src/pointzero, daemon/src/pointzero, pointzero.html,
//      vite.pointzero.config.js, scripts/pointzero;
//   2. the built bundle: dist-pointzero (JS, CSS, HTML).
// Generated exports are scanned by two tests that render them for real:
//   daemon/src/pointzero/report/__tests__/exportNames.test.ts   (PDF)
//   src/pointzero/core/__tests__/exportNames.test.js            (PPTX)
// `npm run check:pointzero-names` runs those after this script.
//
// Exceptions: files carrying the marker in retiredNames.mjs (the migration
// code and its tests, which read the previous product's data). The previous
// product's other app names are checked in code and output, but not in the
// inherited stylesheet (src/pointzero/styles.css), which Phase 4 replaces.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative, resolve, dirname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RETIRED, OTHER_APPS, ALLOW_MARKER, findRetired } from './retiredNames.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const rel = (p) => relative(ROOT, p).split(sep).join('/')

const SOURCE = ['src/pointzero', 'daemon/src/pointzero', 'pointzero.html', 'vite.pointzero.config.js', 'eslint.pointzero.config.js', 'scripts/pointzero']
const BUNDLE = 'dist-pointzero'
const TEXT = /\.(m?[jt]sx?|css|html|json|md|txt)$/i
const INHERITED_CSS = 'src/pointzero/styles.css'

function files(p) {
  const abs = join(ROOT, p)
  if (!existsSync(abs)) return []
  if (statSync(abs).isFile()) return [abs]
  return readdirSync(abs, { withFileTypes: true }).flatMap((e) => {
    const child = join(p, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'fixtures' ? [] : files(child)
    return TEXT.test(e.name) ? [join(ROOT, child)] : []
  })
}

const problems = []
const allowed = []
let scanned = 0

for (const f of SOURCE.flatMap(files)) {
  const text = readFileSync(f, 'utf8')
  scanned++
  if (text.includes(ALLOW_MARKER)) { allowed.push(rel(f)); continue }
  const patterns = rel(f) === INHERITED_CSS ? RETIRED : [...RETIRED, ...OTHER_APPS]
  for (const h of findRetired(text, patterns)) {
    const line = text.slice(0, h.index).split('\n').length
    problems.push(`${rel(f)}:${line}  ${h.name}  …${h.excerpt}…`)
  }
}

// The storage-key migration is built as its own chunk (see main.jsx); it is
// the migration code, so it is allowed to carry the old key names.
const MIGRATION_CHUNK = /^storageMigration-[\w-]+\.js$/
const bundleFiles = files(BUNDLE).filter((f) => !rel(f).startsWith(`${BUNDLE}/.meta/`))
if (!bundleFiles.length) problems.push(`${BUNDLE}/ is missing or empty — run npm run build:pointzero first`)
for (const f of bundleFiles) {
  const text = readFileSync(f, 'utf8')
  scanned++
  if (MIGRATION_CHUNK.test(f.split(/[\\/]/).pop())) { allowed.push(`${rel(f)} (migration chunk)`); continue }
  const patterns = f.endsWith('.css') ? RETIRED : [...RETIRED, ...OTHER_APPS]
  for (const h of findRetired(text, patterns)) problems.push(`${rel(f)}  ${h.name}  …${h.excerpt}…`)
}

console.log(`Retired-name scan: ${scanned} files (source and bundle).`)
console.log(`Allowed by marker (migration code and its tests):\n  ${allowed.join('\n  ') || '(none)'}`)
if (problems.length) {
  console.error(`\nFAIL — ${problems.length} occurrence(s):\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
console.log('PASS — no retired names in PointZero source or bundle.')

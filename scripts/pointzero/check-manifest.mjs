#!/usr/bin/env node
// scripts/pointzero/check-manifest.mjs — the manifest coverage gate (Copilot update AW-3).
//
//   npm run check:pointzero-manifest
//
// Fails when:
//   (a) an entry lacks its help, explain or other required text;
//   (b) an anchor in the code (data-pz-id="…" or pzId="…") has no entry;
//   (c) an entry names an anchor no element carries any more;
//   (d) an executable action has no tests, no declared gates or no risk level.
// Anchors are read from every non-legacy .jsx file under src/pointzero; the
// ESLint rule pointzero/require-anchor makes sure every interactive element
// has one, as a string literal this scan can see.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mergeManifest, checkAnchors, anchorsIn } from '../../src/pointzero/manifest/manifest.js'
import { isLegacy } from './legacyFiles.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const APP = join(ROOT, 'src', 'pointzero')
const rel = (p) => relative(ROOT, p).split('\\').join('/')

function walkAll(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { if (name !== 'node_modules') walkAll(p, acc) } else acc.push(p)
  }
  return acc
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { if (name !== '__tests__') walk(p, acc) }
    else acc.push(p)
  }
  return acc
}

const all = walk(APP)
const files = Object.fromEntries(all.filter((p) => p.endsWith('.pz.json')).map((p) => [rel(p), JSON.parse(readFileSync(p, 'utf8'))]))
const anchors = new Map()
for (const p of all.filter((f) => f.endsWith('.jsx') && !isLegacy(rel(f)))) {
  for (const id of anchorsIn(readFileSync(p, 'utf8'))) anchors.set(id, [...(anchors.get(id) ?? []), rel(p)])
}

const { manifest, errors } = mergeManifest(files)
errors.push(...checkAnchors(manifest, anchors))

// AW-3d: every test an action names has to exist, by its title, in a test file.
const testText = [...walkAll(join(ROOT, 'src', 'pointzero')), ...walkAll(join(ROOT, 'daemon', 'src', 'pointzero'))]
  .filter((p) => /__tests__[\\/].+\.test\.[jt]sx?$/.test(p)).map((p) => readFileSync(p, 'utf8')).join('\n')
for (const a of manifest.actions) {
  for (const t of a.tests ?? []) if (!testText.includes(t)) errors.push(`${a.source}: actions ${a.id}: no test titled "${t}"`)
}

const counts = Object.entries(manifest).map(([k, v]) => `${v.length} ${k}`).join(', ')
console.log(`PointZero manifest: ${Object.keys(files).length} files; ${counts}; ${anchors.size} anchors in the code.`)
if (errors.length) {
  for (const e of errors) console.error(`  ${e}`)
  console.error(`\nFAIL — ${errors.length} gap(s).`)
  process.exit(1)
}
console.log('PASS — every anchor is described, every entry is complete and in use.')

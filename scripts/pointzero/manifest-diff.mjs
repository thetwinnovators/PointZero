// scripts/pointzero/manifest-diff.mjs — manifest snapshots and change logs (AW-4, AW-11).
//
//   node scripts/pointzero/manifest-diff.mjs snapshot [file]   write the current manifest (default docs/pointzero/manifest-snapshot.json)
//   node scripts/pointzero/manifest-diff.mjs diff [old] [new]  print what changed (default: the snapshot against the code)
//
// A release keeps its snapshot; the next release's "What's new" is the diff.

import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, relative, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mergeManifest, snapshotManifest, manifestVersion, diffManifests } from '../../src/pointzero/manifest/manifest.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEFAULT = join(ROOT, 'docs', 'pointzero', 'manifest-snapshot.json')

function current() {
  const files = {}
  const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith('.pz.json')) files[relative(ROOT, p)] = JSON.parse(readFileSync(p, 'utf8')) } }
  walk(join(ROOT, 'src', 'pointzero'))
  return mergeManifest(files).manifest
}

const [cmd, a, b] = process.argv.slice(2)
if (cmd === 'snapshot') {
  const m = current()
  const out = a ? resolve(a) : DEFAULT
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, `${JSON.stringify({ version: manifestVersion(m), manifest: snapshotManifest(m) }, null, 2)}\n`)
  console.log(`Wrote manifest ${manifestVersion(m)} to ${relative(ROOT, out)}`)
} else if (cmd === 'diff') {
  const load = (f) => JSON.parse(readFileSync(resolve(f), 'utf8')).manifest
  const before = load(a ?? DEFAULT)
  const after = b ? load(b) : current()
  const d = diffManifests(before, after)
  const name = (e) => e.label ?? e.title ?? e.term ?? e.name ?? e.id
  console.log(`Added (${d.added.length}):`); for (const e of d.added) console.log(`  + ${e.id}  ${name(e)}`)
  console.log(`Removed (${d.removed.length}):`); for (const e of d.removed) console.log(`  - ${e.id}  ${name(e)}`)
  console.log(`Renamed (${d.renamed.length}):`); for (const r of d.renamed) console.log(`  ~ ${r.from} → ${r.to}`)
  console.log(`Changed (${d.changed.length}):`); for (const c of d.changed) console.log(`  * ${c.id}: ${c.fields.join(', ')}`)
} else {
  console.log('usage: manifest-diff.mjs snapshot [file] | diff [old] [new]')
  process.exit(1)
}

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
} else if (cmd === 'whatsnew') {
  // AW-7: the release notes the app shows, from the last snapshot to the code.
  // Run before `snapshot` at each release.
  const snap = JSON.parse(readFileSync(DEFAULT, 'utf8'))
  const m = current()
  const d = diffManifests(snap.manifest, m)
  const text = (e) => e.help ?? e.definition ?? e.explanation ?? e.purpose ?? e.does ?? ''
  const name = (e) => e.label ?? e.title ?? e.term ?? e.name ?? e.id
  const notes = {
    version: manifestVersion(m), previous: snap.version, date: new Date().toISOString().slice(0, 10),
    added: d.added.filter((e) => e.kind !== 'actions' && e.kind !== 'tasks').map((e) => ({ id: e.id, kind: e.kind, label: name(e), text: text(e), page: e.kind === 'pages' ? e.id : (e.appearsOn?.[0] ?? null), route: e.route ?? null })),
    changed: d.changed.filter((c) => c.fields.some((f) => ['label', 'does', 'help', 'definition', 'explanation', 'purpose'].includes(f))).map((c) => ({ id: c.id, fields: c.fields })),
    removed: d.removed.map((e) => ({ id: e.id, label: name(e) })),
  }
  const out = join(ROOT, 'src', 'pointzero', 'manifest', 'whatsnew.json')
  writeFileSync(out, `${JSON.stringify(notes, null, 2)}\n`)
  console.log(`Wrote What's new ${snap.version} → ${notes.version}: ${notes.added.length} added, ${notes.changed.length} changed, ${notes.removed.length} removed`)
} else {
  console.log('usage: manifest-diff.mjs snapshot [file] | diff [old] [new] | whatsnew')
  process.exit(1)
}

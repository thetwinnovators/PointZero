// Vendor a subset of Lucide into the daemon, as real artwork rather than my
// approximations of it.
//
// ── Why the icons are copied in and not imported ─────────────────────────────
//
// `lucide-react` is installed at the repository root for the SPA. The daemon is
// its own package, and the PDF renderer loads a page with no network at all, so
// reaching up into a sibling package's node_modules at render time would be a
// path that works on this machine and breaks on the next. The paths are copied
// here instead, under the licence they ship with.
//
// ── Regenerating ─────────────────────────────────────────────────────────────
//
//   node daemon/scripts/build-lucide-subset.mjs
//
// Run it from the repository root after adding a name to ICONS below, or after
// upgrading lucide-react. It rewrites daemon/src/flow-academy/report/icons.ts
// in full — nothing in that file is hand-edited.

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = join(here, '..', '..')
const SRC = join(ROOT, 'node_modules', 'lucide-react', 'dist', 'esm', 'icons')
const OUT = join(ROOT, 'daemon', 'src', 'flow-academy', 'report', 'icons.ts')

// Chosen to span what Flow Academy is actually asked to teach: money and
// insurance, code and systems, science, law, logistics, health, and the
// handful of shapes every subject needs (a rule, a check, a warning, a goal).
const ICONS = [
  // money, insurance, trade
  'coins', 'banknote', 'credit-card', 'piggy-bank', 'percent', 'calculator',
  'trending-up', 'trending-down', 'chart-column', 'chart-pie', 'scale', 'handshake',
  'shield', 'shield-alert', 'shield-check', 'gavel',
  // documents and records
  'file-text', 'clipboard-list', 'list-checks', 'folder', 'archive', 'book-open',
  // people and organisations
  'users', 'user', 'building-2', 'factory',
  // movement and logistics
  'truck', 'package', 'globe', 'map-pin', 'route', 'compass', 'anchor', 'milestone',
  // time
  'calendar', 'calendar-clock', 'clock', 'timer',
  // process and systems
  'repeat', 'refresh-cw', 'workflow', 'git-branch', 'arrow-right-left', 'split',
  'share-2', 'network', 'layers', 'boxes', 'link', 'settings', 'wrench', 'hammer',
  // computing
  'database', 'server', 'cpu', 'code', 'terminal', 'bug', 'cloud', 'wifi', 'plug',
  'battery',
  // control flow
  'zap', 'play', 'circle-stop', 'octagon-x', 'circle-check', 'triangle-alert',
  'flag', 'target',
  // security
  'lock', 'key', 'eye', 'search', 'filter',
  // science
  'beaker', 'flask-conical', 'atom', 'dna', 'microscope', 'leaf', 'droplet',
  'flame', 'wind', 'sun', 'waves', 'thermometer', 'ruler',
  // health
  'heart-pulse', 'stethoscope',
  // making things
  'lightbulb', 'graduation-cap', 'pencil', 'palette', 'music', 'camera',
  // communication
  'mail', 'message-square', 'bell',
]

/**
 * Pull the drawing out of one icon module.
 *
 * The file is JavaScript, not data, and importing it would drag in React. The
 * `__iconNode` array it exports is regular enough to read directly: a list of
 * `[tag, attributes]` pairs where every value is a quoted string.
 */
function elementsOf(name, seen = new Set()) {
  if (seen.has(name)) throw new Error(`${name}: alias loop`)
  seen.add(name)
  const text = readFileSync(join(SRC, `${name}.mjs`), 'utf8')

  // Renamed icons ship as a one-line re-export of the icon they became —
  // `filter` is `funnel` now. Follow it rather than recording a hole.
  const alias = text.match(/export \{ default \} from '\.\/([a-z0-9-]+)\.mjs'/)
  if (alias) return elementsOf(alias[1], seen)

  const block = text.match(/const __iconNode = \[([\s\S]*?)\n\];/)
  if (!block) throw new Error(`${name}: no __iconNode array`)

  const out = []
  const node = /\[\s*"([a-z]+)",\s*\{([\s\S]*?)\}\s*\]/g
  let m
  while ((m = node.exec(block[1])) !== null) {
    const [, tag, body] = m
    const attrs = []
    const pair = /"?([a-zA-Z-]+)"?\s*:\s*"((?:[^"\\]|\\.)*)"/g
    let a
    while ((a = pair.exec(body)) !== null) {
      // `key` is React's list key, not part of the drawing.
      if (a[1] === 'key') continue
      attrs.push(`${a[1]}="${a[2]}"`)
    }
    if (attrs.length) out.push(`<${tag} ${attrs.join(' ')}/>`)
  }
  if (out.length === 0) throw new Error(`${name}: parsed to nothing`)
  return out.join('')
}

const version = JSON.parse(
  readFileSync(join(ROOT, 'node_modules', 'lucide-react', 'package.json'), 'utf8')).version

const entries = ICONS.slice().sort()
  .map((n) => `  '${n}': '${elementsOf(n).replace(/'/g, "\\'")}',`)
  .join('\n')

writeFileSync(OUT, `// daemon/src/flow-academy/report/icons.ts
//
// GENERATED — do not edit by hand.
//   node daemon/scripts/build-lucide-subset.mjs
//
// Lucide ${version}, ISC licence, Copyright (c) Lucide Icons and Contributors.
// https://lucide.dev · https://github.com/lucide-icons/lucide/blob/main/LICENSE
//
// The inner markup of ${ICONS.length} icons, drawn on Lucide's 24-unit grid with no stroke
// or fill of their own, so the caller sets both.

export const LUCIDE: Record<string, string> = {
${entries}
}
`, 'utf8')

console.log(`wrote ${OUT} — ${ICONS.length} icons from lucide-react ${version}`)

#!/usr/bin/env node
// Audit the PointZero production bundle for code from other FlowAgent apps.
//
//   npm run build:pointzero && npm run check:pointzero-bundle
//
// Two independent checks, so one can catch what the other misses:
//  1. Modules: every source file in dist-pointzero/.meta/modules.json (written
//     by vite.pointzero.config.js) must match ALLOWED. A new import that
//     reaches into another app fails here, by file name.
//  2. Output: the built JS must not contain markers that only other apps'
//     code carries (their API paths, storage keys, events, routes). This
//     catches code that arrives some other way, e.g. inlined by a dependency.
//
// Exits 1 with the offending entries listed.

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const DIST = process.argv[2] ?? 'dist-pointzero'

// Source modules PointZero is allowed to ship. Each entry says why.
const ALLOWED = [
  [/^pointzero\.html$/, 'entry'],
  [/^src\/pointzero\//, 'PointZero shell and stand-ins'],
  [/^src\/venture-flow\//, 'the venture subsystem'],
  [/^src\/views\/VentureFlow(Detail|Print)?\.jsx$/, 'the venture views'],
  [/^src\/views\/components\/(FeasibilityTable|PainSolutionMap|ScoreAudit|ScoreRing|Scorecard|StickyNote)\.jsx$/, 'venture-only view components'],
  [/^src\/lib\/llm\/(ollama|ollamaConfig)\.js$/, 'shared: LLM client'],
  [/^src\/lib\/flowAI\/modelSelector\.js$/, 'shared: picks an installed model'],
  [/^src\/lib\/search\/(searxng|searchConfig|politeness|searxngHealth|ogImage|cache)\.js$/, 'shared: competitive-research search'],
  [/^src\/lib\/manualIngest\.js$/, 'shared: imported by searxng.js for extractYouTubeId'],
  [/^src\/lib\/storage\/saveLocal\.js$/, 'shared: localStorage helper'],
  [/^src\/lib\/telemetry\/signals\.js$/, 'shared: local counters used by the LLM and search clients'],
  [/^src\/lib\/util\/debounce\.js$/, 'shared: utility'],
  [/^src\/notifications\/(toastStore\.js|ToastContainer\.jsx)$/, 'shared: toasts'],
  [/^src\/components\/ui\/(Breadcrumb|Button|ContextMenu|Form|TabBar)\.jsx$/, 'shared: UI primitives'],
  [/^src\/components\/chat\/ChatMessage\.jsx$/, 'shared: markdown rendering (VtBadge substituted)'],
  [/^src\/hooks\/(useContextMenu|usePaged)\.js$/, 'shared: hooks'],
  [/^src\/index\.css$/, 'styles (replaced in Phase 4)'],
]

// Strings only other FlowAgent apps' code contains.
const FORBIDDEN_OUTPUT = [
  ['fm-chat-inject', 'Flow.AI chat event'],
  ['/api/daemon-proxy/flowtask', 'FlowTask API'],
  ['/api/daemon-proxy/venture-intel', 'Venture Intel API'],
  ['/api/daemon-proxy/system', 'FlowAgent System API'],
  ['/api/launcher', 'FlowAgent launcher'],
  ['/api/state', 'FlowAgent state sync'],
  ['/api/memory-index', 'memory index'],
  ['flowagent.v1', 'FlowAgent knowledge store'],
  ['fm_radar_signals', 'Opportunity Radar storage'],
  ['fm_diagnostics_v1', 'diagnostics store'],
  ['/money-flow', 'Money Flow routes'],
  ['/flow-trade', 'Flow Trade routes'],
  ['/flowtask', 'FlowTask route'],
  ['virustotal', 'VirusTotal client'],
  ['telegram', 'Telegram'],
]

const fail = []

const { modules } = JSON.parse(readFileSync(join(DIST, '.meta', 'modules.json'), 'utf8'))
const sources = modules.filter((m) => !m.includes('node_modules/'))
for (const m of sources) {
  if (!ALLOWED.some(([re]) => re.test(m))) fail.push(`module not allowed in PointZero: ${m}`)
}

const assets = join(DIST, 'assets')
const js = readdirSync(assets).filter((f) => f.endsWith('.js'))
for (const f of js) {
  const text = readFileSync(join(assets, f), 'utf8').toLowerCase()
  for (const [needle, what] of FORBIDDEN_OUTPUT) {
    if (text.includes(needle.toLowerCase())) fail.push(`${f} contains "${needle}" (${what})`)
  }
}

const packages = new Set(modules.filter((m) => m.includes('node_modules/')).map((m) => {
  const p = m.split('node_modules/').pop().split('/')
  return p[0].startsWith('@') ? `${p[0]}/${p[1]}` : p[0]
}))

console.log(`PointZero bundle: ${sources.length} source modules, ${packages.size} packages, ${js.length} JS files checked.`)
if (fail.length) {
  console.error(`\nFAIL — ${fail.length} problem(s):\n  ${fail.join('\n  ')}`)
  process.exit(1)
}
console.log('PASS — no code from other FlowAgent apps.')

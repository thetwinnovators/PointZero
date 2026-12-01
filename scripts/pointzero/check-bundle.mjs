#!/usr/bin/env node
// scripts/pointzero/check-bundle.mjs — PointZero's bundle contains only PointZero.
//
//   npm run build:pointzero && npm run check:pointzero-bundle
//
// Every source module in dist-pointzero/.meta/modules.json (written by
// vite.pointzero.config.js) must be pointzero.html or live under
// src/pointzero/. Anything else means an import reached outside the app, into
// code this repository keeps for other products. Exits 1 and names them.
// (Retired names are checked separately by check-names.mjs.)

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const DIST = process.argv[2] ?? 'dist-pointzero'
const ALLOWED = [/^pointzero\.html$/, /^src\/pointzero\//]

const { modules } = JSON.parse(readFileSync(join(DIST, '.meta', 'modules.json'), 'utf8'))
const sources = modules.filter((m) => !m.includes('node_modules/'))
const outside = sources.filter((m) => !ALLOWED.some((re) => re.test(m)))

const packages = new Set(modules.filter((m) => m.includes('node_modules/')).map((m) => {
  const p = m.split('node_modules/').pop().split('/')
  return p[0].startsWith('@') ? `${p[0]}/${p[1]}` : p[0]
}))
const js = readdirSync(join(DIST, 'assets')).filter((f) => f.endsWith('.js'))

console.log(`PointZero bundle: ${sources.length} source modules, ${packages.size} packages, ${js.length} JS files.`)
if (outside.length) {
  console.error(`\nFAIL — ${outside.length} module(s) from outside src/pointzero:\n  ${outside.join('\n  ')}`)
  process.exit(1)
}
console.log('PASS — every source module is PointZero\'s own.')

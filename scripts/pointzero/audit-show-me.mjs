// scripts/pointzero/audit-show-me.mjs — does Show me find every control?
// (user, 2026-12-03: "make sure all of the Show me buttons link to a demo
// project … this should always work").
//
// For each control the manifest describes, opens the app on the start page,
// asks Show me for it (the pointzero:show-me event GuideLayer listens for),
// and reads the result from the guide's status line. Needs a running
// PointZero (a throwaway one: it creates the practice projects) and
// Playwright's Chromium.
//
//   node scripts/pointzero/audit-show-me.mjs [--url http://localhost:5181] [--only id,id] [--workers 6] [--out file.json]

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
// Playwright is the daemon's (it renders the PDFs); the app does not ship it.
const { chromium } = createRequire(join(ROOT, 'daemon', 'package.json'))('playwright')
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback }
const URL_BASE = arg('url', 'http://localhost:5181')
const WORKERS = Number(arg('workers', 6))
const ONLY = arg('only', '')?.split(',').filter(Boolean)
const OUT = arg('out', null)

function manifestFiles(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return f === 'node_modules' || f === '__tests__' ? [] : manifestFiles(p)
    return f.endsWith('.pz.json') ? [p] : []
  })
}
const components = manifestFiles(join(ROOT, 'src', 'pointzero'))
  .flatMap((f) => JSON.parse(readFileSync(f, 'utf8')).components ?? [])
  .filter((c) => !ONLY.length || ONLY.includes(c.id))

const DONE = /^(Showing |.+ cannot be shown right now|“.+” should be on |That is not something)/

async function check(page, c) {
  await page.goto(`${URL_BASE}/`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-pz-id="home.composer"]', { timeout: 20000 })
  await page.evaluate((anchor) => window.dispatchEvent(new CustomEvent('pointzero:show-me', { detail: { anchor } })), c.id)
  let text = ''
  const until = Date.now() + 20000
  while (Date.now() < until) {
    text = (await page.locator('p.sr-only[role="status"]').first().textContent().catch(() => '')) ?? ''
    if (DONE.test(text.trim())) break
    await page.waitForTimeout(250)
  }
  const ok = text.startsWith('Showing ')
  const near = text.startsWith('Showing where')   // its area, not the control itself
  return { id: c.id, ok, near, at: new URL(page.url()).pathname + new URL(page.url()).search, text: text.trim() || '(no result after 20 s)' }
}

const browser = await chromium.launch()
const results = []
// One control first, alone: it makes the practice projects, so the workers reuse them.
const warm = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage()
for (const id of ['users.persona.empathy', 'decide.verdict']) await check(warm, { id }).catch(() => {})
const queue = [...components]
await Promise.all(Array.from({ length: WORKERS }, async () => {
  const page = await (await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } })).newPage()
  for (let c = queue.shift(); c; c = queue.shift()) {
    const r = await check(page, c).catch((e) => ({ id: c.id, ok: false, at: '', text: `error: ${e.message.split('\n')[0]}` }))
    results.push(r)
    process.stdout.write(!r.ok ? 'x' : r.near ? '~' : '.')
  }
}))
await browser.close()

const failed = results.filter((r) => !r.ok).sort((a, b) => a.id.localeCompare(b.id))
const near = results.filter((r) => r.near).sort((a, b) => a.id.localeCompare(b.id))
console.log(`\n${results.length - failed.length} of ${results.length} shown: ${results.length - failed.length - near.length} exactly, ${near.length} by their area.`)
if (process.argv.includes('--near')) for (const r of near) console.log(`  ~ ${r.id}  [${r.at}]`)
for (const r of failed) console.log(`  ${r.id}  [${r.at}]  ${r.text.slice(0, 140)}`)
if (OUT) writeFileSync(OUT, JSON.stringify({ results }, null, 2))
process.exit(failed.length ? 1 : 0)

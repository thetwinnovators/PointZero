#!/usr/bin/env node
// scripts/pointzero/sandbox.mjs — run the PointZero server on throwaway data.
//
//   node scripts/pointzero/sandbox.mjs                  fresh data, with the one-time import of earlier sprints
//   node scripts/pointzero/sandbox.mjs --empty          fresh data, no import
//   node scripts/pointzero/sandbox.mjs --empty --keep   no import, and keep the data from the last run
//   node scripts/pointzero/sandbox.mjs --reset-settings also forget the kept settings (below)
//
// Everything the server writes (its token, pointzero.db, the import's backup)
// goes to <os tmpdir>/pointzero-sandbox/, which each start replaces. Nothing is
// written to ~/.pointzero. The import only reads the earlier database (it
// opens it read-only and copies it with SQLite's online backup).
//
// Settings survive a restart (user, 2026-12-02): the settings files made in
// Settings (web research engines and address, image generation, the Unsplash
// key) are kept in ~/.pointzero-sandbox-settings/, copied in at each start, and
// copied back whenever the server changes or removes one. Project data is
// still thrown away.
//
// Serves dist-pointzero/ on http://localhost:5180 (build it first with
// `npm run build:pointzero`).
//
// For tests: POINTZERO_SANDBOX_DIR and POINTZERO_SANDBOX_SETTINGS move the two
// folders; POINTZERO_PORT moves the port.

import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, rmSync, watch } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DAEMON = join(ROOT, 'daemon')
const SANDBOX = process.env.POINTZERO_SANDBOX_DIR || join(tmpdir(), 'pointzero-sandbox')
const KEPT = process.env.POINTZERO_SANDBOX_SETTINGS || join(homedir(), '.pointzero-sandbox-settings')
/** The settings files the server writes into its home (research/service.ts, images/settings.ts, covers/unsplash.ts). */
const SETTINGS = ['research.json', 'images.json', 'unsplash.json']

// --keep: keep the data from the last run (a restart wiped a test project, 2026-12-07).
if (!process.argv.includes('--keep')) rmSync(SANDBOX, { recursive: true, force: true })
mkdirSync(SANDBOX, { recursive: true })
if (process.argv.includes('--reset-settings')) rmSync(KEPT, { recursive: true, force: true })
mkdirSync(KEPT, { recursive: true })
const restored = SETTINGS.filter((f) => existsSync(join(KEPT, f)))
for (const f of restored) copyFileSync(join(KEPT, f), join(SANDBOX, f))
console.info(`[PointZero sandbox] data in ${SANDBOX}`)
console.info(`[PointZero sandbox] settings kept in ${KEPT}${restored.length ? ` (restored: ${restored.join(', ')})` : ''}`)

/** Copy one settings file back to the kept folder, or forget it when the server removed it. */
function keep(f) {
  try {
    if (existsSync(join(SANDBOX, f))) copyFileSync(join(SANDBOX, f), join(KEPT, f))
    else rmSync(join(KEPT, f), { force: true })
  } catch (e) { console.warn(`[PointZero sandbox] could not keep ${f}: ${e.message}`) }
}
const timers = new Map()
const watcher = watch(SANDBOX, (_event, name) => {
  const f = String(name ?? '')
  if (!SETTINGS.includes(f)) return
  clearTimeout(timers.get(f))
  timers.set(f, setTimeout(() => keep(f), 200))
})

const env = { ...process.env, POINTZERO_HOME: SANDBOX, POINTZERO_DB: join(SANDBOX, 'pointzero.db'), IDEA_SCOUT: 'off' }
if (process.argv.includes('--empty')) env.POINTZERO_LEGACY_DB = 'none'

// --use-system-ca as everywhere else in this repo (daemon/.npmrc, the npm scripts):
// without it, sites that rely on the OS certificate store to complete their
// chain fail with UNABLE_TO_VERIFY_LEAF_SIGNATURE (seen on page-date fetches).
const child = spawn(process.execPath, ['--use-system-ca', join(DAEMON, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'src/pointzero/server.ts'], {
  cwd: DAEMON, stdio: 'inherit', env,
})
const stop = () => child.kill('SIGTERM')
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
child.on('exit', (code) => {
  watcher.close()
  for (const t of timers.values()) clearTimeout(t)
  for (const f of SETTINGS) keep(f)
  process.exit(code ?? 0)
})

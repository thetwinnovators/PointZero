#!/usr/bin/env node
// scripts/pointzero/sandbox.mjs — run the PointZero server on throwaway data.
//
//   node scripts/pointzero/sandbox.mjs            fresh data, with the one-time import of earlier sprints
//   node scripts/pointzero/sandbox.mjs --empty    fresh data, no import
//
// Everything the server writes (its token, pointzero.db, the import's backup)
// goes to <os tmpdir>/pointzero-sandbox/, which each start replaces. Nothing is
// written to ~/.pointzero. The import only reads the earlier database (it
// opens it read-only and copies it with SQLite's online backup).
//
// Serves dist-pointzero/ on http://localhost:5180 (build it first with
// `npm run build:pointzero`).

import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DAEMON = join(ROOT, 'daemon')
const SANDBOX = join(tmpdir(), 'pointzero-sandbox')

rmSync(SANDBOX, { recursive: true, force: true })
mkdirSync(SANDBOX, { recursive: true })
console.info(`[PointZero sandbox] data in ${SANDBOX}`)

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
child.on('exit', (code) => process.exit(code ?? 0))

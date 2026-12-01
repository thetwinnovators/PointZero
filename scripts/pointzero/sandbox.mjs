#!/usr/bin/env node
// Run the PointZero server against a snapshot of your data, never the live file.
//
//   node scripts/pointzero/sandbox.mjs            snapshot ~/.flowagent/jobs.db, then serve
//   node scripts/pointzero/sandbox.mjs --empty    start from an empty database
//
// The snapshot is taken with SQLite's online backup, opening the live file
// read-only, into <os tmpdir>/pointzero-sandbox/. The server's config (port,
// token) also goes there, so nothing is written to ~/.pointzero or
// ~/.flowagent. Each start replaces the previous sandbox.
//
// Serves dist-pointzero/ on http://localhost:5180 (build it first with
// `npm run build:pointzero`).

import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DAEMON = join(ROOT, 'daemon')
const SANDBOX = join(tmpdir(), 'pointzero-sandbox')
const LIVE_DB = join(homedir(), '.flowagent', 'jobs.db')
const empty = process.argv.includes('--empty')

rmSync(SANDBOX, { recursive: true, force: true })
mkdirSync(SANDBOX, { recursive: true })
const dbPath = join(SANDBOX, 'jobs.db')

if (!empty && existsSync(LIVE_DB)) {
  const Database = createRequire(join(DAEMON, 'package.json'))('better-sqlite3')
  const live = new Database(LIVE_DB, { readonly: true, fileMustExist: true })
  await live.backup(dbPath)
  live.close()
  console.info(`[PointZero sandbox] snapshot of ${LIVE_DB} → ${dbPath}`)
} else {
  console.info(`[PointZero sandbox] empty database at ${dbPath}`)
}

const child = spawn(process.execPath, [join(DAEMON, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'src/pointzero/server.ts'], {
  cwd: DAEMON,
  stdio: 'inherit',
  env: { ...process.env, POINTZERO_DB: dbPath, POINTZERO_HOME: join(SANDBOX, 'home'), IDEA_SCOUT: 'off' },
})
const stop = () => child.kill('SIGTERM')
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
child.on('exit', (code) => process.exit(code ?? 0))

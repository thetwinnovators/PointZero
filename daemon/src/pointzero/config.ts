// daemon/src/pointzero/config.ts
//
// ~/.pointzero/server.json: the token the app uses to call this server, made
// once and readable only by the current user.

import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { homedir, platform } from 'node:os'
import { join } from 'node:path'

export const DEFAULT_HOME = join(homedir(), '.pointzero')

export interface ServerConfig { token: string }

export function lockdown(path: string): void {
  try {
    if (platform() === 'win32') {
      const user = process.env['USERNAME'] ?? ''
      if (user) execFileSync('icacls', [path, '/inheritance:r', '/grant:r', `${user}:(R,W)`], { stdio: 'ignore' })
    } else {
      chmodSync(path, 0o600)
    }
  } catch { /* best effort: the file is still in the user's own home */ }
}

export function loadOrCreateConfig(home: string = DEFAULT_HOME): ServerConfig {
  if (!existsSync(home)) mkdirSync(home, { recursive: true })
  const file = join(home, 'server.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as ServerConfig
  const cfg: ServerConfig = { token: randomBytes(32).toString('hex') }
  writeFileSync(file, JSON.stringify(cfg, null, 2), 'utf8')
  lockdown(file)
  return cfg
}

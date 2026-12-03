// daemon/src/pointzero/tailnet.ts
//
// Opt-in access from your other devices over Tailscale (user, 2026-12-03:
// "open the project to the network", Tailscale only).
//
// Off unless POINTZERO_TAILNET_HOST names this computer's Tailscale address.
// When on, the server listens only on that address, answers only Tailscale
// peers (100.64.0.0/10) that use that host name, and hands its token to a
// device only once it shows the pairing code: the link printed where
// PointZero runs. Ten wrong codes lock pairing until the server restarts.

import { randomInt, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { lockdown } from './config.js'

const v4 = (ip: string): number[] | null => {
  const m = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i.exec(ip.trim())
  if (!m) return null
  const parts = m.slice(1).map(Number)
  return parts.every((n) => n >= 0 && n <= 255) ? parts : null
}

/** A Tailscale address: 100.64.0.0/10 (also as an IPv4-mapped IPv6 address). */
export function isTailnetAddress(ip: string | undefined | null): boolean {
  const p = v4(String(ip ?? ''))
  return !!p && p[0] === 100 && p[1]! >= 64 && p[1]! <= 127
}

export function isLoopbackAddress(ip: string | undefined | null): boolean {
  const s = String(ip ?? '').trim()
  if (s === '::1') return true
  const p = v4(s)
  return !!p && p[0] === 127
}

/** The Tailscale address to listen on, from POINTZERO_TAILNET_HOST; null when unset. Throws on anything else. */
export function tailnetHostFrom(value: string | undefined | null): string | null {
  const s = String(value ?? '').trim()
  if (!s) return null
  if (!isTailnetAddress(s) || s.includes(':')) {
    throw new Error(`POINTZERO_TAILNET_HOST must be this computer's Tailscale IPv4 address (100.64.0.0 to 100.127.255.255); got "${s}".`)
  }
  return s
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'   // no 0/O or 1/I

/** The pairing code, made once and kept in <home>/pairing.json, readable only by you. */
export function loadOrCreatePairingCode(home: string): string {
  if (!existsSync(home)) mkdirSync(home, { recursive: true })
  const file = join(home, 'pairing.json')
  if (existsSync(file)) {
    const code = String(JSON.parse(readFileSync(file, 'utf8'))?.code ?? '')
    if (code.length >= 10) return code
  }
  const code = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  writeFileSync(file, JSON.stringify({ code }, null, 2), 'utf8')
  lockdown(file)
  return code
}

/** Checks pairing codes; after `limit` wrong ones it refuses every code until restart. */
export class PairingGuard {
  private failures = 0
  constructor(private readonly code: string, private readonly limit = 10) {}
  get locked(): boolean { return this.failures >= this.limit }
  check(given: unknown): boolean {
    if (this.locked) return false
    const a = Buffer.from(String(given ?? '').trim().toUpperCase())
    const b = Buffer.from(this.code)
    const ok = a.length === b.length && timingSafeEqual(a, b)
    if (!ok) this.failures++
    return ok
  }
}

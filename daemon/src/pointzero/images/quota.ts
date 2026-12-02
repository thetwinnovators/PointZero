// daemon/src/pointzero/images/quota.ts — how many images today, and how fast.
//
// Free tiers have daily limits, so PointZero keeps its own: a daily cap the
// person sets in Settings (default 20 images), counted per UTC day (when
// Cloudflare's free allocation resets), in the database so a restart does not
// reset it. PointZero is single-user, so "per user" is per installation.
// Separately, a rate limit: at most RATE_MAX generate requests a minute and
// one at a time, so a stuck button or a loop cannot burn the day's allowance.

import type Database from 'better-sqlite3'
import { ImageGenError } from './provider.js'

export const RATE_MAX = 6
export const RATE_WINDOW_MS = 60_000

export const utcDay = (now: Date = new Date()): string => now.toISOString().slice(0, 10)

export class ImageQuota {
  constructor(private readonly db: Database.Database, private readonly now: () => Date = () => new Date()) {
    db.exec(`CREATE TABLE IF NOT EXISTS pz_image_usage (day TEXT PRIMARY KEY, count INTEGER NOT NULL)`)
  }

  used(): number {
    const r = this.db.prepare(`SELECT count FROM pz_image_usage WHERE day = ?`).get(utcDay(this.now())) as any
    return r ? Number(r.count) : 0
  }

  status(cap: number): { used: number; cap: number; remaining: number; resetsAt: string } {
    const used = this.used()
    const d = this.now()
    const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1))
    return { used, cap, remaining: Math.max(0, cap - used), resetsAt: next.toISOString() }
  }

  /** Reserve n images of today's cap; throws a quota error when they do not fit. */
  take(n: number, cap: number): void {
    const day = utcDay(this.now())
    const ok = this.db.transaction(() => {
      const used = this.used()
      if (used + n > cap) return used
      this.db.prepare(`INSERT INTO pz_image_usage (day, count) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET count = count + excluded.count`).run(day, n)
      return -1
    })()
    if (ok !== -1) {
      const left = Math.max(0, cap - ok)
      throw new ImageGenError('quota', left === 0
        ? `Today's limit of ${cap} images is reached. It resets at 00:00 UTC; try again then, raise the limit in Settings, or use ComfyUI on this computer.`
        : `Only ${left} of today's ${cap} images are left. Ask for ${left} or fewer, or try again after 00:00 UTC.`)
    }
  }

  /** Give back images that were reserved but not made (a failure, or a cancel). */
  refund(n: number): void {
    if (n <= 0) return
    this.db.prepare(`UPDATE pz_image_usage SET count = MAX(0, count - ?) WHERE day = ?`).run(n, utcDay(this.now()))
  }
}

export class RateLimiter {
  private stamps: number[] = []
  private busy = false

  constructor(private readonly max = RATE_MAX, private readonly windowMs = RATE_WINDOW_MS, private readonly now: () => number = Date.now) {}

  /** Start a request; throws when one is running or the minute's allowance is used. Call the returned function when done. */
  enter(): () => void {
    const t = this.now()
    this.stamps = this.stamps.filter((s) => t - s < this.windowMs)
    if (this.busy) throw new ImageGenError('quota', 'Images are already being made. Wait for them, or cancel them, first.')
    if (this.stamps.length >= this.max) {
      const wait = Math.ceil((this.windowMs - (t - this.stamps[0]!)) / 1000)
      throw new ImageGenError('quota', `Too many requests in a minute. Try again in ${wait} seconds.`, wait)
    }
    this.stamps.push(t)
    this.busy = true
    return () => { this.busy = false }
  }
}

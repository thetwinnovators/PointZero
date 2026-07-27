/**
 * Scheduled-news blackout (doc §2: "no new entries within 5 minutes of a
 * major release"; §5: "post-news chaos = wait for flow to stabilize").
 *
 * Inside a blackout window, NEW real entries are blocked; shadows keep
 * trading through it (gates capital, never data) and open positions keep
 * their broker-side brackets — this is an entry gate, not an exit.
 *
 * Built-ins cover the one recurring release that lands INSIDE the trading
 * window: FOMC rate decisions at 14:00 ET (statement; presser 14:30 —
 * hence the longer after-window). CPI/NFP/PPI print at 08:30 ET, an hour
 * before the open and 75 minutes before the 09:45 signal window — they
 * cannot collide with an entry, so they are deliberately not seeded.
 *
 * Dates below are the Fed's published 2026 meeting calendar (decision =
 * day two). Extra events — earnings on a watched symbol, special Fed
 * speeches — can be added via the settings key `news_blackouts` as JSON:
 * [{ "name": "...", "at": "2026-08-12T18:00:00Z" }].
 */

export interface BlackoutEvent {
  name: string
  /** ISO datetime of the release. */
  at:   string
}

export const BLACKOUT_WINDOW = { beforeMin: 5, afterMin: 15 }

// 14:00 ET → 19:00Z under EST (Jan/Dec), 18:00Z under EDT (Mar–Nov).
export const BUILTIN_BLACKOUTS: readonly BlackoutEvent[] = [
  { name: 'FOMC decision', at: '2026-01-28T19:00:00Z' },
  { name: 'FOMC decision', at: '2026-03-18T18:00:00Z' },
  { name: 'FOMC decision', at: '2026-04-29T18:00:00Z' },
  { name: 'FOMC decision', at: '2026-06-17T18:00:00Z' },
  { name: 'FOMC decision', at: '2026-07-29T18:00:00Z' },
  { name: 'FOMC decision', at: '2026-09-16T18:00:00Z' },
  { name: 'FOMC decision', at: '2026-10-28T18:00:00Z' },
  { name: 'FOMC decision', at: '2026-12-09T19:00:00Z' },
]

/** The blackout event covering `nowMs`, or null when the tape is clear.
 *  Malformed extra events (bad dates) are ignored, never fatal. */
export function activeBlackout(
  nowMs:  number,
  extra:  readonly BlackoutEvent[] = [],
  window = BLACKOUT_WINDOW,
): BlackoutEvent | null {
  for (const ev of [...BUILTIN_BLACKOUTS, ...extra]) {
    const at = Date.parse(ev?.at ?? '')
    if (Number.isNaN(at)) continue
    if (nowMs >= at - window.beforeMin * 60_000 && nowMs <= at + window.afterMin * 60_000) return ev
  }
  return null
}

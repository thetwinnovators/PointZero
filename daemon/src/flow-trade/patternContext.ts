/**
 * Multi-pattern structure (sequence context) — a single candle read throws
 * away how the chart GOT here. A hammer after three black crows is a
 * reversal story; a third bullish read in a row is a continuation story;
 * the same hammer alone is just a candle.
 *
 * This module classifies the recent read sequence per symbol. It is a
 * MEASUREMENT layer: the context is stamped on every signal so its ledger
 * can accumulate, displayed on the watchlist cards, and deliberately given
 * NO gating or confidence weight until its own record earns it — the same
 * bar every other input has to clear.
 */

export interface PatternRead {
  type:      string
  isBullish: boolean
  confirmed: boolean
  at:        number
}

export type PatternContextKind = 'continuation' | 'reversal' | 'single'

export interface PatternContext {
  kind:   PatternContextKind
  /** Consecutive same-direction reads ending at the latest one (≥ 1). */
  streak: number
  /** Compact sequence signature, oldest → newest, e.g. "three_black_crows>hammer". */
  seq:    string
  /** Direction of the latest read. */
  isBullish: boolean
}

/** Reads older than this are stale structure, not context. */
export const CONTEXT_WINDOW_MS = 15 * 60_000

export function patternContext(
  reads: ReadonlyArray<PatternRead>,
  nowMs: number,
  windowMs = CONTEXT_WINDOW_MS,
): PatternContext | null {
  const recent = reads
    .filter((r) => nowMs - r.at <= windowMs)
    .slice(-4)
  if (recent.length === 0) return null

  const last = recent[recent.length - 1]!
  let streak = 1
  for (let i = recent.length - 2; i >= 0; i--) {
    if (recent[i]!.isBullish === last.isBullish) streak++
    else break
  }

  const prev = recent.length >= 2 ? recent[recent.length - 2]! : null
  const kind: PatternContextKind =
    prev && prev.isBullish !== last.isBullish ? 'reversal'
    : streak >= 2                             ? 'continuation'
    :                                           'single'

  return {
    kind,
    streak,
    seq: recent.slice(-3).map((r) => r.type).join('>'),
    isBullish: last.isBullish,
  }
}

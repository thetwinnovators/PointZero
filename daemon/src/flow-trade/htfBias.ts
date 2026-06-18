export type HTFBias = 'bullish' | 'bearish' | 'neutral'

/**
 * Higher-timeframe bias for a symbol.
 *
 * Stub returning 'neutral' until 1H/Daily bars from Massive are integrated.
 * When integrated, this should return 'bullish' if the 1H/Daily trend is up,
 * 'bearish' if down, and 'neutral' if sideways or indeterminate.
 *
 * Impact on conviction score:
 *   - Aligned or neutral  → full score path (up to 5)
 *   - Counter-HTF         → conviction capped at 3 (forming only, not auto-placed)
 */
export function getHTFBias(_symbol: string): HTFBias {
  return 'neutral'
}

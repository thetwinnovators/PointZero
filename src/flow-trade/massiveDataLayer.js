// src/flow-trade/massiveDataLayer.js
// ── Massive (api.massive.com / api.polygon.io) data-integrity layer ──────────
// Spec: massive_comparison_layer.md
//
// ROLE: Read-only second feed. Cross-checks Alpaca bars before any new entry.
//   • Alpaca remains the single canonical source — nothing here changes its data.
//   • Massive bars are fetched, compared deterministically (§3), and produce a
//     `data_integrity` verdict block (§7).
//   • Fail-open: if Massive is unavailable, trading on Alpaca continues normally.
//   • Volume: NEVER compared directly (IEX ≠ SIP). The volume_token (§4) is
//     computed entirely within Massive using its own trailing average.

// ── §8 Tunable defaults ───────────────────────────────────────────────────────
export const PRICE_TOL              = 0.001   // 0.1% tolerance on O/H/L/C
export const VOLUME_BASELINE_BARS   = 20      // trailing bars for volume_token avg
export const COMPARISON_TIMEOUT_MS  = 2000    // treat Massive as unavailable past this
export const MAX_BAR_AGE_FOR_COMPARE = 1      // most recent closed bar(s) only

// Polygon / Massive REST base (api.massive.com and api.polygon.io are equivalent)
const BASE_URL = 'https://api.polygon.io'

// ── API key storage (localStorage — single-user local-first tool) ─────────────
const KEY_STORE = 'ft:massiveApiKey'
export function getMassiveApiKey()    { return localStorage.getItem(KEY_STORE) ?? '' }
export function setMassiveApiKey(key) { localStorage.setItem(KEY_STORE, key) }

// ── Bar normalization ─────────────────────────────────────────────────────────

/** Convert any timestamp representation to epoch-ms UTC. */
function toUtcMs(ts) {
  if (typeof ts === 'number') return ts           // already epoch ms
  return new Date(ts).getTime()                  // RFC3339 string → ms
}

/**
 * Normalize an Alpaca bar to internal format.
 * alpacaApi.getBars returns { time, open, high, low, close, volume }
 * flowTradeApi.getAlpacaBars returns { t, o, h, l, c, v }
 */
function normalizeAlpacaBar(bar) {
  return {
    t: toUtcMs(bar.time ?? bar.t),
    o: bar.open  ?? bar.o,
    h: bar.high  ?? bar.h,
    l: bar.low   ?? bar.l,
    c: bar.close ?? bar.c,
    v: bar.volume ?? bar.v,
  }
}

/** Normalize a Polygon/Massive aggregate result to internal format. */
function normalizeMassiveResult(result) {
  return { t: result.t, o: result.o, h: result.h, l: result.l, c: result.c, v: result.v }
}

// ── Detect bar interval from two consecutive bars ─────────────────────────────

/**
 * Estimate the candle timespan and multiplier from the bars array.
 * Bars are expected to be sorted latest-first or latest-last.
 * Falls back to 15-minute if it can't determine.
 */
function detectTimeframe(bars) {
  if (bars.length < 2) return { multiplier: 15, timespan: 'minute' }

  const normalizedTs = bars.slice(0, 5).map(b => toUtcMs(b.time ?? b.t))
  // Find the minimum non-zero gap between consecutive bars
  let minGap = Infinity
  for (let i = 0; i < normalizedTs.length - 1; i++) {
    const gap = Math.abs(normalizedTs[i] - normalizedTs[i + 1])
    if (gap > 0 && gap < minGap) minGap = gap
  }

  const minGapMinutes = Math.round(minGap / 60_000)
  if (minGapMinutes <= 1)  return { multiplier: 1,   timespan: 'minute' }
  if (minGapMinutes <= 5)  return { multiplier: 5,   timespan: 'minute' }
  if (minGapMinutes <= 15) return { multiplier: 15,  timespan: 'minute' }
  if (minGapMinutes <= 30) return { multiplier: 30,  timespan: 'minute' }
  if (minGapMinutes <= 60) return { multiplier: 1,   timespan: 'hour'   }
  return                           { multiplier: 1,   timespan: 'day'    }
}

// ── Fetch from Massive with COMPARISON_TIMEOUT_MS timeout ────────────────────

async function fetchMassiveBars(symbol, apiKey, fromMs, toMs, multiplier, timespan) {
  const from  = new Date(fromMs).toISOString().split('T')[0]  // YYYY-MM-DD
  const to    = new Date(toMs  ).toISOString().split('T')[0]

  const url = `${BASE_URL}/v2/aggs/ticker/${encodeURIComponent(symbol)}/range/${multiplier}/${timespan}/${from}/${to}` +
              `?adjusted=true&sort=desc&limit=${VOLUME_BASELINE_BARS + 10}&apiKey=${apiKey}`

  const ctrl  = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), COMPARISON_TIMEOUT_MS)
  try {
    const res  = await fetch(url, { signal: ctrl.signal })
    clearTimeout(timer)
    if (!res.ok) throw new Error(`Massive HTTP ${res.status}`)
    const data = await res.json()
    return (data.results ?? []).map(normalizeMassiveResult)
  } catch (err) {
    clearTimeout(timer)
    throw err   // caught by caller — treated as COMPARISON_UNAVAILABLE
  }
}

// ── §3 Bar alignment ─────────────────────────────────────────────────────────

/**
 * Find the Massive bar whose bar-start timestamp aligns with the Alpaca bar.
 * Allows up to 60 s of drift for sub-minute timestamp differences.
 */
function alignBars(alpacaBar, massiveBars) {
  const TARGET  = alpacaBar.t
  const WINDOW  = 60_000   // 1-minute tolerance for bar-start alignment
  return massiveBars.find(m => Math.abs(m.t - TARGET) <= WINDOW) ?? null
}

// ── §3 Deterministic comparison checks ───────────────────────────────────────

function checkPriceField(alpacaVal, massiveVal, field) {
  if (alpacaVal == null || massiveVal == null) {
    return { alpaca: alpacaVal, massive: massiveVal, delta_pct: null, pass: false }
  }
  const delta = Math.abs(massiveVal - alpacaVal) / alpacaVal
  return {
    alpaca:    alpacaVal,
    massive:   massiveVal,
    delta_pct: +(delta * 100).toFixed(4),
    pass:      delta <= PRICE_TOL,
  }
}

/**
 * Run all §3 checks on an aligned pair of bars.
 * Returns { status, reasons, checks }.
 */
function runChecks(alpacaBar, massiveBar) {
  // MISSING_BAR — the aligned bar doesn't exist in Massive
  if (!massiveBar) {
    return {
      status: 'DISAGREEMENT',
      reasons: ['MISSING_BAR'],
      checks: {
        price: null,
        timestamp_aligned: false,
        bar_present_both: false,
      },
    }
  }

  const o = checkPriceField(alpacaBar.o, massiveBar.o, 'o')
  const h = checkPriceField(alpacaBar.h, massiveBar.h, 'h')
  const l = checkPriceField(alpacaBar.l, massiveBar.l, 'l')
  const c = checkPriceField(alpacaBar.c, massiveBar.c, 'c')

  const reasons = []
  if (!o.pass || !h.pass || !l.pass || !c.pass) reasons.push('PRICE_DISAGREEMENT')

  return {
    status: reasons.length ? 'DISAGREEMENT' : 'OK',
    reasons,
    checks: {
      price:             { o, h, l, c },
      timestamp_aligned: true,
      bar_present_both:  true,
    },
  }
}

// ── §4 Volume token (entirely within Massive — never mixed with Alpaca) ───────

/**
 * Compute volume_token from Massive bars only.
 * latest bar volume vs trailing VOLUME_BASELINE_BARS-bar average.
 * Returns null if not enough bars.
 */
function computeVolumeToken(massiveBars) {
  if (!massiveBars.length) return null

  const latest   = massiveBars[0]                                     // most recent (sort=desc)
  const baseline = massiveBars.slice(1, VOLUME_BASELINE_BARS + 1)     // up to 20 prior bars

  if (!baseline.length) return { source: 'massive', confirm: false, multiple: null }

  const avgVol = baseline.reduce((sum, b) => sum + (b.v ?? 0), 0) / baseline.length
  const multiple = avgVol > 0 ? +(latest.v / avgVol).toFixed(1) : null

  return {
    source:   'massive',
    confirm:  multiple !== null && multiple >= 1.5,
    multiple,
  }
}

// ── §7 Main entry point ───────────────────────────────────────────────────────

/**
 * checkDataIntegrity(symbol, apiKey, alpacaBars) → data_integrity block
 *
 * alpacaBars  — array from alpacaApi.getBars or flowTradeApi.getAlpacaBars.
 *               Either format is accepted ({ time/t, open/o, … }).
 *               Should be sorted latest-first or latest-last; at least 2 bars
 *               needed for timeframe detection.
 * apiKey      — Massive/Polygon API key; if empty, returns COMPARISON_UNAVAILABLE.
 *
 * Never throws. Fails open: COMPARISON_UNAVAILABLE → allow_entry = true.
 */
export async function checkDataIntegrity(symbol, apiKey, alpacaBars) {
  const unavailable = {
    symbol,
    timestamp_utc:   null,
    status:          'COMPARISON_UNAVAILABLE',
    allow_entry:     true,
    checks:          {},
    volume_token:    null,
    reasons:         [],
    feeds_compared:  ['alpaca', 'massive'],
  }

  if (!apiKey)             return unavailable
  if (!alpacaBars?.length) return unavailable

  // Use the most recent closed bar (MAX_BAR_AGE_FOR_COMPARE = 1)
  // Bars from alpacaApi.getBars are sorted oldest→newest — take last.
  // Bars from flowTradeApi.getAlpacaBars may also be sorted oldest→newest.
  // We take both ends and pick the one with the largest timestamp.
  const first = normalizeAlpacaBar(alpacaBars[0])
  const last  = normalizeAlpacaBar(alpacaBars[alpacaBars.length - 1])
  const alpacaBar = last.t >= first.t ? last : first

  const barTs  = alpacaBar.t
  const { multiplier, timespan } = detectTimeframe(alpacaBars)

  // Request Massive bars covering the bar's date ± 1 day
  const fromMs = barTs - 24 * 60 * 60 * 1000
  const toMs   = barTs +  2 * 60 * 60 * 1000   // a couple of hours past bar time

  let massiveBars
  try {
    massiveBars = await fetchMassiveBars(symbol, apiKey, fromMs, toMs, multiplier, timespan)
  } catch {
    return unavailable   // Massive unavailable — fail-open
  }

  const massiveBar = alignBars(alpacaBar, massiveBars)
  const { status, reasons, checks } = runChecks(alpacaBar, massiveBar)
  const volumeToken = computeVolumeToken(massiveBars)

  return {
    symbol,
    timestamp_utc:  new Date(barTs).toISOString(),
    status,
    allow_entry:    status !== 'DISAGREEMENT',
    checks,
    volume_token:   volumeToken,
    reasons,
    feeds_compared: ['alpaca', 'massive'],
  }
}

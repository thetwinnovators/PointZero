// src/flow-trade/v2/mock.js
// Static preview data for the Flow Trade V2 preview page.
// No real API calls — everything here is representative mock data
// so the UI can be evaluated without a live daemon / market session.
//
// candles: 12 OHLC data points per symbol using abstract normalised values.
// The MiniStructure renderer auto-normalises lo/hi so absolute values don't matter —
// only the shape of the price action. Each pattern matches the symbol's ICT setup.

export const MOCK_WATCHLIST = [
  {
    ticker: 'NVDA', direction: 'long', protocol: 'B', conviction: 5, rr: 3.2,
    status: 'actionable', feedAgreement: 'agree', consistent: true,
    structure: 'Bullish BOS at demand zone; HTF OB holding as support after liquidity sweep',
    protocolLabel: 'Fakeout Reversal',
    entry: 875.40, stop: 862.10, target: 918.20,
    price: 876.80, changePct: +0.88,
    // Protocol B: downtrend → equal-lows sweep (wick) → strong BOS reversal → trend up
    candles: [
      {o:7.2,h:7.4,l:7.0,c:7.1},{o:7.1,h:7.2,l:6.8,c:6.9},
      {o:6.9,h:7.0,l:6.5,c:6.6},{o:6.6,h:6.8,l:6.2,c:6.3},
      {o:6.3,h:6.5,l:5.9,c:6.0},{o:6.0,h:6.1,l:4.8,c:5.2},
      {o:5.2,h:6.4,l:5.1,c:6.3},
      {o:6.3,h:6.6,l:6.2,c:6.5},{o:6.5,h:6.9,l:6.4,c:6.8},
      {o:6.8,h:7.2,l:6.7,c:7.1},{o:7.1,h:7.5,l:7.0,c:7.4},
      {o:7.4,h:7.9,l:7.3,c:7.7},
    ],
  },
  {
    ticker: 'TSLA', direction: 'long', protocol: 'C', conviction: 4, rr: 2.8,
    status: 'actionable', feedAgreement: 'agree', consistent: true,
    structure: 'HTF demand holding; LTF engulfing after equal-lows liquidity sweep',
    protocolLabel: 'Continuation',
    entry: 248.60, stop: 241.00, target: 269.90,
    price: 248.80, changePct: +0.24,
    // Protocol C: established uptrend → healthy pullback to OB/FVG → resumption
    candles: [
      {o:3.5,h:3.8,l:3.4,c:3.7},{o:3.7,h:4.0,l:3.6,c:3.9},
      {o:3.9,h:4.2,l:3.8,c:4.1},{o:4.1,h:4.4,l:4.0,c:4.3},
      {o:4.3,h:4.4,l:3.8,c:3.9},{o:3.9,h:4.0,l:3.5,c:3.6},
      {o:3.6,h:4.7,l:3.5,c:4.6},
      {o:4.6,h:5.0,l:4.5,c:4.9},{o:4.9,h:5.3,l:4.8,c:5.2},
      {o:5.2,h:5.5,l:5.1,c:5.4},{o:5.4,h:5.7,l:5.3,c:5.6},
      {o:5.6,h:6.0,l:5.5,c:5.9},
    ],
  },
  {
    ticker: 'AAPL', direction: 'long', protocol: 'A', conviction: 3, rr: 1.9,
    status: 'forming', feedAgreement: 'agree', consistent: false,
    structure: 'Breakout attempt — waiting for daily close above prior pivot high',
    protocolLabel: 'True Breakout',
    entry: 198.80, stop: 195.10, target: 206.00,
    price: 197.60, changePct: -0.18,
    // Protocol A: consolidation range → recent breakout attempt forming (not confirmed)
    candles: [
      {o:5.0,h:5.3,l:4.8,c:5.1},{o:5.1,h:5.4,l:4.9,c:5.0},
      {o:5.0,h:5.3,l:4.7,c:5.2},{o:5.2,h:5.5,l:4.9,c:5.1},
      {o:5.1,h:5.4,l:4.8,c:5.0},{o:5.0,h:5.3,l:4.8,c:5.1},
      {o:5.1,h:5.5,l:5.0,c:5.3},{o:5.3,h:5.7,l:5.2,c:5.5},
      {o:5.5,h:5.9,l:5.4,c:5.7},{o:5.7,h:6.0,l:5.5,c:5.8},
      {o:5.8,h:6.2,l:5.7,c:5.9},{o:5.9,h:6.1,l:5.6,c:5.8},
    ],
  },
  {
    ticker: 'SPY', direction: 'short', protocol: 'D', conviction: 4, rr: 2.5,
    status: 'forming', feedAgreement: 'disagree', consistent: true,
    structure: 'Bearish OB; trendline liquidity hunt — feeds disagree on direction',
    protocolLabel: 'Liquidity Hunt',
    entry: 540.20, stop: 545.80, target: 526.10,
    price: 541.40, changePct: +0.06,
    // Protocol D: rally → equal-highs sweep (long upper wick) → bearish rejection forming
    candles: [
      {o:3.0,h:3.3,l:2.9,c:3.2},{o:3.2,h:3.6,l:3.1,c:3.5},
      {o:3.5,h:3.9,l:3.4,c:3.8},{o:3.8,h:4.2,l:3.7,c:4.1},
      {o:4.1,h:4.5,l:4.0,c:4.4},{o:4.4,h:5.4,l:4.3,c:4.5},
      {o:4.5,h:4.6,l:3.8,c:3.9},
      {o:3.9,h:4.0,l:3.5,c:3.6},{o:3.6,h:3.9,l:3.5,c:3.8},
      {o:3.8,h:3.9,l:3.4,c:3.5},{o:3.5,h:3.7,l:3.2,c:3.3},
      {o:3.3,h:3.5,l:3.1,c:3.2},
    ],
  },
  {
    ticker: 'IRDM', direction: 'long', protocol: 'B', conviction: 2, rr: 1.3,
    status: 'filtered', feedAgreement: 'agree', consistent: true,
    structure: '', protocolLabel: 'Fakeout Reversal',
    entry: null, stop: null, target: null, price: 12.44, changePct: +0.32,
    rejection: 'rr_too_low',
    // Protocol B pattern but target too close to entry — R/R 1.3 below floor
    candles: [
      {o:5.5,h:5.8,l:5.3,c:5.4},{o:5.4,h:5.5,l:5.0,c:5.1},
      {o:5.1,h:5.2,l:4.7,c:4.8},{o:4.8,h:5.7,l:4.7,c:5.6},
      {o:5.6,h:5.8,l:5.4,c:5.5},{o:5.5,h:5.7,l:5.3,c:5.6},
      {o:5.6,h:5.7,l:5.3,c:5.4},{o:5.4,h:5.6,l:5.2,c:5.5},
      {o:5.5,h:5.7,l:5.3,c:5.4},{o:5.4,h:5.6,l:5.2,c:5.3},
      {o:5.3,h:5.5,l:5.1,c:5.4},{o:5.4,h:5.5,l:5.2,c:5.3},
    ],
  },
  {
    ticker: 'AMD', direction: null, protocol: null, conviction: 0, rr: null,
    status: 'filtered', feedAgreement: 'agree', consistent: false,
    structure: '', protocolLabel: null,
    entry: null, stop: null, target: null, price: 162.30, changePct: -1.08,
    rejection: 'no_setup',
    // Choppy price action — no valid trendline or protocol structure
    candles: [
      {o:5.0,h:5.5,l:4.6,c:4.8},{o:4.8,h:5.3,l:4.7,c:5.2},
      {o:5.2,h:5.6,l:4.8,c:4.9},{o:4.9,h:5.3,l:4.5,c:5.0},
      {o:5.0,h:5.5,l:4.7,c:4.8},{o:4.8,h:5.2,l:4.4,c:5.0},
      {o:5.0,h:5.4,l:4.6,c:4.7},{o:4.7,h:5.1,l:4.4,c:4.9},
      {o:4.9,h:5.3,l:4.5,c:4.6},{o:4.6,h:5.0,l:4.3,c:4.8},
      {o:4.8,h:5.2,l:4.5,c:4.6},{o:4.6,h:4.9,l:4.3,c:4.7},
    ],
  },
  {
    ticker: 'META', direction: null, protocol: null, conviction: 0, rr: null,
    status: 'filtered', feedAgreement: 'unavailable', consistent: false,
    structure: '', protocolLabel: null,
    entry: null, stop: null, target: null, price: 618.90, changePct: +0.42,
    rejection: 'no_data',
    // Only 4 bars available — insufficient HTF data
    candles: [
      {o:5.0,h:5.2,l:4.9,c:5.0},{o:5.0,h:5.1,l:4.8,c:4.9},
      {o:4.9,h:5.0,l:4.8,c:4.9},{o:4.9,h:5.1,l:4.8,c:5.0},
    ],
  },
]

export const MOCK_POSITIONS = [
  {
    symbol: 'NVDA', direction: 'long',
    entry: 869.20, current: 876.80, qty: 5,
    stopLevel: 862.10, targetLevel: 912.00,
    entryOrder: 'filled', stopOrder: 'working', targetOrder: 'working',
    pl: +38.00, plPct: +0.88,
  },
  {
    symbol: 'TSLA', direction: 'long',
    entry: 244.10, current: 248.60, qty: 8,
    stopLevel: 238.00, targetLevel: 264.00,
    entryOrder: 'filled', stopOrder: 'working', targetOrder: 'working',
    pl: +36.00, plPct: +1.84,
  },
]

export const MOCK_RISK = {
  equity: 28_420.00,
  dailyPL: +74.00,
  dailyPLPct: +0.26,
  overallPL: +2_842.00,
  overallPLPct: +11.10,
  dailyLossLimit: 568.40,       // 2% of equity
  openPositions: 2,
  maxPositions: 3,
  totalExposure: 4.2,           // % of equity
  circuitBreakerTripped: false,
}

// Findings for the NVDA stock-detail annotated read
export const NVDA_FINDINGS = [
  { id: 1, label: 'Trendline swept', detail: 'Price swept the descending TL at 866.40 with a wick but closed back above — confirmed liquidity hunt, not breakout.' },
  { id: 2, label: 'Equal-lows liquidity cleared', detail: '862.10–863.40 equal-lows cluster from prior session was swept and price reversed sharply — longs trapped below purged.' },
  { id: 3, label: 'BOS to upside', detail: 'Engulfing candle at 869.20 closed above the prior 15-min swing high at 868.50 — structure shifted bullish.' },
  { id: 4, label: 'FVG mitigation', detail: 'Bullish 1H FVG at 871.00–873.80 formed on the BOS candle; price dipped into zone and held — demand confirmed.' },
  { id: 5, label: 'HTF OB holding', detail: 'Daily bullish OB at 860–865 remains unmitigated above stop — HTF narrative supports long continuation.' },
]

export const NVDA_SCORE_BREAKDOWN = [
  { label: 'Valid trendline geometry',  met: true },
  { label: 'HTF alignment',            met: true },
  { label: 'Liquidity sweep confirmed',met: true },
  { label: 'FVG mitigation entry',     met: true },
  { label: 'LTF engulfing / BOS',      met: true },
]

export const MOCK_JOURNAL = [
  { id: 1, symbol: 'NVDA',  dir: 'long',  protocol: 'B', score: 5, entry: 869.20, stop: 862.10, target: 912.00, outcome: 'target_hit',  realR: 2.1,  pl: +42.80, openedAt: '2026-06-09T09:35:00Z', closedAt: '2026-06-09T14:22:00Z' },
  { id: 2, symbol: 'TSLA',  dir: 'long',  protocol: 'C', score: 4, entry: 240.80, stop: 235.00, target: 256.00, outcome: 'stopped',      realR: -1.0, pl: -46.40, openedAt: '2026-06-09T10:15:00Z', closedAt: '2026-06-09T11:48:00Z' },
  { id: 3, symbol: 'SPY',   dir: 'short', protocol: 'D', score: 4, entry: 538.10, stop: 544.00, target: 523.00, outcome: 'target_hit',  realR: 2.5,  pl: +38.50, openedAt: '2026-06-08T13:00:00Z', closedAt: '2026-06-08T15:55:00Z' },
  { id: 4, symbol: 'AAPL',  dir: 'long',  protocol: 'A', score: 3, entry: 195.60, stop: 192.00, target: 203.00, outcome: 'stopped',      realR: -1.0, pl: -28.80, openedAt: '2026-06-08T09:40:00Z', closedAt: '2026-06-08T10:25:00Z' },
  { id: 5, symbol: 'IRDM',  dir: 'long',  protocol: 'B', score: 5, entry: 12.40,  stop: 12.05,  target: 13.20,  outcome: 'target_hit',  realR: 2.3,  pl: +22.40, openedAt: '2026-06-07T10:00:00Z', closedAt: '2026-06-07T14:30:00Z' },
]

export const MOCK_ACTIVITY = [
  { id: 1, at: '14:30', symbol: 'NVDA', mode: 'autopilot',    outcome: 'auto-placed',        detail: 'Protocol B 5/5 — bracket placed at market' },
  { id: 2, at: '14:30', symbol: 'TSLA', mode: 'autopilot',    outcome: 'queued',             detail: 'Protocol C 4/5 — queued for approval' },
  { id: 3, at: '14:30', symbol: 'SPY',  mode: 'analyst',      outcome: 'vetoed: stand down', detail: 'Canonical vs comparison feed delta > tolerance' },
  { id: 4, at: '14:15', symbol: 'IRDM', mode: 'analyst',      outcome: 'vetoed: rr_too_low', detail: 'R/R 1.3 below floor of 2.0' },
  { id: 5, at: '14:15', symbol: 'AMD',  mode: 'analyst',      outcome: 'no setup',           detail: 'No valid trendline or protocol match' },
  { id: 6, at: '14:15', symbol: 'META', mode: 'analyst',      outcome: 'no data',            detail: 'Insufficient HTF bars (need 100, have 42)' },
  { id: 7, at: '14:00', symbol: 'NVDA', mode: 'autopilot',    outcome: 'no setup',           detail: 'Rechecked prior close — no new setup formed' },
  { id: 8, at: '13:45', symbol: 'SPY',  mode: 'analyst',      outcome: 'no setup',           detail: 'Structure unclear — no protocol match' },
]

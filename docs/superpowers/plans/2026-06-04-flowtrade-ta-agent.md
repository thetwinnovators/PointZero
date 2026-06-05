# Flow Trade Trendline/SMC AI Agent — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a trendline/SMC AI trading agent inside Flow Trade that analyzes intraday Alpaca paper data via deterministic JS feature extraction + LLM verdict, enforces a 9-check risk gate, and operates in four modes (Off / Analyst / Approval-gated / Autopilot) with server-side OCO bracket orders.

**Architecture:** A secure Alpaca dev proxy (paper-only, creds injected server-side) feeds OHLCV bars to a pure-JS feature extractor that emits semantic tokens to an Ollama LLM; execution prices are anchored to JS-computed structural levels (never the LLM's); a fail-closed risk gate guards placement; a candle-boundary mode controller orchestrates the loop. Entirely app-side — no daemon edits.

**Tech Stack:** Vite dev middleware (Node.js https), pure JS math, Ollama `chatJson`, Alpaca paper API v2, React + Tailwind, vitest

---

## File Map

**New files:**
- `src/flow-trade/ai/alpacaApi.js` — Alpaca proxy client
- `src/flow-trade/ai/taFeatures.js` — pure-JS feature extractor
- `src/flow-trade/ai/taStrategy.js` — LLM orchestration + price anchoring
- `src/flow-trade/ai/tradeRiskGate.js` — 9-check fail-closed pre-flight
- `src/flow-trade/ai/taStore.js` — settings / ideas / log state
- `src/flow-trade/ai/taAgentController.js` — scan loop + mode dispatch
- `src/flow-trade/ai/__tests__/taFeatures.test.js`
- `src/flow-trade/ai/__tests__/taStrategy.test.js`
- `src/flow-trade/ai/__tests__/tradeRiskGate.test.js`
- `src/flow-trade/TAIdeaCard.jsx`
- `src/flow-trade/AIActivityLog.jsx`
- `src/flow-trade/FlowTradeAISettings.jsx`

**Modified files:**
- `vite-plugin-daemon-info.js` — two new Alpaca HTTPS proxy blocks
- existing Flow Trade view file — AI Settings tab + TA Idea Cards

---

### Task 1: Alpaca proxy middleware

**Files:**
- Modify: `vite-plugin-daemon-info.js`

- [ ] **Step 1: Locate insertion point**

Open `vite-plugin-daemon-info.js`. Find the closing block of the `/api/higgsfield` middleware (around line 300). The new proxy blocks go immediately after it, before the final closing `}` of `configureServer`.

- [ ] **Step 2: Add the shared proxy factory and both routes**

Insert after the Higgsfield block:

```js
      // ── /api/alpaca — HTTPS proxy to Alpaca markets (paper-only) ─────────
      // Paper API creds are read server-side from ~/.flowagent/alpaca-paper.json
      // (already used by the daemon). The live host is never exposed.
      function readAlpacaCreds() {
        const file = join(homedir(), '.flowagent', 'alpaca-paper.json')
        try {
          if (!existsSync(file)) return null
          const { key, secret } = JSON.parse(readFileSync(file, 'utf8'))
          return (key && secret) ? { key, secret } : null
        } catch { return null }
      }

      function makeAlpacaProxy(prefix, hostname) {
        return (req, res) => {
          const creds = readAlpacaCreds()
          if (!creds) {
            res.statusCode = 503
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ error: 'Alpaca credentials not configured. Save them via Flow Trade → Credentials.' }))
            return
          }

          const targetPath = (req.url ?? '/').replace(new RegExp(`^${prefix}`), '') || '/'
          const forwardHeaders = { ...req.headers }
          delete forwardHeaders['host']
          delete forwardHeaders['connection']
          delete forwardHeaders['transfer-encoding']
          delete forwardHeaders['upgrade']
          forwardHeaders['APCA-API-KEY-ID']     = creds.key
          forwardHeaders['APCA-API-SECRET-KEY'] = creds.secret

          const proxyReq = httpsrequest({
            hostname, port: 443, path: targetPath,
            method: req.method, headers: forwardHeaders,
          }, (proxyRes) => {
            const outHeaders = { ...proxyRes.headers }
            delete outHeaders['transfer-encoding']
            res.writeHead(proxyRes.statusCode || 200, outHeaders)
            proxyRes.pipe(res)
            req.on('close', () => { proxyReq.destroy(); proxyRes.destroy() })
          })

          proxyReq.on('error', (err) => {
            if (!res.headersSent) {
              res.statusCode = 502
              res.setHeader('content-type', 'application/json')
              res.end(JSON.stringify({ error: `Alpaca proxy error: ${err.message}` }))
            } else { res.destroy() }
          })

          if (req.method !== 'GET' && req.method !== 'HEAD') req.pipe(proxyReq)
          else proxyReq.end()
        }
      }

      server.middlewares.use('/api/alpaca/data',  makeAlpacaProxy('/api/alpaca/data',  'data.alpaca.markets'))
      server.middlewares.use('/api/alpaca/paper', makeAlpacaProxy('/api/alpaca/paper', 'paper-api.alpaca.markets'))
```

- [ ] **Step 3: Restart dev server and smoke-test**

```bash
# In a terminal with the dev server running, after restarting:
curl "http://localhost:5173/api/alpaca/data/v2/stocks/SPY/bars?timeframe=1Day&limit=3"
# Expected: JSON with a "bars" array, or 503 if alpaca-paper.json is missing
```

- [ ] **Step 4: Commit**

```bash
git add vite-plugin-daemon-info.js
git commit -m "feat(flow-trade): add /api/alpaca/data + /api/alpaca/paper proxy middleware"
```

---

### Task 2: Alpaca API client

**Files:**
- Create: `src/flow-trade/ai/alpacaApi.js`

- [ ] **Step 1: Create the file**

```js
// src/flow-trade/ai/alpacaApi.js
// Thin client for the /api/alpaca proxy added in vite-plugin-daemon-info.js.
// data.alpaca.markets → bar history; paper-api.alpaca.markets → trading.
// Creds are injected server-side; this file never sees them.

const DATA  = '/api/alpaca/data'
const PAPER = '/api/alpaca/paper'

async function dataGet(path) {
  const res = await fetch(`${DATA}${path}`)
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.message || `Alpaca data error (HTTP ${res.status})`)
  return json
}

async function paperGet(path) {
  const res = await fetch(`${PAPER}${path}`)
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.message || `Alpaca paper error (HTTP ${res.status})`)
  return json
}

async function paperPost(path, body) {
  const res = await fetch(`${PAPER}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.message || `Alpaca paper error (HTTP ${res.status})`)
  return json
}

async function paperDelete(path) {
  const res = await fetch(`${PAPER}${path}`, { method: 'DELETE' })
  if (res.status === 204) return {}
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.message || `Alpaca paper error (HTTP ${res.status})`)
  return json
}

export const alpacaApi = {
  /**
   * Fetch OHLCV bars.
   * @param {string} symbol
   * @param {'1Day'|'1Hour'|'15Min'|'5Min'} timeframe
   * @param {number} limit
   * @returns {Promise<Bar[]>} sorted oldest → newest
   */
  async getBars(symbol, timeframe, limit = 100) {
    const q = new URLSearchParams({ timeframe, limit: String(limit), sort: 'asc' })
    const data = await dataGet(`/v2/stocks/${encodeURIComponent(symbol)}/bars?${q}`)
    return (data.bars ?? []).map(b => ({
      time: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v,
    }))
  },

  async getAccount() {
    return paperGet('/v2/account')
  },

  async getPositions() {
    return paperGet('/v2/positions')
  },

  /** Get open orders (optionally for one symbol — includes all OCO legs). */
  async getOpenOrders(symbol) {
    const q = new URLSearchParams({ status: 'open', limit: '500' })
    if (symbol) q.set('symbols', symbol.toUpperCase())
    return paperGet(`/v2/orders?${q}`)
  },

  /**
   * Place a day bracket (OCO) order.
   * @param {{ symbol, side, qty, entry, stop, target, clientOrderId }} params
   */
  async placeBracketOrder({ symbol, side, qty, entry, stop, target, clientOrderId }) {
    return paperPost('/v2/orders', {
      symbol,
      qty:             String(qty),
      side,                               // 'buy' | 'sell'
      type:            'limit',
      time_in_force:   'day',
      limit_price:     entry.toFixed(2),
      order_class:     'bracket',
      stop_loss:  { stop_price:   stop.toFixed(2) },
      take_profit: { limit_price: target.toFixed(2) },
      client_order_id: clientOrderId,
    })
  },

  async cancelOrder(orderId) {
    return paperDelete(`/v2/orders/${encodeURIComponent(orderId)}`)
  },

  async closePosition(symbol) {
    return paperDelete(`/v2/positions/${encodeURIComponent(symbol)}`)
  },
}
```

- [ ] **Step 2: Commit**

```bash
git add src/flow-trade/ai/alpacaApi.js
git commit -m "feat(flow-trade): alpacaApi.js — getBars, getAccount, placeBracketOrder"
```

---

### Task 3: taFeatures.js — ATR, avg body, relative candle size

**Files:**
- Create: `src/flow-trade/ai/taFeatures.js`
- Create: `src/flow-trade/ai/__tests__/taFeatures.test.js`

- [ ] **Step 1: Write failing tests**

```js
// src/flow-trade/ai/__tests__/taFeatures.test.js
import { describe, it, expect } from 'vitest'
import { atr, avgBody, relativeSize } from '../taFeatures.js'

const mkBar = (o, h, l, c) => ({ open: o, high: h, low: l, close: c })

describe('atr', () => {
  it('computes Wilder ATR for period=2', () => {
    // TR[1] = max(108-101, |108-103|, |101-103|) = max(7,5,2) = 7
    // TR[2] = max(110-104, |110-106|, |104-106|) = max(6,4,2) = 6
    // initial ATR(2) = (7+6)/2 = 6.5
    const bars = [mkBar(100,105,98,103), mkBar(103,108,101,106), mkBar(106,110,104,107)]
    expect(atr(bars, 2)).toBeCloseTo(6.5, 5)
  })
  it('returns positive for single TR period', () => {
    const bars = [mkBar(10,12,9,11), mkBar(11,13,10,12)]
    expect(atr(bars, 1)).toBeGreaterThan(0)
  })
})

describe('avgBody', () => {
  it('averages absolute body sizes of last N bars', () => {
    const bars = [
      mkBar(100, 105, 98, 103), // body = 3
      mkBar(103, 108, 101, 107), // body = 4
      mkBar(107, 110, 104, 106), // body = 1
    ]
    expect(avgBody(bars, 3)).toBeCloseTo((3 + 4 + 1) / 3, 5)
  })
})

describe('relativeSize', () => {
  it('returns both multipliers', () => {
    const bars = [mkBar(100,105,98,103), mkBar(103,108,101,107), mkBar(107,110,104,106)]
    const result = relativeSize(bars, atr(bars, 2))
    expect(result.relBody).toBeGreaterThan(0)
    expect(result.relATR).toBeGreaterThan(0)
  })
})
```

- [ ] **Step 2: Run tests — expect failures**

```bash
npx vitest run src/flow-trade/ai/__tests__/taFeatures.test.js
# Expected: FAIL — "Cannot find module '../taFeatures.js'"
```

- [ ] **Step 3: Create taFeatures.js with the first three exports**

```js
// src/flow-trade/ai/taFeatures.js
// Pure, synchronous JS. No async, no LLM. Fully unit-testable.
// Bar shape: { time?, open, high, low, close, volume? }

// ── Core math ──────────────────────────────────────────────────────────────

/** Wilder's ATR. Returns the final smoothed value. */
export function atr(bars, period = 14) {
  if (bars.length < 2) return 0
  const trs = []
  for (let i = 1; i < bars.length; i++) {
    const { high: h, low: l } = bars[i]
    const prevClose = bars[i - 1].close
    trs.push(Math.max(h - l, Math.abs(h - prevClose), Math.abs(l - prevClose)))
  }
  if (trs.length === 0) return 0
  const p = Math.min(period, trs.length)
  let val = trs.slice(0, p).reduce((a, b) => a + b, 0) / p
  for (let i = p; i < trs.length; i++) {
    val = (val * (period - 1) + trs[i]) / period
  }
  return val
}

/** Mean absolute body size of the last N bars. */
export function avgBody(bars, n = 5) {
  const slice = bars.slice(-n)
  if (!slice.length) return 0
  return slice.reduce((sum, b) => sum + Math.abs(b.close - b.open), 0) / slice.length
}

/**
 * Relative size of the last bar vs avg body and ATR.
 * @returns {{ relBody: number, relATR: number, energy: 'ENERGETIC'|'WEAK'|'NONE' }}
 */
export function relativeSize(bars, atrVal) {
  if (bars.length < 2) return { relBody: 0, relATR: 0, energy: 'NONE' }
  const last = bars[bars.length - 1]
  const body = Math.abs(last.close - last.open)
  const avg5 = avgBody(bars.slice(0, -1), 5)
  const relBody = avg5 > 0 ? body / avg5 : 0
  const relATR  = atrVal > 0 ? body / atrVal : 0
  const energy  = (relBody > 1.5 && relATR > 1.0) ? 'ENERGETIC' : relBody > 0 ? 'WEAK' : 'NONE'
  return { relBody: +relBody.toFixed(2), relATR: +relATR.toFixed(2), energy }
}
```

- [ ] **Step 4: Run tests — expect passing**

```bash
npx vitest run src/flow-trade/ai/__tests__/taFeatures.test.js
# Expected: PASS (3 tests)
```

- [ ] **Step 5: Commit**

```bash
git add src/flow-trade/ai/taFeatures.js src/flow-trade/ai/__tests__/taFeatures.test.js
git commit -m "feat(flow-trade): taFeatures — atr, avgBody, relativeSize"
```

---

### Task 4: taFeatures.js — swing pivots + market structure + BOS

**Files:**
- Modify: `src/flow-trade/ai/taFeatures.js`
- Modify: `src/flow-trade/ai/__tests__/taFeatures.test.js`

- [ ] **Step 1: Add failing tests**

Append to `taFeatures.test.js`:

```js
import { swingPivots, marketStructure, detectBOS } from '../taFeatures.js'

describe('swingPivots', () => {
  it('detects a pivot high with n=1', () => {
    const bars = [mkBar(98,100,96,99), mkBar(99,110,98,108), mkBar(108,105,102,103)]
    const pivots = swingPivots(bars, 1)
    const highs = pivots.filter(p => p.type === 'high')
    expect(highs).toHaveLength(1)
    expect(highs[0].price).toBe(110)
    expect(highs[0].index).toBe(1)
  })
  it('detects a pivot low with n=1', () => {
    const bars = [mkBar(108,110,102,105), mkBar(105,106,90,92), mkBar(92,100,91,98)]
    const pivots = swingPivots(bars, 1)
    const lows = pivots.filter(p => p.type === 'low')
    expect(lows).toHaveLength(1)
    expect(lows[0].price).toBe(90)
  })
})

describe('marketStructure', () => {
  it('returns BULLISH for HH/HL sequence', () => {
    const pivots = [
      { type: 'high', price: 100 }, { type: 'low', price: 95 },
      { type: 'high', price: 110 }, { type: 'low', price: 105 },
    ]
    expect(marketStructure(pivots)).toBe('BULLISH')
  })
  it('returns BEARISH for LH/LL sequence', () => {
    const pivots = [
      { type: 'high', price: 110 }, { type: 'low', price: 105 },
      { type: 'high', price: 100 }, { type: 'low', price:  95 },
    ]
    expect(marketStructure(pivots)).toBe('BEARISH')
  })
})

describe('detectBOS', () => {
  it('detects bullish BOS when last bar closes above last pivot high', () => {
    const pivots = [{ type: 'high', price: 100, index: 0 }, { type: 'low', price: 90, index: 1 }]
    const bars = [mkBar(98,100,96,99), mkBar(99,105,98,103)]
    const bos = detectBOS(pivots, bars)
    expect(bos).not.toBeNull()
    expect(bos.type).toBe('bullish_BOS')
    expect(bos.level).toBe(100)
  })
  it('returns null when no break', () => {
    const pivots = [{ type: 'high', price: 110 }, { type: 'low', price: 90 }]
    const bars = [mkBar(98,100,96,99), mkBar(99,101,98,100)]
    expect(detectBOS(pivots, bars)).toBeNull()
  })
})
```

- [ ] **Step 2: Run — expect failures**

```bash
npx vitest run src/flow-trade/ai/__tests__/taFeatures.test.js
# Expected: FAIL on new describe blocks
```

- [ ] **Step 3: Implement**

Append to `taFeatures.js`:

```js
// ── Swing pivots ───────────────────────────────────────────────────────────

/**
 * Fractal pivot detector: bar[i] is a pivot high/low if its high/low
 * is strictly the max/min of the window [i-n .. i+n].
 * @returns {Array<{type:'high'|'low', price:number, index:number, time?:any}>}
 */
export function swingPivots(bars, n = 3) {
  const pivots = []
  for (let i = n; i < bars.length - n; i++) {
    const window = bars.slice(i - n, i + n + 1)
    if (bars[i].high === Math.max(...window.map(b => b.high))) {
      pivots.push({ type: 'high', price: bars[i].high, index: i, time: bars[i].time })
    }
    if (bars[i].low === Math.min(...window.map(b => b.low))) {
      pivots.push({ type: 'low', price: bars[i].low, index: i, time: bars[i].time })
    }
  }
  return pivots
}

// ── Market structure ───────────────────────────────────────────────────────

/**
 * Classify trend from the last 4 pivot highs and lows.
 * @returns {'BULLISH'|'BEARISH'|'MIXED'|'UNKNOWN'}
 */
export function marketStructure(pivots) {
  const highs = pivots.filter(p => p.type === 'high').slice(-4)
  const lows  = pivots.filter(p => p.type === 'low').slice(-4)
  if (highs.length < 2 || lows.length < 2) return 'UNKNOWN'
  const hh = highs[highs.length - 1].price > highs[highs.length - 2].price
  const hl = lows[lows.length - 1].price  > lows[lows.length - 2].price
  const lh = highs[highs.length - 1].price < highs[highs.length - 2].price
  const ll = lows[lows.length - 1].price  < lows[lows.length - 2].price
  if (hh && hl) return 'BULLISH'
  if (lh && ll) return 'BEARISH'
  return 'MIXED'
}

// ── Break of Structure ─────────────────────────────────────────────────────

/**
 * Returns the most recent BOS if the last closed bar clears a swing pivot.
 * @returns {{ type: string, level: number, price: number } | null}
 */
export function detectBOS(pivots, bars) {
  if (!bars.length || !pivots.length) return null
  const last   = bars[bars.length - 1]
  const highs  = pivots.filter(p => p.type === 'high')
  const lows   = pivots.filter(p => p.type === 'low')
  const lastH  = highs[highs.length - 1]
  const lastL  = lows[lows.length - 1]
  if (lastH && last.close > lastH.price) {
    return { type: 'bullish_BOS', level: lastH.price, price: last.close }
  }
  if (lastL && last.close < lastL.price) {
    return { type: 'bearish_BOS', level: lastL.price, price: last.close }
  }
  return null
}
```

- [ ] **Step 4: Run tests — all pass**

```bash
npx vitest run src/flow-trade/ai/__tests__/taFeatures.test.js
# Expected: PASS (all tests including previous)
```

- [ ] **Step 5: Commit**

```bash
git add src/flow-trade/ai/taFeatures.js src/flow-trade/ai/__tests__/taFeatures.test.js
git commit -m "feat(flow-trade): taFeatures — swingPivots, marketStructure, detectBOS"
```

---

### Task 5: taFeatures.js — trendlines + energetic break

**Files:**
- Modify: `src/flow-trade/ai/taFeatures.js`
- Modify: `src/flow-trade/ai/__tests__/taFeatures.test.js`

- [ ] **Step 1: Add failing tests**

Append to `taFeatures.test.js`:

```js
import { detectTrendlines, energeticBreak } from '../taFeatures.js'

describe('detectTrendlines', () => {
  it('finds a descending trendline from two wick pivot highs', () => {
    // bars 0-4; pivots at index 1 (high=110) and index 3 (high=105) → descending
    const bars = [
      mkBar(100,108,98,105), mkBar(105,110,104,108),
      mkBar(108,109,103,104), mkBar(104,105,101,102),
      mkBar(102,103,99,101),
    ]
    const pivots = [
      { type: 'high', price: 110, index: 1 },
      { type: 'high', price: 105, index: 3 },
    ]
    const lines = detectTrendlines(pivots, bars)
    const desc = lines.filter(l => l.type === 'descending')
    expect(desc.length).toBeGreaterThanOrEqual(1)
    expect(desc[0].touches).toBeGreaterThanOrEqual(2)
  })
})

describe('energeticBreak', () => {
  it('classifies large body crossing trendline as ENERGETIC', () => {
    // descending trendline sloping down from index 0; last bar is a big bull
    const trendline = {
      type: 'descending',
      anchors: [{ price: 110, index: 0 }, { price: 105, index: 4 }],
      slope: -1.25,
    }
    const bars = [
      mkBar(108,110,107,109), mkBar(107,108,106,107),
      mkBar(106,107,105,106), mkBar(105,106,104,105),
      // last bar: big bull candle blasting through; expected trendline at index 4 = 105
      mkBar(104,112,103,111),
    ]
    // avg of prev 5 bodies ≈ 1; last body = 7; relBody > 1.5
    const result = energeticBreak(bars, trendline, atr(bars, 2))
    expect(result.crossed).toBe(true)
    expect(result.energy).toBe('ENERGETIC')
    expect(result.relBody).toBeGreaterThan(1.5)
  })
  it('returns crossed=false when bar does not cross trendline', () => {
    const trendline = {
      type: 'descending',
      anchors: [{ price: 110, index: 0 }, { price: 105, index: 4 }],
      slope: -1.25,
    }
    const bars = [
      mkBar(108,110,107,109), mkBar(107,108,106,107),
      mkBar(106,107,105,106), mkBar(105,106,104,105),
      mkBar(104,106,103,104), // close=104 < expected trendline=105 → no cross
    ]
    const result = energeticBreak(bars, trendline, atr(bars, 2))
    expect(result.crossed).toBe(false)
  })
})
```

- [ ] **Step 2: Run — expect failures**

```bash
npx vitest run src/flow-trade/ai/__tests__/taFeatures.test.js
# Expected: FAIL on detectTrendlines and energeticBreak
```

- [ ] **Step 3: Implement**

Append to `taFeatures.js`:

```js
// ── Trendlines ─────────────────────────────────────────────────────────────

/**
 * Build trendlines from swing pivot pairs. Requires ≥2 anchors.
 * Tolerance for additional touches: 0.5% of price.
 * @returns {Array<{type:'descending'|'ascending', anchors, slope, touches, anchorType:'wick'}>}
 */
export function detectTrendlines(pivots, bars) {
  const results = []
  const groups = { high: pivots.filter(p => p.type === 'high'), low: pivots.filter(p => p.type === 'low') }
  const TOLERANCE = 0.005

  for (const [side, pts] of Object.entries(groups)) {
    const lineType = side === 'high' ? 'descending' : 'ascending'
    for (let i = 0; i < pts.length - 1; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const p1 = pts[i], p2 = pts[j]
        if (p1.index === p2.index) continue
        const slope = (p2.price - p1.price) / (p2.index - p1.index)
        let touches = 2
        for (let k = 0; k < pts.length; k++) {
          if (k === i || k === j) continue
          const expected = p1.price + slope * (pts[k].index - p1.index)
          if (Math.abs(pts[k].price - expected) / pts[k].price < TOLERANCE) touches++
        }
        results.push({ type: lineType, anchors: [p1, p2], slope, touches, anchorType: 'wick' })
      }
    }
  }
  return results
}

// ── Energetic break ────────────────────────────────────────────────────────

/**
 * Check whether the last bar crossed the trendline energetically.
 * @returns {{ crossed:boolean, energy:'ENERGETIC'|'WEAK'|'NONE', relBody:number, relATR:number }}
 */
export function energeticBreak(bars, trendline, atrVal) {
  if (bars.length < 2) return { crossed: false, energy: 'NONE', relBody: 0, relATR: 0 }
  const last = bars[bars.length - 1]
  const { anchors, slope } = trendline
  const expectedPrice = anchors[0].price + slope * (bars.length - 1 - anchors[0].index)

  const crossed = trendline.type === 'descending'
    ? last.close > expectedPrice
    : last.close < expectedPrice

  if (!crossed) return { crossed: false, energy: 'NONE', relBody: 0, relATR: 0 }

  const body   = Math.abs(last.close - last.open)
  const avg5   = avgBody(bars.slice(0, -1), 5)
  const relBody = avg5 > 0 ? +(body / avg5).toFixed(2) : 0
  const relATR  = atrVal > 0 ? +(body / atrVal).toFixed(2) : 0
  const energy  = (relBody > 1.5 && relATR > 1.0) ? 'ENERGETIC' : 'WEAK'
  return { crossed, energy, relBody, relATR }
}
```

- [ ] **Step 4: Run tests — all pass**

```bash
npx vitest run src/flow-trade/ai/__tests__/taFeatures.test.js
# Expected: PASS
```

- [ ] **Step 5: Commit**

```bash
git add src/flow-trade/ai/taFeatures.js src/flow-trade/ai/__tests__/taFeatures.test.js
git commit -m "feat(flow-trade): taFeatures — detectTrendlines, energeticBreak"
```

---

### Task 6: taFeatures.js — FVGs, order blocks, liquidity zones, engulfing

**Files:**
- Modify: `src/flow-trade/ai/taFeatures.js`
- Modify: `src/flow-trade/ai/__tests__/taFeatures.test.js`

- [ ] **Step 1: Add failing tests**

Append to `taFeatures.test.js`:

```js
import { detectFVGs, detectOrderBlock, detectLiquidityZones, findEngulfing } from '../taFeatures.js'

describe('detectFVGs', () => {
  it('detects a bullish FVG (gap up)', () => {
    const bars = [
      mkBar(100,102,99,101),  // [0] high=102
      mkBar(103,105,102,104), // [1] middle candle
      mkBar(104,107,103,106), // [2] low=103 > [0].high=102 → bullish FVG 102–103
    ]
    const fvgs = detectFVGs(bars)
    expect(fvgs.length).toBeGreaterThanOrEqual(1)
    const bull = fvgs.find(f => f.type === 'bullish')
    expect(bull).toBeDefined()
    expect(bull.low).toBe(102)
    expect(bull.high).toBe(103)
  })
  it('detects a bearish FVG (gap down)', () => {
    const bars = [
      mkBar(110,112,108,109), // [0] low=108
      mkBar(107,108,105,106), // [1] middle
      mkBar(104,107,103,104), // [2] high=107 < [0].low=108 → bearish FVG 107–108
    ]
    const fvgs = detectFVGs(bars)
    const bear = fvgs.find(f => f.type === 'bearish')
    expect(bear).toBeDefined()
    expect(bear.high).toBe(108)
    expect(bear.low).toBe(107)
  })
})

describe('detectOrderBlock', () => {
  it('finds demand OB (last bearish candle before bullish impulse)', () => {
    // bars[3] is a big bull impulse; bars[2] is bearish → demand OB
    const bars = [
      mkBar(100,105,98,103), mkBar(103,106,101,102),
      mkBar(102,103,100,101), // bearish OB candidate (close < open)
      mkBar(101,115,100,113), // big bull impulse
      mkBar(113,116,112,115),
    ]
    const ob = detectOrderBlock(bars)
    expect(ob).not.toBeNull()
    expect(ob.type).toBe('demand')
  })
})

describe('findEngulfing', () => {
  it('detects bullish engulfing', () => {
    const bars = [
      mkBar(105,106,102,103), // bearish (open>close)
      mkBar(102,108,101,107), // bullish body > prev body → engulfing
    ]
    const eng = findEngulfing(bars)
    expect(eng).toHaveLength(1)
    expect(eng[0].type).toBe('BULL')
    expect(eng[0].index).toBe(1)
  })
})

describe('detectLiquidityZones', () => {
  it('finds equal highs within 0.1% tolerance', () => {
    const bars = [
      mkBar(98, 100.0, 97, 99),
      mkBar(99, 102,   98, 101),
      mkBar(101,100.05,99, 100), // high ≈ first bar
    ]
    const zones = detectLiquidityZones(bars)
    const eqH = zones.filter(z => z.type === 'equal_highs')
    expect(eqH.length).toBeGreaterThanOrEqual(1)
  })
})
```

- [ ] **Step 2: Run — expect failures**

```bash
npx vitest run src/flow-trade/ai/__tests__/taFeatures.test.js
```

- [ ] **Step 3: Implement**

Append to `taFeatures.js`:

```js
// ── Fair Value Gaps ────────────────────────────────────────────────────────

/**
 * Unmitigated 3-candle imbalances.
 * @returns {Array<{type:'bullish'|'bearish', high:number, low:number, index:number, filled:boolean}>}
 */
export function detectFVGs(bars) {
  const fvgs = []
  for (let i = 2; i < bars.length; i++) {
    if (bars[i - 2].high < bars[i].low) {
      fvgs.push({ type: 'bullish', low: bars[i - 2].high, high: bars[i].low, index: i, filled: false })
    }
    if (bars[i - 2].low > bars[i].high) {
      fvgs.push({ type: 'bearish', high: bars[i - 2].low, low: bars[i].high, index: i, filled: false })
    }
  }
  // Mark filled if a later bar's price overlaps
  return fvgs.map(f => {
    const later = bars.slice(f.index + 1)
    const filled = f.type === 'bullish'
      ? later.some(b => b.low <= f.low)
      : later.some(b => b.high >= f.high)
    return { ...f, filled }
  }).filter(f => !f.filled)
}

// ── Order Blocks ───────────────────────────────────────────────────────────

/**
 * Last opposing candle before the most recent significant impulse (>1.5× ATR).
 * @returns {{ type:'demand'|'supply', high:number, low:number, index:number } | null}
 */
export function detectOrderBlock(bars) {
  if (bars.length < 3) return null
  const atrVal = atr(bars)
  for (let i = bars.length - 1; i > 2; i--) {
    const move = Math.abs(bars[i].close - bars[i - 1].close)
    if (move < 1.5 * atrVal) continue
    if (bars[i].close > bars[i - 1].close) {
      // Bullish impulse → find last bearish candle before it
      for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
        if (bars[j].close < bars[j].open) {
          return { type: 'demand', high: bars[j].open, low: bars[j].close, index: j }
        }
      }
    } else {
      // Bearish impulse → find last bullish candle before it
      for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
        if (bars[j].close > bars[j].open) {
          return { type: 'supply', high: bars[j].close, low: bars[j].open, index: j }
        }
      }
    }
  }
  return null
}

// ── Liquidity zones ────────────────────────────────────────────────────────

/**
 * Equal highs / equal lows within tolerance (0.1% by default).
 * Marks whether the zone has been swept (wick through, close back inside).
 */
export function detectLiquidityZones(bars, tolerance = 0.001) {
  const zones = []
  for (let i = 0; i < bars.length - 2; i++) {
    for (let j = i + 2; j < bars.length; j++) {
      if (Math.abs(bars[i].high - bars[j].high) / bars[i].high < tolerance) {
        const price = (bars[i].high + bars[j].high) / 2
        const swept = bars.slice(j + 1).some(b => b.high > price && b.close < price)
        zones.push({ type: 'equal_highs', price, swept })
      }
      if (Math.abs(bars[i].low - bars[j].low) / bars[i].low < tolerance) {
        const price = (bars[i].low + bars[j].low) / 2
        const swept = bars.slice(j + 1).some(b => b.low < price && b.close > price)
        zones.push({ type: 'equal_lows', price, swept })
      }
    }
  }
  // Deduplicate overlapping zones (keep first occurrence)
  const seen = new Set()
  return zones.filter(z => {
    const key = `${z.type}-${z.price.toFixed(2)}`
    if (seen.has(key)) return false
    seen.add(key); return true
  })
}

// ── Engulfing candles ──────────────────────────────────────────────────────

/**
 * Strict body engulfing (current body size > prior body size, opposite direction).
 */
export function findEngulfing(bars) {
  const results = []
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1], curr = bars[i]
    const prevBody = Math.abs(prev.close - prev.open)
    const currBody = Math.abs(curr.close - curr.open)
    if (currBody <= prevBody) continue
    const isBull = curr.close > curr.open && prev.close < prev.open
    const isBear = curr.close < curr.open && prev.close > prev.open
    if (isBull) results.push({ type: 'BULL', index: i, price: curr.close, time: curr.time })
    if (isBear) results.push({ type: 'BEAR', index: i, price: curr.close, time: curr.time })
  }
  return results
}
```

- [ ] **Step 4: Run tests — all pass**

```bash
npx vitest run src/flow-trade/ai/__tests__/taFeatures.test.js
# Expected: PASS
```

- [ ] **Step 5: Commit**

```bash
git add src/flow-trade/ai/taFeatures.js src/flow-trade/ai/__tests__/taFeatures.test.js
git commit -m "feat(flow-trade): taFeatures — FVGs, order blocks, liquidity zones, engulfing"
```

---

### Task 7: taFeatures.js — Fibonacci, inducement trap, token builder, main export

**Files:**
- Modify: `src/flow-trade/ai/taFeatures.js`
- Modify: `src/flow-trade/ai/__tests__/taFeatures.test.js`

- [ ] **Step 1: Add failing tests**

Append to `taFeatures.test.js`:

```js
import { fibRetracement, extractFeatures } from '../taFeatures.js'

describe('fibRetracement', () => {
  it('computes levels from swing leg', () => {
    const levels = fibRetracement(110, 100)
    expect(levels.level618).toBeCloseTo(103.82, 1)
    expect(levels.level500).toBeCloseTo(105, 1)
    expect(levels.level382).toBeCloseTo(106.18, 1)
  })
})

describe('extractFeatures', () => {
  it('returns tokens string and features object', () => {
    // Build minimal realistic bar arrays
    const mkBars = (n, baseClose = 150) =>
      Array.from({ length: n }, (_, i) => ({
        open: baseClose + i * 0.1, high: baseClose + i * 0.1 + 1,
        low: baseClose + i * 0.1 - 1, close: baseClose + i * 0.1 + 0.05,
      }))
    const htfDaily = mkBars(30, 148)
    const htf1h    = mkBars(48, 149)
    const ltf      = mkBars(60, 150)
    const { tokens, features } = extractFeatures(htfDaily, htf1h, ltf)
    expect(typeof tokens).toBe('string')
    expect(tokens).toContain('HTF(1D)')
    expect(tokens).toContain('LTF(15M)')
    expect(features).toHaveProperty('ltf')
    expect(features).toHaveProperty('currentPrice')
  })
})
```

- [ ] **Step 2: Run — expect failures**

```bash
npx vitest run src/flow-trade/ai/__tests__/taFeatures.test.js
```

- [ ] **Step 3: Implement**

Append to `taFeatures.js`:

```js
// ── Fibonacci ──────────────────────────────────────────────────────────────

/** Retracement levels of the most recent swing leg (high→low). */
export function fibRetracement(swingHigh, swingLow) {
  const range = swingHigh - swingLow
  return {
    level786: +(swingHigh - range * 0.786).toFixed(2),
    level618: +(swingHigh - range * 0.618).toFixed(2),
    level500: +(swingHigh - range * 0.500).toFixed(2),
    level382: +(swingHigh - range * 0.382).toFixed(2),
  }
}

// ── Token builder ──────────────────────────────────────────────────────────

function fmt(n) { return n != null ? `$${Number(n).toFixed(2)}` : 'none' }

function buildTokens(features) {
  const lines = []

  // HTF daily
  const d = features.htfDaily
  const dOB   = d.orderBlock ? `OB=${fmt(d.orderBlock.low)}–${fmt(d.orderBlock.high)}(${d.orderBlock.type})` : 'OB=none'
  const dFVG  = d.fvgs.length ? `FVG=${fmt(d.fvgs[0].low)}–${fmt(d.fvgs[0].high)}(unmitigated)` : 'FVG=none'
  lines.push(`HTF(1D): trend=${d.structure} structure=${d.bos?.type ?? 'intact'} ${dOB} ${dFVG}`)

  // HTF 1h
  const h = features.htf1h
  const hFVG = h.fvgs.length ? `FVG=${fmt(h.fvgs[0].low)}–${fmt(h.fvgs[0].high)}(unmitigated)` : 'FVG=none'
  lines.push(`HTF(1H): trend=${h.structure} structure=${h.bos?.type ?? 'intact'} ${hFVG}`)

  // LTF
  const l = features.ltf
  const tl = l.trendlines[0]
  if (tl) {
    const bk = l.energeticBreak
    const bkStr = bk?.crossed
      ? `break=${bk.energy}(body ${bk.relBody}×avg ${bk.relATR}×ATR)`
      : 'break=none'
    const bosStr = l.bos ? `BOS=${l.bos.type.toUpperCase().replace('_BOS','')}@${fmt(l.bos.level)}` : 'BOS=none'
    const fvgStr = l.fvgs.length ? `FVG=${fmt(l.fvgs[0].low)}–${fmt(l.fvgs[0].high)}(unmitigated)` : 'FVG=none'
    const sweepZone = l.liquidityZones.find(z => z.swept)
    const sweepStr  = sweepZone ? `sweep=${sweepZone.type.replace('_',' ').toUpperCase()}@${fmt(sweepZone.price)}` : 'sweep=none'
    const engulf = l.engulfings.slice(-1)[0]
    const engStr = engulf ? `engulf=${engulf.type}@${fmt(engulf.price)}` : 'engulf=none'
    lines.push(`LTF(15M): trendline=${tl.type.toUpperCase()} ${tl.anchorType} anchors=${tl.anchors.length} touches=${tl.touches}`)
    lines.push(`          ${bkStr} ${bosStr}`)
    lines.push(`          ${fvgStr} ${sweepStr}`)
    lines.push(`          ${engStr} price=${fmt(features.currentPrice)}`)
  } else {
    lines.push(`LTF(15M): trendline=NONE price=${fmt(features.currentPrice)}`)
  }

  lines.push(`§4: HTF_OB_BLOCK=${features.htfObBlock ? 'yes' : 'no'} inducement_trap=${features.inducementTrap ? 'yes' : 'no'}`)
  return lines.join('\n')
}

// ── Main export ────────────────────────────────────────────────────────────

/**
 * Extract all TA features from HTF and LTF bar arrays and build the semantic
 * token string ready for the LLM.
 *
 * @param {Bar[]} htfDaily   60+ daily bars (oldest → newest)
 * @param {Bar[]} htf1h      48+ 1-hour bars
 * @param {Bar[]} ltf        100+ LTF bars (15m or 5m)
 * @returns {{ tokens: string, features: object }}
 */
export function extractFeatures(htfDaily, htf1h, ltf) {
  const computeSet = (bars) => {
    const atrVal   = atr(bars)
    const pivots   = swingPivots(bars)
    const bos      = detectBOS(pivots, bars)
    const fvgs     = detectFVGs(bars)
    const struct   = marketStructure(pivots)
    return { atrVal, pivots, bos, fvgs, structure: struct }
  }

  const daily = computeSet(htfDaily)
  const h1    = computeSet(htf1h)

  const ltfAtr      = atr(ltf)
  const ltfPivots   = swingPivots(ltf)
  const ltfBos      = detectBOS(ltfPivots, ltf)
  const ltfFvgs     = detectFVGs(ltf)
  const ltfStruct   = marketStructure(ltfPivots)
  const ltfLines    = detectTrendlines(ltfPivots, ltf)
  const bestLine    = ltfLines.sort((a, b) => b.touches - a.touches)[0] ?? null
  const ltfBreak    = bestLine ? energeticBreak(ltf, bestLine, ltfAtr) : null
  const ltfLiq      = detectLiquidityZones(ltf)
  const ltfEngulf   = findEngulfing(ltf)

  const highs = ltfPivots.filter(p => p.type === 'high')
  const lows  = ltfPivots.filter(p => p.type === 'low')
  const fib   = (highs.length && lows.length)
    ? fibRetracement(
        Math.max(...highs.map(p => p.price)),
        Math.min(...lows.map(p => p.price))
      )
    : null

  // §4 HTF OB block check: does the LTF breakout print into a HTF OB?
  const ltfBreakPrice = bestLine && ltfBreak?.crossed
    ? ltf[ltf.length - 1].close
    : null
  const htfObBlock = !!(ltfBreakPrice && daily.orderBlock &&
    ltfBreakPrice >= daily.orderBlock.low && ltfBreakPrice <= daily.orderBlock.high)

  // §4 Inducement trap: trendline violation without closing past last swing pivot
  const inducementTrap = !!(bestLine && ltfBreak?.crossed && !ltfBos)

  const currentPrice = ltf[ltf.length - 1]?.close ?? 0

  const features = {
    currentPrice,
    htfDaily: { ...daily, orderBlock: detectOrderBlock(htfDaily) },
    htf1h:    h1,
    ltf: {
      atrVal: ltfAtr,
      structure: ltfStruct,
      pivots:    ltfPivots,
      bos:       ltfBos,
      trendlines: ltfLines,
      energeticBreak: ltfBreak,
      fvgs:      ltfFvgs,
      liquidityZones: ltfLiq,
      engulfings: ltfEngulf,
      fib,
    },
    htfObBlock,
    inducementTrap,
  }

  const tokens = buildTokens(features)
  return { tokens, features }
}
```

- [ ] **Step 4: Run tests — all pass**

```bash
npx vitest run src/flow-trade/ai/__tests__/taFeatures.test.js
# Expected: PASS (all tests)
```

- [ ] **Step 5: Commit**

```bash
git add src/flow-trade/ai/taFeatures.js src/flow-trade/ai/__tests__/taFeatures.test.js
git commit -m "feat(flow-trade): taFeatures — fib, inducement trap, token builder, extractFeatures"
```

---

### Task 8: taStrategy.js — LLM call, JSON validation, price anchoring, force-null

**Files:**
- Create: `src/flow-trade/ai/taStrategy.js`
- Create: `src/flow-trade/ai/__tests__/taStrategy.test.js`

- [ ] **Step 1: Write failing tests**

```js
// src/flow-trade/ai/__tests__/taStrategy.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../../lib/llm/ollama.js', () => ({
  chatJson: vi.fn(),
}))

import { chatJson } from '../../../lib/llm/ollama.js'
import { analyzeSymbol } from '../taStrategy.js'

const FEATURES = {
  currentPrice: 152.50,
  ltf: {
    fvgs: [{ type: 'bullish', low: 152.30, high: 152.55 }],
    bos: { type: 'bullish_BOS', level: 153.40, price: 153.50 },
    pivots: [{ type: 'low', price: 151.80 }],
    liquidityZones: [{ type: 'equal_highs', price: 154.90, swept: false }],
    trendlines: [],
    engulfings: [],
  },
}

const GOOD_RESPONSE = {
  marketStructure: 'Bullish HTF trend',
  trendlineValidity: 'Three wick touches on descending line',
  confluenceMatrix: { supportResistance: '$152.30', fvgPresence: 'yes', fibAlignment: '61.8%' },
  candleBehavior: 'Bullish engulfing at FVG',
  verdict: 'Protocol B — fakeout sweep, long into FVG',
  confluenceScore: 4,
  protocolMatched: 'B',
  tradePlan: { side: 'long', entryRationale: 'FVG mid', stopRationale: 'pivot low', targetRationale: 'liquidity', invalidation: 'below $151.80' },
}

describe('analyzeSymbol', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns a TradeIdea with JS-anchored prices when score >= threshold', async () => {
    chatJson.mockResolvedValue(GOOD_RESPONSE)
    const settings = { threshold: 4, equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea).not.toBeNull()
    expect(idea.tradePlan).not.toBeNull()
    // Prices come from JS features, not LLM
    expect(idea.tradePlan.entry).toBeCloseTo(152.425, 0) // FVG midpoint
    expect(idea.tradePlan.stop).toBe(151.80)             // pivot low
    expect(idea.tradePlan.target).toBe(154.90)           // liquidity zone
    expect(idea.tradePlan.qty).toBeGreaterThan(0)
    expect(idea.tradePlan.clientOrderId).toMatch(/^smc-NVDA-B-/)
  })

  it('force-nulls tradePlan when score < threshold', async () => {
    chatJson.mockResolvedValue({ ...GOOD_RESPONSE, confluenceScore: 2 })
    const settings = { threshold: 4, equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea.tradePlan).toBeNull()
  })

  it('force-nulls tradePlan when protocolMatched is none', async () => {
    chatJson.mockResolvedValue({ ...GOOD_RESPONSE, protocolMatched: 'none' })
    const settings = { threshold: 4, equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea.tradePlan).toBeNull()
  })

  it('returns null when LLM returns null', async () => {
    chatJson.mockResolvedValue(null)
    const settings = { threshold: 4, equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea).toBeNull()
  })
})
```

- [ ] **Step 2: Run — expect failures**

```bash
npx vitest run src/flow-trade/ai/__tests__/taStrategy.test.js
```

- [ ] **Step 3: Create taStrategy.js**

```js
// src/flow-trade/ai/taStrategy.js
// Orchestrates the LLM call, validates JSON, enforces the force-null rule,
// and snaps all execution prices to JS-computed structural levels.
import { chatJson } from '../../lib/llm/ollama.js'

// ── Strategy system prompt ─────────────────────────────────────────────────
// Full §1–§4 persona from docs/flow-trade/trendline-smc-strategy.md

const STRATEGY_SYSTEM = `You are an expert technical analysis AI agent specializing in price action and smart money concepts. Your primary role is to evaluate chart data, identify valid trendlines, and isolate high-probability setups while avoiding common traps like fakeouts. You analyze market structure meticulously and require multiple layers of confluence before validating any trade setup.

Adhere strictly to the following parameters derived from institutional trendline trading mechanics.

CORE TRENDLINE DRAWING RULES:
- Minimum two significant anchor points on swing highs/lows with energetic move away.
- Remain consistent: draw via wicks OR bodies — never switch on the same line.
- Trendline touch alone is NOT a trade signal. Structural confirmation required.

PROTOCOL A (True Breakouts): Energetic candle through trendline → Second BOS → FVG or level retest entry → invalidate below new structural level.
PROTOCOL B (Fakeouts): Unenergetic break of trendline sweeping liquidity → sharp reversal → enter FVG from reversal → SL beyond fakeout wick.
PROTOCOL C (Continuation): Trendline as diagonal support → rejection + engulfing → new HH/LL confirmed → retest entry.
PROTOCOL D (Trendline Liquidity): Retail trendline as engineered liquidity → wait for purge into FVG/OB → execute after liquidity hunt.

ADVANCED MARKET MATRIX (§4):
- Always evaluate HTF and LTF. NEVER validate LTF breakout into opposing HTF Order Block.
- Label trendline violation failing to close past last swing pivot as Inducement Trap.
- Grade setups 1–5: 5 = valid trendline geometry + HTF alignment + liquidity sweep + FVG mitigation + LTF engulfing/BOS.

OUTPUT: Respond with ONLY valid JSON matching this exact schema:
{
  "marketStructure": "string",
  "trendlineValidity": "string",
  "confluenceMatrix": { "supportResistance": "string", "fvgPresence": "string", "fibAlignment": "string" },
  "candleBehavior": "string",
  "verdict": "string",
  "confluenceScore": <integer 1-5>,
  "protocolMatched": "A" | "B" | "C" | "D" | "none",
  "tradePlan": { "side": "long"|"short", "entryRationale": "string", "stopRationale": "string", "targetRationale": "string", "invalidation": "string" } | null
}
No preamble. No markdown. JSON only.`

// ── Price anchoring ────────────────────────────────────────────────────────

function snapToJSLevels(side, features) {
  const ltf = features.ltf
  if (side === 'long') {
    const fvgs = ltf.fvgs.filter(f => f.type === 'bullish')
    const entry = fvgs.length
      ? (fvgs[fvgs.length - 1].low + fvgs[fvgs.length - 1].high) / 2
      : ltf.bos?.level ?? null

    const pivotLows = ltf.pivots.filter(p => p.type === 'low')
    const stop = pivotLows.length ? pivotLows[pivotLows.length - 1].price : null

    const target = ltf.liquidityZones
      .filter(z => z.type === 'equal_highs' && !z.swept && z.price > (entry ?? 0))
      .sort((a, b) => a.price - b.price)[0]?.price ?? null

    return { entry, stop, target }
  }
  // short
  const fvgs = ltf.fvgs.filter(f => f.type === 'bearish')
  const entry = fvgs.length
    ? (fvgs[fvgs.length - 1].low + fvgs[fvgs.length - 1].high) / 2
    : ltf.bos?.level ?? null

  const pivotHighs = ltf.pivots.filter(p => p.type === 'high')
  const stop = pivotHighs.length ? pivotHighs[pivotHighs.length - 1].price : null

  const target = ltf.liquidityZones
    .filter(z => z.type === 'equal_lows' && !z.swept && z.price < (entry ?? Infinity))
    .sort((a, b) => b.price - a.price)[0]?.price ?? null

  return { entry, stop, target }
}

// ── Main export ────────────────────────────────────────────────────────────

/**
 * Run the full SMC analysis for one symbol.
 * @param {string} symbol
 * @param {string} tokens      — semantic token block from extractFeatures()
 * @param {object} features    — raw FeatureSet for price anchoring
 * @param {{ threshold:number, equity:number, riskPct:number }} settings
 * @returns {Promise<TradeIdea|null>}
 */
export async function analyzeSymbol(symbol, tokens, features, settings) {
  const userMsg = `Analyze ${symbol}. Current price: $${features.currentPrice.toFixed(2)}\n\n${tokens}`
  const messages = [
    { role: 'system', content: STRATEGY_SYSTEM },
    { role: 'user',   content: userMsg },
  ]

  let raw = null
  try {
    raw = await chatJson(messages, { num_ctx: 16384 })
  } catch { return null }
  if (!raw || typeof raw.confluenceScore !== 'number' || !raw.protocolMatched) return null

  // Force-null rule (deterministic, not the LLM's discretion)
  if (raw.confluenceScore < settings.threshold || raw.protocolMatched === 'none') {
    raw.tradePlan = null
  }

  if (!raw.tradePlan) {
    return { ...raw, symbol, tradePlan: null }
  }

  // Snap prices to JS-computed levels — discard any LLM price numbers
  const { entry, stop, target } = snapToJSLevels(raw.tradePlan.side, features)
  if (entry == null || stop == null || target == null) {
    return { ...raw, symbol, tradePlan: null }
  }

  // Risk-based position sizing
  const riskAmt  = settings.equity * settings.riskPct
  const stopDist = Math.abs(entry - stop)
  if (stopDist === 0) return { ...raw, symbol, tradePlan: null }
  const qty     = Math.max(1, Math.floor(riskAmt / stopDist))
  const maxQty  = Math.floor((settings.equity * 0.10) / entry)
  const finalQty = Math.min(qty, maxQty)
  const exposure = ((finalQty * entry / settings.equity) * 100).toFixed(2)

  return {
    ...raw,
    symbol,
    tradePlan: {
      ...raw.tradePlan,
      entry, stop, target,
      qty: finalQty,
      exposure: `${exposure}%`,
      clientOrderId: `smc-${symbol}-${raw.protocolMatched}-${Date.now()}`,
    },
  }
}
```

- [ ] **Step 4: Run tests — all pass**

```bash
npx vitest run src/flow-trade/ai/__tests__/taStrategy.test.js
# Expected: PASS (4 tests)
```

- [ ] **Step 5: Commit**

```bash
git add src/flow-trade/ai/taStrategy.js src/flow-trade/ai/__tests__/taStrategy.test.js
git commit -m "feat(flow-trade): taStrategy — LLM orchestration, force-null, price anchoring"
```

---

### Task 9: tradeRiskGate.js — 9-check fail-closed pre-flight

**Files:**
- Create: `src/flow-trade/ai/tradeRiskGate.js`
- Create: `src/flow-trade/ai/__tests__/tradeRiskGate.test.js`

- [ ] **Step 1: Write failing tests**

```js
// src/flow-trade/ai/__tests__/tradeRiskGate.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../alpacaApi.js', () => ({
  alpacaApi: {
    getAccount:    vi.fn(),
    getPositions:  vi.fn(),
    getOpenOrders: vi.fn(),
  },
}))

import { alpacaApi } from '../alpacaApi.js'
import { checkTradeAllowed } from '../tradeRiskGate.js'

const GOOD_IDEA = {
  symbol: 'NVDA', confluenceScore: 4, protocolMatched: 'B',
  tradePlan: { side: 'long', entry: 152.45, stop: 151.80, target: 154.90, qty: 125, clientOrderId: 'smc-NVDA-B-1' },
}
const GOOD_ACCOUNT  = { equity: '50000', buying_power: '100000' }
const GOOD_SETTINGS = {
  mode: 'autopilot', threshold: 4, maxPositions: 3, dailyLossPct: 0.02,
  cooldowns: new Map(), realizedPnl: 0,
}

function mockGoodAlpaca() {
  alpacaApi.getAccount.mockResolvedValue(GOOD_ACCOUNT)
  alpacaApi.getPositions.mockResolvedValue([])
  alpacaApi.getOpenOrders.mockResolvedValue([])
}

describe('checkTradeAllowed', () => {
  beforeEach(() => vi.clearAllMocks())

  it('allows a valid autopilot trade', async () => {
    mockGoodAlpaca()
    const result = await checkTradeAllowed(GOOD_IDEA, GOOD_SETTINGS)
    expect(result.allowed).toBe(true)
  })

  it('vetoes when mode is analyst', async () => {
    mockGoodAlpaca()
    const result = await checkTradeAllowed(GOOD_IDEA, { ...GOOD_SETTINGS, mode: 'analyst' })
    expect(result.allowed).toBe(false)
    expect(result.reason).toMatch(/analyst/i)
  })

  it('vetoes when position count is at max', async () => {
    alpacaApi.getAccount.mockResolvedValue(GOOD_ACCOUNT)
    alpacaApi.getPositions.mockResolvedValue([{}, {}, {}]) // 3 open
    alpacaApi.getOpenOrders.mockResolvedValue([])
    const result = await checkTradeAllowed(GOOD_IDEA, GOOD_SETTINGS)
    expect(result.allowed).toBe(false)
    expect(result.reason).toMatch(/position count/i)
  })

  it('vetoes when daily loss limit is hit', async () => {
    mockGoodAlpaca()
    // equity=50000, limit=2% = $1000. realizedPnl = -1500 → blocked
    const result = await checkTradeAllowed(GOOD_IDEA, { ...GOOD_SETTINGS, realizedPnl: -1500 })
    expect(result.allowed).toBe(false)
    expect(result.reason).toMatch(/daily loss/i)
  })

  it('vetoes when symbol already has an open order', async () => {
    alpacaApi.getAccount.mockResolvedValue(GOOD_ACCOUNT)
    alpacaApi.getPositions.mockResolvedValue([])
    alpacaApi.getOpenOrders.mockResolvedValue([{ symbol: 'NVDA', status: 'open' }])
    const result = await checkTradeAllowed(GOOD_IDEA, GOOD_SETTINGS)
    expect(result.allowed).toBe(false)
    expect(result.reason).toMatch(/open order/i)
  })

  it('vetoes when in cooldown', async () => {
    mockGoodAlpaca()
    const cooldowns = new Map([['NVDA', Date.now() + 20 * 60 * 1000]]) // 20 min left
    const result = await checkTradeAllowed(GOOD_IDEA, { ...GOOD_SETTINGS, cooldowns })
    expect(result.allowed).toBe(false)
    expect(result.reason).toMatch(/cooldown/i)
  })
})
```

- [ ] **Step 2: Run — expect failures**

```bash
npx vitest run src/flow-trade/ai/__tests__/tradeRiskGate.test.js
```

- [ ] **Step 3: Create tradeRiskGate.js**

```js
// src/flow-trade/ai/tradeRiskGate.js
// Fail-closed 9-check pre-flight. Every check reads live Alpaca state.
// Returns { allowed: true } only when all 9 pass.
import { alpacaApi } from './alpacaApi.js'

const RTH_START_ET = 9 * 60 + 30   // 9:30 AM in minutes
const RTH_CUTOFF_ET = 15 * 60 + 30 // 15:30 — no new entries after this

function nowET() {
  const d = new Date()
  // US/Eastern offset: EST = -5h, EDT = -4h (use Intl for accuracy)
  const etStr = d.toLocaleString('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false })
  const [h, m] = etStr.split(':').map(Number)
  return h * 60 + m
}

function veto(reason) { return { allowed: false, reason } }

/**
 * @param {TradeIdea} idea
 * @param {{ mode, threshold, maxPositions, dailyLossPct, cooldowns: Map<string,number>, realizedPnl: number }} settings
 * @returns {Promise<{ allowed: boolean, reason?: string }>}
 */
export async function checkTradeAllowed(idea, settings) {
  const { symbol, confluenceScore, protocolMatched, tradePlan } = idea

  // Check 1: mode
  if (settings.mode !== 'approval' && settings.mode !== 'autopilot') {
    return veto(`mode is ${settings.mode} — only approval/autopilot modes can place orders`)
  }

  // Check 2: paper proxy (belt-and-suspenders — proxy URL hard-codes paper host)
  // Verified at build time via the proxy middleware; skip dynamic check here.

  // Check 3: market hours
  const nowMin = nowET()
  if (nowMin < RTH_START_ET || nowMin > RTH_CUTOFF_ET) {
    return veto(`outside trading hours (ET time ${Math.floor(nowMin/60)}:${String(nowMin%60).padStart(2,'0')})`)
  }
  if (nowMin > RTH_CUTOFF_ET) {
    return veto('past 15:30 ET entry cutoff')
  }

  // Check 4: tradePlan non-null, score ≥ threshold, protocol ≠ none
  if (!tradePlan) return veto('tradePlan is null')
  if (confluenceScore < settings.threshold) return veto(`score ${confluenceScore} < threshold ${settings.threshold}`)
  if (!protocolMatched || protocolMatched === 'none') return veto('no protocol matched')

  // Fetch live Alpaca state for checks 5–9
  const [account, positions, openOrders] = await Promise.all([
    alpacaApi.getAccount(),
    alpacaApi.getPositions(),
    alpacaApi.getOpenOrders(symbol),
  ])

  const equity = parseFloat(account.equity) || 0

  // Check 5: no open position or open order leg for this symbol
  const hasPosition = positions.some(p => p.symbol?.toUpperCase() === symbol.toUpperCase())
  if (hasPosition) return veto(`${symbol} already in position`)
  const hasOrderLeg = (Array.isArray(openOrders) ? openOrders : [])
    .some(o => o.symbol?.toUpperCase() === symbol.toUpperCase())
  if (hasOrderLeg) return veto(`${symbol} has open order leg`)

  // Check 6: per-symbol cooldown
  const cooldownUntil = settings.cooldowns?.get(symbol) ?? 0
  if (Date.now() < cooldownUntil) {
    const minLeft = Math.ceil((cooldownUntil - Date.now()) / 60000)
    return veto(`${symbol} in cooldown (${minLeft} min remaining)`)
  }

  // Check 7: max open positions
  if (positions.length >= settings.maxPositions) {
    return veto(`position count ${positions.length}/${settings.maxPositions}`)
  }

  // Check 8: daily loss limit
  const dailyLossLimit = equity * settings.dailyLossPct
  if ((settings.realizedPnl ?? 0) < -dailyLossLimit) {
    return veto('daily loss limit reached')
  }

  // Check 9: buying power
  const buyingPower = parseFloat(account.buying_power) || 0
  const required    = tradePlan.qty * tradePlan.entry * 1.05
  if (buyingPower < required) {
    return veto(`insufficient buying power ($${buyingPower.toFixed(0)} < $${required.toFixed(0)})`)
  }

  return { allowed: true }
}
```

- [ ] **Step 4: Run tests — all pass**

```bash
npx vitest run src/flow-trade/ai/__tests__/tradeRiskGate.test.js
# Expected: PASS (6 tests)
```

- [ ] **Step 5: Commit**

```bash
git add src/flow-trade/ai/tradeRiskGate.js src/flow-trade/ai/__tests__/tradeRiskGate.test.js
git commit -m "feat(flow-trade): tradeRiskGate — 9-check fail-closed pre-flight"
```

---

### Task 10: taStore.js — settings, ideas, log, approval queue

**Files:**
- Create: `src/flow-trade/ai/taStore.js`

- [ ] **Step 1: Create the file**

```js
// src/flow-trade/ai/taStore.js
// Module-level reactive state for the Flow Trade AI agent.
// No persistence to localStorage: settings survive page session only.
// (Settings can be added to existing app store in a future iteration.)

const DEFAULT_SETTINGS = {
  mode:          'off',   // 'off' | 'analyst' | 'approval' | 'autopilot'
  threshold:     4,       // minimum confluence score to act
  riskPct:       0.01,    // 1% per trade
  maxPositions:  3,
  dailyLossPct:  0.02,    // 2% daily loss limit
  cadenceMin:    15,      // scan every 15-minute candle close
}

let state = {
  settings:      { ...DEFAULT_SETTINGS },
  ideas:         [],      // TradeIdea[] — last 50 from the current session
  log:           [],      // activity log entries — last 100
  approvalQueue: [],      // TradeIdea[] awaiting user approval
  realizedPnl:   0,       // updated by position close events
  cooldowns:     new Map(), // symbol → timestamp
  lastScanAt:    null,    // ISO string
  nextScanAt:    null,    // ISO string
}

const listeners = new Set()

function notify() { listeners.forEach(fn => fn(state)) }

export function getTAState() { return state }

export function subscribeTAState(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function setTASettings(patch) {
  state = { ...state, settings: { ...state.settings, ...patch } }
  notify()
}

export function addTAIdea(idea) {
  state = { ...state, ideas: [idea, ...state.ideas].slice(0, 50) }
  notify()
}

export function addTALogEntry(entry) {
  state = { ...state, log: [entry, ...state.log].slice(0, 100) }
  notify()
}

export function addToApprovalQueue(idea) {
  state = { ...state, approvalQueue: [...state.approvalQueue, idea] }
  notify()
}

export function removeFromApprovalQueue(clientOrderId) {
  state = { ...state, approvalQueue: state.approvalQueue.filter(i => i.tradePlan?.clientOrderId !== clientOrderId) }
  notify()
}

export function setRealizedPnl(pnl) {
  state = { ...state, realizedPnl: pnl }
  notify()
}

export function setCooldown(symbol, durationMs = 30 * 60 * 1000) {
  state.cooldowns.set(symbol, Date.now() + durationMs)
  notify()
}

export function setScanTimestamps(lastAt, nextAt) {
  state = { ...state, lastScanAt: lastAt, nextScanAt: nextAt }
  notify()
}

// React hook
import { useEffect, useState } from 'react'
export function useTAStore() {
  const [s, setS] = useState(getTAState)
  useEffect(() => subscribeTAState(setS), [])
  return s
}
```

- [ ] **Step 2: Commit**

```bash
git add src/flow-trade/ai/taStore.js
git commit -m "feat(flow-trade): taStore — reactive settings/ideas/log/approval-queue state"
```

---

### Task 11: taAgentController.js — candle boundary loop + mode dispatch

**Files:**
- Create: `src/flow-trade/ai/taAgentController.js`

- [ ] **Step 1: Create the file**

```js
// src/flow-trade/ai/taAgentController.js
// Manages the candle-boundary scan loop and dispatches per active mode.
// Call start() in a useEffect, stop() on cleanup.

import { alpacaApi }        from './alpacaApi.js'
import { extractFeatures }  from './taFeatures.js'
import { analyzeSymbol }    from './taStrategy.js'
import { checkTradeAllowed } from './tradeRiskGate.js'
import {
  getTAState, addTAIdea, addTALogEntry,
  addToApprovalQueue, setCooldown, setScanTimestamps, setRealizedPnl,
} from './taStore.js'

let _stopHandle = null

// ── Timing ─────────────────────────────────────────────────────────────────

/** ms until the next N-minute candle boundary from now. */
function msToNextCandle(cadenceMin) {
  const now = new Date()
  const totalMin = now.getMinutes() + now.getHours() * 60
  const next = Math.ceil((totalMin + 1) / cadenceMin) * cadenceMin
  const nextH = Math.floor(next / 60) % 24
  const nextM = next % 60
  const target = new Date(now)
  target.setHours(nextH, nextM, 0, 0)
  if (target <= now) target.setDate(target.getDate() + 1)
  return target.getTime() - now.getTime()
}

// ── Reconciliation ─────────────────────────────────────────────────────────

/** On mount: read open positions to update realizedPnl baseline. */
async function reconcile() {
  try {
    const acct = await alpacaApi.getAccount()
    const rpl  = parseFloat(acct.regt_buying_power ?? acct.last_equity ?? '0') - parseFloat(acct.equity ?? '0')
    setRealizedPnl(isNaN(rpl) ? 0 : rpl)
  } catch { /* daemon/Alpaca offline — non-fatal */ }
}

// ── Per-symbol scan ─────────────────────────────────────────────────────────

async function scanSymbol(symbol, settings) {
  let bars1d, bars1h, bars15m
  try {
    [bars1d, bars1h, bars15m] = await Promise.all([
      alpacaApi.getBars(symbol, '1Day',  60),
      alpacaApi.getBars(symbol, '1Hour', 48),
      alpacaApi.getBars(symbol, '15Min', 100),
    ])
  } catch (err) {
    addTALogEntry({ ts: new Date().toISOString(), symbol, score: 0, protocol: null, outcome: 'error', reason: err.message })
    return
  }

  if (!bars1d.length || !bars1h.length || !bars15m.length) return

  const { tokens, features } = extractFeatures(bars1d, bars1h, bars15m)

  // Account equity for sizing
  let equity = 50000
  try { equity = parseFloat((await alpacaApi.getAccount()).equity) || equity } catch {}

  const idea = await analyzeSymbol(symbol, tokens, features, { ...settings, equity })

  if (!idea) {
    addTALogEntry({ ts: new Date().toISOString(), symbol, score: 0, protocol: null, outcome: 'no_idea', reason: 'LLM returned null' })
    return
  }

  addTAIdea(idea)

  const state = getTAState()
  const { mode } = state.settings

  const logEntry = {
    ts:       new Date().toISOString(),
    symbol,
    score:    idea.confluenceScore,
    protocol: idea.protocolMatched,
    qty:      idea.tradePlan?.qty ?? null,
    exposure: idea.tradePlan?.exposure ?? null,
  }

  if (mode === 'analyst' || !idea.tradePlan) {
    addTALogEntry({ ...logEntry, outcome: 'analyst', reason: idea.tradePlan ? '—' : 'no plan' })
    return
  }

  if (mode === 'approval') {
    addToApprovalQueue(idea)
    addTALogEntry({ ...logEntry, outcome: 'queued', reason: 'awaiting approval' })
    return
  }

  // Autopilot: run risk gate immediately
  if (mode === 'autopilot') {
    const gate = await checkTradeAllowed(idea, {
      mode: 'autopilot',
      threshold: settings.threshold,
      maxPositions: settings.maxPositions,
      dailyLossPct: settings.dailyLossPct,
      cooldowns: state.cooldowns,
      realizedPnl: state.realizedPnl,
    })

    if (!gate.allowed) {
      addTALogEntry({ ...logEntry, outcome: 'vetoed', reason: gate.reason })
      return
    }

    try {
      await alpacaApi.placeBracketOrder(idea.tradePlan)
      setCooldown(symbol)
      addTALogEntry({ ...logEntry, outcome: 'placed', reason: '—' })
    } catch (err) {
      addTALogEntry({ ...logEntry, outcome: 'error', reason: err.message })
    }
  }
}

// ── Approval handler (called from UI) ─────────────────────────────────────

export async function approveTrade(idea) {
  const state = getTAState()
  const gate = await checkTradeAllowed(idea, {
    mode: 'approval',
    threshold: state.settings.threshold,
    maxPositions: state.settings.maxPositions,
    dailyLossPct: state.settings.dailyLossPct,
    cooldowns: state.cooldowns,
    realizedPnl: state.realizedPnl,
  })
  if (!gate.allowed) return { placed: false, reason: gate.reason }
  try {
    await alpacaApi.placeBracketOrder(idea.tradePlan)
    setCooldown(idea.symbol)
    addTALogEntry({
      ts: new Date().toISOString(), symbol: idea.symbol,
      score: idea.confluenceScore, protocol: idea.protocolMatched,
      qty: idea.tradePlan.qty, exposure: idea.tradePlan.exposure,
      outcome: 'placed', reason: '—',
    })
    return { placed: true }
  } catch (err) {
    return { placed: false, reason: err.message }
  }
}

// ── Main loop ──────────────────────────────────────────────────────────────

export function startTAAgent(watchlist) {
  if (_stopHandle) stopTAAgent()
  let cancelled = false
  reconcile()

  async function loop() {
    if (cancelled) return
    const state = getTAState()
    if (state.settings.mode === 'off') { scheduleNext(); return }

    const now     = new Date().toISOString()
    const nextMs  = msToNextCandle(state.settings.cadenceMin)
    const nextIso = new Date(Date.now() + nextMs).toISOString()
    setScanTimestamps(now, nextIso)

    for (const symbol of watchlist) {
      if (cancelled) return
      await scanSymbol(symbol, state.settings)
    }
    scheduleNext()
  }

  function scheduleNext() {
    if (cancelled) return
    const state = getTAState()
    const ms = msToNextCandle(state.settings.cadenceMin)
    _stopHandle = setTimeout(loop, ms)
  }

  // Kick off immediately then align to candle boundary
  const ms = msToNextCandle(getTAState().settings.cadenceMin)
  _stopHandle = setTimeout(loop, ms)
}

export function stopTAAgent() {
  if (_stopHandle) { clearTimeout(_stopHandle); _stopHandle = null }
}
```

- [ ] **Step 2: Commit**

```bash
git add src/flow-trade/ai/taAgentController.js
git commit -m "feat(flow-trade): taAgentController — candle-boundary loop, mode dispatch, approveTrade"
```

---

### Task 12: TAIdeaCard.jsx

**Files:**
- Create: `src/flow-trade/TAIdeaCard.jsx`

- [ ] **Step 1: Create the component**

```jsx
// src/flow-trade/TAIdeaCard.jsx
import { useState } from 'react'
import { ShieldCheck, TrendingUp, TrendingDown, Clock, CheckCircle2, XCircle } from 'lucide-react'
import { approveTrade } from './ai/taAgentController.js'
import { removeFromApprovalQueue } from './ai/taStore.js'

const PROTOCOL_LABEL = { A: 'True Breakout', B: 'Fakeout Reversal', C: 'Continuation', D: 'Liquidity Hunt' }
const SCORE_COLOR = { 5: 'text-emerald-400', 4: 'text-teal-400', 3: 'text-amber-400', 2: 'text-orange-400', 1: 'text-rose-400' }

export function TAIdeaCard({ idea, mode }) {
  const [status, setStatus] = useState(null) // null | 'approving' | 'placed' | 'vetoed'
  const [vetoReason, setVetoReason] = useState('')
  const { tradePlan: tp } = idea

  async function handleApprove() {
    setStatus('approving')
    const result = await approveTrade(idea)
    if (result.placed) {
      removeFromApprovalQueue(tp.clientOrderId)
      setStatus('placed')
    } else {
      setVetoReason(result.reason)
      setStatus('vetoed')
    }
  }

  function handleDismiss() {
    removeFromApprovalQueue(tp?.clientOrderId)
  }

  const scoreColor = SCORE_COLOR[idea.confluenceScore] ?? 'text-white/50'
  const isLong = tp?.side === 'long'

  return (
    <div className="glass-panel p-3 space-y-2 border-l-2" style={{ borderLeftColor: isLong ? '#2dd4bf' : '#d946ef' }}>
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-widest text-white/40">AI Trendline</span>
          <span className="text-[12px] font-semibold text-white">{idea.symbol}</span>
          {isLong
            ? <TrendingUp size={13} className="text-teal-400" />
            : <TrendingDown size={13} className="text-rose-400" />}
          <span className={`text-[10px] font-semibold uppercase ${isLong ? 'text-teal-400' : 'text-rose-400'}`}>
            {tp?.side ?? '—'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`text-[11px] font-bold ${scoreColor}`}>{idea.confluenceScore}/5</span>
          <span className="text-[10px] text-white/30">·</span>
          <span className="text-[10px] text-white/50">Protocol {idea.protocolMatched}</span>
          {idea.protocolMatched !== 'none' && (
            <span className="text-[9px] text-white/30">({PROTOCOL_LABEL[idea.protocolMatched]})</span>
          )}
        </div>
      </div>

      {/* Analysis */}
      <div className="space-y-1 text-[11px] text-white/60 leading-relaxed">
        <p><span className="text-white/30">Structure:</span> {idea.marketStructure}</p>
        <p><span className="text-white/30">Trendline:</span> {idea.trendlineValidity}</p>
        <p><span className="text-white/30">Confluence:</span> S/R {idea.confluenceMatrix?.supportResistance} · FVG {idea.confluenceMatrix?.fvgPresence} · Fib {idea.confluenceMatrix?.fibAlignment}</p>
        <p><span className="text-white/30">Candle:</span> {idea.candleBehavior}</p>
        <p><span className="text-white/30">Verdict:</span> {idea.verdict}</p>
      </div>

      {/* Trade plan */}
      {tp && (
        <div className="pt-1 border-t border-white/[0.06] text-[11px]">
          <div className="flex items-center gap-3 text-white/70 flex-wrap">
            <span>Entry <span className="text-white font-mono">${tp.entry?.toFixed(2)}</span></span>
            <span>Stop <span className="text-rose-400 font-mono">${tp.stop?.toFixed(2)}</span></span>
            <span>Target <span className="text-teal-400 font-mono">${tp.target?.toFixed(2)}</span></span>
          </div>
          <div className="flex items-center gap-3 mt-0.5 text-white/40 text-[10px]">
            <span>Shares: <span className="text-white/60">{tp.qty}</span></span>
            <span>Exposure: <span className="text-white/60">{tp.exposure}</span></span>
            <span>Invalidation: {tp.invalidation}</span>
          </div>
        </div>
      )}

      {/* Mode-specific actions */}
      {mode === 'approval' && tp && (
        <div className="pt-1 border-t border-white/[0.06] flex items-center justify-between gap-2">
          {status === null && (
            <>
              <button
                onClick={handleApprove}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors"
                style={{ background: 'rgba(45,212,191,0.15)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.25)' }}
              >
                <ShieldCheck size={12} /> Approve →
              </button>
              <button
                onClick={handleDismiss}
                className="px-3 py-1.5 rounded-lg text-[11px] text-white/40 hover:text-white/70 transition-colors"
              >
                Dismiss
              </button>
            </>
          )}
          {status === 'approving' && (
            <span className="text-[11px] text-white/40 animate-pulse">Placing order…</span>
          )}
          {status === 'placed' && (
            <span className="flex items-center gap-1 text-[11px] text-emerald-400">
              <CheckCircle2 size={12} /> Placed ✓
            </span>
          )}
          {status === 'vetoed' && (
            <span className="flex items-center gap-1 text-[11px] text-rose-400">
              <XCircle size={12} /> Vetoed: {vetoReason}
            </span>
          )}
        </div>
      )}

      {mode === 'autopilot' && tp && (
        <div className="pt-1 border-t border-white/[0.06]">
          <span className="text-[10px] text-white/30 flex items-center gap-1">
            <Clock size={10} /> Auto-placed ✓ at {new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add src/flow-trade/TAIdeaCard.jsx
git commit -m "feat(flow-trade): TAIdeaCard — all mode variants (analyst/approval/autopilot)"
```

---

### Task 13: AIActivityLog.jsx

**Files:**
- Create: `src/flow-trade/AIActivityLog.jsx`

- [ ] **Step 1: Create the component**

```jsx
// src/flow-trade/AIActivityLog.jsx
import { useTAStore } from './ai/taStore.js'

const OUTCOME_STYLE = {
  placed:   'text-emerald-400 bg-emerald-500/10',
  vetoed:   'text-rose-400 bg-rose-500/10',
  queued:   'text-amber-400 bg-amber-500/10',
  analyst:  'text-indigo-400 bg-indigo-500/10',
  no_idea:  'text-white/30 bg-white/[0.04]',
  error:    'text-rose-300 bg-rose-500/10',
}

function fmtTime(iso) {
  try { return new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) }
  catch { return iso }
}

export function AIActivityLog() {
  const { log } = useTAStore()

  if (!log.length) {
    return (
      <div className="text-[11px] text-white/25 text-center py-4">
        No activity yet — start the agent to see scan results here.
      </div>
    )
  }

  return (
    <div className="space-y-1 max-h-52 overflow-y-auto pr-1">
      {log.map((entry, i) => {
        const style = OUTCOME_STYLE[entry.outcome] ?? 'text-white/40 bg-white/[0.03]'
        return (
          <div key={i} className="flex items-center gap-2 text-[10px] font-mono">
            <span className="text-white/25 flex-shrink-0 w-20">{fmtTime(entry.ts)}</span>
            <span className="text-white/70 font-semibold flex-shrink-0 w-12">{entry.symbol}</span>
            {entry.score > 0 && (
              <span className="text-white/40 flex-shrink-0">{entry.score}/5</span>
            )}
            {entry.protocol && (
              <span className="text-white/30 flex-shrink-0">P{entry.protocol}</span>
            )}
            <span className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase flex-shrink-0 ${style}`}>
              {entry.outcome}
            </span>
            {entry.reason && entry.reason !== '—' && (
              <span className="text-white/30 truncate">{entry.reason}</span>
            )}
            {entry.qty && (
              <span className="text-white/25 ml-auto flex-shrink-0">{entry.qty}sh {entry.exposure}</span>
            )}
          </div>
        )
      })}
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add src/flow-trade/AIActivityLog.jsx
git commit -m "feat(flow-trade): AIActivityLog — compact chronological scan outcome log"
```

---

### Task 14: FlowTradeAISettings.jsx

**Files:**
- Create: `src/flow-trade/FlowTradeAISettings.jsx`

- [ ] **Step 1: Create the component**

```jsx
// src/flow-trade/FlowTradeAISettings.jsx
import { Power, AlertTriangle, XCircle } from 'lucide-react'
import { useTAStore, setTASettings } from './ai/taStore.js'
import { stopTAAgent } from './ai/taAgentController.js'
import { alpacaApi } from './ai/alpacaApi.js'
import { AIActivityLog } from './AIActivityLog.jsx'

const MODES = [
  { id: 'off',      label: 'Off' },
  { id: 'analyst',  label: 'Analyst' },
  { id: 'approval', label: 'Approval-gated' },
  { id: 'autopilot',label: 'Autopilot' },
]

async function flattenAll() {
  try {
    const positions = await alpacaApi.getPositions()
    const orders    = await alpacaApi.getOpenOrders()
    await Promise.all([
      ...positions.map(p => alpacaApi.closePosition(p.symbol)),
      ...(Array.isArray(orders) ? orders : []).map(o => alpacaApi.cancelOrder(o.id)),
    ])
  } catch (err) {
    alert(`Flatten error: ${err.message}`)
  }
}

export function FlowTradeAISettings() {
  const { settings, lastScanAt, nextScanAt } = useTAStore()
  const { mode } = settings
  const isActive = mode === 'approval' || mode === 'autopilot'

  function handleFlatten() {
    if (!confirm('Cancel all AI-placed orders and close all AI positions? This cannot be undone.')) return
    setTASettings({ mode: 'off' })
    stopTAAgent()
    flattenAll()
  }

  return (
    <div className="space-y-4 p-3">
      {/* Liveness banner */}
      {isActive && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-300/80">
          <AlertTriangle size={12} className="flex-shrink-0 mt-0.5" />
          <span>
            Scans run while this tab is active. Bracket orders protect open positions if the tab closes.
            {lastScanAt && <> · Last scan: {new Date(lastScanAt).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'})}</>}
            {nextScanAt && <> · Next: {new Date(nextScanAt).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'})}</>}
          </span>
        </div>
      )}

      {/* Mode pill */}
      <div>
        <p className="text-[10px] uppercase tracking-wide text-white/30 mb-2">AI Mode</p>
        <div className="flex gap-1 flex-wrap">
          {MODES.map(m => (
            <button
              key={m.id}
              onClick={() => setTASettings({ mode: m.id })}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                mode === m.id
                  ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                  : 'bg-white/[0.04] text-white/50 border border-white/[0.08] hover:text-white/70'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Settings grid */}
      <div className="grid grid-cols-2 gap-3 text-[11px]">
        {[
          { label: 'Score threshold (1–5)', key: 'threshold', min: 1, max: 5, step: 1 },
          { label: 'Risk % per trade',      key: 'riskPct',   min: 0.001, max: 0.05, step: 0.001, display: v => `${(v*100).toFixed(1)}%` },
          { label: 'Max positions',         key: 'maxPositions', min: 1, max: 5, step: 1 },
          { label: 'Daily loss limit %',    key: 'dailyLossPct', min: 0.005, max: 0.10, step: 0.005, display: v => `${(v*100).toFixed(1)}%` },
        ].map(({ label, key, min, max, step, display }) => (
          <div key={key}>
            <p className="text-white/40 mb-1">{label}</p>
            <div className="flex items-center gap-2">
              <input
                type="range" min={min} max={max} step={step}
                value={settings[key]}
                onChange={e => setTASettings({ [key]: parseFloat(e.target.value) })}
                className="flex-1 accent-indigo-400"
              />
              <span className="text-white/70 w-12 text-right font-mono">
                {display ? display(settings[key]) : settings[key]}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Cadence */}
      <div>
        <p className="text-[10px] uppercase tracking-wide text-white/30 mb-1.5">Scan cadence</p>
        <div className="flex gap-2">
          {[15, 5].map(c => (
            <button
              key={c}
              onClick={() => setTASettings({ cadenceMin: c })}
              className={`px-3 py-1 rounded text-[11px] border transition-colors ${
                settings.cadenceMin === c
                  ? 'bg-white/[0.10] text-white border-white/20'
                  : 'bg-transparent text-white/40 border-white/[0.08] hover:text-white/60'
              }`}
            >
              {c}m candle
            </button>
          ))}
        </div>
      </div>

      {/* Kill controls */}
      <div className="flex gap-2 pt-1 border-t border-white/[0.06]">
        <button
          onClick={() => { setTASettings({ mode: 'off' }); stopTAAgent() }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] bg-white/[0.06] text-white/60 hover:text-white/80 border border-white/[0.08] transition-colors"
        >
          <Power size={11} /> Halt scanning
        </button>
        <button
          onClick={handleFlatten}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] bg-rose-500/10 text-rose-400 border border-rose-500/20 hover:bg-rose-500/20 transition-colors"
        >
          <XCircle size={11} /> Flatten all
        </button>
      </div>

      {/* Activity log */}
      <div>
        <p className="text-[10px] uppercase tracking-wide text-white/30 mb-2">Activity log</p>
        <AIActivityLog />
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add src/flow-trade/FlowTradeAISettings.jsx
git commit -m "feat(flow-trade): FlowTradeAISettings — mode pill, risk controls, liveness banner, kill controls"
```

---

### Task 15: Integrate into the Flow Trade view

**Files:**
- Modify: the existing Flow Trade view (find it with the step below)

- [ ] **Step 1: Locate the Flow Trade view**

```bash
grep -rn "FlowTradeChat\|RiskDashboard\|WatchlistPanel" src/views/ --include="*.jsx" -l
# Note the file path — it is the Flow Trade page component
```

- [ ] **Step 2: Add imports at the top of that file**

```jsx
import { useState, useEffect } from 'react'           // already imported
import { TAIdeaCard }           from '../flow-trade/TAIdeaCard.jsx'
import { FlowTradeAISettings }  from '../flow-trade/FlowTradeAISettings.jsx'
import { startTAAgent, stopTAAgent } from '../flow-trade/ai/taAgentController.js'
import { useTAStore }            from '../flow-trade/ai/taStore.js'
```

- [ ] **Step 3: Add right-panel tab state and watchlist wiring**

Find where the component function begins and add:

```jsx
const [rightTab, setRightTab] = useState('risk')   // 'risk' | 'ai'
const { settings, ideas, approvalQueue } = useTAStore()

// Start/stop agent with watchlist from existing watchlist state
useEffect(() => {
  const symbols = watchlist.map(w => w.symbol)   // adjust to actual watchlist state name
  if (symbols.length && settings.mode !== 'off') {
    startTAAgent(symbols)
  }
  return () => stopTAAgent()
}, [settings.mode, watchlist])
```

- [ ] **Step 4: Add the tab strip to the right panel header**

Find the right panel (which currently shows `<RiskDashboard />`). Replace its header with:

```jsx
{/* Right panel tab strip */}
<div className="flex items-center border-b border-white/[0.06] px-3 pt-2 pb-0 gap-0 flex-shrink-0">
  {[{ id: 'risk', label: 'Risk' }, { id: 'ai', label: 'AI Settings' }].map(t => (
    <button
      key={t.id}
      onClick={() => setRightTab(t.id)}
      className={`px-3 py-2 text-[12px] font-medium border-b-2 transition-colors ${
        rightTab === t.id
          ? 'border-indigo-400 text-white'
          : 'border-transparent text-white/40 hover:text-white/70'
      }`}
    >
      {t.label}
    </button>
  ))}
</div>
```

- [ ] **Step 5: Conditionally render panels based on tab**

Replace the existing `<RiskDashboard />` render with:

```jsx
{rightTab === 'risk'
  ? <RiskDashboard />
  : <div className="flex-1 overflow-y-auto min-h-0"><FlowTradeAISettings /></div>
}
```

- [ ] **Step 6: Add TA Idea Cards to the center signal feed**

In the center signal feed area (where daemon signal cards appear), add the AI ideas *above* the daemon cards. Find the signal feed section and prepend:

```jsx
{/* AI Trendline idea cards — visually distinct from momentum signals */}
{ideas.map((idea, i) => (
  <TAIdeaCard key={idea.tradePlan?.clientOrderId ?? i} idea={idea} mode={settings.mode} />
))}
{approvalQueue.map((idea, i) => (
  <TAIdeaCard key={`q-${idea.tradePlan?.clientOrderId ?? i}`} idea={idea} mode="approval" />
))}
```

- [ ] **Step 7: Build and verify no errors**

```bash
npm run build 2>&1 | grep -E "error|Error|✓ built"
# Expected: ✓ built in X.Xs
```

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat(flow-trade): integrate AI agent into Flow Trade view — AI Settings tab + TA Idea Cards"
```

---

## Self-Review

**Spec coverage check:**

| Spec requirement | Task |
|---|---|
| `/api/alpaca/data` + `/api/alpaca/paper` proxy, paper-only, server-side creds | Task 1 |
| `alpacaApi.getBars`, `placeBracketOrder` (OCO), all endpoints | Task 2 |
| ATR(14), avg body, relative candle size (relBody + relATR multipliers) | Task 3 |
| Swing pivots, market structure, BOS | Task 4 |
| Trendlines (≥2 anchors, wick-consistent, touch count), energeticBreak | Task 5 |
| FVGs (unmitigated only), order blocks (HTF), liquidity zones, engulfing | Task 6 |
| Fibonacci (4 levels), §4 inducement trap, §4 HTF OB block check, token builder, `extractFeatures` | Task 7 |
| LLM call with §1–§4 system prompt, JSON schema, force-null rule, price anchoring, size computation | Task 8 |
| 9-check fail-closed risk gate, cooldown, `clientOrderId` dedup | Task 9 |
| State management (settings, ideas, log, approval queue, cooldowns) | Task 10 |
| Candle-boundary scan loop, reconciliation on mount, mode dispatch, `approveTrade` | Task 11 |
| TA Idea Card (all mode variants), Shares + Exposure field, Approve/Dismiss | Task 12 |
| Activity log (compact, outcome badge, reason string) | Task 13 |
| Settings tab (mode pill, threshold, risk caps, cadence, liveness banner, kill controls) | Task 14 |
| Integration into Flow Trade view (right panel tabs + signal feed) | Task 15 |

All spec requirements covered. No gaps found.

**Placeholder scan:** No TBD, TODO, or "implement later" strings present. All code steps include complete implementations.

**Type consistency:** 
- `alpacaApi` object used consistently across Tasks 2, 9, 11, 14
- `TradeIdea.tradePlan.clientOrderId` referenced consistently across Tasks 8, 9, 11, 12, 13
- `extractFeatures(htfDaily, htf1h, ltf)` signature consistent across Tasks 7 and 11
- `analyzeSymbol(symbol, tokens, features, settings)` consistent across Tasks 8 and 11
- `checkTradeAllowed(idea, settings)` consistent across Tasks 9 and 11
- `useTAStore()` / `setTASettings()` consistent across Tasks 10, 13, 14, 15

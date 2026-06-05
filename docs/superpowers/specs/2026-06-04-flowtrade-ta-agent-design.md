# Flow Trade — Trendline / SMC AI Agent Design Spec

**Date:** 2026-06-04
**Status:** Approved — ready for implementation planning
**Strategy source:** `docs/flow-trade/trendline-smc-strategy.md`
**Related prior spec:** `docs/superpowers/specs/2026-05-12-flow-trade-ai-design.md`

---

## Goal

Extend the existing Flow Trade paper-trading workspace with an AI agent that applies the user's trendline / Smart Money Concepts (SMC) methodology (§1–§4 of the strategy spec) to intraday Alpaca paper data, produces structured TA verdicts, and — depending on the user-selected mode — either surfaces those verdicts as advisory cards, queues them for one-click approval, or auto-places bracket orders without per-trade intervention.

The system is entirely app-side. The external Flow Trade daemon (which runs the existing Momentum/VWAP/ORB scanner) is not modified.

---

## Foundational Decisions

| # | Decision |
|---|----------|
| 1 | **App-side only** — no daemon edits. All new code lives in `src/flow-trade/ai/` and one Vite middleware. |
| 2 | **Intraday day-trades only** — HTF = 1h + daily for structure; LTF = 15m primary + 5m optional for entries. Fits the existing 3:55 PM ET force-close / daily risk reset without conflict. |
| 3 | **Paper-only at the network layer** — the Alpaca proxy hard-codes the `paper-api.alpaca.markets` upstream; the live host is unreachable through it regardless of any setting. |
| 4 | **Deterministic JS for all geometry** — swing pivots, trendlines, FVGs, ATR, candle metrics, fibs, BOS detection computed in `taFeatures.js`. The LLM receives only semantic tokens and returns only qualitative judgments (direction, protocol, score, narrative). |
| 5 | **LLM price anchoring** — execution prices (entry, stop, target) are snapped to JS-computed structural levels *after* the LLM call. LLM-invented price numbers are discarded. |
| 6 | **Force-null rule** — `tradePlan` is set to `null` in `taStrategy.js` (not by the LLM) whenever `confluenceScore < settings.threshold` or `protocolMatched === none`. No stale/low-confidence plan ever reaches the execution path. |
| 7 | **Bracket OCO orders** — every entry is a server-side OCO bracket (entry + attached stop-loss + take-profit). Open positions are protected by Alpaca's servers even if the tab closes. |
| 8 | **Three active modes + Off** — selected in a Flow Trade settings tab; persisted in app state. The Analyst engine is shared; execution modes layer on top. |
| 9 | **Candle-boundary scanning** — LTF candle close triggers each scan cycle (not a loose timer). `taFeatures.js` always evaluates closed bars; mid-candle data is never acted on. |

---

## Architecture Overview

Six focused units, all within the app:

```
[Alpaca Data Proxy]   ──bars (HTF + LTF)──►  [taFeatures.js]
                                                     │
                                             semantic tokens
                                                     │
                                                     ▼
                                             [taStrategy.js / LLM]
                                                     │
                                          TradeIdea (or null)
                                                     │
                                   ┌─────────────────┴──────────────────┐
                                   │                                    │
                              mode=Analyst                    mode=Approval or Autopilot
                                   │                                    │
                              display card                     [tradeRiskGate.js]
                                   │                                    │
                                   │                          pass → placeBracketOrder
                                   │                          fail → veto + log reason
                                   │                                    │
                              [UI: TA Idea Cards, Activity Log, Trade Journal]
                                           ▲
                              [taAgentController.js]
                                           ▲
                              [Flow Trade Settings Tab]
```

### 1. Alpaca Proxy (`vite-plugin-daemon-info.js` — new middleware)

Two upstream targets, both via Vite dev middleware (same pattern as `/api/buffer`, `/api/higgsfield`):

- **`/api/alpaca/data`** → `data.alpaca.markets` — OHLCV bar data for any symbol and timeframe.
- **`/api/alpaca/paper`** → `paper-api.alpaca.markets` — account, positions, orders, bracket placement.

The live API host (`api.alpaca.markets`) is not exposed through any proxy route. Paper-only is enforced at the network layer.

Credentials are injected server-side from `~/.flowagent/alpaca-paper.json` (already used by the existing daemon — no new secret storage). The browser never sees the key or secret.

Client: `src/flow-trade/ai/alpacaApi.js` — exports `getBars(symbol, timeframe, limit)`, `getAccount()`, `getPositions()`, `getOpenOrders(symbol?)`, `placeBracketOrder(params)`, `cancelOrder(id)`, `closePosition(symbol)`.

### 2. Feature Extractor (`src/flow-trade/ai/taFeatures.js`)

Pure, synchronous JS. No async, no LLM, fully unit-testable. Takes raw OHLCV arrays (HTF + LTF) and returns a `FeatureSet`:

#### Computed metrics

| Metric | Detail |
|--------|--------|
| **ATR(14)** | Average True Range over 14 bars — denominator for all relative-size comparisons |
| **Avg body (5-bar)** | Mean absolute body size of the 5 candles preceding the key candle |
| **Relative candle size** | `body / avg5body` and `body / ATR14` — both expressed as a multiplier, e.g. `2.1× body, 1.8× ATR` |
| **Swing pivots** | Fractal highs/lows (N-bar lookback each side); minimum move threshold = 0.5 × ATR to exclude noise |
| **Market structure** | HH/HL (bullish), LH/LL (bearish), or Mixed, on both HTF and LTF independently |
| **BOS / CHoCH** | Break of Structure / Change of Character detected from latest pivot sequence |
| **Trendlines** | Regressed from swing anchors (≥2 required); both wick-consistent and body-consistent sets calculated; touch count, slope, distance from current price |
| **Energetic break** | Whether the most recent trendline cross candle has `relBody > 1.5×` avg **and** `relATR > 1.0×`; classified ENERGETIC, WEAK, or NONE |
| **FVG** | 3-candle imbalance — gap between candle[i−2].high and candle[i].low (bullish) or inverse (bearish); tracks fill status |
| **Order block** | Last opposing-direction candle body before the most recent impulse move; HTF only |
| **Liquidity zones** | Equal highs / equal lows within 0.1% tolerance; sweep detection (wick beyond zone, close back inside) |
| **Fibonacci retracement** | Of the most recent swing leg; 38.2%, 50%, 61.8%, 78.6% levels |
| **Engulfing candles** | Strict (body fully engulfs prior body) on LTF |
| **HTF OB intersection** | Whether the LTF trendline break price falls inside a HTF Order Block (used for §4 Inducement Filter) |

#### Semantic token output (example)

```
HTF(1D): trend=BULLISH structure=HH/HL OB=$148.20–149.10(demand) FVG=none
HTF(1H): trend=BULLISH structure=HH/HL FVG=$151.80–152.10(unmitigated)
LTF(15M): trendline=DESC wicks anchors=3 touches=3
          break=ENERGETIC(body 2.1×avg 1.8×ATR) BOS=CONFIRMED@$153.40
          FVG=$152.30–152.55(unmitigated) sweep=EQUAL_HIGHS@$153.80
          engulf=BULL@$152.48 price=$152.51
§4: HTF_OB_BLOCK=no inducement_trap=no
```

All token strings are deterministic functions of the input — identical bars always produce identical tokens.

### 3. Strategy Engine (`src/flow-trade/ai/taStrategy.js`)

**System prompt:** the full §1–§4 strategy persona from `docs/flow-trade/trendline-smc-strategy.md`.

**User message:** symbol + current price + the semantic token block from `taFeatures.js`.

**Required LLM JSON schema:**
```json
{
  "marketStructure":    "string — §3.1 narrative",
  "trendlineValidity":  "string — anchor points, wick vs body, validity rationale",
  "confluenceMatrix": {
    "supportResistance": "string",
    "fvgPresence":       "string",
    "fibAlignment":      "string"
  },
  "candleBehavior":   "string — §3.4 narrative",
  "verdict":          "string — §3.5 qualitative verdict",
  "confluenceScore":  "integer 1–5",
  "protocolMatched":  "A | B | C | D | none",
  "tradePlan": {
    "side":         "long | short",
    "entryRationale": "string",
    "stopRationale":  "string",
    "targetRationale":"string",
    "invalidation":   "string"
  }
}
```
`tradePlan` may be `null` in the LLM response if the model judges the setup unactionable.

**Post-LLM enforcement (deterministic, in `taStrategy.js`):**
1. If `confluenceScore < settings.threshold` OR `protocolMatched === none` → force `tradePlan = null`. No exception.
2. Snap execution prices to JS-computed levels: entry → nearest FVG midpoint or broken S/R; stop → extreme of fakeout wick (Protocol B) or structural invalidation low/high; target → next major liquidity level. Discard any price numbers the LLM may have included in `tradePlan`.
3. Compute `qty = floor((equity × riskPct) / abs(entry − stop))`, clamp to `floor(equity × 0.10 / entry)`.
4. Compute `exposure = qty × entry / equity` as a percentage.
5. Return a `TradeIdea`: the LLM fields + the JS-computed `{ entry, stop, target, qty, exposure }`, or `null`.

Calls the existing Ollama bridge (`chatJson`) with `num_ctx: 16384`. Falls back gracefully if Ollama is offline (logs, returns null, does not throw).

### 4. Risk Gate (`src/flow-trade/ai/tradeRiskGate.js`)

Fail-closed. All nine checks must pass. Each veto returns `{ allowed: false, reason: string }`. Reads live Alpaca state on every call.

| # | Check | Veto reason |
|---|-------|-------------|
| 1 | Mode must be Approval (post-approve) or Autopilot | `"mode is Analyst or Off"` |
| 2 | Proxy upstream confirmed as paper host | `"non-paper host detected"` |
| 3 | Current time within RTH and before 15:30 ET | `"outside trading hours"` or `"past 15:30 ET entry cutoff"` |
| 4 | `tradePlan` non-null, score ≥ threshold, protocol ≠ none | `"score 3 < threshold 4"` / `"no protocol matched"` |
| 5 | No open position **and** no open order (any leg) for this symbol | `"NVDA already in position"` / `"NVDA has open order leg"` |
| 6 | Per-symbol cooldown expired (default 30 min post-fill or post-veto) | `"NVDA in cooldown (18 min remaining)"` |
| 7 | Open position count < max (default 3) | `"position count 3/3"` |
| 8 | Today's realized P&L > −(dailyLossPct × equity) | `"daily loss limit reached"` |
| 9 | Buying power ≥ `qty × entry × 1.05` (5% buffer) | `"insufficient buying power"` |

Pass → `alpacaApi.placeBracketOrder({ symbol, side, qty, entry, stop, target, clientOrderId })`.

`clientOrderId` format: `smc-{symbol}-{protocolMatched}-{timestamp}` — Alpaca rejects duplicate IDs, providing a second-layer idempotency guarantee beyond check 5.

### 5. Mode Controller (`src/flow-trade/ai/taAgentController.js`)

Manages the scan loop, dispatches per mode, writes the activity log and trade journal.

**Scan loop:**
- Computes milliseconds to the next LTF candle close (aligned to real clock, e.g. next 15-minute boundary).
- `setTimeout` to that boundary, then iterates the watchlist sequentially.
- On mount: reconciles existing open positions and orders from Alpaca via `client_order_id` prefix `smc-` before starting the loop.

**Per mode:**

| Mode | Behavior |
|------|----------|
| `off` | Loop not started. No API calls. |
| `analyst` | Fetches bars → features → strategy. Emits `TradeIdea` to UI. No risk gate, no order. |
| `approval` | Same as Analyst + pushes to approval queue. User taps Approve → risk gate runs → order placed (or vetoed). |
| `autopilot` | Same as Analyst + risk gate runs immediately → order placed or vetoed. No user interaction per trade. |

**Activity log entry (every scan outcome):**
```json
{
  "ts": "2026-06-04T10:47:00",
  "symbol": "NVDA",
  "score": 4,
  "protocol": "B",
  "outcome": "placed | vetoed | analyst | queued",
  "reason": "daily loss limit reached",
  "qty": 125,
  "exposure": "1.0%"
}
```

### 6. Settings Tab & UI Surfaces

#### Settings tab (right panel, tab strip: *Risk* · *AI Settings*)

- **Mode pill:** `Off` · `Analyst` · `Approval-gated` · `Autopilot`
- **Score threshold:** slider 1–5, default 4
- **Risk % per trade:** input, default 1%
- **Max positions:** input, default 3
- **Daily loss limit:** input, default 2%
- **Scan cadence:** `15m candle` (default) / `5m candle`
- **Liveness banner** (Approval + Autopilot modes): *"Scans run while this tab is active. Bracket orders protect open positions if the tab closes."* + last-scan timestamp + next-scan countdown.
- **Kill controls** (always visible): `Halt scanning` · `Flatten all`

#### TA Idea Card (center signal feed, visually distinct from daemon momentum cards)

```
┌─ AI TRENDLINE · NVDA · LONG ─────────────────── Score: 4/5 · Protocol B ─┐
│                                                                           │
│  Market structure: Bullish HTF (HH/HL daily), consolidating LTF          │
│  Trendline: Descending, 3 wick touches — energetic break (2.1× avg)      │
│  Confluence: S/R $152.30 ✓  FVG $152.30–52.55 ✓  Fib 61.8% $152.40 ✓  │
│  Candle: Bullish engulfing at FVG, BOS confirmed $153.40                 │
│  Verdict: Equal-highs sweep → FVG mitigation → long setup confirmed      │
│                                                                           │
│  Entry $152.45 · Stop $151.80 · Target $154.90 · Invalidation < S/R     │
│  Shares: 125 | Exposure: 1.0%                                            │
│                                                                           │
│                                       [Approve →]        [Dismiss]        │
└───────────────────────────────────────────────────────────────────────────┘
```

- **Analyst mode:** card shown, no action buttons.
- **Approval mode:** `[Approve →]` runs the risk gate synchronously; button replaced by `Placed ✓` or `Vetoed: [reason]` chip.
- **Autopilot mode:** no buttons; controller runs the gate immediately; card shows `Auto-placed ✓ at 10:47` or `Auto-vetoed: daily loss limit`.

#### Activity Log (below AI Settings panel)

Compact chronological list, newest first. Each row: timestamp · symbol · score/5 · outcome badge · reason string. Scrollable, last 100 entries retained in memory.

#### Trade Journal

One entry per placed trade (any mode). Stores the full `TradeIdea` — the §3 structured output, exact price levels, qty, exposure %, and the final outcome (filled, partial, stopped, target hit). Surfaced in the existing Flow Trade signal feed as a collapsed journal card that expands to the full rationale.

---

## Data Flow (complete path)

```
1. taAgentController: next LTF candle closes
2. For each watchlist symbol:
   a. alpacaApi.getBars(symbol, '1D', 60)  → HTF daily bars
   b. alpacaApi.getBars(symbol, '1H', 48)  → HTF 1h bars
   c. alpacaApi.getBars(symbol, '15Min', 100) → LTF bars
   d. taFeatures.js(htfDaily, htf1h, ltf) → FeatureSet → semantic tokens
   e. taStrategy.js(tokens) → LLM call → parse + validate JSON
   f. Price anchoring: snap entry/stop/target to JS-computed levels
   g. Force-null: if score < threshold or protocol=none → tradePlan=null
   h. Emit TradeIdea to UI (all modes)
   i. If mode=approval: push to approval queue
   j. If mode=autopilot: tradeRiskGate.check() → place or veto
3. Activity log entry written regardless of outcome
4. On approve (approval mode): tradeRiskGate.check() → place or veto
5. On place: alpacaApi.placeBracketOrder() → journal entry written
```

---

## File Structure

```
src/flow-trade/ai/
  alpacaApi.js           — proxy client (bars + paper execution)
  taFeatures.js          — deterministic feature extractor (pure JS)
  taStrategy.js          — LLM orchestration + price anchoring + force-null
  tradeRiskGate.js       — 9-check fail-closed pre-flight
  taAgentController.js   — loop, dispatch per mode, activity log
  taStore.js             — mode/settings persistence + TradeIdea/log state

src/flow-trade/
  FlowTradeAISettings.jsx  — settings tab UI
  TAIdeaCard.jsx           — TA idea card (all mode variants)
  AIActivityLog.jsx        — compact activity log
```

`vite-plugin-daemon-info.js` — two new `/api/alpaca/data` + `/api/alpaca/paper` proxy middleware blocks (paper-only; creds injected server-side).

---

## Safety Summary

| Risk | Mitigation |
|------|------------|
| Live-account execution | `/api/alpaca/paper` proxy hard-codes `paper-api`; live host not reachable |
| Open position survives tab close | Server-side OCO bracket; Alpaca enforces stop/target |
| Ghost re-entry on refresh | Idempotency: checks open positions AND any order leg for symbol; `client_order_id` dedup at Alpaca |
| Mid-candle noise | Scan triggered on exact candle close boundary |
| LLM hallucinated prices | All execution prices come from JS; LLM price fields discarded |
| LLM hallucinated large size | Qty computed from structural stop distance + 10% notional cap in JS |
| Low-confidence plan reaching gate | Force-null in `taStrategy.js` before `tradeRiskGate.js` sees it |
| Runaway autopilot | Daily loss limit (check 8) + position cap (check 7) + 15:30 ET cutoff (check 3) |
| User unaware tab must be open | Liveness banner with last-scan time + next-scan countdown |

---

## Out of Scope

- Live (non-paper) trading
- Swing / multi-day holds (conflicts with 3:55 PM ET force-close)
- Editing the Flow Trade daemon
- Backtesting
- Options or futures
- Multi-account support
- Direct chart rendering of computed trendlines (cards surface the narrative; visual overlay is a Phase 2 addition)

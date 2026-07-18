# Flow Trade — Strategy Review & Redesign

Date: 2026-07-17. Grounded in a full code audit of `daemon/src/flow-trade/**` (master) and `src/flow-trade/**`.
Non-negotiable constraint: the **prove-first autopilot ladder stays** (shadow → limited → full via the
validation scorecard). This redesign fixes correctness and makes rules explicit — it does not bypass the ladder.

---

## 1. Current strategy, stated explicitly

**Universe & data.** 16 approved ETFs (etf_only default ON), Alpaca IEX websocket capped at 30 symbols
(SPY always included). 1-minute bars built in-process (only 25 kept), ATR(14) on 1-min bars.
SPY 5-minute bars drive a regime classifier: `open_drive`, `trend_expansion`, `trend_pullback`,
`range_mean_reversion`, `no_trade_chop` (+ unreachable `news_distorted`).

**Session filters.** No entries before 9:45 ET or at/after 15:45 ET; ≥20 completed bars; ATR > 0.

**The six real setups** (UI "Protocol A–D" labels are legacy; actual types in `types.ts`):

| Setup | Regimes | Entry (long form) | Stop | Target |
|---|---|---|---|---|
| momentum_breakout | trend_expansion, open_drive | close > 5-bar high AND vol ≥ 1.5× avg20 AND body ≥ 0.8×ATR | swing low − 0.1×ATR | next resistance, else measured move |
| vwap_reclaim | trend_exp, trend_pullback, range | close > VWAP after 3 closes below AND vol ≥ 1.3× prev bar AND body ≥ 0.8×ATR | min(bar low, VWAP − 0.1×ATR) | next resistance, else 2R |
| vwap_failure | trend_exp, range | mirror short of reclaim | max(bar high, VWAP + 0.1×ATR) | mirror |
| orb | trend_expansion, open_drive | close outside 9:30–10:00 range AND vol ≥ 1.5× avg20 AND body ≥ 0.8×ATR | range edge ∓ 0.5% (percent-of-price) | measured move (range height) |
| pullback_continuation | trend_exp, trend_pullback | impulse (1.4×ATR body, 1.5× vol) → 2–6 bar pullback retracing 15–80% → bullish entry bar ≥ 0.5×ATR reclaiming 40% | pullback low − 0.1×ATR | structure if > 2R, else 2.5R |
| failed_breakout_fade | range_mean_reversion only | close back inside a swept 5-bar reference level, body ≥ 0.5×ATR | beyond sweep extreme + 0.1×ATR | VWAP/structure, forced min 2R |

All setups **veto R/R < 2.0**. Per-rule cooldowns 30–60 min. Signals arbitrate best-per-symbol by R/R.
A level/candle-pattern **confirmation filter** (0–5) gates at ≥ 4: pattern candle at a key level zone
(PDH/PDL/PDC/VWAP/ORH/ORL/swings, 0.3% touch), valid candle pattern, direction-confirming close,
VWAP alignment, R/R ≥ 1.5.

**Exits.** Alpaca positions: static native bracket (stop + target at broker), no trailing. Local-sim
positions: EOD flatten 15:45, half-off at +1R with stop→breakeven, then chandelier trail
(5-bar extreme ∓ 2.5×ATR). EOD sweep 15:55 broker-side; daily reset at open.

**Sizing & risk.** Fixed share table from conviction+R/R: 5–10 shares (conviction 4) or 10–20 (conviction 5);
limited tier × 0.35. Daily breaker: realized ≤ −(balance × 2%) — but balance is **hardcoded $100,000**.
3 consecutive losses → blocked for the day. Max 3 open positions. Kill switch + reconciliation halt
choke-point every order path.

**Ladder.** Shadow trades (idealized fills at exact levels, 2¢/share slippage haircut) feed a scorecard
keyed (strategy, symbol-bucket, regime). Limited at 20 samples & ≥ $0.10/trade expectancy & DD ratio ≤ 0.15;
Full at 50 & ≥ $0.15 & PF ≥ 1.3. Auto-disable at PF < 0.70 over 10+. Paper mode goes through the same
ladder (sim bypass removed).

---

## 2. Flaws found (ranked)

**P0 — corrupts live behavior or money math**
1. **Bar ingestion freezes while a position is open.** `handleTick` returns before `scanner.onTick`
   for symbols with open positions → trailing stops and exit ATR compute on bars frozen at entry;
   an open SPY position starves the regime classifier for the whole book. (`index.ts:461-546`)
2. **Sizing ignores `risk_per_trade_pct`.** The setting is loaded and never used; fixed share counts
   mean dollar risk per trade varies wildly with price and stop width. Settings/Risk pages describe
   stop-distance sizing that does not exist.
3. **Phantom account balance.** `accountBalance` hardcoded 100_000, `refreshAccountBalance()` is empty →
   breaker trips at flat −$2,000 while the UI shows 2% of live equity; the UI also hardcodes 0.02 and
   ignores the user's `daily_loss_limit_pct`.
4. **Partial-scale P&L vanishes.** Scaling off half books no realized P&L; the final close records pnl
   on remaining shares only → risk counters and scorecard understate winners.
5. **Scorecard promotion math mixes units.** `max_drawdown` stores per-share stop distance but is divided
   by cumulative dollar gross losses; expectancy is absolute dollars with variable share sizes. Promotion
   decisions rest on dimensionally wrong numbers.

**P1 — weakens signal quality / learning**
6. Conviction score is degenerate (3 of 5 inputs hardcoded; HTF bias stub) — every signal scores 4–5,
   the gate filters nothing.
7. Shadow fills are idealized (entry at exact trigger, exit at exact touch) — promotion statistics are optimistic.
8. Volume baselines inconsistent (avg-20-excluding vs including trigger vs prev-bar-only); 25-bar buffer
   makes "20-bar averages" and swing detection run on ≤25 minutes.
9. SIP volume entitlement failure silently degrades volume gating to IEX (~3% of tape).
10. Signals never transition to `expired` in the DB.
11. No spread/liquidity filter, no news blackout (declared deferred), `news_distorted` unreachable.

**P2 — dead code & UI drift**
12. Dead: tech-correlation cap (arbiter sees one symbol at a time), `scan_cadence_min`, `account_snapshots`,
    BTCUSD in approved list, watchlist rotation (nothing eligible after startup pin), Tickblaze path.
13. UI/engine drift: Strategies page claims wrong ADX/win-rate/risk numbers; Risk page per-trade card is a
    hardcoded mock; A–D protocol labels; `/status` still reports sim always-eligible.

---

## 3. Redesign — explicit, implementable rules

### 3.1 Risk engine (replaces fixed share table)

```
WHEN a signal passes confirmation (score ≥ 4) and R/R ≥ 2.0
AND  the account snapshot is fresh (≤ 60s) or last-known-good
THEN size the order as:
     risk_dollars   = equity × risk_per_trade_pct          # default 0.5%, setting-bound 0.1–2%
     tier_mult      = 1.0 full | 0.35 limited | 0 shadow
     qty            = floor((risk_dollars × tier_mult) / (entry − stop))
     REJECT if qty < 1
     REJECT if qty × entry > equity × max_position_notional_pct   # default 20%
```

```
DAILY BREAKER
WHEN  realized_pnl_today ≤ −(equity_at_open × daily_loss_limit_pct)   # read the setting; default 2%
  OR  consecutive_losses ≥ 3
THEN  block new entries for the trade date; shadows continue (learning never freezes).
equity_at_open = broker equity captured at daily reset; refreshAccountBalance() implemented,
cached 60s, falls back to last snapshot. Frontend displays the daemon's number — one source.
```

Partial-scale bookkeeping: `WHEN scale fires at +1R THEN realized_pnl += (scale_price − entry) × scaled_qty`
immediately (risk row + scorecard `recordPartial`), and the eventual close books only the remainder.

### 3.2 Data layer fixes

- `handleTick` **always** feeds `scanner.ingest(tick)` (bars/VWAP/regime); open-position symbols skip
  **signal generation only**.
- `BarAggregator` keeps **60** completed bars. One volume definition everywhere:
  `rel_vol = bar.volume / SMA20(prior 20 bars, excluding current)`; momentum/ORB gate rel_vol ≥ 1.5,
  VWAP family ≥ 1.3 (now vs a stable baseline, not one bar).
- Spread guard (when quote available): `REJECT WHEN (ask − bid) > 0.15 × (entry − stop)`.
- Sweep: mark `signals.status='expired'` past `expires_at` (piggyback the 60s timer).
- SIP degraded → surfaced as a Risk-sidebar badge, not just console.

### 3.3 Signal gates simplified

Delete the degenerate conviction score. The pipeline becomes:
`rule fires (R/R ≥ 2) → arbiter → confirmation score ≥ 4 → risk engine → mode dispatch`.
(If HTF bias lands later via Massive 1H/D bars, it re-enters as a confirmation-filter input, not a second score.)

### 3.4 Scorecard in R-multiples (ladder preserved, math fixed)

```
On close (real or shadow):
  r_multiple = pnl_per_share_after_slippage / (entry − stop)      # slippage: half-spread + 1 tick per side
Promotion (per strategy × bucket × regime, version v5):
  shadow  → limited : samples ≥ 20 AND expectancy_R ≥ +0.05 AND maxDD_R ≤ 5R
  limited → full    : samples ≥ 50 AND expectancy_R ≥ +0.10 AND PF ≥ 1.3 AND maxDD_R ≤ 4R
  auto-disable      : samples ≥ 10 AND PF < 0.70
maxDD_R = max peak-to-trough drawdown of the cumulative R curve (dimensionally consistent).
```

v4 rows keep feeding until each bucket reaches 20 v5 samples (no promotion cliff).

### 3.5 Machine-readable strategy schema

Every rule file exports this shape (drives the engine and renders the Strategies page — killing UI drift):

```json
{
  "id": "momentum_breakout",
  "regimes": ["trend_expansion", "open_drive"],
  "cooldown_min": 30, "expiry_min": 30,
  "entry": {
    "all": [
      {"ind": "close", "op": ">", "ref": "highest_high", "window": 5},
      {"ind": "rel_vol", "op": ">=", "value": 1.5},
      {"ind": "body_atr", "op": ">=", "value": 0.8}
    ]
  },
  "stop":   {"base": "next_support", "fallback": "lowest_low_5", "atr_buffer": -0.10},
  "target": {"base": "next_resistance", "fallback": "measured_move"},
  "veto":   [{"metric": "risk_reward", "op": "<", "value": 2.0}]
}
```

ORB stop moves from percent-of-price to ATR: `range_edge ∓ 0.1×ATR` (consistent with every other setup).

### 3.6 Kill/keep list

Keep: ladder, regime gating, R/R ≥ 2, confirmation filter, broker-side brackets, kill switch, choke point,
missing-leg remediation, EOD sweep. Delete: conviction score, tech cap, `scan_cadence_min`,
`account_snapshots`, BTCUSD from approved list, watchlist rotation (or fix the pin conflict). Fix UI:
Strategies page renders from the JSON schemas; Risk page card computes from live settings; retire A–D labels.

---

## 4. Recommended new behaviors (post-fix)

- **Volatility floor**: skip signal generation when ATR/price < 0.03% (dead tape produces noise setups).
- **Optional time-stop** (local sim first): if < +0.5R after 45 min, tighten stop to −0.5R.
- **AI trade-recap** (daemon LLM bridge, see cross-app spec): nightly natural-language digest of the
  scorecard deltas — "vwap_reclaim/etf/range moved 14→17 samples, expectancy +0.08R" — pushed as a notification.
- **Voice**: position closes and breaker events read aloud; any voice-initiated flatten requires spoken
  read-back confirmation ("Flatten IWM, 8 shares, about −$4 — confirm?").

## 5. Build order

1. P0 fixes 1–5 (bar ingestion, sizing, real equity, partial P&L, scorecard v5) — one daemon batch, testable.
2. Data-layer P1s (60-bar buffer, unified rel_vol, expiry sweep, spread guard).
3. Delete conviction + dead code; JSON strategy schema + Strategies page rendering.
4. New behaviors (volatility floor, time-stop, recap, voice confirms).

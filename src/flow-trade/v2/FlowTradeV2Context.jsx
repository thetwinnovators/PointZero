/**
 * FlowTradeV2Context — single data layer for all V2 screens.
 *
 * Wraps FlowTradeSSEProvider (one SSE connection) and fetches:
 *   watchlist + signals + quotes + bars → enriched watchlist
 *   alpaca positions + local positions → positions
 *   alpaca account + daily-risk        → risk
 *   closed local positions             → journal
 *   signals + position events          → activity log
 *
 * Poll interval: 30 s.  SSE events trigger an immediate refresh.
 */
import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { flowTradeApi } from '../api.js'
import { FlowTradeSSEProvider, useFlowTradeEvent } from '../FlowTradeSSEContext.jsx'

const V2Ctx = createContext(null)

// ── Data transformers ──────────────────────────────────────────────────────────

function buildPositions(alpacaPos = [], localPos = [], signals = []) {
  const sigMap = {}
  signals.forEach(s => { sigMap[s.id] = s })
  return alpacaPos.map(ap => {
    const loc = localPos.find(p => p.symbol === ap.symbol && p.status === 'open')
    // Fall back to signal data when the local position row is missing (external Alpaca
    // positions) or was written before stop_level tracking was in place.
    const sig       = loc?.signal_id ? (sigMap[loc.signal_id] ?? null) : null
    const stopLv    = loc?.stop_level   ?? sig?.stop_level   ?? null
    const targetLv  = loc?.target_level ?? sig?.target_level ?? null
    const qty       = Math.abs(parseInt(ap.qty, 10))
    const entry     = loc?.entry_price  ?? parseFloat(ap.avg_entry_price)
    const pl        = parseFloat(ap.unrealized_pl)
    // R basis (PRD §2.2): served by the daemon for local rows; reconstructed
    // from the stop for external positions. current R is NET of the exit-leg
    // cost allowance so the button can't flatter a marginal exit.
    const qty0      = loc?.initial_quantity ?? qty
    const rDollars  = loc?.r_dollars ?? (stopLv != null ? Math.abs(entry - stopLv) * qty0 : null)
    const partial   = loc?.partial_pnl ?? 0
    const allowance = loc?.tp_cost_allowance ?? 0
    const currentR  = rDollars > 0 ? (pl + partial - allowance) / rDollars : null
    return {
      symbol:      ap.symbol,
      direction:   loc?.direction ?? (parseFloat(ap.qty) >= 0 ? 'long' : 'short'),
      entry,
      current:     parseFloat(ap.current_price),
      qty,
      stopLevel:   stopLv,
      targetLevel: targetLv,
      entryOrder:  'filled',
      stopOrder:   stopLv   ? 'working' : 'none',
      targetOrder: targetLv ? 'working' : 'none',
      pl,
      plPct:       parseFloat(ap.unrealized_plpc) * 100,
      rDollars:    rDollars != null ? Math.round(rDollars * 100) / 100 : null,
      currentR:    currentR != null ? Math.round(currentR * 100) / 100 : null,
      netPl:       Math.round((pl + partial - allowance) * 100) / 100,
      tpEligible:  currentR != null && currentR >= 1 && pl + partial - allowance > 0,
      // Who opened it (UX spec §8.2): signal-born rows are AI entries;
      // rows without a signal came from the manual order path (or externally).
      originMode:  loc == null ? 'external' : loc.signal_id ? 'autopilot' : 'manual',
    }
  })
}

const CLOSED_STATUSES = ['stop_hit', 'target_hit', 'user_closed', 'force_closed', 'closed']

// Alpaca paper accounts are provisioned with $100,000. There is no "initial_equity"
// field in the API, so we use this constant as the all-time P&L baseline.
const PAPER_INITIAL_BALANCE = 100_000

function buildRisk(account = {}, dailyRisk = {}, positions = [], localPos = [], maxPositions = 3) {
  const equity     = parseFloat(account.equity      ?? 0)
  const unrealized = positions.reduce((s, p) => s + (p.pl ?? 0), 0)

  // Derive today's realized P&L using LOCAL calendar date — same logic the
  // journal calendar uses (new Date().getDate() etc.). UTC string slicing was
  // wrong for non-UTC timezones: once UTC rolls past midnight the UTC date
  // advances but the user's local day hasn't changed, giving zero realized P&L
  // even though trades closed today are visible in the calendar.
  const _now = new Date()
  const _y = _now.getFullYear(), _m = _now.getMonth(), _d = _now.getDate()
  const closedToday = localPos.filter(p => {
    if (!CLOSED_STATUSES.includes(p.status)) return false
    const cd = new Date(p.closed_at ?? p.opened_at)
    return cd.getFullYear() === _y && cd.getMonth() === _m && cd.getDate() === _d
  })
  const realized    = closedToday.reduce((s, p) => s + (p.pnl ?? 0), 0)
  const winsToday   = closedToday.filter(p => (p.pnl ?? 0) > 0).length
  const lossesToday = closedToday.filter(p => (p.pnl ?? 0) < 0).length

  // Today's P&L = daemon's realized ledger (resets to 0 at each day start)
  // plus current unrealized on open positions. This reads $0.00 at the start
  // of every trading day regardless of overnight equity drift or yesterday's
  // open positions. The equity-based (equity − last_equity) formula carried
  // overnight changes into "today," making the day appear to start in loss.
  const dailyPL = (dailyRisk.realized_pnl ?? 0) + unrealized
  // All-time P&L: equity vs. the $100k starting balance Alpaca provisions paper accounts with.
  // (equity − last_equity would only show "since yesterday's close", not the true running total.)
  const overallPL  = equity - PAPER_INITIAL_BALANCE
  // The daemon computes the actual breaker line (equity captured at the daily
  // reset × the configured daily_loss_limit_pct setting) — display that, so
  // the UI can never disagree with the limit the breaker actually trips on.
  // Fallback to 2% of live equity only while the daily-risk row hasn't loaded.
  const lossLimit  = dailyRisk.daily_loss_limit ?? equity * 0.02
  const exposure   = positions.reduce(
    (s, p) => s + Math.abs((p.current ?? 0) * (p.qty ?? 0)), 0
  ) / (equity || 1) * 100

  return {
    equity,
    accountLoaded:        account.equity != null,
    // Daily-risk comes from the local DB (separate fetch from the Alpaca
    // account). trade_date is only present when the row actually loaded, so a
    // failed fetch ({}) reads as not-loaded instead of a falsely-armed breaker.
    riskLoaded:           dailyRisk.trade_date != null,
    dailyPL,
    dailyPLPct:           equity ? dailyPL / equity * 100 : 0,
    overallPL,
    overallPLPct:         PAPER_INITIAL_BALANCE ? overallPL / PAPER_INITIAL_BALANCE * 100 : 0,
    dailyLossLimit:       lossLimit,
    openPositions:        positions.length,
    maxPositions,
    totalExposure:        exposure,
    circuitBreakerTripped: !!(dailyRisk.blocked),
    // The circuit breaker trips on this value (daemon's trade-by-trade ledger),
    // not on the equity-based dailyPL. Expose it so the UI bar matches the breaker.
    breakerRealizedPL:    dailyRisk.realized_pnl ?? 0,
    realizedPL:           realized,
    unrealizedPL:         unrealized,
    // Daily risk budget in R (PRD §7.2) — computed by the daemon on the same
    // equity base the breaker uses; null until the daily-risk row loads.
    rUsed:                dailyRisk.r_used ?? null,
    rAllowed:             dailyRisk.r_allowed ?? null,
    tradesToday:          dailyRisk.trades_today ?? null,
    maxTradesPerDay:      dailyRisk.max_trades_per_day ?? null,
    winsToday,
    lossesToday,
  }
}

// SQLite returns active as 0/1, not booleans — `!== false` alone lets 0 through.
export const isActive = w => w.active !== false && w.active !== 0

// confirmation_reasons is stored as a JSON string on the signal row.
function parseReasons(raw) {
  if (Array.isArray(raw)) return raw
  if (typeof raw !== 'string' || !raw) return null
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : null
  } catch { return null }
}

function buildWatchlist(rawList = [], signals = [], quotes = {}, barsMap = {}, feedAgreementMap = {}, namesMap = {}, patternReads = {}) {
  return rawList
    .filter(isActive)
    .map(w => {
      const sym    = w.symbol
      const signal = signals
        .filter(s => s.symbol === sym && s.status === 'active')
        .sort((a, b) => new Date(b.fired_at) - new Date(a.fired_at))[0]
      const quote  = quotes[sym] ?? {}
      const rawBars = barsMap[sym] ?? []

      // Signals past expires_at are research context, not opportunities —
      // they get their own group and can never be actionable or Top pick.
      let status    = 'filtered'
      let rejection = 'no_setup'
      if (signal) {
        const live = new Date(signal.expires_at).getTime() > Date.now()
        if (!live)                                 { status = 'expired';    rejection = null }
        else if ((signal.risk_reward ?? 0) >= 2.0) { status = 'actionable'; rejection = null }
        else                                       { status = 'forming';    rejection = 'rr_too_low' }
      }

      const bars = rawBars.slice(-12).map(b => ({
        o: b.o ?? b.open,
        h: b.h ?? b.high,
        l: b.l ?? b.low,
        c: b.c ?? b.close,
      }))

      return {
        ticker:        sym,
        signalId:      signal?.id          ?? null,
        direction:     signal?.direction   ?? null,
        protocol:      null,
        // 0–5 score shown as the dots meter. The daemon's conviction score was
        // deleted (it was degenerate — new rows carry NULL); the real gate is
        // the pattern-confirmation score (≥ 4 required before a real order).
        // Legacy rows without confirmation data fall back to their stored
        // conviction; null = no score, and the UI hides the meter.
        conviction:    signal?.confirmation_score ?? signal?.conviction_score ?? null,
        // Human-readable ✓/✗ criteria behind the confirmation score (JSON array
        // stored as a string on the signal row; null on legacy rows).
        confirmationReasons: parseReasons(signal?.confirmation_reasons),
        rr:            signal?.risk_reward ?? null,
        status,
        feedAgreement: feedAgreementMap[sym] ?? 'unavailable',
        consistent:    true,
        structure:     signal?.rationale   ?? '',
        protocolLabel: signal?.setup_type?.replace(/_/g, ' ') ?? null,
        setupType:     signal?.setup_type ?? null,
        entry:         signal?.entry_zone_low  ?? null,
        entryZoneHigh: signal?.entry_zone_high ?? null,
        stop:          signal?.stop_level      ?? null,
        target:        signal?.target_level    ?? null,
        firedAt:       signal?.fired_at         ?? null,
        expiresAt:     signal?.expires_at      ?? null,
        autopilotTier: signal?.autopilot_tier  ?? null,   // shadow|limited|full|disabled (from daemon eligibility)
        // Scorecard record for this signal's strategy × bucket × regime lane
        // ({samples, expectancy_r, status, locked}) — the evidence behind a
        // Disabled chip, shown on the card face.
        lane:          signal?.lane            ?? null,
        // What the engine DID with this signal: filled|rejected|unknown, null =
        // not acted on. Cards swap the order button for an honest outcome chip.
        attemptStatus: signal?.attempt_status  ?? null,
        attemptReason: signal?.attempt_reason  ?? null,
        name:          namesMap[sym]   ?? null,
        price:         quote.price     ?? null,
        changePct:     quote.changePct ?? null,
        rejection,
        candles: bars,
        // Latest candle-pattern read from the entry-gating engine (bar-close
        // classifier) — context for the card, never a trigger.
        patternRead: patternReads[sym] ?? null,
      }
    })
}

function buildJournal(localPos = [], signals = []) {
  const sigMap = {}
  signals.forEach(s => { sigMap[s.id] = s })
  const CLOSED = ['stop_hit', 'target_hit', 'user_closed', 'force_closed', 'closed']
  return localPos
    .filter(p => CLOSED.includes(p.status))
    .sort((a, b) => new Date(b.closed_at ?? b.opened_at) - new Date(a.closed_at ?? a.opened_at))
    .map(p => {
      const sig  = p.signal_id ? (sigMap[p.signal_id] ?? null) : null
      const risk = (p.entry_price && p.stop_level && p.close_price)
        ? Math.abs(p.close_price - p.entry_price) / Math.abs(p.entry_price - p.stop_level)
        : null
      return {
        id:       p.id,
        symbol:   p.symbol,
        dir:      p.direction,
        protocol: sig?.setup_type ?? null,
        // Pattern-confirmation score (the live gate). Old trades predating the
        // confirmation filter fall back to their stored legacy conviction.
        score:    sig?.confirmation_score ?? sig?.conviction_score ?? null,
        entry:    p.entry_price,
        stop:     p.stop_level,
        target:   p.target_level,
        outcome:  p.status === 'target_hit' ? 'target_hit' : 'stopped',
        realR:    risk != null ? (p.status === 'target_hit' ? risk : -risk) : null,
        pl:       p.pnl ?? 0,
        openedAt: p.opened_at,
        closedAt: p.closed_at,
      }
    })
}

function fmt(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  } catch { return '—' }
}

function fmtDate(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  } catch { return '—' }
}

function buildActivity(signals = [], localPos = []) {
  const entries = []

  // Signals → scan decisions
  signals.slice(0, 50).forEach(s => {
    let outcome, detail
    if (s.status === 'risk_blocked')       { outcome = 'vetoed: risk_blocked'; detail = 'Blocked by risk engine' }
    else if (s.status === 'expired')       { outcome = 'expired';              detail = 'Signal expired without fill' }
    else if ((s.risk_reward ?? 0) < 2.0)  { outcome = 'vetoed: rr_too_low';   detail = `R/R ${(s.risk_reward ?? 0).toFixed(1)} below floor of 2.0` }
    else                                  { outcome = 'actionable';            detail = s.rationale ?? '' }
    entries.push({ id: `sig-${s.id}`, rawAt: s.fired_at ?? '', at: fmt(s.fired_at), date: fmtDate(s.fired_at), symbol: s.symbol, mode: 'analyst', outcome, detail })
  })

  // Local positions → execution events
  localPos.forEach(p => {
    const outcome =
      p.status === 'open'         ? 'auto-placed' :
      p.status === 'stop_hit'     ? 'stopped' :
      p.status === 'target_hit'   ? 'target hit' :
      p.status === 'force_closed' ? 'force-closed' :
                                    p.status
    entries.push({
      id: `pos-${p.id}`,
      rawAt: p.opened_at ?? '',
      at: fmt(p.opened_at),
      date: fmtDate(p.opened_at),
      symbol: p.symbol,
      mode: 'autopilot',
      outcome,
      detail: `${p.direction} position · P&L $${(p.pnl ?? 0).toFixed(2)}`,
    })
  })

  return entries.sort((a, b) => (b.rawAt < a.rawAt ? -1 : 1))
}

// ── Data layer ─────────────────────────────────────────────────────────────────

// conviction_threshold and scan_cadence_min are gone: the conviction gate was
// deleted from the daemon pipeline, and no scan cadence exists (rules fire on
// bar close). The daemon no longer returns either key.
const DEFAULT_FT_SETTINGS = {
  riskPerTradePct:     0.5,
  maxOpenPositions:    3,
  dailyLossLimitPct:   2.0,
  etfOnly:             false,
}

const DEFAULT_STATE = {
  watchlist:     [],
  rawWatchlist:  [],
  positions:     [],
  orders:        [],
  risk:          null,
  journal:       [],
  activity:      [],
  signals:       [],
  aiMode:        'analyst',
  ftSettings:    DEFAULT_FT_SETTINGS,
  approvalQueue: [],
  marketOpen:    null,   // null = unknown; true/false from daemon /status
  autopilot:     null,   // { mode, eligibleBuckets, bestSample, promoteThreshold } from /status
  lastUpdated:   null,   // ms epoch of the last successful data refresh
  loading:       true,
  offline:       false,
}

function DataLayer({ children }) {
  const [state, setState] = useState(DEFAULT_STATE)

  const refresh = useCallback(async () => {
    try {
      const [rawWatchlist, signals, localPos, alpacaPos, alpacaOrders, account, dailyRisk, settings, approvalQueue, daemonStatus, patternReads] = await Promise.all([
        flowTradeApi.getWatchlist().catch(() => []),
        flowTradeApi.getSignals().catch(() => []),
        flowTradeApi.getPositions().catch(() => []),
        flowTradeApi.getAlpacaPositions().catch(() => []),
        flowTradeApi.getAlpacaOrders().catch(() => []),
        flowTradeApi.getAlpacaAccount().catch(() => ({})),
        flowTradeApi.getDailyRisk().catch(() => ({})),
        flowTradeApi.getSettings().catch(() => ({})),
        flowTradeApi.getApprovalQueue().catch(() => []),
        flowTradeApi.getStatus().catch(() => ({})),
        flowTradeApi.getPatternReads().catch(() => ({})),
      ])

      const positions = buildPositions(alpacaPos, localPos, signals)
      const risk      = buildRisk(account, dailyRisk, positions, localPos, settings?.max_open_positions ?? DEFAULT_FT_SETTINGS.maxOpenPositions)
      const journal   = buildJournal(localPos, signals)
      const activity  = buildActivity(signals, localPos)

      // Working (unfilled) orders — show in sidebar alongside positions
      const WORKING = ['new', 'partially_filled', 'pending_new', 'accepted', 'held']
      const orders = (Array.isArray(alpacaOrders) ? alpacaOrders : [])
        .filter(o => WORKING.includes(o.status))
        .map(o => ({
          id:         o.id,
          symbol:     o.symbol,
          side:       o.side,           // 'buy' | 'sell'
          qty:        parseInt(o.qty, 10),
          type:       o.type,           // 'limit' | 'market'
          limitPrice: o.limit_price ? parseFloat(o.limit_price) : null,
          status:     o.status,
          createdAt:  o.created_at,
        }))

      // Quotes + bars + Yahoo comparison for active watchlist symbols
      const symbols = rawWatchlist.filter(isActive).map(w => w.symbol)
      let quotes = {}
      let yahooPrices = {}
      let namesMap = {}
      const barsMap = {}

      if (symbols.length > 0) {
        const [alpacaResult, yahooResult, namesResult] = await Promise.allSettled([
          flowTradeApi.getQuoteSnapshots(symbols),
          flowTradeApi.getYahooPrices(symbols),
          flowTradeApi.getAssetNames(symbols),
        ])
        if (alpacaResult.status === 'fulfilled') quotes      = alpacaResult.value  ?? {}
        if (yahooResult.status  === 'fulfilled') yahooPrices = yahooResult.value   ?? {}
        if (namesResult.status  === 'fulfilled') namesMap    = namesResult.value   ?? {}

        await Promise.allSettled(
          symbols.map(sym =>
            flowTradeApi.getAlpacaBars(sym)
              .then(b => { barsMap[sym] = Array.isArray(b) ? b : (b?.bars ?? []) })
              .catch(() => {})
          )
        )
      }

      // Compute feed agreement: Alpaca vs Yahoo Finance (within 0.5% = agree)
      // For symbols where Yahoo is unavailable, fall back to Polygon.io (Massive)
      const feedAgreementMap = {}
      const polygonNeeded = []
      for (const sym of symbols) {
        const ap = quotes[sym]?.price
        const yp = yahooPrices[sym]?.price
        if (ap != null && yp != null) {
          feedAgreementMap[sym] = Math.abs(ap - yp) / ap < 0.005 ? 'agree' : 'disagree'
        } else {
          feedAgreementMap[sym] = 'unavailable'
          if (ap != null) polygonNeeded.push(sym) // Alpaca OK, Yahoo failed → try Polygon
        }
      }
      // Polygon.io fallback (fail-open: leaves 'unavailable' if Polygon also fails)
      if (polygonNeeded.length > 0) {
        try {
          const polygonPrices = await flowTradeApi.getPolygonPrices(polygonNeeded)
          for (const sym of polygonNeeded) {
            const ap = quotes[sym]?.price
            const pp = polygonPrices[sym]?.price
            if (ap != null && pp != null) {
              feedAgreementMap[sym] = Math.abs(ap - pp) / ap < 0.005 ? 'agree_polygon' : 'disagree_polygon'
            }
          }
        } catch { /* Polygon also unavailable — leave as 'unavailable' */ }
      }

      const watchlist = buildWatchlist(rawWatchlist, signals, quotes, barsMap, feedAgreementMap, namesMap, patternReads)
      const ftSettings = {
        riskPerTradePct:     settings?.risk_per_trade_pct    ?? DEFAULT_FT_SETTINGS.riskPerTradePct,
        maxOpenPositions:    settings?.max_open_positions     ?? DEFAULT_FT_SETTINGS.maxOpenPositions,
        dailyLossLimitPct:   settings?.daily_loss_limit_pct  ?? DEFAULT_FT_SETTINGS.dailyLossLimitPct,
        etfOnly:             settings?.etf_only               ?? DEFAULT_FT_SETTINGS.etfOnly,
      }
      setState({ watchlist, rawWatchlist, positions, orders, risk, journal, activity, signals, aiMode: settings?.ai_mode ?? 'analyst', ftSettings, approvalQueue: Array.isArray(approvalQueue) ? approvalQueue : [], marketOpen: daemonStatus?.marketOpen ?? null, autopilot: daemonStatus?.autopilot ?? null, lastUpdated: Date.now(), loading: false, offline: false })
    } catch (err) {
      console.warn('[FlowTradeV2] fetch failed:', err.message)
      setState(s => ({ ...s, loading: false, offline: true }))
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  // One-time: sync Massive (Polygon.io) API key from localStorage → daemon settings
  useEffect(() => {
    const key = localStorage.getItem('ft:massiveApiKey')
    if (key) flowTradeApi.saveMassiveKey(key).catch(() => {})
  }, [])

  // 30 s poll
  useEffect(() => {
    const id = setInterval(refresh, 30_000)
    return () => clearInterval(id)
  }, [refresh])

  // SSE → immediate refresh
  useFlowTradeEvent(useCallback(ev => {
    const triggers = ['position_opened', 'position_closed', 'position_eod_flat', 'position_scaled', 'position_stop_moved', 'signal', 'risk_blocked', 'risk_unblocked', 'status_change', 'pending_approval', 'batch', 'positions_reset', 'market_close_sweep']
    if (triggers.includes(ev?.type)) refresh()
  }, [refresh]))

  // Mutations
  const addSymbol = useCallback(async symbol => {
    await flowTradeApi.addSymbol(symbol.toUpperCase())
    refresh()
  }, [refresh])

  const removeSymbol = useCallback(async symbol => {
    await flowTradeApi.removeSymbol(symbol)
    refresh()
  }, [refresh])

  const placeOrder = useCallback(async (signalId, qty) => {
    await flowTradeApi.placeOrder(signalId, qty)
    refresh()
  }, [refresh])

  const setAiMode = useCallback(async (newMode) => {
    // Optimistic update — mode switches immediately; revert on API failure.
    let prevMode = 'analyst'
    setState(s => { prevMode = s.aiMode; return { ...s, aiMode: newMode } })
    try {
      await flowTradeApi.saveSettings({ ai_mode: newMode })
    } catch (e) {
      console.error('[FlowTrade] Failed to save AI mode:', e.message)
      setState(s => ({ ...s, aiMode: prevMode }))
    }
  }, [])

  const saveFtSettings = useCallback(async (patch) => {
    // Always include ai_mode so older daemon builds (which validate it unconditionally) don't reject the request
    const apiPatch = { ai_mode: state.aiMode }
    if ('riskPerTradePct'     in patch) apiPatch.risk_per_trade_pct    = patch.riskPerTradePct
    if ('maxOpenPositions'    in patch) apiPatch.max_open_positions     = patch.maxOpenPositions
    if ('dailyLossLimitPct'   in patch) apiPatch.daily_loss_limit_pct  = patch.dailyLossLimitPct
    if ('etfOnly'             in patch) apiPatch.etf_only               = patch.etfOnly
    // Also accept snake_case keys directly (e.g. from Settings onChange handlers)
    for (const k of ['risk_per_trade_pct','max_open_positions','daily_loss_limit_pct','etf_only']) {
      if (k in patch) apiPatch[k] = patch[k]
    }
    try {
      await flowTradeApi.saveSettings(apiPatch)
      refresh()
    } catch (e) {
      console.error('[FlowTrade] Failed to save settings:', e.message)
    }
  }, [refresh, state.aiMode])

  const approveQueueItem = useCallback(async (id, qty = 1) => {
    await flowTradeApi.approveQueueItem(id, qty)
    refresh()
  }, [refresh])

  const rejectQueueItem = useCallback(async (id) => {
    await flowTradeApi.rejectQueueItem(id)
    refresh()
  }, [refresh])

  return (
    <V2Ctx.Provider value={{ ...state, refresh, addSymbol, removeSymbol, placeOrder, setAiMode, saveFtSettings, approveQueueItem, rejectQueueItem }}>
      {children}
    </V2Ctx.Provider>
  )
}

// ── Public exports ─────────────────────────────────────────────────────────────

export function FlowTradeV2Provider({ children }) {
  return (
    <FlowTradeSSEProvider>
      <DataLayer>
        {children}
      </DataLayer>
    </FlowTradeSSEProvider>
  )
}

export function useV2() {
  const ctx = useContext(V2Ctx)
  if (!ctx) throw new Error('useV2 must be used inside FlowTradeV2Provider')
  return ctx
}

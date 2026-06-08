// src/flow-trade/ai/taAgentController.js
// Manages the candle-boundary scan loop and dispatches per active mode.
// Call start() in a useEffect, stop() on cleanup.

import { alpacaApi }        from './alpacaApi.js'
import { extractFeatures, TA_CONSTANTS }  from './taFeatures.js'
import { analyzeSymbol }    from './taStrategy.js'
import { checkTradeAllowed } from './tradeRiskGate.js'
import {
  getTAState, addTAIdea, addTALogEntry, setIdeaExecution,
  addToApprovalQueue, setCooldown, setScanTimestamps, setRealizedPnl,
} from './taStore.js'

let _stopHandle = null
let _lastClosedLogDate = null   // YYYY-MM-DD; prevents spamming "mkt_closed" every 5 min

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

// ── Market-hours guard ─────────────────────────────────────────────────────

/**
 * Returns true if NYSE regular session is currently open (9:30–16:00 ET, Mon–Fri).
 * Does not account for early-close days or US holidays — good enough for paper trading.
 */
function isMarketOpen() {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false,
    }).formatToParts(new Date())
    const get = (type) => parts.find(p => p.type === type)?.value ?? ''
    const day  = get('weekday')               // 'Mon' … 'Sun'
    const mins = parseInt(get('hour'),   10) * 60 + parseInt(get('minute'), 10)
    if (day === 'Sat' || day === 'Sun') return false
    return mins >= 9 * 60 + 30 && mins < 16 * 60   // 9:30 – 16:00
  } catch { return true /* fail open */ }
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

async function scanSymbol(symbol, settings, positions = []) {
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

  // Gate 1b: already in position
  const inPosition = positions.some(p => p.symbol?.toUpperCase() === symbol.toUpperCase())
  if (inPosition) {
    addTALogEntry({ ts: new Date().toISOString(), symbol, score: 0, protocol: null, outcome: 'no_idea', reason: 'ALREADY_IN_POSITION' })
    return
  }

  if (bars1d.length < TA_CONSTANTS.MIN_BARS || bars15m.length < TA_CONSTANTS.MIN_BARS) {
    const missing = [bars1d.length < TA_CONSTANTS.MIN_BARS && `1D(${bars1d.length})`, bars15m.length < TA_CONSTANTS.MIN_BARS && `15m(${bars15m.length})`]
      .filter(Boolean).join(', ')
    addTALogEntry({ ts: new Date().toISOString(), symbol, score: 0, protocol: null, outcome: 'no_idea', reason: `NO_DATA: insufficient bars (${missing})` })
    return
  }

  const result = extractFeatures(bars1d, bars1h, bars15m)
  if (!result) {
    addTALogEntry({ ts: new Date().toISOString(), symbol, score: 0, protocol: null, outcome: 'no_idea', reason: 'NO_DATA: extractFeatures returned null' })
    return
  }
  const { tokens, features } = result

  // Account equity for sizing
  let equity = 50000
  try { equity = parseFloat((await alpacaApi.getAccount()).equity) || equity } catch {}

  const idea = await analyzeSymbol(symbol, tokens, features, { ...settings, equity })

  if (!idea) {
    addTALogEntry({ ts: new Date().toISOString(), symbol, score: 0, protocol: null, outcome: 'no_idea', reason: 'LLM returned null' })
    return
  }

  addTAIdea(idea)

  // Non-trade outcomes: log and bail
  if (idea.verdict_type !== 'TRADE') {
    addTALogEntry({ ts: new Date().toISOString(), symbol, score: idea.score, protocol: idea.protocol, outcome: 'no_idea', reason: idea.rejection_detail ?? idea.rejection_reason ?? idea.verdict_type })
    return
  }

  const state = getTAState()
  const { mode } = state.settings

  const logEntry = {
    ts:       new Date().toISOString(),
    symbol,
    score:    idea.score,
    protocol: idea.protocol,
    qty:      idea.plan?.shares ?? null,
    exposure: idea.plan?.exposure_pct != null ? `${idea.plan.exposure_pct}%` : null,
  }

  if (mode === 'analyst' || !idea.plan) {
    addTALogEntry({ ...logEntry, outcome: 'analyst', reason: idea.plan ? '—' : 'no plan' })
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

    const coid = idea.clientOrderId

    if (!gate.allowed) {
      setIdeaExecution(coid, { status: 'vetoed', reason: gate.reason, at: new Date().toISOString() })
      addTALogEntry({ ...logEntry, outcome: 'vetoed', reason: gate.reason })
      return
    }

    try {
      await alpacaApi.placeBracketOrder({
        symbol,
        side:          idea.direction === 'LONG' ? 'buy' : 'sell',
        qty:           idea.plan.shares,
        entry:         idea.plan.entry,
        stop:          idea.plan.stop,
        target:        idea.plan.target,
        clientOrderId: coid,
      })
      setCooldown(symbol)
      setIdeaExecution(coid, { status: 'placed', reason: null, at: new Date().toISOString() })
      addTALogEntry({ ...logEntry, outcome: 'placed', reason: '—' })
    } catch (err) {
      setIdeaExecution(coid, { status: 'error', reason: err.message, at: new Date().toISOString() })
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
    await alpacaApi.placeBracketOrder({
      symbol:        idea.symbol,
      side:          idea.direction === 'LONG' ? 'buy' : 'sell',
      qty:           idea.plan.shares,
      entry:         idea.plan.entry,
      stop:          idea.plan.stop,
      target:        idea.plan.target,
      clientOrderId: idea.clientOrderId,
    })
    setCooldown(idea.symbol)
    setIdeaExecution(idea.clientOrderId, { status: 'placed', reason: null, at: new Date().toISOString() })
    addTALogEntry({
      ts: new Date().toISOString(), symbol: idea.symbol,
      score: idea.score, protocol: idea.protocol,
      qty: idea.plan.shares, exposure: `${idea.plan.exposure_pct}%`,
      outcome: 'placed', reason: '—',
    })
    return { placed: true }
  } catch (err) {
    setIdeaExecution(idea.clientOrderId, { status: 'error', reason: err.message, at: new Date().toISOString() })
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

    // Skip scanning outside NYSE hours — log once per calendar day so the
    // activity log doesn't fill up with "market closed" every 5 minutes.
    if (!isMarketOpen()) {
      const today = now.slice(0, 10)
      if (_lastClosedLogDate !== today) {
        _lastClosedLogDate = today
        addTALogEntry({ ts: now, symbol: '—', score: 0, protocol: null, outcome: 'mkt_closed', reason: 'market closed — scans resume at 9:30 AM ET' })
      }
      scheduleNext()
      return
    }

    let currentPositions = []
    try { currentPositions = await alpacaApi.getPositions() } catch {}

    for (const symbol of watchlist) {
      if (cancelled) return
      // Gate 1: skip symbol already in approvalQueue (one card per symbol per scan)
      if (state.approvalQueue.some(q => q.symbol === symbol)) continue
      await scanSymbol(symbol, state.settings, currentPositions)
    }
    scheduleNext()
  }

  function scheduleNext() {
    if (cancelled) return
    const state = getTAState()
    const ms = msToNextCandle(state.settings.cadenceMin)
    _stopHandle = setTimeout(loop, ms)
  }

  // First scan fires after a 3 s startup grace period (lets React finish mounting).
  // Subsequent scans align to 5-minute candle boundaries via scheduleNext().
  _stopHandle = setTimeout(loop, 3000)

  // Allow the loop's internal cancellation flag to be flipped by stopTAAgent.
  _cancel = () => { cancelled = true }
}

let _cancel = null

export function stopTAAgent() {
  if (_cancel) { _cancel(); _cancel = null }
  if (_stopHandle) { clearTimeout(_stopHandle); _stopHandle = null }
}

// src/flow-trade/ai/taAgentController.js
// Manages the candle-boundary scan loop and dispatches per active mode.
// Call start() in a useEffect, stop() on cleanup.

import { alpacaApi }        from './alpacaApi.js'
import { extractFeatures }  from './taFeatures.js'
import { analyzeSymbol }    from './taStrategy.js'
import { checkTradeAllowed } from './tradeRiskGate.js'
import {
  getTAState, addTAIdea, addTALogEntry, setIdeaExecution,
  addToApprovalQueue, setCooldown, setScanTimestamps, setRealizedPnl,
} from './taStore.js'
import { checkDataIntegrity, getMassiveApiKey } from '../massiveDataLayer.js'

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

  // Pre-flight: reject short ideas for non-shortable assets before queuing or
  // placing — avoids Alpaca 422 "cannot be sold short" errors downstream.
  if (idea.tradePlan.side === 'short') {
    const shortable = await alpacaApi.isShortable(symbol)
    if (!shortable) {
      addTALogEntry({ ...logEntry, outcome: 'vetoed', reason: `${symbol} is not shortable on Alpaca — long setups only` })
      return
    }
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

    const coid = idea.tradePlan.clientOrderId

    if (!gate.allowed) {
      setIdeaExecution(coid, { status: 'vetoed', reason: gate.reason, at: new Date().toISOString() })
      addTALogEntry({ ...logEntry, outcome: 'vetoed', reason: gate.reason })
      return
    }

    // ── §6 Data-integrity gate (Massive cross-check) ──────────────────────────
    // Runs after risk gate passes. bars15m are the most-recently fetched candles.
    // Fail-open: COMPARISON_UNAVAILABLE → allow_entry = true → proceeds normally.
    // Only blocks when status === 'DISAGREEMENT' (prices diverge beyond PRICE_TOL).
    const massiveKey   = getMassiveApiKey()
    const dataIntegrity = await checkDataIntegrity(symbol, massiveKey, bars15m)
    if (!dataIntegrity.allow_entry) {
      const reason = `data_integrity_disagreement: ${dataIntegrity.reasons.join(', ')}`
      setIdeaExecution(coid, { status: 'vetoed', reason, at: new Date().toISOString() })
      addTALogEntry({ ...logEntry, outcome: 'vetoed', reason })
      return
    }

    try {
      await alpacaApi.placeBracketOrder(idea.tradePlan)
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

  // Allow the loop's internal cancellation flag to be flipped by stopTAAgent.
  _cancel = () => { cancelled = true }
}

let _cancel = null

export function stopTAAgent() {
  if (_cancel) { _cancel(); _cancel = null }
  if (_stopHandle) { clearTimeout(_stopHandle); _stopHandle = null }
}

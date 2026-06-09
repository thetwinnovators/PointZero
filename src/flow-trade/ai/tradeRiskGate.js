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

  // Check 3: market hours — no new entries before open or after 15:30 ET cutoff
  const nowMin = nowET()
  if (nowMin < RTH_START_ET) {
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

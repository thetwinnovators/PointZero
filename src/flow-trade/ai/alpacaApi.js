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
    // Alpaca returns only the most recent bar when no start date is given.
    // Calculate a lookback window generous enough to cover `limit` trading bars:
    //   1Day  → 1.5× limit in calendar days  (accounts for weekends + holidays)
    //   1Hour → limit ÷ 6.5 × 7 calendar days
    //   other → 4 calendar days per 26 intraday bars
    const msDays = (d) => d * 24 * 60 * 60 * 1000
    let lookbackMs
    if (timeframe === '1Day')       lookbackMs = msDays(Math.ceil(limit * 1.5))
    else if (timeframe === '1Hour') lookbackMs = msDays(Math.ceil((limit / 6.5) * 7))
    else                            lookbackMs = msDays(Math.ceil((limit / 26) * 7))
    const start = new Date(Date.now() - lookbackMs).toISOString().slice(0, 10)
    const q = new URLSearchParams({ timeframe, limit: String(limit), start, sort: 'asc' })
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

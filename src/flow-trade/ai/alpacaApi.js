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

  /**
   * Returns whether the asset is shortable on Alpaca.
   * Uses the data (not paper) endpoint — no credentials required.
   * Caches results for the session to avoid repeated API calls.
   */
  async isShortable(symbol) {
    if (!alpacaApi._shortableCache) alpacaApi._shortableCache = {}
    const key = symbol.toUpperCase()
    if (key in alpacaApi._shortableCache) return alpacaApi._shortableCache[key]
    try {
      const asset = await dataGet(`/v2/assets/${encodeURIComponent(key)}`)
      const result = Boolean(asset?.shortable && asset?.easy_to_borrow)
      alpacaApi._shortableCache[key] = result
      return result
    } catch {
      // If the check fails, optimistically allow and let Alpaca return the real error
      return true
    }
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
    // Strategy uses 'long'/'short'; Alpaca orders API requires 'buy'/'sell'.
    const alpacaSide = side === 'long' ? 'buy' : side === 'short' ? 'sell' : side
    return paperPost('/v2/orders', {
      symbol,
      qty:             String(qty),
      side:            alpacaSide,        // 'buy' | 'sell'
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

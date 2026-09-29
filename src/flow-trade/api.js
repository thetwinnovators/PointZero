// Reads port + token from ~/.flowagent/daemon.json via the Vite proxy at
// /api/daemon/info — the same pattern used by daemonApi.ts. The result is
// cached for 30 s so we don't hit the file on every single API call.
let _infoCache = null
let _infoCacheTs = 0
const INFO_TTL = 30_000

async function getDaemonInfo() {
  const now = Date.now()
  if (_infoCache && now - _infoCacheTs < INFO_TTL) return _infoCache
  try {
    const r = await fetch('/api/daemon/info')
    if (!r.ok) { _infoCache = null; return null }
    _infoCache = await r.json()
    _infoCacheTs = now
    return _infoCache
  } catch {
    _infoCache = null
    return null
  }
}

async function req(method, path, body) {
  const info = await getDaemonInfo()
  if (!info) throw new Error('Flow Trade daemon not running')
  const headers = { authorization: `Bearer ${info.token}` }
  if (body != null) headers['content-type'] = 'application/json'
  // Route through Vite proxy — same-origin, no CORS needed
  const res = await fetch(`/api/daemon-proxy${path}`, {
    method,
    headers,
    body: body != null ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    let detail = ''
    try { const j = await res.json(); detail = j?.error ?? j?.message ?? '' } catch {}
    throw new Error(detail || `${method} ${path} → ${res.status}`)
  }
  if (res.status === 204) return undefined
  return res.json()
}

export const flowTradeApi = {
  getStatus:           ()            => req('GET',    '/flow-trade/status'),
  getWatchlist:        ()            => req('GET',    '/flow-trade/watchlist'),
  enrichWatchlistNames:()            => req('POST',   '/flow-trade/watchlist/enrich-names', {}),
  addSymbol:           (symbol)      => req('POST',   '/flow-trade/watchlist', { symbol }),
  removeSymbol:        (symbol)      => req('DELETE', `/flow-trade/watchlist/${symbol}`),
  // Server-side TOGGLE (not a set): flips pinned and returns the new state.
  // A pinned symbol keeps its seat however quiet it goes — swap proposals
  // never offer it for eviction.
  pinSymbol:           (symbol)      => req('PATCH',  `/flow-trade/watchlist/${symbol}/pin`),
  getSignals:          ()            => req('GET',    '/flow-trade/signals'),
  // Why autopilot is (or is not) placing real paper trades, and what each
  // gated setup is still waiting for.
  getAutopilotReadiness: ()          => req('GET',    '/flow-trade/autopilot-readiness'),
  getPositions:        ()            => req('GET',    '/flow-trade/positions'),
  getDailyRisk:        ()            => req('GET',    '/flow-trade/daily-risk'),
  getAlpacaPositions:  ()            => req('GET',    '/flow-trade/alpaca/positions'),
  getAlpacaAccount:    ()            => req('GET',    '/flow-trade/alpaca/account'),
  getAlpacaOrders:     ()            => req('GET',    '/flow-trade/alpaca/orders'),
  getAlpacaBars:       (symbol)      => req('GET',    `/flow-trade/bars/${symbol}`),
  getQuoteSnapshots:   (symbols)     => req('GET',    `/flow-trade/quotes/snapshots?symbols=${symbols.join(',')}`),
  getYahooPrices:      (symbols)     => req('GET',    `/flow-trade/quotes/yahoo?symbols=${symbols.join(',')}`),
  getAssetNames:       (symbols)     => req('GET',    `/flow-trade/asset-names?symbols=${symbols.join(',')}`),
  placeOrder:          (signalId, qty) => req('POST', '/flow-trade/orders', { signalId, qty }),
  manualOrder:         (symbol, direction, qty, stopPct, targetPct) =>
    req('POST', '/flow-trade/manual-order', { symbol, direction, qty, stopPct, targetPct }),
  cancelAlpacaOrder:   (orderId)     => req('DELETE', `/flow-trade/alpaca/orders/${orderId}`),
  closeAlpacaPosition: (symbol)      => req('POST',   `/flow-trade/flatten-symbol/${symbol}`),
  reconnect:           ()            => req('POST',   '/flow-trade/reconnect'),
  getCredentials:      ()            => req('GET',    '/flow-trade/credentials'),
  saveCredentials:     (key, secret) => req('POST',   '/flow-trade/credentials', { key, secret }),
  getScorecard:        ()            => req('GET',    '/flow-trade/scorecard'),
  // Version-preferred scorecard rows (v5 R-ledger once a combo has 20 R
  // samples, else v4) — the same truth eligibility acts on. 404s on
  // pre-upgrade daemon builds; callers must fall back to getScorecard.
  getScorecardEffective: ()          => req('GET',    '/flow-trade/scorecard-effective'),
  getMlProgress:       ()            => req('GET',    '/flow-trade/ml-progress'),
  getBenchScan:        (symbols)     => req('GET',    `/flow-trade/bench-scan?symbols=${encodeURIComponent(symbols.join(','))}`),
  // Swap proposals — the engine recommends trading a dormant watchlist seat
  // for a symbol moving with participation. ADVISORY ONLY: nothing changes
  // until applyWatchlistSwap is called from an explicit human approval.
  getWatchlistSwaps:   (candidates)  => req('GET',    `/flow-trade/watchlist-swaps?candidates=${encodeURIComponent(candidates.join(','))}`),
  applyWatchlistSwap:  (remove, add) => req('POST',   '/flow-trade/watchlist-swaps/apply', { remove, add }),
  getPatternReads:     ()            => req('GET',    '/flow-trade/pattern-reads'),
  // Machine-readable strategy definitions — { strategies: [...], gates: {...} }.
  // 404s on daemon builds older than the JSON-schema redesign; callers must
  // fall back gracefully.
  getStrategyDefs:     ()            => req('GET',    '/flow-trade/strategy-defs'),
  // AI mode settings
  getSettings:         ()            => req('GET',    '/flow-trade/settings'),
  saveSettings:        (settings)    => req('POST',   '/flow-trade/settings', settings),
  // Massive (Polygon.io) — API key sync + price fallback
  saveMassiveKey:      (key)         => req('POST',   '/flow-trade/settings/massive-key', { key }),
  getPolygonPrices:    (symbols)     => req('GET',    `/flow-trade/quotes/polygon?symbols=${symbols.join(',')}`),
  // Day audit — chronological fill ledger for one trading day
  getDayAudit:         (date)        => req('GET',    `/flow-trade/day-audit${date ? `?date=${date}` : ''}`),
  // Month audit — per-day realized P&L from the same fill ledger
  getMonthAudit:       (month)       => req('GET',    `/flow-trade/month-audit${month ? `?month=${month}` : ''}`),
  // Signal analytics — cumulative pattern & level win rates across all closed positions
  getSignalAnalytics:  ()            => req('GET',    '/flow-trade/signal-analytics'),
  // Edge Lab — dimensional slices of realized shadow/real outcomes in R-multiples.
  // { generatedAt, overall, findings, dimensions }. 404s on daemon builds older
  // than the Edge Lab; callers must fall back gracefully.
  getEdgeLab:          ()            => req('GET',    '/flow-trade/edge-lab'),
  // AI garnish over the deterministic findings — { text, model, ms }; 502 when
  // the local LLM bridge is down (surface the error, never fake prose).
  narrateEdgeLab:      ()            => req('POST',   '/flow-trade/edge-lab/narrate', {}),
  // Approval queue
  getApprovalQueue:    ()            => req('GET',    '/flow-trade/approval-queue'),
  approveQueueItem:    (id, qty)     => req('POST',   `/flow-trade/approval-queue/${id}/approve`, { qty }),
  rejectQueueItem:     (id)          => req('POST',   `/flow-trade/approval-queue/${id}/reject`),
  // Execution provider
  getProviderConfig:   ()            => req('GET',    '/flow-trade/provider-config'),
  saveProviderConfig:  (patch)       => req('POST',   '/flow-trade/provider-config', patch),
  getProviderHealth:   ()            => req('GET',    '/flow-trade/provider-health'),
  getProviderOrders:   ()            => req('GET',    '/flow-trade/provider-orders'),
  // Kill switch
  getKillSwitch:       ()            => req('GET',    '/flow-trade/kill-switch'),
  setKillSwitch:       (active, opts = {}) => req('POST', '/flow-trade/kill-switch', { active, ...opts }),
  resetBreaker:        ()            => req('POST',   '/flow-trade/reset-breaker'),
  // Flatten
  flattenAll:          ()            => req('POST',   '/flow-trade/flatten-all'),
  flattenSymbol:       (symbol)      => req('POST',   `/flow-trade/flatten-symbol/${symbol}`),
  // Reconciliation
  getReconciliationStatus: ()        => req('GET',    '/flow-trade/reconciliation-status'),
  // Shadow validation ledger — individual paper-only trades with computed
  // r_multiple (pnl ÷ initial risk). 404 on pre-2026-07-24 daemons: callers
  // hide the panel rather than showing an error.
  getShadowTrades:     (limit = 60)  => req('GET',    `/flow-trade/shadow-trades?limit=${limit}`),
  // Per-day shadow aggregates for a month — { days: { 'YYYY-MM-DD': { n,
  // wins, losses, netR, bySetup } } }. Powers the journal calendar's muted
  // shadow line + the day receipt's shadow section.
  getShadowDays:       (month)       => req('GET',    `/flow-trade/shadow-days?month=${month}`),
  // AI brief — the local LLM with FULL strategy awareness (defs, verdicts,
  // pattern ledger, session cells, ladder, risk state). Advisory only; 502
  // when the bridge is down. { text, model, ms, generatedAt, grounding }.
  generateAiBrief:     ()            => req('POST',   '/flow-trade/ai-brief', {}),
  // Evidence loop — strategy retirement verdicts + candlestick-pattern ledger.
  // 404 on older daemons: callers hide the panel.
  getStrategyLoop:     ()            => req('GET',    '/flow-trade/strategy-loop'),
  // The same three ledgers month by month. Fetched only when the evidence-loop
  // section is switched to the graph view; 404 on older daemons.
  getStrategyLoopMonthly: ()         => req('GET',    '/flow-trade/strategy-loop/monthly'),
  reinstateStrategy:   (strategy, revoke = false) => req('POST', '/flow-trade/strategy-loop/reinstate', { strategy, revoke }),
}

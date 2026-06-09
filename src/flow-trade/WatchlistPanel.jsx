import { useState, useEffect } from 'react'
import { Pin, PinOff, X, Plus } from 'lucide-react'
import { flowTradeApi } from './api.js'

// Static fallback for well-known tickers — shown immediately while Alpaca
// enrichment is pending (e.g. symbols seeded before the name column existed).
const TICKER_NAMES = {
  AAPL: 'Apple Inc.',           MSFT: 'Microsoft Corp.',       GOOGL: 'Alphabet Inc.',
  GOOG: 'Alphabet Inc.',        AMZN: 'Amazon.com Inc.',       NVDA:  'NVIDIA Corp.',
  META: 'Meta Platforms',       TSLA: 'Tesla Inc.',            AMD:   'AMD Inc.',
  SPY:  'S&P 500 ETF',          QQQ:  'Nasdaq 100 ETF',        ASTS:  'AST SpaceMobile',
  RKLB: 'Rocket Lab USA',       PLTR: 'Palantir Technologies', RIVN:  'Rivian Automotive',
  NKE:  'Nike Inc.',            NFLX: 'Netflix Inc.',          DIS:   'Disney Co.',
  BA:   'Boeing Co.',           GE:   'GE Aerospace',          F:     'Ford Motor Co.',
  GM:   'General Motors',       INTC: 'Intel Corp.',           QCOM:  'Qualcomm Inc.',
  CRM:  'Salesforce Inc.',      ORCL: 'Oracle Corp.',          IBM:   'IBM Corp.',
  COIN: 'Coinbase Global',      MSTR: 'MicroStrategy',         MARA:  'Marathon Digital',
  SOFI: 'SoFi Technologies',    HOOD: 'Robinhood Markets',     UPST:  'Upstart Holdings',
  LCID: 'Lucid Group',          NIO:  'NIO Inc.',              XPEV:  'XPeng Inc.',
  JOBY: 'Joby Aviation',        ACHR: 'Archer Aviation',       ROK:   'Rockwell Automation',
  IRDM: 'Iridium Communications', CRWV: 'CoreWeave Inc.',       DOGE:  'Dogecoin (DOGE)',
  HIMS: 'Hims & Hers Health',   RXRX: 'Recursion Pharma',      SOUN:  'SoundHound AI',
  BBAI: 'BigBear.ai',           OKLO: 'Oklo Inc.',             SMR:   'NuScale Power',
  VST:  'Vistra Corp.',         CEG:  'Constellation Energy',  KULR:  'KULR Technology',
  MANU: 'Manchester United',    PENN: 'PENN Entertainment',    DKNG:  'DraftKings',
}

export function WatchlistPanel({ onWatchlistChange } = {}) {
  const [watchlist,   setWatchlist]   = useState([])
  const [input,       setInput]       = useState('')
  const [removingId,  setRemovingId]  = useState(null)
  const [removeError, setRemoveError] = useState(null)
  const [adding,      setAdding]      = useState(false)
  const [addError,    setAddError]    = useState(null)

  const load = (triggerEnrich = false) => flowTradeApi.getWatchlist().then((wl) => {
    setWatchlist(wl)
    onWatchlistChange?.(wl)
    // After the first mount, ask the daemon to fill in any missing Alpaca names,
    // then reload so they appear without a full page refresh.
    if (triggerEnrich && wl.some((e) => !e.name)) {
      flowTradeApi.enrichWatchlistNames().then(() => load(false)).catch(() => {})
    }
  }).catch(() => {})

  useEffect(() => { load(true) }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  async function addSymbol() {
    const sym = input.trim().toUpperCase()
    if (!sym || adding) return
    setAdding(true)
    setAddError(null)
    try {
      await flowTradeApi.addSymbol(sym)
      setInput('')
      load()
    } catch (err) {
      console.error('[WatchlistPanel] add failed:', err?.message ?? err)
      setAddError(err?.message ?? 'Add failed')
      setTimeout(() => setAddError(null), 3000)
    } finally {
      setAdding(false)
    }
  }

  async function removeSymbol(symbol) {
    setRemovingId(symbol)
    setRemoveError(null)
    try {
      await flowTradeApi.removeSymbol(symbol)
      load()
    } catch (err) {
      console.error('[WatchlistPanel] remove failed:', err?.message ?? err)
      setRemoveError(symbol)
      setTimeout(() => setRemoveError(null), 3000)
    } finally {
      setRemovingId(null)
    }
  }

  async function pinSymbol(symbol) {
    try {
      const result = await flowTradeApi.pinSymbol(symbol)
      setWatchlist((prev) => prev.map((e) => e.symbol === symbol ? { ...e, pinned: result.pinned ? 1 : 0 } : e))
    } catch { /* ignore */ }
  }

  const sorted = [...watchlist]
    .filter((e) => e.active)
    .sort((a, b) => b.pinned - a.pinned || a.symbol.localeCompare(b.symbol))

  return (
    <div className="flex flex-col gap-2 h-full" data-fm-feature="flow-trade-watchlist">
      <div className="text-[10px] font-semibold uppercase tracking-widest text-white/30 px-1 pt-1">
        Watchlist
      </div>

      <div className="flex-1 overflow-y-auto flex flex-col gap-0.5">
        {sorted.length === 0 && (
          <div className="text-[11px] text-white/25 px-1 py-2">No active symbols</div>
        )}
        {sorted.map((entry) => {
          const displayName = entry.name || TICKER_NAMES[entry.symbol] || null
          return (
            <div
              key={entry.symbol}
              className="group flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/[0.04]"
              data-fm-entity="trade-ticker"
              data-fm-entity-id={entry.symbol}
              data-fm-entity-label={displayName || entry.symbol}
            >
              {entry.pinned === 1 && (
                <Pin size={9} className="text-fuchsia-400 flex-shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-medium text-white/80">{entry.symbol}</div>
                {/* Company name fades in on hover; reserves space so rows don't shift */}
                <div className="text-[10px] text-white/40 truncate leading-tight min-h-[1em] opacity-0 group-hover:opacity-100 transition-opacity duration-150">
                  {displayName || ''}
                </div>
              </div>
              <div className="flex items-center gap-1 ml-auto">
                <button
                  onClick={() => pinSymbol(entry.symbol)}
                  className="p-1 rounded text-white/25 hover:text-white/70 transition-colors"
                  title={entry.pinned ? 'Unpin' : 'Pin'}
                >
                  {entry.pinned ? <PinOff size={11} /> : <Pin size={11} />}
                </button>
                <button
                  onClick={() => removeSymbol(entry.symbol)}
                  disabled={removingId === entry.symbol}
                  className={`p-1 rounded transition-colors disabled:opacity-40 ${
                    removeError === entry.symbol
                      ? 'text-red-300 animate-pulse'
                      : 'text-white/25 hover:text-red-400'
                  }`}
                  title={removeError === entry.symbol ? 'Remove failed — try again' : 'Remove'}
                >
                  <X size={11} />
                </button>
              </div>
            </div>
          )
        })}
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex gap-1.5 pt-1 border-t border-white/[0.06]">
          <input
            className={`flex-1 bg-white/[0.04] border rounded-lg px-2.5 py-1.5 text-[12px] text-white/80 placeholder:text-white/25 focus:outline-none transition-colors ${
              addError ? 'border-red-500/50' : 'border-white/[0.08] focus:border-white/20'
            }`}
            placeholder="Add symbol…"
            value={input}
            onChange={(e) => setInput(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === 'Enter' && addSymbol()}
            maxLength={8}
            disabled={adding}
          />
          <button
            onClick={addSymbol}
            disabled={!input.trim() || adding}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.10] text-white/60 hover:text-white/90 disabled:opacity-30 transition-colors"
          >
            <Plus size={13} />
          </button>
        </div>
        {addError && (
          <div className="text-[10px] text-red-400/80 px-1">{addError}</div>
        )}
      </div>
    </div>
  )
}

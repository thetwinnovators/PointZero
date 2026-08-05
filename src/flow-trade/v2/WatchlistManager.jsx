// src/flow-trade/v2/WatchlistManager.jsx
// Watchlist management + discovery, embedded IN the Dashboard (the separate
// Add Symbols page was folded in here — one surface, no duplicate views).
import { useCallback, useEffect, useState } from 'react'
import { Plus, X, CheckCircle2, AlertTriangle, Search, ListChecks, BookMarked, Sparkles } from 'lucide-react'
import { T, useT, SectionLabel, MiniLineChart, SymbolCard, RejectionBadge } from './ui.jsx'
import { useV2, isActive } from './FlowTradeV2Context.jsx'
import { flowTradeApi } from '../api.js'

// ── Bench pool — liquid add-symbol suggestions. UI convenience list only; the
//    daemon's automatic watchlist rotation (and its BENCH_POOL) was deleted. ──
const BENCH_POOL = [
  'V',    'MA',   'GS',   'PYPL', 'LLY',
  'CVX',  'WMT',  'COST', 'ADBE', 'NOW',
  'PANW', 'SBUX', 'GE',   'CAT',  'LMT',
  'DDOG', 'TTD',  'OKTA', 'ZS',   'ABNB',
  'RDDT', 'DKNG', 'HIMS', 'RIVN', 'RBLX',
  'F',    'GM',   'SE',   'ACHR', 'JOBY',
  'NET',  'SNAP', 'DASH', 'NKE',  'BAC',
  'ABBV', 'IONQ', 'LUNR', 'WFC',  'NIO',
  'SOUN', 'U',    'LYFT', 'CMG',  'SPOT',
  'WBD',  'BABA', 'TSM',  'QCOM', 'HUT',
]

const BENCH_NAMES = {
  V:    'Visa Inc.',             MA:   'Mastercard Inc.',       GS:   'Goldman Sachs',
  PYPL: 'PayPal Holdings',       LLY:  'Eli Lilly & Co.',       CVX:  'Chevron Corp.',
  WMT:  'Walmart Inc.',          COST: 'Costco Wholesale',      ADBE: 'Adobe Inc.',
  NOW:  'ServiceNow Inc.',       PANW: 'Palo Alto Networks',    SBUX: 'Starbucks Corp.',
  GE:   'GE Aerospace',         CAT:  'Caterpillar Inc.',      LMT:  'Lockheed Martin',
  DDOG: 'Datadog Inc.',          TTD:  'The Trade Desk',        OKTA: 'Okta Inc.',
  ZS:   'Zscaler Inc.',          ABNB: 'Airbnb Inc.',           RDDT: 'Reddit Inc.',
  DKNG: 'DraftKings Inc.',       HIMS: 'Hims & Hers Health',   RIVN: 'Rivian Automotive',
  RBLX: 'Roblox Corp.',          F:    'Ford Motor Co.',        GM:   'General Motors',
  SE:   'Sea Limited',           ACHR: 'Archer Aviation',       JOBY: 'Joby Aviation',
  NET:  'Cloudflare Inc.',       SNAP: 'Snap Inc.',             DASH: 'DoorDash Inc.',
  NKE:  'Nike Inc.',             BAC:  'Bank of America',       ABBV: 'AbbVie Inc.',
  IONQ: 'IonQ Inc.',             LUNR: 'Intuitive Machines',   WFC:  'Wells Fargo',
  NIO:  'NIO Inc.',              SOUN: 'SoundHound AI',         U:    'Unity Software',
  LYFT: 'Lyft Inc.',             CMG:  'Chipotle Mexican Grill',SPOT: 'Spotify Technology',
  WBD:  'Warner Bros Discovery', BABA: 'Alibaba Group',         TSM:  'Taiwan Semiconductor',
  QCOM: 'Qualcomm Inc.',         HUT:  'Hut 8 Corp.',
}

// MoneyCard-style surfaces
const SURFACE_SHEEN = 'linear-gradient(135deg, rgba(255,255,255,0.05), rgba(255,255,255,0) 62%)'
const TONE_WASH = {
  positive: 'radial-gradient(90% 72% at 0% 0%, rgba(45,212,191,0.12), rgba(45,212,191,0) 55%)',
  negative: 'radial-gradient(90% 72% at 0% 0%, rgba(248,113,113,0.10), rgba(248,113,113,0) 55%)',
}
const TONE_ACCENT = { positive: '#2dd4bf', negative: '#fb7185' }

// SymbolCard moved to ui.jsx — shared with the Dashboard watchlist section.

function BenchCard({ ticker, inWatchlist, onAdd, watchlistFull, scan }) {
  const T = useT()
  const name = BENCH_NAMES[ticker] ?? ''
  const rec  = !inWatchlist && scan?.recommended

  return (
    <div
      className="glass-panel relative p-4 flex flex-col gap-2.5 transition-[border-color,opacity] duration-200"
      style={{
        backgroundImage: rec
          ? `radial-gradient(90% 72% at 0% 0%, rgba(45,212,191,0.12), rgba(45,212,191,0) 55%), ${SURFACE_SHEEN}`
          : SURFACE_SHEEN,
        opacity: inWatchlist ? 0.45 : 1,
        borderColor: rec ? 'rgba(45,212,191,0.35)' : inWatchlist ? 'rgba(255,255,255,0.05)' : undefined,
      }}
    >
      {rec && (
        <span
          title={`Moving with participation right now: ${scan.reason}. Recommendation = volume ≥ 1.3× this symbol's own 20-day pace AND a ≥ 1.5% move — the tape the strategies are built for. Note: while restricted (ETF-only) mode is on, added stocks shadow-trade only.`}
          className="absolute -top-px -right-px flex items-center gap-1 rounded-bl-lg rounded-tr-lg"
          style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '2px 7px', color: '#0f172a', background: '#2dd4bf' }}
        >
          <Sparkles size={8} /> Recommended
        </span>
      )}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div style={{ fontSize: 17, fontWeight: 600, fontFamily: 'monospace', color: T.fgPrimary, lineHeight: 1 }}>{ticker}</div>
          {name && (
            <div style={{ fontSize: 10, color: T.fgTertiary, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
          )}
          {scan?.relVol != null && (
            <div style={{ fontSize: 10, fontFamily: 'monospace', marginTop: 4, color: rec ? '#2dd4bf' : T.fgTertiary }}>
              {scan.reason}
            </div>
          )}
        </div>
        {inWatchlist ? (
          <span style={{
            fontSize: 9, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase',
            color: 'rgba(45,212,191,0.7)',
            background: 'rgba(45,212,191,0.08)',
            border: '0.5px solid rgba(45,212,191,0.25)',
            borderRadius: 3, padding: '2px 6px', flexShrink: 0,
          }}>Active</span>
        ) : (
          <button
            onClick={() => onAdd(ticker)}
            disabled={watchlistFull}
            className="flex items-center gap-1 rounded transition-all duration-120 disabled:opacity-35 disabled:cursor-not-allowed"
            style={{
              fontSize: 11, fontWeight: 600,
              color: '#2dd4bf',
              background: 'rgba(45,212,191,0.10)',
              border: '0.5px solid rgba(45,212,191,0.28)',
              padding: '3px 8px', flexShrink: 0, cursor: watchlistFull ? 'not-allowed' : 'pointer',
            }}
            onMouseEnter={e => { if (!watchlistFull) e.currentTarget.style.background = 'rgba(45,212,191,0.18)' }}
            onMouseLeave={e => { e.currentTarget.style.background = 'rgba(45,212,191,0.10)' }}
          >
            <Plus size={10} /> Add
          </button>
        )}
      </div>
    </div>
  )
}

export function WatchlistManager({ onSelectSymbol }) {
  const T = useT()
  const { rawWatchlist, watchlist: enriched, addSymbol, removeSymbol, signals = [], refresh } = useV2()
  const [tab,      setTab]      = useState('watchlist') // 'watchlist' | 'bench'
  const [input,    setInput]    = useState('')
  const [feedback, setFeedback] = useState(null)
  const [benchScan, setBenchScan] = useState(null)      // per-symbol tape scan for recommendations

  // Scan the bench when its tab opens — daemon caches 5 min, so this is cheap.
  useEffect(() => {
    if (tab !== 'bench' || benchScan) return
    let alive = true
    flowTradeApi.getBenchScan(BENCH_POOL)
      .then(r => { if (alive) setBenchScan(r?.results ?? {}) })
      .catch(() => { if (alive) setBenchScan({}) })
    return () => { alive = false }
  }, [tab, benchScan])

  // Live pattern-ledger confidences — the weights behind the engine-interest
  // ranking below. Refreshed every 5 min; on failure ranking degrades to
  // price-move only (older daemons).
  const [patternLedger, setPatternLedger] = useState({})
  useEffect(() => {
    let alive = true
    const load = () => flowTradeApi.getStrategyLoop()
      .then(r => {
        if (!alive || !r?.patterns) return
        const m = {}
        // planB is stamped by the daemon (planBEligible) — the same verdict
        // the engine's Pattern Rejection rule reads, never re-derived here.
        for (const p of r.patterns) m[p.pattern] = { confidence: p.confidence ?? 0, n: p.n ?? 0, planB: !!p.planB }
        setPatternLedger(m)
      })
      .catch(() => {})
    load()
    const id = setInterval(load, 5 * 60_000)
    return () => { alive = false; clearInterval(id) }
  }, [])

  // ── Swap proposals ────────────────────────────────────────────────────────
  // The engine may RECOMMEND trading a dormant watchlist seat for a symbol
  // that is moving with participation. It may not apply one: every swap needs
  // an explicit two-click human approval. An auto-applied swap could drop a
  // symbol the operator is deliberately watching, and the daemon separately
  // refuses to drop any symbol holding an open position.
  const [swaps, setSwaps]                 = useState([])
  const [dismissedSwaps, setDismissedSwaps] = useState(() => new Set())
  const [armedSwap, setArmedSwap]         = useState(null)
  const [swapBusy, setSwapBusy]           = useState(null)
  const [swapError, setSwapError]         = useState(null)
  const [swapErrorMsg, setSwapErrorMsg]   = useState('')

  const loadSwaps = useCallback(() => {
    flowTradeApi.getWatchlistSwaps(BENCH_POOL)
      .then(r => setSwaps(Array.isArray(r?.proposals) ? r.proposals : []))
      .catch(() => setSwaps([]))     // older daemon / market closed — no panel
  }, [])

  useEffect(() => {
    loadSwaps()
    const id = setInterval(loadSwaps, 10 * 60_000)
    return () => clearInterval(id)
  }, [loadSwaps])

  const visibleSwaps = swaps.filter(p => !dismissedSwaps.has(`${p.remove.symbol}->${p.add.symbol}`))

  // Pinned seats are exempt from swap suggestions. The flag lived only in the
  // database until now, so half the watchlist was silently protected with no
  // way to see or change it.
  // Active rows only — a pinned row that has been deactivated holds no seat,
  // so counting it would overstate how much of the watchlist is protected.
  const pinnedSet = new Set(rawWatchlist.filter(w => w.pinned && isActive(w)).map(w => w.symbol))

  async function handleTogglePin(symbol) {
    try {
      await flowTradeApi.pinSymbol(symbol)
      refresh?.()
      loadSwaps()                       // pinning changes what can be proposed
    } catch (e) {
      setFeedback('pinFailed')
      setTimeout(() => setFeedback(null), 3_000)
    }
  }

  async function handleApproveSwap(p) {
    const id = `${p.remove.symbol}->${p.add.symbol}`
    if (swapBusy) return
    if (armedSwap !== id) {                      // first click only arms it
      setArmedSwap(id)
      setTimeout(() => setArmedSwap(a => (a === id ? null : a)), 5_000)
      return
    }
    setArmedSwap(null); setSwapBusy(id); setSwapError(null)
    try {
      await flowTradeApi.applyWatchlistSwap(p.remove.symbol, p.add.symbol)
      setDismissedSwaps(prev => new Set([...prev, id]))
      refresh?.()
      loadSwaps()
    } catch (e) {
      setSwapError(id)
      setSwapErrorMsg(e?.message ?? 'Swap failed')
      setTimeout(() => setSwapError(null), 6_000)
    } finally {
      setSwapBusy(null)
    }
  }

  // Engine-interest ranking — "what the engine cares about" floats up, not
  // just "what moved": live signal ≫ fresh confirmed pattern (weighted by its
  // ledger confidence, big bonus once it clears the Plan B bar) ≫ forming
  // pattern ≫ today's move. No data sorts last.
  const liveSignalSyms = new Set(
    signals.filter(s => s.status === 'active' && s.expires_at && new Date(s.expires_at).getTime() > Date.now()).map(s => s.symbol),
  )
  const interestScore = (ticker) => {
    const e = enriched.find(x => x.ticker === ticker)
    if (!e) return -1
    let score = 0
    if (liveSignalSyms.has(ticker)) score += 1000
    const pr = e.patternRead
    if (pr && Date.now() - pr.at < 20 * 60_000) {
      const led  = patternLedger[pr.type]
      const conf = led?.confidence ?? 25
      score += pr.confirmed ? conf + (led?.planB ? 60 : 0) : conf * 0.4
      if ((pr.streak ?? 0) >= 2) score += 8
    }
    if (e.changePct != null) score += Math.min(30, Math.abs(e.changePct) * 3)
    return score
  }
  const symbols = rawWatchlist.filter(isActive).map(w => w.symbol)
    .sort((a, b) => {
      const d = interestScore(b) - interestScore(a)
      return d !== 0 ? d : a.localeCompare(b)
    })
  const symbolSet  = new Set(symbols)
  const watchlistFull = symbols.length >= 30  // Alpaca free feed drops ALL symbols above 30 subscriptions

  const trimmed = input.trim().toUpperCase()
  const valid   = trimmed.length >= 1 && trimmed.length <= 10 && /^[A-Z]+$/.test(trimmed)
  const dup     = symbolSet.has(trimmed)

  const suggested = [...new Set(
    signals
      .filter(s => s.status === 'active' && !symbolSet.has(s.symbol))
      .sort((a, b) => (b.risk_reward ?? 0) - (a.risk_reward ?? 0))
      .map(s => s.symbol)
  )].slice(0, 8)

  const benchAvailable = BENCH_POOL.filter(s => !symbolSet.has(s)).length

  async function handleAdd(ticker) {
    const sym = ticker ?? trimmed
    if (!sym) return
    if (watchlistFull) { setFeedback('full');      return }
    if (symbolSet.has(sym)) { setFeedback('duplicate'); return }
    if (ticker == null && !valid) { setFeedback('invalid'); return }
    try {
      await addSymbol(sym)
      if (ticker == null) setInput('')
      setFeedback('added')
      setTimeout(() => setFeedback(null), 2000)
    } catch (e) {
      setFeedback(String(e?.message ?? '').toLowerCase().includes('cap') ? 'full' : 'invalid')
    }
  }

  function handleRemove(ticker) { removeSymbol(ticker).catch(() => {}) }
  function getEnriched(ticker)  { return enriched.find(e => e.ticker === ticker) ?? {} }

  const FEEDBACK_MSG = {
    added:     { text: `${trimmed || 'Symbol'} added to watchlist`,        color: T.success },
    invalid:   { text: `"${trimmed}" not found or rejected by broker`,      color: T.danger  },
    duplicate: { text: `${trimmed} is already in your watchlist`,           color: T.warning },
    full:      { text: 'Watchlist at capacity (30 — the market-data feed drops every symbol above that). Remove one first.', color: T.warning },
    pinFailed: { text: 'Could not change the pin — the daemon rejected it.', color: T.danger },
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Search / add field */}
      <div>
        <SectionLabel>Add symbol</SectionLabel>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: T.fgTertiary }} />
            <input
              value={input}
              onChange={e => { setInput(e.target.value); setFeedback(null) }}
              onKeyDown={e => e.key === 'Enter' && handleAdd()}
              placeholder="Ticker symbol (e.g. MSFT)"
              className="w-full rounded-lg outline-none"
              style={{
                paddingLeft: 34, paddingRight: 12, paddingTop: 10, paddingBottom: 10,
                fontSize: 13, color: T.fgPrimary,
                background: T.bgSecondary,
                border: `0.5px solid ${trimmed && !valid ? T.danger : dup ? T.warning : T.borderDefault}`,
              }}
              onFocus={e  => !trimmed && (e.target.style.borderColor = T.borderStrong)}
              onBlur={e   => !trimmed && !dup && (e.target.style.borderColor = T.borderDefault)}
            />
          </div>
          <button
            onClick={() => handleAdd()}
            disabled={!trimmed}
            className="flex items-center gap-1.5 rounded-lg px-4 py-2.5 transition-all duration-120 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ fontSize: 13, fontWeight: 500, color: T.long, background: 'rgba(45,212,191,0.12)', border: '0.5px solid rgba(45,212,191,0.30)' }}
          >
            <Plus size={14} /> Add
          </button>
        </div>

        {trimmed && (
          <div className="mt-2 flex items-center gap-1.5">
            {valid && !dup && <CheckCircle2 size={11} style={{ color: T.success }} />}
            {(!valid || dup) && <AlertTriangle size={11} style={{ color: dup ? T.warning : T.danger }} />}
            <span style={{ fontSize: 11, color: valid && !dup ? T.success : dup ? T.warning : T.danger }}>
              {dup ? 'Already in watchlist' : valid ? `${trimmed} · press Enter to add` : 'Invalid ticker — letters only'}
            </span>
          </div>
        )}

        {feedback && FEEDBACK_MSG[feedback] && (
          <div className="mt-2 flex items-center gap-2 rounded-lg px-3 py-2"
            style={{ background: 'rgba(255,255,255,0.04)', border: `0.5px solid ${FEEDBACK_MSG[feedback].color}40` }}>
            <span style={{ fontSize: 12, color: FEEDBACK_MSG[feedback].color }}>{FEEDBACK_MSG[feedback].text}</span>
          </div>
        )}
      </div>

      {/* Tab switcher */}
      <div style={{ borderBottom: '0.5px solid rgba(255,255,255,0.07)' }}>
        <div className="flex gap-0">
          {[
            { id: 'watchlist', label: `Watchlist — ${symbols.length}/30${pinnedSet.size ? ` · ${pinnedSet.size} pinned` : ''}`, icon: <ListChecks size={12} /> },
            { id: 'bench',     label: `Bench — ${benchAvailable} available`, icon: <BookMarked size={12} /> },
          ].map(({ id, label, icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className="flex items-center gap-1.5 transition-colors duration-120"
              style={{
                fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.07em',
                color: tab === id ? T.fgPrimary : T.fgTertiary,
                background: 'transparent', border: 'none',
                borderBottom: `1.5px solid ${tab === id ? '#2dd4bf' : 'transparent'}`,
                padding: '6px 14px 8px',
                cursor: 'pointer',
                marginBottom: -1,
              }}
            >
              {icon}{label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Swap proposals (human approval required) ── */}
      {tab === 'watchlist' && visibleSwaps.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles size={11} style={{ color: '#fbbf24' }} />
            <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.fgTertiary }}>
              Suggested swaps — your approval required
            </span>
          </div>
          <p style={{ fontSize: 11, color: T.fgTertiary, lineHeight: 1.5, margin: 0, maxWidth: 620 }}>
            The feed caps the watchlist at 30, so every seat counts. These are seats the engine believes are
            being wasted — nothing changes unless you approve it.
          </p>
          {visibleSwaps.map(p => {
            const id = `${p.remove.symbol}->${p.add.symbol}`
            const armed = armedSwap === id
            return (
              <div
                key={id}
                className="rounded-lg px-3 py-2.5 flex items-center justify-between gap-3 flex-wrap"
                style={{ background: 'rgba(251,191,36,0.05)', border: '0.5px solid rgba(251,191,36,0.25)' }}
              >
                <div style={{ minWidth: 0, flex: '1 1 320px' }}>
                  <div style={{ fontSize: 12, color: T.fgPrimary, fontWeight: 600 }}>
                    Drop <span style={{ fontFamily: 'monospace', color: '#fb7185' }}>{p.remove.symbol}</span>
                    {' '}for <span style={{ fontFamily: 'monospace', color: '#2dd4bf' }}>{p.add.symbol}</span>
                  </div>
                  <div style={{ fontSize: 11, color: T.fgTertiary, lineHeight: 1.55, marginTop: 3 }}>
                    <strong style={{ color: T.fgSecondary }}>{p.remove.symbol}</strong>: {p.remove.reason}.{' '}
                    <strong style={{ color: T.fgSecondary }}>{p.add.symbol}</strong>: {p.add.reason}.
                  </div>
                  {swapError === id && (
                    <div style={{ fontSize: 11, color: T.danger, marginTop: 4 }}>{swapErrorMsg}</div>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    onClick={() => setDismissedSwaps(prev => new Set([...prev, id]))}
                    style={{ fontSize: 11, fontWeight: 600, color: T.fgTertiary, background: 'transparent',
                             border: `0.5px solid ${T.borderDefault}`, borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}
                  >
                    Dismiss
                  </button>
                  <button
                    onClick={() => handleApproveSwap(p)}
                    disabled={swapBusy != null}
                    className="ft-press"
                    style={{ fontSize: 11, fontWeight: 700,
                             color: armed ? '#0f172a' : '#fbbf24',
                             background: armed ? '#fbbf24' : 'rgba(251,191,36,0.12)',
                             border: '0.5px solid rgba(251,191,36,0.45)', borderRadius: 6, padding: '4px 10px',
                             cursor: swapBusy ? 'default' : 'pointer', opacity: swapBusy && swapBusy !== id ? 0.4 : 1 }}
                  >
                    {swapBusy === id ? 'Swapping…' : armed ? 'Confirm swap?' : 'Approve'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ── Watchlist tab ── */}
      {tab === 'watchlist' && (
        <div>
          {symbols.length === 0 ? (
            <div className="rounded-lg p-6 text-center" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
              <p style={{ fontSize: 13, color: T.fgTertiary }}>Your watchlist is empty. Add a few liquid symbols to start scanning.</p>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))' }}>
              {symbols.map(ticker => {
                const e = getEnriched(ticker)
                const pr = e.patternRead
                const prFresh = pr && Date.now() - pr.at < 20 * 60_000
                // Why-line: what the engine sees on this symbol RIGHT NOW and
                // what that's worth per the ledger — replaces the mute "In scan".
                const led    = pr ? patternLedger[pr.type] : null
                const proven = !!led?.planB
                const prettyType = pr ? pr.type.replace(/_/g, ' ') : null
                const footerNote = liveSignalSyms.has(ticker)
                  ? '⚡ Signal live — see Actionable now'
                  : prFresh
                    ? (pr.confirmed
                        ? (proven
                            ? `${prettyType} confirmed · proven ${led.confidence}% — Plan B eligible`
                            : `${prettyType} confirmed · unproven${led ? ` ${led.confidence}%` : ''} — measuring`)
                        : `${prettyType} forming — awaiting confirmation`)
                    : 'No fresh read — measuring'
                const badge = (
                  <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                    {prFresh && (
                      <span
                        title={`AI chart read: "${pr.type.replace(/_/g, ' ')}" (${pr.isBullish ? 'bullish' : 'bearish'}${pr.confirmed ? ', confirmation candle aligned' : ', unconfirmed'})${pr.streak >= 2 ? ` — ${pr.streak} ${pr.isBullish ? 'bullish' : 'bearish'} reads in a row (continuation structure)` : pr.kind === 'reversal' ? ' — direction flipped from the prior read (reversal structure)' : ''}${pr.seq ? `. Sequence: ${pr.seq.split('>').join(' → ').replace(/_/g, ' ')}` : ''}. Context only — entries still require the full 5-criteria gate.`}
                        style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: '0.04em', padding: '1px 6px', borderRadius: 3,
                                 display: 'inline-block', maxWidth: 132, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                 color: pr.isBullish ? '#2dd4bf' : '#fb7185',
                                 background: pr.isBullish ? 'rgba(45,212,191,0.10)' : 'rgba(251,113,133,0.10)',
                                 border: `0.5px solid ${pr.isBullish ? 'rgba(45,212,191,0.30)' : 'rgba(251,113,133,0.30)'}` }}
                      >
                        {pr.type.replace(/_/g, ' ')} {pr.isBullish ? '↑' : '↓'}{pr.confirmed ? ' ✓' : ''}{pr.streak >= 2 ? ` ×${pr.streak}` : pr.kind === 'reversal' ? ' ⇄' : ''}
                      </span>
                    )}
                    {e.status === 'actionable'
                      ? <span style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: '0.06em', padding: '1px 6px', borderRadius: 3, color: '#0f172a', background: '#2dd4bf' }}>SIGNAL</span>
                      : e.rejection ? <RejectionBadge code={e.rejection} /> : null}
                  </span>
                )
                return (
                  <SymbolCard
                    key={ticker}
                    ticker={ticker}
                    name={e.name ?? null}
                    price={e.price ?? null}
                    changePct={e.changePct ?? null}
                    candles={e.candles ?? []}
                    onRemove={handleRemove}
                    onClick={onSelectSymbol ? () => onSelectSymbol(ticker) : undefined}
                    badge={badge}
                    footerNote={footerNote}
                    chartId="wl"
                    pinned={pinnedSet.has(ticker)}
                    onTogglePin={handleTogglePin}
                  />
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ── Bench tab ── */}
      {tab === 'bench' && (
        <div className="flex flex-col gap-4">
          <p style={{ fontSize: 11, color: T.fgTertiary, lineHeight: 1.6 }}>
            These are the auto-rotation candidates. When a watchlist symbol underperforms (≥15 trades, &lt;33% win rate),
            it's replaced by the next available symbol here at end-of-day. Dimmed = already active in your watchlist.
            <span style={{ color: 'rgba(45,212,191,0.75)' }}> Recommended</span> = moving with volume behind it right now
            (≥1.3× the symbol's own 20-day volume pace and a ≥1.5% move) — while restricted mode is on, added stocks shadow-trade only.
          </p>
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))' }}>
            {[...BENCH_POOL]
              .sort((a, b) => (benchScan?.[b]?.recommended ? 1 : 0) - (benchScan?.[a]?.recommended ? 1 : 0))
              .map(ticker => (
              <BenchCard
                key={ticker}
                ticker={ticker}
                inWatchlist={symbolSet.has(ticker)}
                onAdd={handleAdd}
                watchlistFull={watchlistFull}
                scan={benchScan?.[ticker]}
              />
            ))}
          </div>
        </div>
      )}

      {/* Signal-based suggestions — watchlist tab only */}
      {tab === 'watchlist' && suggested.length > 0 && (
        <div>
          <SectionLabel>Suggested — active signals, not yet scanning</SectionLabel>
          <div className="flex flex-wrap gap-2">
            {suggested.map(ticker => (
              <button
                key={ticker}
                disabled={watchlistFull}
                onClick={() => { if (!watchlistFull) handleAdd(ticker) }}
                className="rounded-lg px-3 py-1.5 transition-all duration-120 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ fontSize: 12, fontWeight: 500, fontFamily: 'monospace', color: T.fgSecondary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
              >
                {ticker}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

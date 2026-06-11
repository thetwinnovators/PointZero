// src/flow-trade/v2/Dashboard.jsx
// §6.1 — Dashboard / AI analysis — multi-symbol triage board
import { useState } from 'react'
import { ChevronRight, ChevronDown, ChevronUp, Zap } from 'lucide-react'
import { T, ConvictionMeter, MiniStructure, FeedHealthBadge, RejectionBadge, DirectionChip } from './ui.jsx'
import { MOCK_WATCHLIST, MOCK_RISK } from './mock.js'
import { RiskSidebar } from './Risk.jsx'

const PROTOCOL_LABEL = { A: 'True Breakout', B: 'Fakeout Reversal', C: 'Continuation', D: 'Liquidity Hunt' }

const OUTCOME_COLOR = {
  actionable: T.success,
  forming:    T.warning,
  filtered:   T.fgTertiary,
}

// ── Status strip (sticky, always visible) ────────────────────────────────────
function StatusStrip({
  onSymbolCount = 7, posCount = 2, maxPos = 3,
  dailyPL = +74, dailyPLPct = +0.26,
  overallPL = +2842, overallPLPct = +11.10,
}) {
  const dayPos = dailyPL >= 0
  const allPos = overallPL >= 0
  return (
    <div
      className="flex items-center gap-4 flex-wrap px-5 py-2.5 flex-shrink-0"
      style={{ background: 'rgba(255,255,255,0.025)', borderBottom: `0.5px solid ${T.borderDefault}` }}
    >
      {/* Liveness */}
      <div className="flex items-center gap-1.5">
        <Zap size={10} style={{ color: T.success }} />
        <span style={{ fontSize: 12, color: T.success, fontWeight: 500 }}>Scanning</span>
        <span style={{ fontSize: 11, color: T.fgTertiary }}>· next in 4:22</span>
      </div>

      <span style={{ color: T.borderDefault, fontSize: 14 }}>|</span>

      {/* Positions */}
      <span style={{ fontSize: 12, color: T.fgSecondary }}>
        Positions <span style={{ fontFamily: 'monospace', fontWeight: 500, color: T.fgPrimary }}>{posCount}/{maxPos}</span>
      </span>

      <span style={{ color: T.borderDefault, fontSize: 14 }}>|</span>

      {/* Feed health */}
      <FeedHealthBadge status="agree" />

      <span style={{ color: T.borderDefault, fontSize: 14 }}>|</span>

      {/* Symbol count */}
      <span style={{ fontSize: 12, color: T.fgSecondary }}>{onSymbolCount} symbols</span>

      {/* P&L — pushed to far right */}
      <div className="ml-auto flex items-center gap-4 flex-shrink-0">
        <span style={{ fontSize: 12, color: T.fgSecondary }}>
          Today&nbsp;
          <span style={{ fontFamily: 'monospace', fontWeight: 500, color: dayPos ? T.success : T.danger }}>
            {dayPos ? '+' : ''}{dailyPL.toFixed(2)}&nbsp;({dayPos ? '+' : ''}{dailyPLPct.toFixed(2)}%)
          </span>
        </span>
        <span style={{ color: T.borderDefault, fontSize: 14 }}>|</span>
        <span style={{ fontSize: 12, color: T.fgSecondary }}>
          Overall&nbsp;
          <span style={{ fontFamily: 'monospace', fontWeight: 500, color: allPos ? T.success : T.danger }}>
            {allPos ? '+' : ''}{overallPL.toFixed(2)}&nbsp;({allPos ? '+' : ''}{overallPLPct.toFixed(2)}%)
          </span>
        </span>
      </div>
    </div>
  )
}

// ── Filter bar ────────────────────────────────────────────────────────────────
function FilterBar({ filter, setFilter }) {
  const opts = [
    { id: 'all',        label: 'All',        count: MOCK_WATCHLIST.length },
    { id: 'actionable', label: 'Actionable', count: MOCK_WATCHLIST.filter(s => s.status === 'actionable').length },
    { id: 'forming',    label: 'Forming',    count: MOCK_WATCHLIST.filter(s => s.status === 'forming').length },
    { id: 'filtered',   label: 'Filtered',   count: MOCK_WATCHLIST.filter(s => s.status === 'filtered').length },
  ]
  return (
    <div className="flex items-center gap-1 px-5 py-2" style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}>
      {opts.map(({ id, label, count }) => {
        const active = filter === id
        return (
          <button
            key={id}
            onClick={() => setFilter(id)}
            className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors duration-120"
            style={{
              fontSize: 13,
              fontWeight: active ? 500 : 400,
              color: active ? T.fgPrimary : T.fgTertiary,
              background: active ? 'rgba(255,255,255,0.07)' : 'transparent',
              border: active ? `0.5px solid ${T.borderStrong}` : '0.5px solid transparent',
            }}
          >
            {label}
            {count > 0 && (
              <span
                className="rounded-full"
                style={{
                  fontSize: 9, fontWeight: 500, padding: '1px 5px',
                  color: active ? T.fgPrimary : T.fgTertiary,
                  background: active ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.06)',
                }}
              >
                {count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

// ── Single TriageRow ──────────────────────────────────────────────────────────
function TriageRow({ sym, onSelect }) {
  const isLong = sym.direction === 'long'
  return (
    <div
      className="group flex items-center gap-3 px-5 py-3 cursor-pointer transition-all duration-150"
      style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}
      onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.03)'}
      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
      onClick={() => onSelect && onSelect(sym.ticker)}
    >
      {/* Mini candlestick sparkline */}
      <div
        className="flex-shrink-0 rounded"
        style={{
          background: 'rgba(0,0,0,0.5)',
          border: `0.5px solid ${T.borderDefault}`,
          padding: '4px 6px',
          display: 'flex', alignItems: 'center',
        }}
      >
        <MiniStructure candles={sym.candles} direction={isLong ? 'up' : 'down'} />
      </div>

      {/* Ticker */}
      <span className="w-12 flex-shrink-0 font-medium" style={{ fontSize: 14, color: T.fgPrimary }}>{sym.ticker}</span>

      {/* Direction */}
      <div className="w-16 flex-shrink-0">
        <DirectionChip direction={sym.direction} />
      </div>

      {/* Protocol */}
      <div className="flex-1 min-w-0 hidden md:block">
        <span style={{ fontSize: 12, color: T.fgSecondary }}>
          {sym.protocol ? `Protocol ${sym.protocol} · ${PROTOCOL_LABEL[sym.protocol]}` : '—'}
        </span>
      </div>

      {/* Conviction */}
      <div className="flex-shrink-0 w-28">
        <ConvictionMeter value={sym.conviction} />
      </div>

      {/* R/R */}
      <div className="w-12 text-right flex-shrink-0">
        <span style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 500, color: sym.rr ? T.conviction : T.fgTertiary }}>
          {sym.rr ? `${sym.rr}:1` : '—'}
        </span>
      </div>

      {/* Feed health */}
      <div className="flex-shrink-0 hidden lg:block">
        <FeedHealthBadge status={sym.feedAgreement} />
      </div>

      {/* Buy / Sell action button */}
      <button
        className="flex-shrink-0 rounded"
        onClick={e => e.stopPropagation()}
        style={{
          fontSize: 11, fontWeight: 600, fontFamily: 'monospace',
          padding: '3px 10px',
          color: isLong ? T.long : T.short,
          background: isLong ? 'rgba(45,212,191,0.08)' : 'rgba(251,113,133,0.08)',
          border: `0.5px solid ${isLong ? 'rgba(45,212,191,0.28)' : 'rgba(251,113,133,0.28)'}`,
          cursor: 'pointer',
        }}
        onMouseEnter={e => { e.currentTarget.style.background = isLong ? 'rgba(45,212,191,0.16)' : 'rgba(251,113,133,0.16)' }}
        onMouseLeave={e => { e.currentTarget.style.background = isLong ? 'rgba(45,212,191,0.08)' : 'rgba(251,113,133,0.08)' }}
      >
        {isLong ? '↑ BUY' : '↓ SELL'}
      </button>

      {/* Chevron */}
      <ChevronRight size={14} className="flex-shrink-0 transition-opacity duration-120"
        style={{ color: T.fgTertiary, opacity: 0.4 }} />
    </div>
  )
}

// ── Filtered / rejected row ───────────────────────────────────────────────────
function FilteredRow({ sym }) {
  return (
    <div
      className="flex items-center gap-3 px-5 py-2"
      style={{ borderBottom: `0.5px solid ${T.borderDefault}`, opacity: 0.5 }}
    >
      <span className="w-12 flex-shrink-0" style={{ fontSize: 13, color: T.fgSecondary }}>{sym.ticker}</span>
      <RejectionBadge code={sym.rejection} />
      <span className="ml-auto" style={{ fontSize: 10, color: T.fgTertiary }}>skipped</span>
    </div>
  )
}

// ── Group header ──────────────────────────────────────────────────────────────
function GroupHeader({ label, count, dotColor, collapsible = false, collapsed, onToggle }) {
  return (
    <div
      className={`flex items-center gap-2 px-5 py-2 ${collapsible ? 'cursor-pointer select-none' : ''}`}
      style={{ background: 'rgba(255,255,255,0.018)', borderBottom: `0.5px solid ${T.borderDefault}` }}
      onClick={collapsible ? onToggle : undefined}
    >
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: dotColor }} />
      <span style={{ fontSize: 12, fontWeight: 500, color: T.fgSecondary }}>{label}</span>
      <span
        className="rounded-full px-1.5"
        style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, background: 'rgba(255,255,255,0.06)' }}
      >
        {count}
      </span>
      {collapsible && (
        <span className="ml-auto" style={{ color: T.fgTertiary }}>
          {collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
        </span>
      )}
    </div>
  )
}

// ── Dashboard ─────────────────────────────────────────────────────────────────
export function Dashboard({ onSelectSymbol }) {
  const [filter, setFilter]         = useState('all')
  const [filteredCollapsed, setFC]  = useState(false)

  const visible = filter === 'all'
    ? MOCK_WATCHLIST
    : MOCK_WATCHLIST.filter(s => s.status === filter)

  const actionable = visible.filter(s => s.status === 'actionable')
  const forming    = visible.filter(s => s.status === 'forming')
  const filtered   = visible.filter(s => s.status === 'filtered')

  return (
    <div className="flex">

      {/* ── Left: triage list ──────────────────────────────────────────── */}
      <div className="flex flex-col flex-1 min-w-0">
        <StatusStrip
          posCount={MOCK_RISK.openPositions}
          maxPos={MOCK_RISK.maxPositions}
          dailyPL={MOCK_RISK.dailyPL}
          dailyPLPct={MOCK_RISK.dailyPLPct}
          overallPL={MOCK_RISK.overallPL}
          overallPLPct={MOCK_RISK.overallPLPct}
          onSymbolCount={MOCK_WATCHLIST.length}
        />
        <FilterBar filter={filter} setFilter={setFilter} />

        {/* Column guide — pinned table header */}
        <div
          className="flex items-center gap-3 px-5 py-1.5 flex-shrink-0"
          style={{ borderBottom: `0.5px solid ${T.borderDefault}`, background: T.bgTertiary }}
        >
          <span style={{ width: 112, flexShrink: 0 }} />
          <span className="w-12 flex-shrink-0" style={{ fontSize: 9, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Symbol</span>
          <span className="w-16 flex-shrink-0" style={{ fontSize: 9, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Dir.</span>
          <span className="flex-1 hidden md:block" style={{ fontSize: 9, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Protocol</span>
          <span className="w-28 flex-shrink-0" style={{ fontSize: 9, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Conviction</span>
          <span className="w-12 text-right flex-shrink-0" style={{ fontSize: 9, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>R/R</span>
          <span className="flex-shrink-0 hidden lg:block" style={{ fontSize: 9, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Feed</span>
          <span className="w-[14px] flex-shrink-0" />
        </div>

        {/* Table body — own scrollable container */}
        <div className="flex-1 overflow-y-auto min-h-0 p-3 flex flex-col gap-3">

          {/* Actionable now */}
          {(filter === 'all' || filter === 'actionable') && (
            <div className="rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
              <GroupHeader label="Actionable now" count={actionable.length} dotColor={T.success} />
              {actionable.length === 0 ? (
                <div className="px-5 py-4" style={{ fontSize: 12, color: T.fgTertiary }}>
                  No setups cleared threshold at last scan — next scan in 4:22.
                </div>
              ) : (
                actionable.map(sym => (
                  <TriageRow key={sym.ticker} sym={sym} onSelect={onSelectSymbol} />
                ))
              )}
            </div>
          )}

          {/* Forming / watching */}
          {(filter === 'all' || filter === 'forming') && (
            <div className="rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
              <GroupHeader label="Forming / watching" count={forming.length} dotColor={T.warning} />
              {forming.map(sym => (
                <TriageRow key={sym.ticker} sym={sym} onSelect={onSelectSymbol} />
              ))}
            </div>
          )}

          {/* Filtered out */}
          {(filter === 'all' || filter === 'filtered') && (
            <div className="rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
              <GroupHeader
                label="Filtered out"
                count={filtered.length}
                dotColor={T.fgTertiary}
                collapsible
                collapsed={filteredCollapsed}
                onToggle={() => setFC(v => !v)}
              />
              {!filteredCollapsed && filtered.map(sym => (
                <FilteredRow key={sym.ticker} sym={sym} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Right: risk sidebar ─────────────────────────────────────────── */}
      <div style={{ width: '25%', minWidth: 200, flexShrink: 0 }}>
        <RiskSidebar />
      </div>

    </div>
  )
}

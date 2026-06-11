// src/flow-trade/v2/V2Shell.jsx
// The outer application shell for Flow Trade V2.
// Implements §3 (IA / navigation) and §5 AppShell from the design spec.
// All screens are read-only mock data — this is the approval preview.
import { useState, useCallback } from 'react'
import {
  LayoutGrid, BookOpen, ScrollText, PlusCircle, Settings as SettingsIcon,
  TrendingUp, RefreshCw, HelpCircle, AlertTriangle, Sun, Moon, Activity,
} from 'lucide-react'
import { T, useT, useTheme } from './ui.jsx'
import { useV2 } from './FlowTradeV2Context.jsx'
import { Dashboard }          from './Dashboard.jsx'
import { StockDetail }         from './StockDetail.jsx'
import { Journal }             from './Journal.jsx'
import { ActivityLog }         from './ActivityLog.jsx'
import { AddSymbols }          from './AddSymbols.jsx'
import { Settings }            from './Settings.jsx'
import { RiskSidebar }         from './Risk.jsx'
import { TrendlineAnalysis }   from './TrendlineAnalysis.jsx'

// ── Nav items ─────────────────────────────────────────────────────────────────
const NAV = [
  { id: 'dashboard',   label: 'Dashboard',          icon: LayoutGrid   },
  { id: 'trendline',   label: 'Trendline analysis', icon: Activity     },
  { id: 'journal',     label: 'Trade journal',      icon: BookOpen     },
  { id: 'activity',    label: 'Activity log',       icon: ScrollText   },
  { id: 'add-symbols', label: 'Add symbols',        icon: PlusCircle   },
  { id: 'settings',    label: 'Settings',           icon: SettingsIcon },
]

// ── AI mode indicator metadata ────────────────────────────────────────────────
const MODE_META = {
  off:       { label: 'Off',            color: 'rgba(255,255,255,0.40)', bg: 'rgba(255,255,255,0.06)' },
  analyst:   { label: 'Analyst',        color: '#38bdf8',               bg: 'rgba(56,189,248,0.10)'  },
  approval:  { label: 'Approval-gated', color: '#a78bfa',               bg: 'rgba(167,139,250,0.10)' },
  autopilot: { label: 'Autopilot',      color: '#f87171',               bg: 'rgba(248,113,113,0.10)' },
}

// ── V2 Shell ──────────────────────────────────────────────────────────────────
export function V2Shell() {
  const T = useT()
  const { theme, toggleTheme } = useTheme()
  const { refresh, loading, offline, aiMode } = useV2()
  const [screen, setScreen]               = useState('dashboard')
  const [selectedTicker, setSelectedTicker] = useState(null)
  const [refreshing, setRefreshing]       = useState(false)

  const handleRefresh = useCallback(async () => {
    if (refreshing) return
    setRefreshing(true)
    try { await refresh() } finally { setRefreshing(false) }
  }, [refresh, refreshing])

  function navTo(id) { setScreen(id) }

  function handleSelectSymbol(ticker) {
    setSelectedTicker(ticker)
    setScreen(`detail-${ticker}`)
  }

  function handleBack() { setScreen('dashboard') }

  // When viewing stock detail, keep Dashboard tab active
  const activeNav = screen.startsWith('detail-') ? 'dashboard' : screen
  const meta = MODE_META[aiMode] || MODE_META.analyst

  return (
    // height: 100% fills the glass-panel (workspace route — h-full is given by parent).
    // overflow-hidden keeps the root bounded; the content div below handles scrolling.
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: T.bgPrimary, color: T.fgPrimary, transition: 'background 0.18s, color 0.18s' }}>

      {/* ── Header — compact single row ────────────────────────────────── */}
      <header
        className="flex-shrink-0 flex items-center gap-3 px-5"
        style={{ height: 52, borderBottom: `0.5px solid ${T.borderDefault}`, background: 'rgba(255,255,255,0.015)' }}
      >
        {/* Title */}
        <h1
          className="inline-flex items-center gap-2 flex-shrink-0"
          style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.02em', color: T.fgPrimary, lineHeight: 1 }}
        >
          <TrendingUp size={16} style={{ color: T.long, flexShrink: 0 }} aria-hidden="true" />
          Flow Trade
        </h1>

        {/* Nav icon group */}
        <div
          className="flex items-center rounded-lg overflow-hidden flex-shrink-0"
          style={{ border: `0.5px solid ${T.borderDefault}`, marginLeft: 4 }}
        >
          {NAV.map(({ id, label, icon: Icon }, idx) => {
            const active = activeNav === id
            const isLast = idx === NAV.length - 1
            return (
              <button
                key={id}
                onClick={() => navTo(id)}
                title={label}
                className="flex items-center gap-1.5 justify-center transition-colors duration-120"
                style={{
                  padding: '7px 11px',
                  background: active ? 'rgba(255,255,255,0.08)' : 'transparent',
                  borderTop: 'none', borderBottom: 'none', borderLeft: 'none',
                  borderRight: isLast ? 'none' : `0.5px solid ${T.borderDefault}`,
                  cursor: 'pointer',
                  color: active ? '#ffffff' : T.fgTertiary,
                }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.color = T.fgSecondary }}
                onMouseLeave={e => { if (!active) e.currentTarget.style.color = T.fgTertiary }}
              >
                <Icon size={13} aria-hidden="true" />
                <span style={{ fontSize: 12, fontWeight: active ? 500 : 400, letterSpacing: '-0.01em' }}>{label}</span>
              </button>
            )
          })}
        </div>

        <div className="ml-auto flex items-center gap-3">
          {/* AI mode indicator */}
          <div
            className="flex items-center gap-1.5 rounded-full flex-shrink-0"
            style={{ padding: '3px 10px', fontSize: 11, background: meta.bg, border: `0.5px solid ${meta.color}44` }}
          >
            <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: meta.color }} />
            <span style={{ color: meta.color, fontWeight: 500 }}>{meta.label}</span>
          </div>

          {/* Feed status — live / syncing / offline */}
          <div className="flex items-center gap-1.5 flex-shrink-0" style={{ fontSize: 11 }}>
            <span
              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
              style={{ background: offline ? '#f87171' : loading ? '#fbbf24' : '#34d399' }}
            />
            <span style={{ color: offline ? 'rgba(248,113,113,0.80)' : loading ? 'rgba(251,191,36,0.80)' : 'rgba(52,211,153,0.80)' }}>
              {offline ? 'offline' : loading ? 'syncing' : 'live'}
            </span>
          </div>

          {/* Theme toggle */}
          <button
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={toggleTheme}
            className="rounded-lg transition-colors flex-shrink-0"
            style={{ padding: 6, color: T.fgTertiary, background: 'transparent', border: 'none', cursor: 'pointer' }}
            onMouseEnter={e => e.currentTarget.style.color = T.fgSecondary}
            onMouseLeave={e => e.currentTarget.style.color = T.fgTertiary}
          >
            {theme === 'dark' ? <Sun size={13} aria-hidden="true" /> : <Moon size={13} aria-hidden="true" />}
          </button>

          {/* Refresh */}
          <button
            title="Refresh data"
            onClick={handleRefresh}
            disabled={refreshing}
            className="rounded-lg transition-colors flex-shrink-0"
            style={{ padding: 6, color: refreshing ? T.long : T.fgTertiary, background: 'transparent', border: 'none', cursor: refreshing ? 'default' : 'pointer' }}
            onMouseEnter={e => { if (!refreshing) e.currentTarget.style.color = T.fgSecondary }}
            onMouseLeave={e => { if (!refreshing) e.currentTarget.style.color = T.fgTertiary }}
          >
            <RefreshCw
              size={13}
              aria-hidden="true"
              style={refreshing ? { animation: 'spin 0.7s linear infinite' } : undefined}
            />
          </button>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      </header>

      {/* ── Offline banner ─────────────────────────────────────────────── */}
      {offline && (
        <div
          className="flex items-center gap-2 px-5 py-2 flex-shrink-0"
          style={{ background: 'rgba(251,191,36,0.08)', borderBottom: '0.5px solid rgba(251,191,36,0.20)' }}
        >
          <AlertTriangle size={13} style={{ color: '#fbbf24', flexShrink: 0 }} />
          <span style={{ fontSize: 12, color: '#fbbf24' }}>
            Daemon offline — data is stale. Restart the daemon to resume live trading.
          </span>
        </div>
      )}

      {/* ── Screen content + persistent Risk sidebar ────────────────────── */}
      <div className="flex flex-1 min-w-0 min-h-0 overflow-hidden">

        {/* Left: scrollable screen area — clipped when StockDetail owns its own scroll */}
        <div className={`flex flex-col flex-1 min-w-0 ${screen.startsWith('detail-') ? 'overflow-hidden' : 'overflow-y-auto'}`}>
          {screen === 'dashboard'        && <Dashboard onSelectSymbol={handleSelectSymbol} />}
          {screen.startsWith('detail-') && <StockDetail ticker={selectedTicker} onBack={handleBack} />}
          {screen === 'trendline'        && <TrendlineAnalysis />}
          {screen === 'journal'          && <Journal />}
          {screen === 'activity'         && <ActivityLog />}
          {screen === 'add-symbols'      && <AddSymbols />}
          {screen === 'settings'         && <Settings />}
        </div>

        {/* Right: Risk sidebar — persists across all screens */}
        <div style={{ width: 320, flexShrink: 0, overflowY: 'auto' }}>
          <RiskSidebar />
        </div>

      </div>
    </div>
  )
}

// src/flow-trade/v2/V2Shell.jsx
// The outer application shell for Flow Trade V2.
// Implements §3 (IA / navigation) and §5 AppShell from the design spec.
// All screens are read-only mock data — this is the approval preview.
import { useState } from 'react'
import {
  LayoutGrid, BookOpen, ScrollText, PlusCircle, Settings as SettingsIcon,
  TrendingUp, RefreshCw, HelpCircle,
} from 'lucide-react'
import { T } from './ui.jsx'
import { Dashboard }   from './Dashboard.jsx'
import { StockDetail } from './StockDetail.jsx'
import { Journal }     from './Journal.jsx'
import { ActivityLog } from './ActivityLog.jsx'
import { AddSymbols }  from './AddSymbols.jsx'
import { Settings }    from './Settings.jsx'
import { RiskSidebar } from './Risk.jsx'

// ── Nav items ─────────────────────────────────────────────────────────────────
const NAV = [
  { id: 'dashboard',   label: 'Dashboard',    icon: LayoutGrid   },
  { id: 'journal',     label: 'Trade journal',icon: BookOpen     },
  { id: 'activity',    label: 'Activity log', icon: ScrollText   },
  { id: 'add-symbols', label: 'Add symbols',  icon: PlusCircle   },
  { id: 'settings',    label: 'Settings',     icon: SettingsIcon },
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
  const [screen, setScreen]               = useState('dashboard')
  const [selectedTicker, setSelectedTicker] = useState(null)
  const [aiMode, setAiMode]               = useState('analyst')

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
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

      {/* ── Header — V1-style title row + horizontal tab strip ─────────── */}
      <header
        className="flex-shrink-0"
        style={{ borderBottom: `0.5px solid ${T.borderDefault}`, background: 'rgba(255,255,255,0.015)' }}
      >
        {/* Title row — verbatim V1 FlowTrade header style */}
        <div className="flex items-center gap-3 flex-wrap px-5 pt-4 pb-2">
          <div>
            <h1
              className="inline-flex items-center gap-2.5"
              style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em', color: T.fgPrimary, lineHeight: 1 }}
            >
              <TrendingUp size={20} style={{ color: T.long, flexShrink: 0 }} aria-hidden="true" />
              Flow Trade
            </h1>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', marginTop: 2 }}>
              paper day-trading workspace
            </div>
          </div>

          <div className="ml-auto flex items-center gap-3">
            {/* AI mode indicator */}
            <div
              className="flex items-center gap-1.5 rounded-full"
              style={{ padding: '3px 10px', fontSize: 11, background: meta.bg, border: `0.5px solid ${meta.color}44` }}
            >
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: meta.color }} />
              <span style={{ color: meta.color, fontWeight: 500 }}>{meta.label}</span>
            </div>

            {/* Feed status */}
            <div className="flex items-center gap-1.5" style={{ fontSize: 11 }}>
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: '#34d399' }} />
              <span style={{ color: 'rgba(52,211,153,0.80)' }}>feed connected</span>
            </div>

            {/* Refresh */}
            <button
              title="Refresh page"
              className="rounded-lg transition-colors"
              style={{ padding: 6, color: 'rgba(255,255,255,0.25)', background: 'transparent', border: 'none', cursor: 'pointer' }}
              onMouseEnter={e => e.currentTarget.style.color = 'rgba(255,255,255,0.60)'}
              onMouseLeave={e => e.currentTarget.style.color = 'rgba(255,255,255,0.25)'}
            >
              <RefreshCw size={13} aria-hidden="true" />
            </button>

            {/* How it works */}
            <button
              aria-label="How it works"
              className="inline-flex items-center gap-1.5 rounded-lg transition-all"
              style={{
                padding: '6px 10px', fontSize: 12, fontWeight: 500,
                color: 'rgba(255,255,255,0.38)',
                background: 'rgba(255,255,255,0.05)',
                border: '0.5px solid rgba(255,255,255,0.10)',
                cursor: 'pointer',
              }}
              onMouseEnter={e => { e.currentTarget.style.color = 'rgba(255,255,255,0.65)'; e.currentTarget.style.background = 'rgba(255,255,255,0.08)' }}
              onMouseLeave={e => { e.currentTarget.style.color = 'rgba(255,255,255,0.38)'; e.currentTarget.style.background = 'rgba(255,255,255,0.05)' }}
            >
              <HelpCircle size={13} aria-hidden="true" />
              How it works
            </button>
          </div>
        </div>

        {/* Tab strip — same style as FlowMap Memory/Academy tab nav */}
        <nav className="flex gap-0 px-3" style={{ height: 80, alignItems: 'stretch' }}>
          {NAV.map(({ id, label, icon: Icon }) => {
            const active = activeNav === id
            return (
              <button
                key={id}
                onClick={() => navTo(id)}
                className="relative flex items-center gap-1.5 px-3 transition-colors"
                style={{
                  fontSize: 13,
                  fontWeight: 500,
                  color: active ? T.fgPrimary : T.fgTertiary,
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.color = T.fgSecondary }}
                onMouseLeave={e => { if (!active) e.currentTarget.style.color = T.fgTertiary }}
              >
                <Icon size={13} style={{ flexShrink: 0 }} aria-hidden="true" />
                {label}
                {active && (
                  <span
                    className="absolute bottom-0 left-0 right-0 pointer-events-none rounded-t-sm"
                    style={{ height: 1.5, background: `linear-gradient(90deg, ${T.long}, #6366f1)` }}
                  />
                )}
              </button>
            )
          })}
        </nav>
      </header>

      {/* ── Screen content + persistent Risk sidebar ────────────────────── */}
      <div className="flex flex-1 min-w-0 min-h-0 overflow-hidden">

        {/* Left: scrollable screen area */}
        <div className="flex flex-col flex-1 min-w-0 overflow-y-auto">
          {screen === 'dashboard'        && <Dashboard onSelectSymbol={handleSelectSymbol} />}
          {screen.startsWith('detail-') && <StockDetail ticker={selectedTicker} onBack={handleBack} />}
          {screen === 'journal'          && <Journal />}
          {screen === 'activity'         && <ActivityLog />}
          {screen === 'add-symbols'      && <AddSymbols />}
          {screen === 'settings'         && <Settings aiMode={aiMode} onAiModeChange={setAiMode} />}
        </div>

        {/* Right: Risk sidebar — persists across all screens */}
        <div style={{ width: '25%', minWidth: 200, maxWidth: 280, flexShrink: 0, overflowY: 'auto' }}>
          <RiskSidebar />
        </div>

      </div>
    </div>
  )
}

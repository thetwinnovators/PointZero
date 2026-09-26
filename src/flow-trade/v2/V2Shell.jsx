// src/flow-trade/v2/V2Shell.jsx
// The outer application shell for Flow Trade V2.
// Implements §3 (IA / navigation) and §5 AppShell from the design spec.
// All screens are read-only mock data — this is the approval preview.
import { useState, useCallback, useEffect, useRef } from 'react'
import {
  LayoutGrid, BookOpen, ScrollText, Settings as SettingsIcon,
  TrendingUp, RefreshCw, AlertTriangle, BookMarked, Network, ShieldAlert,
} from 'lucide-react'
import { T, useT } from './ui.jsx'
import { useV2 } from './FlowTradeV2Context.jsx'
import { useFlowTradeEvent } from '../FlowTradeSSEContext.jsx'
import { flowTradeApi } from '../api.js'
import { KillSwitchButton } from '../KillSwitchButton.jsx'
import { Dashboard }    from './Dashboard.jsx'
import { StockDetail }  from './StockDetail.jsx'
import { Journal }      from './Journal.jsx'
import { ActivityLog }  from './ActivityLog.jsx'
import { Settings }     from './Settings.jsx'
import { Strategies }   from './Strategies.jsx'
import { MLProgress }   from './MLProgress.jsx'
import { Patterns }     from './Patterns.jsx'
import { AutopilotReadinessScreen } from './AutopilotReadiness.jsx'
import { RiskSidebar }  from './Risk.jsx'

// ── Nav items ─────────────────────────────────────────────────────────────────
const NAV = [
  { id: 'dashboard',   label: 'Dashboard',    icon: LayoutGrid   },
  { id: 'journal',     label: 'Trade journal',icon: BookOpen     },
  { id: 'activity',    label: 'Activity log', icon: ScrollText   },
  { id: 'strategies',   label: 'Strategies',   icon: BookMarked   },
  { id: 'patterns',     label: 'Patterns',     icon: BookOpen     },
  { id: 'ml-progress', label: 'ML Progress',  icon: Network      },
  { id: 'readiness',   label: 'Readiness',    icon: ShieldAlert  },
  { id: 'settings',    label: 'Settings',     icon: SettingsIcon },
]

// ── Mode switch — Manual | Assisted | Autopilot (PRD §7.2 / §7.4) ────────────
// PRD names over the existing modes: analyst = Manual (advise only),
// approval = Assisted (confirm each trade), autopilot = Autopilot. Switching
// INTO autopilot always goes through the Settings consent gate (risk limits
// summarized, explicit confirm) — the header never bypasses it.
const MODE_SEGMENTS = [
  { id: 'analyst',   label: 'Manual',    title: 'Engine advises only — signals and alerts, no orders' },
  { id: 'approval',  label: 'Assisted',  title: 'Engine proposes; you confirm each trade before it executes' },
  { id: 'autopilot', label: 'Autopilot', title: 'Engine trades automatically inside the risk envelope — switching on requires the Settings consent step' },
]
const MODE_PILL = {
  analyst:   { bg: 'rgba(255,255,255,0.14)', fg: '#e2e8f0' },  // Manual — neutral grey
  approval:  { bg: 'rgba(45,212,191,0.22)',  fg: '#5eead4' },  // Assisted — teal
  autopilot: { bg: 'rgba(139,92,246,0.30)',  fg: '#c4b5fd' },  // Autopilot — purple
}
const SEG_W = 68 // fixed segment width so the pill can slide between them

function ModeSwitch({ onNeedConsent }) {
  const { aiMode, setAiMode } = useV2()
  const idx  = Math.max(0, MODE_SEGMENTS.findIndex(s => s.id === aiMode))
  const pill = MODE_PILL[aiMode] ?? MODE_PILL.analyst
  return (
    <div
      className="relative flex items-center rounded-full flex-shrink-0"
      style={{ padding: 2, background: 'rgba(255,255,255,0.05)', border: '0.5px solid rgba(255,255,255,0.10)' }}
    >
      {/* Sliding pill — 200ms ease-out, tinted by mode (UX spec §3.2 / §7.1) */}
      <span
        aria-hidden
        className="absolute rounded-full ft-motion"
        style={{
          left: 2, top: 2, bottom: 2, width: SEG_W,
          transform: `translateX(${idx * SEG_W}px)`,
          background: pill.bg,
          transition: 'transform 200ms ease-out, background 200ms ease-out',
        }}
      />
      {MODE_SEGMENTS.map(({ id, label, title }) => {
        const active = aiMode === id
        return (
          <button
            key={id}
            title={title}
            className="ft-press"
            onClick={() => {
              if (id === aiMode) return
              if (id === 'autopilot') { onNeedConsent() ; return }
              setAiMode(id)
            }}
            style={{
              position: 'relative', width: SEG_W, textAlign: 'center',
              fontSize: 10, fontWeight: 600, letterSpacing: '0.02em',
              padding: '3px 0', borderRadius: 999, border: 'none', cursor: 'pointer',
              background: 'transparent',
              color: active ? pill.fg : 'rgba(255,255,255,0.40)',
              transition: 'color 200ms',
            }}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}

// ── Day P&L chip (UX spec §4.1): realized + unrealized, always visible ───────
// Ticks flash briefly green/red behind the number (§3.2), reduced-motion aware.
function DayPnlChip() {
  const { risk } = useV2()
  const prev = useRef(null)
  const [flash, setFlash] = useState(null) // 'up' | 'down'
  const total = risk?.dailyPL ?? 0
  useEffect(() => {
    if (!risk?.accountLoaded) return
    if (prev.current != null && total !== prev.current) {
      setFlash(total > prev.current ? 'up' : 'down')
      const t = setTimeout(() => setFlash(null), 260)
      return () => clearTimeout(t)
    }
    prev.current = total
  }, [total, risk?.accountLoaded])
  useEffect(() => { prev.current = total })
  if (!risk?.accountLoaded) return null
  const pos = total >= 0
  return (
    <div
      className="flex items-center gap-1.5 rounded-full flex-shrink-0"
      style={{ padding: '3px 10px', fontSize: 11, background: pos ? 'rgba(45,212,191,0.08)' : 'rgba(248,113,113,0.08)', border: `0.5px solid ${pos ? 'rgba(45,212,191,0.25)' : 'rgba(248,113,113,0.25)'}` }}
      title={`Today's P&L: realized ${(risk.breakerRealizedPL ?? 0) >= 0 ? '+' : ''}$${(risk.breakerRealizedPL ?? 0).toFixed(2)} + unrealized ${(risk.unrealizedPL ?? 0) >= 0 ? '+' : ''}$${(risk.unrealizedPL ?? 0).toFixed(2)} on open positions`}
    >
      <span style={{ color: 'rgba(255,255,255,0.35)', fontWeight: 500 }}>Today</span>
      <span
        className="rounded"
        style={{
          fontFamily: 'monospace', fontWeight: 600, padding: '0 3px',
          color: pos ? '#2dd4bf' : '#f87171',
          animation: flash ? `${flash === 'up' ? 'ftFlashGreen' : 'ftFlashRed'} 240ms ease-out` : 'none',
        }}
      >
        {pos ? '+' : ''}${total.toFixed(0)}
      </span>
    </div>
  )
}

// ── Daily R budget chip (PRD §7.2 / UX spec §4): risk used vs allowed ────────
// Orange past 70% of the daily budget, red at/after Risk_Lock.
function RiskBudgetChip() {
  const { risk } = useV2()
  if (!risk?.riskLoaded || risk.rAllowed == null) return null
  const used = risk.rUsed ?? 0
  const frac = risk.rAllowed > 0 ? used / risk.rAllowed : 0
  const color = risk.circuitBreakerTripped || frac >= 1 ? '#f87171' : frac >= 0.7 ? '#fbbf24' : 'rgba(255,255,255,0.55)'
  return (
    <div
      className="flex items-center gap-1.5 rounded-full flex-shrink-0"
      style={{ padding: '3px 10px', fontSize: 11, background: 'rgba(255,255,255,0.04)', border: '0.5px solid rgba(255,255,255,0.10)' }}
      title={`Daily risk budget: ${used.toFixed(2)}R of ${risk.rAllowed}R consumed (1R = the per-trade risk on today's equity). The breaker locks the day (Risk_Lock) at the closer of ${risk.rAllowed}R or the % cap.${risk.maxTradesPerDay != null ? ` Trades today: ${risk.tradesToday ?? 0}/${risk.maxTradesPerDay}.` : ''} Exposure: ${(risk.totalExposure ?? 0).toFixed(1)}% of equity.`}
    >
      <span style={{ color: 'rgba(255,255,255,0.35)', fontWeight: 500 }}>Risk</span>
      <span style={{ fontFamily: 'monospace', fontWeight: 600, color }}>
        {used.toFixed(1)} / {risk.rAllowed}R
      </span>
      {/* Risk strip — width animates as the budget is consumed (§3.2) */}
      <span className="rounded-full overflow-hidden" style={{ width: 36, height: 3, background: 'rgba(255,255,255,0.10)' }}>
        <span
          className="block h-full rounded-full ft-motion"
          style={{
            width: `${Math.min(100, frac * 100)}%`,
            background: color === 'rgba(255,255,255,0.55)' ? '#2dd4bf' : color,
            transition: 'width 300ms ease-out, background 300ms',
          }}
        />
      </span>
    </div>
  )
}

// ── Autopilot learning progress chip ─────────────────────────────────────────
// Shows the current tier + how far along the validation ladder we are.
// Shadow → Limited (20 trades) → Full (50 trades + PF≥1.3) × 4 stock classes.
function AutopilotProgressBadge({ onClick }) {
  const { autopilot, aiMode } = useV2()
  if (aiMode !== 'autopilot' || !autopilot) return null

  const { eligibleBuckets = 0, bestSample = 0, promoteThreshold = 20 } = autopilot
  const ready    = eligibleBuckets >= 4
  const building = eligibleBuckets > 0 && !ready

  const color  = ready ? 'rgba(45,212,191,0.85)' : 'rgba(251,191,36,0.85)'
  const bg     = ready ? 'rgba(45,212,191,0.10)'  : 'rgba(251,191,36,0.08)'
  const border = ready ? 'rgba(45,212,191,0.28)'  : 'rgba(251,191,36,0.28)'
  const dot    = ready ? '#2dd4bf' : '#fbbf24'

  const label = ready
    ? 'Autopilot ready ✓'
    : building
      ? `${eligibleBuckets}/4 buckets`
      : `Shadow · ${bestSample}/${promoteThreshold}`

  const tip = ready
    ? 'All 4 stock classes validated — autopilot can trade at full size'
    : building
      ? `${eligibleBuckets} of 4 stock classes have met the validation threshold — click to view learning progress`
      : `Building track record: ${bestSample} of ${promoteThreshold} validated shadow trades in the best bucket — click to view learning progress`

  return (
    <button
      onClick={onClick}
      title={tip}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '3px 10px', fontSize: 11, fontWeight: 500,
        borderRadius: 999, cursor: 'pointer', flexShrink: 0,
        color, background: bg, border: `0.5px solid ${border}`,
        transition: 'opacity 0.15s',
      }}
      onMouseEnter={e => { e.currentTarget.style.opacity = '0.72' }}
      onMouseLeave={e => { e.currentTarget.style.opacity = '1' }}
    >
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: dot, flexShrink: 0 }} />
      {label}
    </button>
  )
}

// ── V2 Shell ──────────────────────────────────────────────────────────────────
export function V2Shell() {
  const T = useT()
  const { refresh, loading, offline, marketOpen } = useV2()
  const [screen, setScreen]               = useState('dashboard')
  const [selectedTicker, setSelectedTicker] = useState(null)
  const [refreshing, setRefreshing]       = useState(false)
  const [killSwitchActive, setKillSwitchActive] = useState(false)

  useEffect(() => {
    flowTradeApi.getKillSwitch().then(r => setKillSwitchActive(r?.active ?? false)).catch(() => {})
  }, [])

  useFlowTradeEvent(evt => {
    if (evt.type === 'kill_switch_activated')   setKillSwitchActive(true)
    if (evt.type === 'kill_switch_deactivated') setKillSwitchActive(false)
  })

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

  return (
    // height: 100% fills the glass-panel (workspace route — h-full is given by parent).
    // overflow-hidden keeps the root bounded; the content div below handles scrolling.
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: 'var(--color-bg-glass)', color: T.fgPrimary, transition: 'background 0.18s, color 0.18s' }}>

      {/* ── Header — Flow Academy page style ───────────────────────────── */}
      <header className="px-6 pt-6 pb-1 flex-shrink-0 flex items-center justify-between gap-3">
        {/* Title */}
        <h1
          className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5"
          style={{ color: T.fgPrimary }}
        >
          <TrendingUp size={20} className="text-teal-400" aria-hidden="true" />
          Flow Trade
        </h1>

        <div className="flex items-center gap-3">
          {/* Kill switch stays in the header (emergency control, every tab).
              Provider env (SIM/alpaca) + AI mode moved to the dashboard status bar. */}
          {!offline && <KillSwitchButton active={killSwitchActive} onToggle={setKillSwitchActive} />}

          {/* Market open / closed — distinct from feed/daemon status below */}
          {!offline && marketOpen != null && (
            <div
              className="flex items-center gap-1.5 rounded-full flex-shrink-0"
              style={{
                padding: '3px 10px', fontSize: 11,
                background: marketOpen ? 'rgba(52,211,153,0.10)' : 'rgba(251,191,36,0.10)',
                border:     `0.5px solid ${marketOpen ? 'rgba(52,211,153,0.30)' : 'rgba(251,191,36,0.30)'}`,
              }}
              title={marketOpen
                ? 'US market is open — signals fire 9:45 AM–3:45 PM ET'
                : 'US market is closed (weekend, holiday, or outside 9:30 AM–4:00 PM ET) — scanning resumes at the next open'}
            >
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: marketOpen ? '#34d399' : '#fbbf24' }} />
              <span style={{ color: marketOpen ? 'rgba(52,211,153,0.85)' : 'rgba(251,191,36,0.85)', fontWeight: 500 }}>
                {marketOpen ? 'Market open' : 'Market closed'}
              </span>
            </div>
          )}

          {/* Mode: Manual | Assisted | Autopilot (autopilot via Settings consent) */}
          {!offline && <ModeSwitch onNeedConsent={() => navTo('settings')} />}

          {/* Day P&L (realized + unrealized on hover) */}
          {!offline && <DayPnlChip />}

          {/* Daily risk budget in R */}
          {!offline && <RiskBudgetChip />}

          {/* Autopilot learning progress */}
          {!offline && <AutopilotProgressBadge onClick={() => navTo('strategies')} />}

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
          <style>{`
            @keyframes spin { to { transform: rotate(360deg); } }
            /* Flow Trade micro-motion (UX spec §8): fast, subtle, and fully
               disabled for users who prefer reduced motion. */
            @keyframes ftFlashGreen { from { background: rgba(45,212,191,0.25); } to { background: transparent; } }
            @keyframes ftFlashRed   { from { background: rgba(248,113,113,0.25); } to { background: transparent; } }
            @keyframes ftCardIn  { from { opacity: 0; transform: translateX(14px); } to { opacity: 1; transform: none; } }
            @keyframes ftAlertIn { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: none; } }
            @keyframes ftBadgeIn { 0% { opacity: 0; transform: translateX(8px); } 70% { transform: translateX(-2px); } 100% { opacity: 1; transform: none; } }
            @keyframes ftStrongPop { 0% { transform: scale(1); } 50% { transform: scale(1.06); } 100% { transform: scale(1); } }
            .ft-press { transition: transform 110ms ease-out; }
            .ft-press:active { transform: scale(0.95); }
            @media (prefers-reduced-motion: reduce) {
              .ft-motion, .ft-press { transition: none !important; }
              [style*="ftFlash"], [style*="ftCardIn"], [style*="ftAlertIn"], [style*="ftBadgeIn"], [style*="ftStrongPop"] { animation: none !important; }
            }
          `}</style>
        </div>
      </header>

      {/* ── Tabs bar — full-bleed underline style (matches Flow Academy) ── */}
      <div className="flex gap-0 px-6 pt-2 border-b border-[color:var(--color-border-subtle)] flex-shrink-0">
        {NAV.map(({ id, label }) => {
          const active = activeNav === id
          return (
            <button
              key={id}
              onClick={() => navTo(id)}
              // Anchors Flow AI's "show me X" glow. See lib/flowAI/landmarks.js.
              data-fm-landmark={`flow-trade-${id}`}
              className={`relative flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors ${
                active ? 'text-white' : 'text-[color:var(--color-text-tertiary)] hover:text-white'
              }`}
              style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}
            >
              {label}
              {active && (
                <span
                  className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                  style={{ background: 'linear-gradient(90deg, var(--color-topic), #6366f1)' }}
                />
              )}
            </button>
          )
        })}
      </div>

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
          {screen === 'journal'          && <Journal />}
          {screen === 'activity'         && <ActivityLog />}
          {screen === 'strategies'       && <Strategies />}
          {screen === 'patterns'         && <Patterns />}
          {screen === 'ml-progress'     && <MLProgress />}
          {screen === 'readiness'       && <AutopilotReadinessScreen />}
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

// src/flow-trade/v2/V2Shell.jsx
// The outer application shell for Flow Trade V2.
// Implements §3 (IA / navigation) and §5 AppShell from the design spec.
// All screens are read-only mock data — this is the approval preview.
import { useState } from 'react'
import {
  LayoutGrid, ShieldAlert, BookOpen, ScrollText, PlusCircle, Settings as SettingsIcon,
  TrendingUp, PanelLeftClose, PanelLeft, ChevronRight,
} from 'lucide-react'
import { T } from './ui.jsx'
import { Dashboard }   from './Dashboard.jsx'
import { StockDetail } from './StockDetail.jsx'
import { Risk }        from './Risk.jsx'
import { Journal }     from './Journal.jsx'
import { ActivityLog } from './ActivityLog.jsx'
import { AddSymbols }  from './AddSymbols.jsx'
import { Settings }    from './Settings.jsx'

// ── Nav items ─────────────────────────────────────────────────────────────────
const NAV = [
  { id: 'dashboard',   label: 'Dashboard',     icon: LayoutGrid,    section: 'main' },
  { id: 'risk',        label: 'Risk',           icon: ShieldAlert,   section: 'main' },
  { id: 'journal',     label: 'Trade journal',  icon: BookOpen,      section: 'main' },
  { id: 'activity',    label: 'Activity log',   icon: ScrollText,    section: 'main' },
  { id: 'add-symbols', label: 'Add symbols',    icon: PlusCircle,    section: 'manage' },
  { id: 'settings',    label: 'Settings',       icon: SettingsIcon,  section: 'manage' },
]

// ── Left rail ─────────────────────────────────────────────────────────────────
function LeftRail({ current, onNav, collapsed, onToggle }) {
  const sections = [
    { id: 'main',   label: 'Workspace' },
    { id: 'manage', label: 'Manage' },
  ]

  return (
    <aside
      className="flex flex-col flex-shrink-0 transition-[width] duration-200"
      style={{
        width: collapsed ? 52 : 210,
        borderRight: `0.5px solid ${T.borderDefault}`,
        background: 'rgba(255,255,255,0.015)',
        // Sticky: stays visible as the page scrolls (independent of parent-chain height)
        position: 'sticky',
        top: 0,
        height: '100vh',
        overflowY: 'auto',
        overflowX: 'hidden',
        flexShrink: 0,
      }}
    >
      {/* Wordmark */}
      <div
        className="flex items-center gap-2 px-3 py-4 flex-shrink-0"
        style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}
      >
        <TrendingUp size={16} style={{ color: T.long, flexShrink: 0 }} />
        {!collapsed && (
          <div className="min-w-0">
            <div style={{ fontSize: 13, fontWeight: 500, color: T.fgPrimary, whiteSpace: 'nowrap' }}>Flow Trade</div>
            <div style={{ fontSize: 9, color: T.fgTertiary, whiteSpace: 'nowrap' }}>V2 preview</div>
          </div>
        )}
        <button
          onClick={onToggle}
          className="ml-auto p-1 rounded transition-colors duration-120 flex-shrink-0"
          style={{ color: T.fgTertiary }}
          onMouseEnter={e => e.currentTarget.style.color = T.fgSecondary}
          onMouseLeave={e => e.currentTarget.style.color = T.fgTertiary}
          title={collapsed ? 'Expand rail' : 'Collapse rail'}
        >
          {collapsed ? <PanelLeft size={14} /> : <PanelLeftClose size={14} />}
        </button>
      </div>

      {/* Nav groups */}
      <nav className="flex-1 overflow-y-auto py-2">
        {sections.map(sec => {
          const items = NAV.filter(n => n.section === sec.id)
          return (
            <div key={sec.id} className="mb-3">
              {!collapsed && (
                <div style={{ fontSize: 8, fontWeight: 600, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.10em', padding: '4px 12px 4px' }}>
                  {sec.label}
                </div>
              )}
              {items.map(item => {
                const active = current === item.id || (current?.startsWith('detail-') && item.id === 'dashboard')
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    onClick={() => onNav(item.id)}
                    className="flex items-center gap-2.5 w-full rounded-lg transition-all duration-120"
                    style={{
                      padding: collapsed ? '9px 14px' : '8px 12px',
                      fontSize: 13,
                      fontWeight: active ? 500 : 400,
                      color: active ? T.fgPrimary : T.fgTertiary,
                      background: active ? 'rgba(255,255,255,0.07)' : 'transparent',
                      border: `0.5px solid ${active ? T.borderDefault : 'transparent'}`,
                      justifyContent: collapsed ? 'center' : 'flex-start',
                    }}
                    onMouseEnter={e => !active && (e.currentTarget.style.background = 'rgba(255,255,255,0.03)')}
                    onMouseLeave={e => !active && (e.currentTarget.style.background = 'transparent')}
                    title={collapsed ? item.label : undefined}
                  >
                    <Icon size={15} style={{ flexShrink: 0 }} />
                    {!collapsed && <span>{item.label}</span>}
                  </button>
                )
              })}
            </div>
          )
        })}
      </nav>

      {/* Bottom — AI mode indicator */}
      {!collapsed && (
        <div
          className="px-3 py-3 flex-shrink-0 flex items-center gap-2"
          style={{ borderTop: `0.5px solid ${T.borderDefault}` }}
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: T.success }} />
          <span style={{ fontSize: 11, color: T.fgTertiary, whiteSpace: 'nowrap' }}>Mode: <span style={{ color: T.success, fontWeight: 500 }}>Analyst</span></span>
        </div>
      )}
    </aside>
  )
}

// ── Breadcrumb strip ──────────────────────────────────────────────────────────
function BreadcrumbStrip({ screen, selectedTicker }) {
  const crumbs = screen.startsWith('detail-')
    ? ['Dashboard', selectedTicker]
    : [NAV.find(n => n.id === screen)?.label ?? screen]

  return (
    <div
      className="flex items-center gap-1 px-5 py-2 flex-shrink-0"
      style={{ borderBottom: `0.5px solid ${T.borderDefault}`, background: 'rgba(255,255,255,0.015)' }}
    >
      {crumbs.map((c, i) => (
        <span key={c} className="flex items-center gap-1">
          {i > 0 && <ChevronRight size={11} style={{ color: T.fgTertiary }} />}
          <span style={{ fontSize: 12, color: i === crumbs.length - 1 ? T.fgSecondary : T.fgTertiary }}>{c}</span>
        </span>
      ))}
    </div>
  )
}

// ── V2 Shell ──────────────────────────────────────────────────────────────────
export function V2Shell() {
  const [screen, setScreen]             = useState('dashboard')
  const [railCollapsed, setRailCollapsed] = useState(false)
  const [selectedTicker, setSelectedTicker] = useState(null)

  function navTo(id) { setScreen(id) }

  function handleSelectSymbol(ticker) {
    setSelectedTicker(ticker)
    setScreen(`detail-${ticker}`)
  }

  function handleBack() {
    setScreen('dashboard')
  }

  // Outer: minHeight 100vh ensures this renders regardless of parent-chain height.
  // h-full + overflow-hidden collapses to 0 when parent has min-h-full (no explicit
  // height). Viewport units break the dependency — no parent chain needed.
  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      {/* Left nav rail — sticky, independent 100vh height */}
      <LeftRail
        current={screen}
        onNav={navTo}
        collapsed={railCollapsed}
        onToggle={() => setRailCollapsed(v => !v)}
      />

      {/* Content area — natural height, grows with screen content */}
      <div className="flex flex-col flex-1 min-w-0">
        <BreadcrumbStrip screen={screen} selectedTicker={selectedTicker} />

        <div>
          {screen === 'dashboard' && (
            <Dashboard onSelectSymbol={handleSelectSymbol} />
          )}
          {screen.startsWith('detail-') && (
            <StockDetail ticker={selectedTicker} onBack={handleBack} />
          )}
          {screen === 'risk'       && <Risk />}
          {screen === 'journal'    && <Journal />}
          {screen === 'activity'   && <ActivityLog />}
          {screen === 'add-symbols'&& <AddSymbols />}
          {screen === 'settings'   && <Settings />}
        </div>
      </div>
    </div>
  )
}

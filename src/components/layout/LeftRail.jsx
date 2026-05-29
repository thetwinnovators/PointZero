import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useMCPIntegrations } from '../../mcp/hooks/useMCPIntegrations.js'
import { getUnreadCount } from '../../notifications/notificationsApi.js'
import { getErrors, onErrorsChange, offErrorsChange } from '../../diagnostics/errorStore.js'
import {
  BookOpen, LayoutDashboard, Brain, FileText, Bot,
  Plug, Activity, GraduationCap, Code2,
  TrendingUp, Globe, ChevronLeft, ChevronRight, Telescope, Server, Bell, ListTodo, Zap, Map, Wand2, FileEdit,
  Wallet, Banknote, LineChart, Target, Receipt, Home,
} from 'lucide-react'

const NAV_GROUPS = [
  [
    { to: '/',         label: 'Flow Graph',      icon: LayoutDashboard },
    { to: '/memory',   label: 'Knowledge Base',  icon: Brain           },
  ],
  [
    { to: '/signals',         label: 'Latest Signals', icon: Activity  },
    { to: '/flowtask',        label: 'FlowTask',       icon: ListTodo  },
    { to: '/workflows',       label: 'Workflows',      icon: Zap       },
    { to: '/content-drafts',  label: 'Content Drafts', icon: FileEdit  },
    { to: '/venture-flow',    label: 'Venture Flow',   icon: Telescope },
  ],
  [
    { to: '/topics',    label: 'My Topics',    icon: BookOpen },
    { to: '/documents', label: 'My Documents', icon: FileText },
  ],
  [
    { to: '/education',    label: 'Flow Academy', icon: GraduationCap },
    { to: '/code-academy', label: 'Flow Code',    icon: Code2         },
  ],
]

// Daemon state → dot appearance
const DAEMON_DOT = {
  online:   { color: '#34d399', pulse: false },
  degraded: { color: 'var(--color-warning)', pulse: false },
  paused:   { color: '#38bdf8', pulse: false },
  starting: { color: 'var(--color-warning)', pulse: true  },
  stopping: { color: '#fb923c', pulse: true  },
  error:    { color: 'var(--color-danger)', pulse: false },
}

// ── Badge variant colours ─────────────────────────────────────────────────────
// 'default' – grey pill (connections count)
// 'accent'  – teal pill (unread notifications)
// 'danger'  – amber pill (error count)
const BADGE_STYLES = {
  default: {
    pill:    { background: 'var(--color-border-subtle)', color: 'rgba(255,255,255,0.45)' },
    overlay: 'rgba(99,102,241,0.9)',
  },
  accent: {
    pill:    { background: 'rgba(20,184,166,0.18)', color: '#2dd4bf' },
    overlay: 'rgba(20,184,166,0.9)',
  },
  danger: {
    pill:    { background: 'rgba(245,158,11,0.18)', color: '#fbbf24' },
    overlay: 'rgba(245,158,11,0.9)',
  },
}

// ── NavItem ───────────────────────────────────────────────────────────────────
// badge:        a count number shown to the right (or as icon overlay when collapsed)
// badgeVariant: 'default' | 'accent' | 'danger'  (controls pill colour)
// statusDot:    { color, pulse } shown as a small circle indicator
function NavItem({ to, label, icon: Icon, collapsed, badge, badgeVariant = 'default', statusDot }) {
  const bs = BADGE_STYLES[badgeVariant] ?? BADGE_STYLES.default
  return (
    <NavLink
      to={to}
      end={to === '/'}
      title={collapsed ? label : undefined}
      className={({ isActive }) =>
        [
          'flex items-center rounded-lg text-[12px] transition-colors',
          collapsed ? 'justify-center p-2' : 'gap-3 px-3 py-2',
          isActive
            ? 'text-[color:var(--color-text-primary)]'
            : 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-bg-glass)] hover:text-[color:var(--color-text-primary)]',
        ].join(' ')
      }
      style={({ isActive }) => isActive ? {
        background: 'linear-gradient(90deg, var(--color-bg-glass) 0%, rgba(217,70,239,0.22) 100%)',
        boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)',
      } : undefined}
    >
      {/* Icon — with overlay badges in collapsed mode */}
      <span className="relative flex-shrink-0">
        <Icon size={15} />
        {collapsed && statusDot && (
          <span
            className={`absolute -top-[3px] -right-[3px] w-[7px] h-[7px] rounded-full border border-[#0d1020] ${statusDot.pulse ? 'animate-pulse' : ''}`}
            style={{ background: statusDot.color }}
          />
        )}
        {collapsed && !statusDot && badge > 0 && (
          <span className="absolute -top-[4px] -right-[4px] min-w-[13px] h-[13px] flex items-center justify-center rounded-full text-[8px] font-bold text-white leading-none"
            style={{ background: bs.overlay, padding: '0 2px' }}>
            {badge}
          </span>
        )}
      </span>

      {/* Label + right-side indicators (expanded mode) */}
      {!collapsed && <span className="flex-1 min-w-0 truncate">{label}</span>}
      {!collapsed && statusDot && (
        <span
          className={`w-[7px] h-[7px] rounded-full flex-shrink-0 ${statusDot.pulse ? 'animate-pulse' : ''}`}
          style={{ background: statusDot.color }}
        />
      )}
      {!collapsed && !statusDot && badge > 0 && (
        <span
          className="text-[10px] font-semibold px-[6px] py-[2px] rounded-full flex-shrink-0 leading-none"
          style={bs.pill}
        >
          {badge}
        </span>
      )}
    </NavLink>
  )
}

// ── NavSubItem ────────────────────────────────────────────────────────────────
function NavSubItem({ to, label, icon: Icon }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        [
          'flex items-center gap-2 px-2 py-1 rounded-md text-[11px] transition-colors',
          isActive
            ? 'text-[#2dd4bf]'
            : 'text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)]',
        ].join(' ')
      }
    >
      <Icon size={12} />
      <span>{label}</span>
    </NavLink>
  )
}

// ── LeftRail ──────────────────────────────────────────────────────────────────
export default function LeftRail() {
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('fm_nav_collapsed') === '1' } catch { return false }
  })

  // Daemon state — poll every 8 s
  const [daemonState, setDaemonState] = useState('offline')
  useEffect(() => {
    let alive = true
    async function poll() {
      try {
        const r = await fetch('/api/launcher/status')
        if (r.ok && alive) {
          const d = await r.json()
          setDaemonState(d.state ?? 'offline')
        }
      } catch { /* silent — dev server may not be up */ }
    }
    poll()
    const id = setInterval(poll, 8_000)
    return () => { alive = false; clearInterval(id) }
  }, [])

  // Unread notifications — poll daemon every 30 s + react to Telegram inbound events
  const [unreadAlerts, setUnreadAlerts] = useState(0)
  useEffect(() => {
    let alive = true
    async function fetchUnread() {
      try {
        const data = await getUnreadCount()
        if (alive) setUnreadAlerts(data?.count ?? 0)
      } catch { /* daemon may be offline */ }
    }
    fetchUnread()
    const id = setInterval(fetchUnread, 30_000)
    window.addEventListener('fm-telegram-inbound', fetchUnread)
    return () => { alive = false; clearInterval(id); window.removeEventListener('fm-telegram-inbound', fetchUnread) }
  }, [])

  // Error count — subscribe to errorStore (active errors only, not fixed/rejected)
  const [errorCount, setErrorCount] = useState(() =>
    getErrors().filter(e => e.fixStatus !== 'fixed' && e.fixStatus !== 'rejected').length
  )
  useEffect(() => {
    function onErrors(errors) {
      setErrorCount(errors.filter(e => e.fixStatus !== 'fixed' && e.fixStatus !== 'rejected').length)
    }
    onErrorsChange(onErrors)
    return () => offErrorsChange(onErrors)
  }, [])

  // Connection count — same source as the Connections page (MCP integrations)
  // Also reload on storage changes + after a short delay (covers same-tab writes)
  const { integrations, reload: reloadIntegrations } = useMCPIntegrations()
  const connCount = integrations.filter((i) => i.status === 'connected').length
  useEffect(() => {
    const t1 = setTimeout(reloadIntegrations, 2_000)
    const t2 = setTimeout(reloadIntegrations, 5_000)
    function onStorage(e) {
      if (!e.key || e.key === 'fm_mcp_integrations') reloadIntegrations()
    }
    window.addEventListener('storage', onStorage)
    return () => { clearTimeout(t1); clearTimeout(t2); window.removeEventListener('storage', onStorage) }
  }, [reloadIntegrations])

  useEffect(() => {
    try { localStorage.setItem('fm_nav_collapsed', collapsed ? '1' : '0') } catch {}
  }, [collapsed])

  const dotForDaemon = DAEMON_DOT[daemonState] ?? null
  const { pathname } = useLocation()
  const onMoneyRoute = pathname.startsWith('/money')

  const toggleBtn = (
    <button
      onClick={() => setCollapsed((v) => !v)}
      className="flex-shrink-0 p-1 rounded-md text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)] hover:bg-[color:var(--color-bg-glass)] transition-colors"
      aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
    >
      {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
    </button>
  )

  return (
    <aside
      className={`glass-panel m-3 mr-0 flex-shrink-0 flex flex-col gap-1 overflow-hidden transition-[width] duration-200 ease-out ${
        collapsed ? 'w-[56px] px-2 py-4' : 'w-[240px] p-4'
      }`}
    >
      {/* Header */}
      <div className={`flex items-start pb-4 ${collapsed ? 'justify-center' : 'px-2 pt-1'}`}>
        {!collapsed && (
          <div className="flex-1 min-w-0 flex items-center gap-2.5">
            <img src="/favicon.svg" alt="FlowAgent logo" className="w-7 h-7 flex-shrink-0" />
            <div className="min-w-0">
              <div className="text-[15px] font-semibold tracking-tight text-[color:var(--color-text-primary)]">
                FlowAgent
              </div>
              <div className="text-[11px] text-[color:var(--color-text-tertiary)] mt-0.5">
                topic intelligence
              </div>
            </div>
          </div>
        )}
        {toggleBtn}
      </div>

      {/* Navigation groups */}
      <nav className="flex flex-col flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        {NAV_GROUPS.map((group, gi) => (
          <div key={gi}>
            {gi > 0 && (
              <div className={`my-2 border-t border-[color:var(--color-border-subtle)] ${collapsed ? 'mx-0' : ''}`} />
            )}
            <div className="flex flex-col gap-1">
              {group.map(({ to, label, icon }) => (
                <NavItem key={to} to={to} label={label} icon={icon} collapsed={collapsed} />
              ))}
            </div>
          </div>
        ))}

        {/* Ask Flow.AI */}
        <div className="my-2 border-t border-[color:var(--color-border-subtle)]" />
        <div className="flex flex-col gap-1">
          <NavItem to="/chat" label="Ask Flow.AI" icon={Bot} collapsed={collapsed} />
        </div>

        {/* Flow Create */}
        <div className="my-2 border-t border-[color:var(--color-border-subtle)]" />
        <div className="flex flex-col gap-1">
          <NavItem to="/create" label="Flow Create" icon={Wand2} collapsed={collapsed} />
        </div>

        {/* Flow Trade + Flow Globe */}
        <div className="my-2 border-t border-[color:var(--color-border-subtle)]" />
        <div className="flex flex-col gap-1">
          <NavItem to="/flow-trade" label="Flow Trade" icon={TrendingUp} collapsed={collapsed} />
          <NavItem to="/globe"      label="Flow Globe" icon={Globe}      collapsed={collapsed} />
        </div>

        {/* Flow Money */}
        <div className="my-2 border-t border-[color:var(--color-border-subtle)]" />
        <div className="flex flex-col gap-1">
          <NavItem to="/money" label="Flow Money" icon={Wallet} collapsed={collapsed} />
          {!collapsed && onMoneyRoute && (
            <div className="flex flex-col gap-0.5 pl-4">
              <NavSubItem to="/money/cash"     label="Cash"     icon={Banknote}  />
              <NavSubItem to="/money/invest"   label="Invest"   icon={LineChart} />
              <NavSubItem to="/money/plan"     label="Plan"     icon={Target}    />
              <NavSubItem to="/money/tax"      label="Tax"      icon={Receipt}   />
              <NavSubItem to="/money/property" label="Property" icon={Home}      />
            </div>
          )}
        </div>
      </nav>

      {/* Bottom — pinned */}
      <div className="flex-shrink-0 flex flex-col gap-1">
        <div className="my-2 border-t border-[color:var(--color-border-subtle)]" />
        <NavItem
          to="/connections"
          label="Connections"
          icon={Plug}
          collapsed={collapsed}
          badge={connCount}
        />
        <NavItem
          to="/alerts"
          label="Notifications"
          icon={Bell}
          collapsed={collapsed}
          badge={unreadAlerts}
          badgeVariant="accent"
        />
        <NavItem
          to="/sitemap"
          label="Sitemap"
          icon={Map}
          collapsed={collapsed}
          badge={errorCount}
          badgeVariant="danger"
        />
        <NavItem
          to="/system"
          label="System"
          icon={Server}
          collapsed={collapsed}
          statusDot={dotForDaemon}
        />
      </div>
    </aside>
  )
}

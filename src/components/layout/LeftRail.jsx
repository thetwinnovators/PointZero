import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import {
  BookOpen, LayoutDashboard, Brain, FileText, Bot, Compass,
  Plug, Activity, GraduationCap, Code2,
  TrendingUp, Globe, ChevronLeft, ChevronRight, Telescope, Wand2,
} from 'lucide-react'

const NAV_GROUPS = [
  [
    { to: '/',         label: 'Flow Graph',        icon: LayoutDashboard },
    { to: '/memory',   label: 'Knowledge Base',   icon: Brain           },
  ],
  [
    { to: '/discover',       label: 'Discover',       icon: Compass   },
    { to: '/signals',        label: 'Latest Signals', icon: Activity  },
    { to: '/venture-scope',  label: 'Venture Scope',  icon: Telescope },
  ],
  [
    { to: '/topics',    label: 'My Topics',    icon: BookOpen  },
    { to: '/documents', label: 'My Documents', icon: FileText  },
  ],
  [
    { to: '/education',    label: 'Flow Academy', icon: GraduationCap },
    { to: '/code-academy', label: 'Flow Code',    icon: Code2         },
    { to: '/chat',         label: 'Ask Flow.AI',  icon: Bot           },
  ],
  // Flow Trade / Globe / Flow Create rendered separately below the loop
]

function NavItem({ to, label, icon: Icon, collapsed }) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      title={collapsed ? label : undefined}
      className={({ isActive }) =>
        [
          'flex items-center rounded-lg text-sm transition-colors',
          collapsed ? 'justify-center p-2' : 'gap-3 px-3 py-2',
          isActive
            ? 'text-[color:var(--color-text-primary)]'
            : 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-bg-glass)] hover:text-[color:var(--color-text-primary)]',
        ].join(' ')
      }
      style={({ isActive }) => isActive ? {
        background: 'linear-gradient(90deg, rgba(255,255,255,0.04) 0%, rgba(217,70,239,0.22) 100%)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)',
      } : undefined}
    >
      <Icon size={17} className="flex-shrink-0" />
      {!collapsed && <span>{label}</span>}
    </NavLink>
  )
}

function CreateItem({ onClick, isActive, collapsed }) {
  return (
    <button
      onClick={onClick}
      title={collapsed ? 'Flow Create' : undefined}
      className={[
        'w-full flex items-center rounded-lg text-sm transition-colors',
        collapsed ? 'justify-center p-2' : 'gap-3 px-3 py-2',
        isActive
          ? 'text-[color:var(--color-text-primary)]'
          : 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-bg-glass)] hover:text-[color:var(--color-text-primary)]',
      ].join(' ')}
      style={isActive ? {
        background: 'linear-gradient(90deg, rgba(255,255,255,0.04) 0%, rgba(139,92,246,0.22) 100%)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)',
      } : undefined}
    >
      <Wand2 size={17} className="flex-shrink-0" />
      {!collapsed && <span>Flow Create</span>}
    </button>
  )
}

export default function LeftRail({ onToggleCreate = () => {}, createOpen }) {
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('fm_nav_collapsed') === '1' } catch { return false }
  })

  useEffect(() => {
    try { localStorage.setItem('fm_nav_collapsed', collapsed ? '1' : '0') } catch {}
  }, [collapsed])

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

      {/* Navigation groups — scrolls when viewport is short */}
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

        {/* Flow Trade + Flow Globe + Flow Create */}
        <div className="my-2 border-t border-[color:var(--color-border-subtle)]" />
        <div className="flex flex-col gap-1">
          <NavItem to="/flow-trade" label="Flow Trade" icon={TrendingUp} collapsed={collapsed} />
          <NavItem to="/globe"      label="Flow Globe" icon={Globe}      collapsed={collapsed} />
          <CreateItem
            onClick={onToggleCreate}
            isActive={createOpen}
            collapsed={collapsed}
          />
        </div>
      </nav>

      {/* Bottom links — always pinned, never scrolls away */}
      <div className="flex-shrink-0 flex flex-col gap-1">
        <div className="my-2 border-t border-[color:var(--color-border-subtle)]" />
        <NavItem to="/connections" label="Connections" icon={Plug} collapsed={collapsed} />
      </div>
    </aside>
  )
}

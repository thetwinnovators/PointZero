// src/views/OperatorShell.jsx
import { Outlet, NavLink } from 'react-router-dom'
import { Terminal, Settings } from 'lucide-react'
import DaemonStatusPill from '../components/DaemonStatusPill.jsx'

const TABS = [
  { to: '/operator/terminal', label: 'Terminal', Icon: Terminal },
  { to: '/operator/settings', label: 'Settings', Icon: Settings },
]

export default function OperatorShell() {
  return (
    <div className="flex flex-col">
      {/* Sub-nav tab bar */}
      <div className="flex items-end justify-between px-6 pt-4 border-b border-[color:var(--color-border-subtle)]">
        <div className="flex gap-0">
        {TABS.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `relative flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors ${
                isActive ? 'text-white' : 'text-[color:var(--color-text-tertiary)] hover:text-white'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon size={13} />
                {label}
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                    style={{ background: 'linear-gradient(90deg, var(--color-topic), #6366f1)' }} />
                )}
              </>
            )}
          </NavLink>
        ))}
        </div>
        <div className="pb-2">
          <DaemonStatusPill feature="Operator" />
        </div>
      </div>
      {/* Child view */}
      <Outlet />
    </div>
  )
}

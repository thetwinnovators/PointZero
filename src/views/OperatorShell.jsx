// src/views/OperatorShell.jsx
import { Outlet, NavLink } from 'react-router-dom'
import { Terminal, Settings } from 'lucide-react'

const TABS = [
  { to: '/operator/terminal', label: 'Terminal', Icon: Terminal },
  { to: '/operator/settings', label: 'Settings', Icon: Settings },
]

export default function OperatorShell() {
  return (
    <div className="flex flex-col">
      {/* Sub-nav tab bar */}
      <div className="flex items-end px-6 pt-4 border-b border-white/[0.06] gap-0">
        {TABS.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium transition-colors -mb-px border-b-2 ${
                isActive
                  ? 'text-white border-emerald-400'
                  : 'text-white/40 border-transparent hover:text-white/65'
              }`
            }
          >
            <Icon size={13} />
            {label}
          </NavLink>
        ))}
      </div>
      {/* Child view */}
      <Outlet />
    </div>
  )
}

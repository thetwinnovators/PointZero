import { LayoutGrid, List, Activity, Sparkles } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { useMCPIntegrations } from '../hooks/useMCPIntegrations.js'

const SUB_NAV = [
  { to: '/connections', label: 'Integrations', Icon: LayoutGrid, end: true, badge: 'connected' as const },
  { to: '/connections/tools', label: 'Tools', Icon: List },
  { to: '/connections/log', label: 'Log', Icon: Activity },
  { to: '/connections/use-cases', label: 'Use Cases', Icon: Sparkles },
]

export function ConnectionsSubNav() {
  const { integrations } = useMCPIntegrations()
  const connectedCount = integrations.filter((i) => i.status === 'connected').length

  return (
    <div className="flex items-center gap-1 mb-6 border-b border-white/[0.07]">
      {SUB_NAV.map(({ to, label, Icon, end, badge }) => {
        const count = badge === 'connected' ? connectedCount : 0
        return (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium border-b-2 transition-colors ${
                isActive
                  ? 'border-[color:var(--color-topic)] text-white'
                  : 'border-transparent text-white/50 hover:text-white'
              }`
            }
          >
            <Icon size={14} />
            {label}
            {count > 0 && (
              <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-semibold leading-[18px] text-center bg-[color:var(--color-topic)]/20 text-[color:var(--color-topic)]">
                {count}
              </span>
            )}
          </NavLink>
        )
      })}
    </div>
  )
}

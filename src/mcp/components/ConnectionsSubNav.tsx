import { LayoutGrid, List, Activity, Sparkles } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { useMCPIntegrations } from '../hooks/useMCPIntegrations.js'

const SUB_NAV = [
  { to: '/connections', label: 'Integrations', Icon: LayoutGrid, end: true, badge: 'connected' as const },
  { to: '/connections/tools', label: 'Agent Capabilities', Icon: List },
  { to: '/connections/log', label: 'Log', Icon: Activity },
  { to: '/connections/use-cases', label: 'Use Cases', Icon: Sparkles },
]

export function ConnectionsSubNav() {
  const { integrations } = useMCPIntegrations()
  const connectedCount = integrations.filter((i) => i.status === 'connected').length

  return (
    <div className="flex items-center gap-0 mb-6 border-b border-[color:var(--color-border-subtle)]">
      {SUB_NAV.map(({ to, label, Icon, end, badge }) => {
        const count = badge === 'connected' ? connectedCount : 0
        return (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `relative flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium transition-colors ${
                isActive ? 'text-white' : 'text-white/50 hover:text-white'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon size={14} />
                {label}
                {count > 0 && (
                  <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-semibold leading-[18px] text-center bg-[color:var(--color-topic)]/20 text-[color:var(--color-topic)]">
                    {count}
                  </span>
                )}
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                    style={{ background: 'linear-gradient(90deg, var(--color-topic), #6366f1)' }} />
                )}
              </>
            )}
          </NavLink>
        )
      })}
    </div>
  )
}

// src/mcp/components/ConnectionsNav.tsx
// Shared tab bar rendered at the top of every /connections sub-page.
// Lets users navigate between Integrations, Tools, Log, and Use Cases.

import { Link, useLocation } from 'react-router-dom'

const TABS = [
  { label: 'Integrations', path: '/connections'           },
  { label: 'Tools',        path: '/connections/tools'     },
  { label: 'Log',          path: '/connections/log'       },
  { label: 'Use Cases',    path: '/connections/use-cases' },
]

export function ConnectionsNav() {
  const { pathname } = useLocation()

  // Match active tab: prefer longest matching prefix so /connections/tools
  // beats /connections, but /connections/log does NOT match /connections/tools.
  const activeTab = [...TABS]
    .sort((a, b) => b.path.length - a.path.length)
    .find(t => pathname === t.path || pathname.startsWith(t.path + '/'))

  return (
    <div
      className="flex items-center gap-1 mb-5 p-1 rounded-lg w-fit"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-bg-glass-strong)' }}
    >
      {TABS.map((tab) => {
        const isActive = activeTab?.path === tab.path
        return (
          <Link
            key={tab.path}
            to={tab.path}
            className={`px-3 py-1.5 rounded-lg text-[13px] font-medium transition-colors ${
              isActive
                ? 'bg-white/10 text-white/80'
                : 'text-white/30 hover:text-white/50'
            }`}
          >
            {tab.label}
          </Link>
        )
      })}
    </div>
  )
}

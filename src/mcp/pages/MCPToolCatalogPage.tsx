import { useState } from 'react'
import { Search, Wrench, Plug } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useMCPTools } from '../hooks/useMCPTools.js'
import { useApiKeyTools, API_KEY_INTEGRATION_NAMES } from '../hooks/useApiKeyTools.js'
import { useMCPIntegrations } from '../hooks/useMCPIntegrations.js'
import { ToolCatalogList } from '../components/ToolCatalogList.js'
import { ConnectionsSubNav } from '../components/ConnectionsSubNav.js'

interface Props {
  /** When true (default), renders the page header and ConnectionsSubNav.
   *  Set to false when embedding inside another page (e.g. Workflows Tools tab). */
  embedded?: boolean
}

const CAPABILITY_GROUPS = [
  { value: '',           label: 'All'        },
  { value: 'file',       label: 'Files'      },
  { value: 'system',     label: 'System'     },
  { value: 'browser',    label: 'Browser'    },
  { value: 'git',        label: 'Git'        },
  { value: 'code',       label: 'Code'       },
  { value: 'docker_mcp', label: 'Docker MCP' },
  { value: 'general',    label: 'Other'      },
]

export default function MCPToolCatalogPage({ embedded = false }: Props) {
  const { tools: mcpTools } = useMCPTools()
  const { tools: apiKeyTools } = useApiKeyTools()
  const tools = [...mcpTools, ...apiKeyTools]
  const { integrations } = useMCPIntegrations()
  const [query, setQuery] = useState('')
  const [filterIntegration, setFilterIntegration] = useState('')
  const [filterGroup, setFilterGroup] = useState<string>('')

  function integrationName(id: string): string {
    return API_KEY_INTEGRATION_NAMES[id]
      ?? integrations.find((i) => i.id === id)?.name
      ?? id.replace(/^integ_/i, '').replace(/_/g, ' ')
  }

  const filtered = tools.filter((t) => {
    const matchesQuery =
      !query ||
      t.displayName.toLowerCase().includes(query.toLowerCase()) ||
      t.description?.toLowerCase().includes(query.toLowerCase()) ||
      t.tags?.some((tag) => tag.toLowerCase().includes(query.toLowerCase()))
    const matchesIntegration = !filterIntegration || t.integrationId === filterIntegration
    const matchesGroup = !filterGroup || t.capabilityGroup === filterGroup
    return matchesQuery && matchesIntegration && matchesGroup
  })

  const connectedIntegrations = integrations.filter((i) => i.status === 'connected')

  // Synthetic entries for API-key integrations that have active tools
  const apiKeyIntegrations = [...new Set(apiKeyTools.map((t) => t.integrationId))].map((id) => ({
    id,
    name: API_KEY_INTEGRATION_NAMES[id] ?? id,
  }))
  const allFilterableIntegrations = [...connectedIntegrations, ...apiKeyIntegrations]

  const integrationCount = allFilterableIntegrations.length

  // ── no tools at all ─────────────────────────────────────────────────────────
  if (tools.length === 0) {
    return (
      <div className={embedded ? '' : 'p-6'}>
        {!embedded && (
          <>
            <div className="mb-6">
              <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
                <Plug size={20} className="text-[color:var(--color-creator)]" />
                Connections
              </h1>
              <p className="text-[13px] text-white/45 mt-1">
                Connect tools and services to FlowAgent. Run actions from chat, research canvases, and Telegram.
              </p>
            </div>
            <ConnectionsSubNav />
          </>
        )}
        <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
          <Wrench size={28} className="text-white/20" />
          <p className="text-[14px] text-white/50 font-medium">No tools connected</p>
          <p className="text-[12px] text-white/30 max-w-xs">
            Connect an integration to unlock callable tools for Flow.AI, workflows, and Telegram.
          </p>
          {!embedded && (
            <Link
              to="/connections"
              className="mt-2 px-4 py-1.5 rounded-lg text-[12px] font-medium bg-white/08 hover:bg-white/12 text-white/70 hover:text-white transition-colors border border-white/10"
            >
              Go to Connections
            </Link>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className={embedded ? '' : 'p-6'}>
      {!embedded && (
        <>
          <div className="mb-6">
            <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
              <Plug size={20} className="text-[color:var(--color-creator)]" />
              Connections
            </h1>
            <p className="text-[13px] text-white/45 mt-1">
              Connect tools and services to FlowAgent. Run actions from chat, research canvases, and Telegram.
            </p>
          </div>
          <ConnectionsSubNav />
        </>
      )}

      {/* Stats bar */}
      <div className="flex items-center gap-4 mb-4">
        <span className="text-[12px] text-white/40">
          <span className="text-white/70 font-medium">{tools.length}</span>{' '}
          tool{tools.length !== 1 ? 's' : ''}
        </span>
        {integrationCount > 0 && (
          <>
            <span className="text-white/15">·</span>
            <span className="text-[12px] text-white/40">
              <span className="text-white/70 font-medium">{integrationCount}</span>{' '}
              integration{integrationCount !== 1 ? 's' : ''}
            </span>
          </>
        )}
        {filtered.length !== tools.length && (
          <>
            <span className="text-white/15">·</span>
            <span className="text-[12px] text-white/40">
              <span className="text-white/70 font-medium">{filtered.length}</span> shown
            </span>
          </>
        )}
      </div>

      {/* Capability group filter chips */}
      <div className="flex gap-1.5 mb-4 flex-wrap">
        {CAPABILITY_GROUPS.map(({ value, label }) => (
          <button
            key={value}
            onClick={() => setFilterGroup(value)}
            className={[
              'px-3 py-1 rounded-full text-[12px] border transition-colors',
              filterGroup === value
                ? 'bg-white/12 border-white/20 text-white/90'
                : 'bg-transparent border-white/10 text-white/45 hover:text-white/70 hover:border-white/20',
            ].join(' ')}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Search + integration filter */}
      <div className="flex gap-2 mb-5">
        <div className="relative flex-1">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools…"
            className="glass-input w-full pl-8 text-[13px]"
          />
        </div>
        {allFilterableIntegrations.length > 1 && (
          <select
            value={filterIntegration}
            onChange={(e) => setFilterIntegration(e.target.value)}
            className="glass-input text-[13px]"
          >
            <option value="">All integrations</option>
            {allFilterableIntegrations.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <ToolCatalogList tools={filtered} integrationName={integrationName} />
    </div>
  )
}

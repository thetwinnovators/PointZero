import { useState } from 'react'
import { Search } from 'lucide-react'
import { useMCPTools } from '../hooks/useMCPTools.js'
import { useApiKeyTools, API_KEY_INTEGRATION_NAMES } from '../hooks/useApiKeyTools.js'
import { useMCPIntegrations } from '../hooks/useMCPIntegrations.js'
import { ToolCatalogList } from '../components/ToolCatalogList.js'

export default function MCPToolCatalogPage() {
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
      // Humanise raw storage IDs like "integ_google_workspace" → "Google Workspace"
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
  const allFilterableIntegrations = [
    ...connectedIntegrations,
    ...apiKeyIntegrations,
  ]

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
          <span className="text-[color:var(--color-creator)]">⚡</span>
          Connections
        </h1>
        <p className="text-[13px] text-white/45 mt-1">
          Connect tools and services to FlowMap. Run actions from chat, research canvases, and Telegram.
        </p>
      </div>

      <div className="flex gap-1.5 mb-4 flex-wrap">
        {[
          { value: '', label: 'All' },
          { value: 'file', label: 'File' },
          { value: 'system', label: 'System' },
          { value: 'browser', label: 'Browser' },
          { value: 'git', label: 'Git' },
          { value: 'code', label: 'Code' },
          { value: 'docker_mcp', label: 'Docker MCP' },
          { value: 'general', label: 'Other' },
        ].map(({ value, label }) => (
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

      <div className="mb-4">
        <p className="text-[13px] text-white/45">
          {tools.length} tool{tools.length !== 1 ? 's' : ''} available across connected integrations.
        </p>
      </div>

      <div className="flex gap-2 mb-4">
        <div className="relative flex-1">
          <Search
            size={13}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools…"
            className="glass-input w-full pl-8 text-[13px]"
          />
        </div>
        {allFilterableIntegrations.length > 0 ? (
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
        ) : null}
      </div>

      <ToolCatalogList tools={filtered} integrationName={integrationName} />
    </div>
  )
}

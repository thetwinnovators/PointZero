import { useEffect, useState } from 'react'
import { Plug } from 'lucide-react'
import { useMCPIntegrations } from '../hooks/useMCPIntegrations.js'
import { useMCPTools } from '../hooks/useMCPTools.js'
import { IntegrationCard, IntegrationIcon } from '../components/IntegrationCard.js'
import { ConnectionsSubNav } from '../components/ConnectionsSubNav.js'
import ConnectionModal from '../components/ConnectionModal.jsx'
import PageShell from '../../components/layout/PageShell.jsx'
import { AIEngineHealthSection } from '../../components/memory/KnowledgeOverview.jsx'
import ConnectionCard from '../../components/moneyFlow/v2/ConnectionCard.jsx'
import { ServiceCard } from '../../components/settings/ApiServiceCards.jsx'
import { SERVICE_ICONS } from '../../components/settings/serviceIcons.jsx'
import { useApiServices } from '../../components/settings/useApiServices.jsx'
import { all as allProviders } from '../../lib/connections/registry.js'
import { useConnections } from '../../lib/connections/connectionsStore.js'
import { startHealthLoop } from '../../lib/connections/healthLoop.js'

const GRID_STYLE = { gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }

export default function MCPIntegrationsPage() {
  const { integrations } = useMCPIntegrations()
  const { tools } = useMCPTools()
  const connections = useConnections()
  const providers = allProviders()
  const services = useApiServices()

  // Item shown in the connection modal (how to connect / what Flow AI can do).
  const [modalItem, setModalItem] = useState<any>(null)

  // Keep the Flow.AI provider health fresh while this page is open.
  useEffect(() => startHealthLoop(), [])

  function toolCountFor(integrationId: string): number {
    return tools.filter((t) => t.integrationId === integrationId).length
  }

  // Unify every card source (Flow.AI providers, API-key services, and MCP
  // integrations) into one list tagged by connection status, so the page can
  // group purely by Connected / Not connected. Each card opens the shared
  // ConnectionModal on click.
  const items = [
    ...providers.map((p) => {
      const connected = connections[p.id]?.status === 'connected'
      const meta = {
        key: p.id,
        name: p.label,
        description: p.description,
        connected,
        icon: p.Icon ? <p.Icon size={18} /> : null,
      }
      return {
        key: `flow:${p.id}`,
        connected,
        node: <ConnectionCard key={`flow:${p.id}`} provider={p} status={connections[p.id]} onOpen={() => setModalItem(meta)} />,
      }
    }),
    ...services.map((s) => {
      const connected = s.connected === true
      const meta = {
        key: s.id,
        name: s.name,
        description: s.desc,
        connected,
        icon: SERVICE_ICONS[s.iconKey],
      }
      return {
        key: `svc:${s.id}`,
        connected,
        node: <ServiceCard key={`svc:${s.id}`} service={s} onOpen={() => setModalItem(meta)} />,
      }
    }),
    ...integrations.map((i) => {
      const connected = i.status === 'connected'
      const meta = {
        key: i.type,
        name: i.name,
        description: i.description,
        connected,
        detailRoute: `/connections/${i.id}`,
        icon: <IntegrationIcon type={i.type} />,
      }
      return {
        key: `mcp:${i.id}`,
        connected,
        node: <IntegrationCard key={`mcp:${i.id}`} integration={i} toolCount={toolCountFor(i.id)} onOpen={() => setModalItem(meta)} />,
      }
    }),
  ]

  const connected = items.filter((i) => i.connected)
  const notConnected = items.filter((i) => !i.connected)

  return (
    <PageShell>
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

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Main column — integrations */}
        <div className="min-w-0 w-full flex-1">
          {connected.length > 0 ? (
            <section className="mb-8">
              <h2 className="text-[11px] uppercase tracking-wide text-white/40 mb-3">
                Connected ({connected.length})
              </h2>
              <div className="grid gap-3" style={GRID_STYLE}>
                {connected.map((i) => i.node)}
              </div>
            </section>
          ) : null}

          {notConnected.length > 0 ? (
            <section>
              <h2 className="text-[11px] uppercase tracking-wide text-white/40 mb-3">
                Not connected ({notConnected.length})
              </h2>
              <div className="grid gap-3" style={GRID_STYLE}>
                {notConnected.map((i) => i.node)}
              </div>
            </section>
          ) : null}
        </div>

        {/* Right sidebar — AI engine + AI context health, stacked */}
        <aside className="w-full lg:w-[510px] flex-shrink-0">
          <AIEngineHealthSection />
        </aside>
      </div>

      {modalItem ? <ConnectionModal item={modalItem} onClose={() => setModalItem(null)} /> : null}
    </PageShell>
  )
}

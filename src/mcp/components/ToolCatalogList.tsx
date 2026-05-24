import { Link } from 'react-router-dom'
import type { MCPToolDefinition } from '../types.js'

// ── execution type helpers ────────────────────────────────────────────────────

type ExecType = 'read' | 'write' | 'publish'

const EXEC_ORDER: Record<ExecType, number> = { read: 0, write: 1, publish: 2 }

const EXEC_META: Record<ExecType, { label: string; badge: string; header: string }> = {
  read:    { label: 'Read',    badge: 'text-sky-300 bg-sky-400/10 border border-sky-400/20',       header: 'text-sky-400/70'   },
  write:   { label: 'Write',   badge: 'text-teal-300 bg-teal-400/10 border border-teal-400/20',    header: 'text-teal-400/70'  },
  publish: { label: 'Publish', badge: 'text-amber-300 bg-amber-400/10 border border-amber-400/20', header: 'text-amber-400/70' },
}

function getExecType(tool: MCPToolDefinition): ExecType {
  if (tool.riskLevel === 'read' || tool.riskLevel === 'write' || tool.riskLevel === 'publish')
    return tool.riskLevel
  if (tool.permissionMode === 'read_only')         return 'read'
  if (tool.permissionMode === 'approval_required') return 'publish'
  return 'write'
}

// ── component ─────────────────────────────────────────────────────────────────

interface Props {
  tools: MCPToolDefinition[]
  integrationName?: (id: string) => string
}

export function ToolCatalogList({ tools, integrationName }: Props) {
  if (tools.length === 0) {
    return (
      <p className="text-[12px] text-white/35 py-8 text-center">
        No tools match your filters.
      </p>
    )
  }

  // Sort: execution type order → integration name → display name
  const sorted = [...tools].sort((a, b) => {
    const ta = getExecType(a)
    const tb = getExecType(b)
    const ord = EXEC_ORDER[ta] - EXEC_ORDER[tb]
    if (ord !== 0) return ord
    const ia = integrationName ? integrationName(a.integrationId) : a.integrationId
    const ib = integrationName ? integrationName(b.integrationId) : b.integrationId
    const nc = ia.localeCompare(ib)
    if (nc !== 0) return nc
    return a.displayName.localeCompare(b.displayName)
  })

  // Group into [execType, tools[]] preserving sorted order
  const groups: [ExecType, MCPToolDefinition[]][] = []
  const seen = new Map<ExecType, MCPToolDefinition[]>()
  for (const tool of sorted) {
    const type = getExecType(tool)
    if (!seen.has(type)) {
      const list: MCPToolDefinition[] = []
      seen.set(type, list)
      groups.push([type, list])
    }
    seen.get(type)!.push(tool)
  }

  return (
    <div className="flex flex-col gap-8">
      {groups.map(([execType, groupTools]) => {
        const meta = EXEC_META[execType]

        // Sub-group by integration within the execution type
        const integrations: [string, MCPToolDefinition[]][] = []
        const integSeen = new Map<string, MCPToolDefinition[]>()
        for (const tool of groupTools) {
          if (!integSeen.has(tool.integrationId)) {
            const list: MCPToolDefinition[] = []
            integSeen.set(tool.integrationId, list)
            integrations.push([tool.integrationId, list])
          }
          integSeen.get(tool.integrationId)!.push(tool)
        }

        return (
          <section key={execType}>
            {/* Execution type header */}
            <div className="flex items-center gap-3 mb-3">
              <span className={`text-[10px] font-bold uppercase tracking-widest ${meta.header}`}>
                {meta.label}
              </span>
              <div className="flex-1 h-px bg-white/[0.06]" />
              <span className="text-[10px] text-white/20">{groupTools.length}</span>
            </div>

            {/* Table */}
            <div
              className="rounded-xl overflow-hidden"
              style={{ border: '1px solid var(--color-bg-glass-strong)', background: 'rgba(255,255,255,0.015)' }}
            >
              {integrations.map(([integId, integTools], gi) => (
                <div key={integId}>
                  {/* Integration sub-header — only shown when >1 integration in this exec-type group */}
                  {integrations.length > 1 && (
                    <div
                      className="px-4 py-1.5 flex items-center gap-2"
                      style={{ background: 'rgba(255,255,255,0.02)', borderBottom: '1px solid rgba(255,255,255,0.05)' }}
                    >
                      <span className="text-[9.5px] uppercase tracking-wider font-semibold text-white/30">
                        {integrationName ? integrationName(integId) : integId}
                      </span>
                      <span className="text-[9px] text-white/15">{integTools.length}</span>
                    </div>
                  )}

                  {integTools.map((tool, idx) => {
                    const isLast =
                      gi === integrations.length - 1 &&
                      idx === integTools.length - 1
                    const integLabel = integrationName
                      ? integrationName(tool.integrationId)
                      : tool.integrationId

                    return (
                      <Link
                        key={tool.id}
                        to={`/connections/tools/${tool.id}`}
                        className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.04] transition-colors group"
                        style={!isLast ? { borderBottom: '1px solid var(--color-bg-glass)' } : {}}
                      >
                        {/* Badge */}
                        <span
                          className={`text-[9px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${meta.badge}`}
                          style={{ minWidth: '46px', textAlign: 'center' }}
                        >
                          {meta.label}
                        </span>

                        {/* Integration: ToolName */}
                        <span className="text-[12px] text-white/85 font-medium shrink-0 hidden sm:inline">
                          {integrations.length === 1 ? integLabel : ''}
                          {integrations.length === 1 && <span className="text-white/20 mx-1">:</span>}
                          <span className="group-hover:text-white transition-colors">
                            {tool.displayName}
                          </span>
                        </span>
                        <span className="text-[12px] text-white/85 font-medium shrink-0 sm:hidden">
                          {tool.displayName}
                        </span>

                        {/* Description */}
                        {tool.description ? (
                          <span className="flex-1 min-w-0 text-[11px] text-white/35 truncate">
                            — {tool.description.split('\n')[0].trim()}
                          </span>
                        ) : (
                          <span className="flex-1" />
                        )}

                        {/* Tags */}
                        {tool.tags && tool.tags.length > 0 && (
                          <div className="flex items-center gap-1 shrink-0 hidden md:flex">
                            {tool.tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="text-[9px] text-white/25 font-mono"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </Link>
                    )
                  })}
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

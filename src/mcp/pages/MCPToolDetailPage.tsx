import { useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { ArrowLeft, ChevronRight, Sparkles, Copy, Check } from 'lucide-react'
import { useMCPTools } from '../hooks/useMCPTools.js'
import { useApiKeyTools, API_KEY_INTEGRATION_NAMES } from '../hooks/useApiKeyTools.js'
import { useMCPIntegrations } from '../hooks/useMCPIntegrations.js'
import { useMCPExecutions } from '../hooks/useMCPExecutions.js'
import { ExecutionRecordList } from '../components/ExecutionRecordList.js'
import { useStore } from '../../store/useStore.js'
import type { MCPToolRiskLevel, ToolPermissionMode, MCPToolDefinition } from '../types.js'

const RISK_META: Record<MCPToolRiskLevel, { label: string; colorClass: string }> = {
  read:    { label: 'Read',    colorClass: 'text-sky-300 bg-sky-400/10 border-sky-400/20' },
  write:   { label: 'Write',   colorClass: 'text-teal-300 bg-teal-400/10 border-teal-400/20' },
  publish: { label: 'Publish', colorClass: 'text-amber-300 bg-amber-400/10 border-amber-400/20' },
}

function policyLabel(riskLevel: MCPToolRiskLevel | undefined, permissionMode: ToolPermissionMode): string {
  if (riskLevel === 'read')    return 'Auto-run — no confirmation needed'
  if (riskLevel === 'write')   return 'Auto-run — creates or modifies content'
  if (riskLevel === 'publish') return 'Requires explicit confirmation before execution'
  if (permissionMode === 'auto')              return 'Auto-run'
  if (permissionMode === 'approval_required') return 'Requires confirmation'
  if (permissionMode === 'read_only')         return 'Read-only — auto-run'
  if (permissionMode === 'restricted')        return 'Restricted — cannot run'
  return '—'
}

// ─── description formatter ───────────────────────────────────────────────────
// Parses raw MCP tool descriptions (which contain \n, numbered lists, bullet
// points, and ALL-CAPS section headers) into readable formatted markup.

type Segment =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'numbered'; items: string[] }
  | { kind: 'bullets'; items: string[] }

function parseDescription(raw: string): Segment[] {
  const lines = raw.split('\n')
  const segments: Segment[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i].trim()

    if (!line) { i++; continue }

    // ALL-CAPS section header — e.g. "SIMPLIFIED ONBOARDING V2:" or "USAGE:"
    if (/^[A-Z][A-Z0-9 _]+:?\s*$/.test(line)) {
      segments.push({ kind: 'heading', text: line })
      i++
      continue
    }

    // Numbered list block
    if (/^\d+\.\s/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s*/, ''))
        i++
      }
      segments.push({ kind: 'numbered', items })
      continue
    }

    // Bullet list block (- or •)
    if (/^[-•]\s/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^[-•]\s/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-•]\s*/, ''))
        i++
      }
      segments.push({ kind: 'bullets', items })
      continue
    }

    // Regular paragraph
    segments.push({ kind: 'paragraph', text: line })
    i++
  }

  return segments
}

function DescriptionBlock({ text }: { text: string }) {
  const segments = parseDescription(text)

  return (
    <div className="space-y-3">
      {segments.map((seg, i) => {
        if (seg.kind === 'heading') {
          return (
            <p key={i} className="text-[11px] font-semibold uppercase tracking-wide text-white/55 pt-1">
              {seg.text}
            </p>
          )
        }
        if (seg.kind === 'paragraph') {
          return (
            <p key={i} className="text-[13px] text-white/45 leading-relaxed">
              {seg.text}
            </p>
          )
        }
        if (seg.kind === 'numbered') {
          return (
            <ol key={i} className="space-y-1">
              {seg.items.map((item, j) => (
                <li key={j} className="flex gap-2.5 text-[12px] text-white/45 leading-relaxed">
                  <span className="text-white/25 font-mono shrink-0 w-4 text-right">{j + 1}.</span>
                  <span>{item}</span>
                </li>
              ))}
            </ol>
          )
        }
        if (seg.kind === 'bullets') {
          return (
            <ul key={i} className="space-y-1">
              {seg.items.map((item, j) => (
                <li key={j} className="flex gap-2.5 text-[12px] text-white/45 leading-relaxed">
                  <span className="text-white/20 shrink-0 mt-[3px]">·</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )
        }
        return null
      })}
    </div>
  )
}

// ─── example prompts ──────────────────────────────────────────────────────────

function getExamplePrompts(tool: MCPToolDefinition): string[] {
  const id = (tool.id ?? tool.toolName ?? '').toLowerCase()
  const tags = (tool.tags ?? []).join(' ').toLowerCase()
  const combined = `${id} ${tags}`

  // ── specific tool patterns ──
  if (combined.includes('desktop') || combined.includes('desktop_commander') || combined.includes('desktop-commander'))
    return [
      "Read the README in my current project and summarise what it does",
      "List the files in my notes folder and tell me which ones look stale",
      "Scan my project folder and identify any obvious dead code or unused imports",
      "Run a repo health check and save the report to docs/health-report.md",
      "Read my last daily notes file and extract all the action items",
    ]

  if (combined.includes('buffer'))
    return [
      "Check my Buffer queue and show me what posts are scheduled this week",
      "Turn my latest research signal into a LinkedIn post and add it to Buffer",
      "Schedule this caption to my Instagram profile in Buffer for tomorrow at 9am",
      "Delete the post I queued yesterday — it's no longer relevant",
    ]

  if (combined.includes('perplexity'))
    return [
      "Use Perplexity to find the latest developments in AI agent frameworks",
      "Search for recent coverage of my research topics using Perplexity",
      "Use Perplexity to look up what founders are building in the automation space",
    ]

  if (combined.includes('brave') && combined.includes('search'))
    return [
      "Search the web for the latest developments in AI agent frameworks",
      "Find recent coverage and commentary on my top research topics",
    ]

  if (combined.includes('telegram') && (combined.includes('send') || combined.includes('message')))
    return [
      "Send me a Telegram message with a summary of today's top research signals",
      "Message me on Telegram when this research sweep is complete",
    ]

  if (combined.includes('telegram'))
    return [
      "Check my Telegram integration status",
      "List recent Telegram commands I've sent",
    ]

  if (combined.includes('fetch') || combined.includes('web_fetch') || combined.includes('url'))
    return [
      "Fetch the latest article from TechCrunch about AI funding and summarise it",
      "Pull the current price page for NVDA from Yahoo Finance",
    ]

  if (combined.includes('python') || combined.includes('execute') || combined.includes('run_code'))
    return [
      "Run this Python snippet and show me the output",
      "Execute this code to analyse and chart this dataset: [paste data]",
    ]

  if (combined.includes('sql') || combined.includes('database') || combined.includes('query'))
    return [
      "Query my local database for research signals generated in the last 7 days",
      "Pull the top 10 saved articles from my knowledge base by relevance score",
    ]

  if (combined.includes('read_file') || (combined.includes('read') && combined.includes('file')))
    return [
      "Read my research notes file and extract the key insights",
      "Load my content ideas file and help me prioritise what to work on next",
    ]

  if (combined.includes('write_file') || (combined.includes('write') && combined.includes('file')))
    return [
      "Save a summary of today's research signals to a markdown file",
      "Append today's key findings to my research journal file",
    ]

  if (combined.includes('create_file') || combined.includes('new_file'))
    return [
      "Create a new file with a structured template for my weekly trade review",
    ]

  if (combined.includes('list_files') || combined.includes('list_dir') || combined.includes('ls'))
    return [
      "List the files in my trades exports folder",
      "Show me what's in the signals directory",
    ]

  if (combined.includes('sequentialthinking') || combined.includes('sequential_thinking') || combined.includes('sequential thinking'))
    return [
      "Break down the best approach to building a momentum trading strategy — think through it step by step",
      "Walk me through every factor I should weigh before entering a trade on NVDA right now",
      "Think through the key risks and opportunities in the current AI infrastructure sector",
    ]

  if (combined.includes('memory') && (combined.includes('docker') || combined.includes('mcp')))
    return [
      "Remember that I prefer concise summaries with bullet points",
      "Store a rule: always ask me before publishing anything publicly",
      "What do you currently know about my research preferences?",
    ]

  if (combined.includes('filesystem') || (combined.includes('file') && !combined.includes('write_file') && !combined.includes('read_file')))
    return [
      "List the files in my research exports folder",
      "Read my notes file and extract the key action items",
      "Save today's research digest to a new markdown file",
    ]

  if (combined.includes('github'))
    return [
      "List open issues in my FlowAgent repo",
      "Show me recent commits on the main branch",
      "Search for FlowAgent issues related to performance",
    ]

  if (combined.includes('postgres') || combined.includes('sqlite') || combined.includes('mysql'))
    return [
      "Query my database for research signals generated in the last 7 days",
      "Show me the top 10 saved items from my knowledge base by score",
      "How many research items have I saved in each topic this month?",
    ]

  if (combined.includes('higgsfield') || combined.includes('image2video') || combined.includes('text2image'))
    return [
      "Generate a cover image for my AI infrastructure research topic",
      "Create a short cinematic clip showing the evolution of AI tooling in 2025",
    ]

  if (combined.includes('fal') || combined.includes('wan'))
    return [
      "Generate a 5-second cinematic video about the future of AI automation",
      "Animate this research graphic into a looping video for social media",
    ]

  if (combined.includes('invideo') || combined.includes('video') && combined.includes('generate'))
    return [
      "Generate a video from this script: [paste your script]",
      "Create a short explainer video about my research topic",
    ]

  // ── Google Maps tool patterns ──
  if (combined.includes('maps_directions') || combined.includes('directions') && (combined.includes('google') || combined.includes('maps_')))
    return [
      "Get directions from the airport to downtown San Francisco avoiding highways",
      "How do I drive from New York City to Boston via the scenic coastal route?",
      "Find the fastest walking route between these two conference venues: [addresses]",
    ]

  if (combined.includes('maps_geocode') && !combined.includes('reverse'))
    return [
      "What are the coordinates for the address: [your address]?",
      "Geocode this location: 1 Infinite Loop, Cupertino, CA",
      "Get the latitude and longitude for OpenAI headquarters, San Francisco",
    ]

  if (combined.includes('maps_reverse_geocode') || combined.includes('reverse_geocode'))
    return [
      "What address is at these coordinates: [lat, lng]?",
      "Reverse geocode these coords to find the nearest named location",
    ]

  if (combined.includes('maps_search_places') || combined.includes('maps_find_place') || combined.includes('nearby_search'))
    return [
      "Find the top-rated co-working spaces near downtown Austin, Texas",
      "Search for AI company offices within 5 miles of San Francisco city centre",
      "List coffee shops with fast wifi near [your location]",
    ]

  if (combined.includes('maps_place_details') || combined.includes('place_details'))
    return [
      "Get full details for this business — address, hours, and reviews: [place name]",
      "Look up place details using this Google Maps place ID: [id]",
    ]

  if (combined.includes('maps_distance_matrix') || combined.includes('distance_matrix'))
    return [
      "Calculate driving distances from my home office to 5 potential client locations",
      "How long does it take to reach each of these venues by transit: [list addresses]?",
    ]

  if (combined.includes('maps_elevation') || combined.includes('elevation'))
    return [
      "What is the elevation of Mount Whitney in California?",
      "Get the elevation profile along this hiking route: [start, end]",
    ]

  if (combined.includes('google-maps') || combined.includes('google_maps') || combined.includes('maps_'))
    return [
      "Use Google Maps to find the nearest AI company offices to my current location",
      "What's the drive time between these two conference venues during rush hour?",
      "Find offices of the top 5 tech companies in New York and get their addresses",
    ]

  if (combined.includes('search') || combined.includes('lookup'))
    return [
      `Use ${tool.displayName} to search for the latest AI and market news`,
      `Search for upcoming earnings announcements using ${tool.displayName}`,
    ]

  if (combined.includes('send') || combined.includes('notify') || combined.includes('alert'))
    return [
      `Use ${tool.displayName} to send me a digest of today's top signals`,
    ]

  if (combined.includes('list') || combined.includes('get') || combined.includes('fetch'))
    return [
      `Use ${tool.displayName} to retrieve and summarise the latest available data`,
    ]

  if (combined.includes('create') || combined.includes('add') || combined.includes('insert'))
    return [
      `Use ${tool.displayName} to create a new entry based on my current research`,
    ]

  // ── generic fallback ──
  const shortDesc = tool.description?.split('.')[0]
  if (shortDesc) return [`Ask Flow.AI: "${shortDesc} using ${tool.displayName}"`]
  return [`Ask Flow.AI to use ${tool.displayName} and summarise the result`]
}

function ExamplePrompts({ tool }: { tool: MCPToolDefinition }) {
  const navigate  = useNavigate()
  const { createConversation } = useStore()
  const prompts = getExamplePrompts(tool)
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null)

  function handleTry(prompt: string) {
    const conv = createConversation()
    navigate(`/chat/${conv.id}`, { state: { autoSend: prompt } })
  }

  function handleCopy(prompt: string, idx: number) {
    navigator.clipboard.writeText(prompt)
    setCopiedIdx(idx)
    setTimeout(() => setCopiedIdx(null), 1500)
  }

  return (
    <div className="mb-6">
      <p className="text-[10px] uppercase tracking-wide text-white/30 mb-2">Example Prompts</p>
      <div className="rounded-lg overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--color-bg-glass-strong)' }}>
        {prompts.map((prompt, i) => (
          <div
            key={i}
            className="group flex items-start gap-3 px-3 py-3 border-b border-white/[0.04] last:border-0"
          >
            <Sparkles size={11} className="mt-[2px] flex-shrink-0 text-indigo-400/40 group-hover:text-indigo-400/70 transition-colors" />
            <p className="flex-1 min-w-0 text-[12px] text-white/50 italic leading-relaxed group-hover:text-white/70 transition-colors">
              "{prompt}"
            </p>
            <div className="flex-shrink-0 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
              <button
                onClick={() => handleCopy(prompt, i)}
                title="Copy prompt"
                className="flex items-center justify-center w-6 h-6 rounded-md transition-colors"
                style={{ color: copiedIdx === i ? '#86efac' : 'rgba(255,255,255,0.35)', background: 'var(--color-bg-glass-strong)' }}
              >
                {copiedIdx === i ? <Check size={11} /> : <Copy size={11} />}
              </button>
              <button
                onClick={() => handleTry(prompt)}
                className="flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-md transition-colors"
                style={{ color: 'var(--color-info)', background: 'rgba(165,180,252,0.08)' }}
              >
                Try →
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function MCPToolDetailPage() {
  const { toolId } = useParams<{ toolId: string }>()
  const navigate = useNavigate()
  const { tools: mcpTools } = useMCPTools()
  const { tools: apiKeyTools, loading: apiKeyLoading } = useApiKeyTools()
  const { integrations } = useMCPIntegrations()
  const { records } = useMCPExecutions()

  // Include API-key tools (Buffer, Higgsfield, …) — the catalog lists them, so the
  // detail page must resolve them too, or their links dead-end on "Tool not found".
  const tools = [...mcpTools, ...apiKeyTools]
  const tool = tools.find((t) => t.id === toolId)
  if (!tool) {
    // API-key tools load async — don't flash "not found" before they resolve.
    if (apiKeyLoading) {
      return <div className="p-6 text-white/40 text-sm">Loading tool…</div>
    }
    return <div className="p-6 text-white/40 text-sm">Tool not found.</div>
  }

  const integration = integrations.find((i) => i.id === tool.integrationId)
  const apiKeyIntegrationName = API_KEY_INTEGRATION_NAMES[tool.integrationId] ?? null
  const riskMeta = tool.riskLevel ? RISK_META[tool.riskLevel] : null
  const toolRecords = records.filter((r) => r.toolId === toolId)
  const lastRecord = toolRecords[0] ?? null

  return (
    <div className="p-6 max-w-2xl">
      <button
        onClick={() => navigate('/connections/tools')}
        className="flex items-center gap-1.5 text-[12px] text-white/40 hover:text-white mb-6 transition-colors"
      >
        <ArrowLeft size={13} /> Back to Tools
      </button>

      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl font-semibold text-white">{tool.displayName}</h1>
          {tool.description ? (
            <div className="mt-3">
              <DescriptionBlock text={tool.description} />
            </div>
          ) : null}
        </div>
        {riskMeta ? (
          <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border shrink-0 ${riskMeta.colorClass}`}>
            {riskMeta.label}
          </span>
        ) : null}
      </div>

      {/* Integration */}
      {integration || apiKeyIntegrationName ? (
        <div className="mb-6">
          <p className="text-[10px] uppercase tracking-wide text-white/30 mb-1.5">Integration</p>
          {integration ? (
            <Link
              to={`/connections/${integration.id}`}
              className="inline-flex items-center gap-1.5 text-[13px] text-white/70 hover:text-white transition-colors"
            >
              {integration.name}
              <ChevronRight size={12} className="text-white/30" />
            </Link>
          ) : (
            <span className="text-[13px] text-white/70">{apiKeyIntegrationName}</span>
          )}
        </div>
      ) : null}

      {/* Execution policy */}
      <div className="mb-6">
        <p className="text-[10px] uppercase tracking-wide text-white/30 mb-1.5">Execution policy</p>
        <p className="text-[13px] text-white/60">{policyLabel(tool.riskLevel, tool.permissionMode)}</p>
      </div>

      {/* Example prompts */}
      <ExamplePrompts tool={tool} />

      {/* Input parameters */}
      {tool.inputSchema && Object.keys(tool.inputSchema).length > 0 ? (
        <div className="mb-6">
          <p className="text-[10px] uppercase tracking-wide text-white/30 mb-2">Parameters</p>
          <div className="space-y-1.5">
            {Object.entries(tool.inputSchema).map(([key, schema]) => (
              <div
                key={key}
                className="flex items-start gap-3 px-3 py-2.5 rounded-lg bg-white/[0.03] border border-white/[0.06]"
              >
                <code className="text-[12px] font-mono text-sky-300/80 shrink-0 mt-px">{key}</code>
                <p className="text-[11px] text-white/45 leading-relaxed">
                  {(schema as { description?: string }).description ?? ''}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Tags */}
      {tool.tags && tool.tags.length > 0 ? (
        <div className="mb-6">
          <p className="text-[10px] uppercase tracking-wide text-white/30 mb-2">Tags</p>
          <div className="flex flex-wrap gap-1.5">
            {tool.tags.map((tag) => (
              <span
                key={tag}
                className="text-[10px] px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.07] text-white/40"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* Last result */}
      {lastRecord ? (
        <div className="mb-6">
          <p className="text-[10px] uppercase tracking-wide text-white/30 mb-2">Last result</p>
          <div
            className={`px-3 py-2.5 rounded-lg text-[12px] border ${
              lastRecord.status === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/20 text-rose-300'
            }`}
          >
            {lastRecord.status} · {lastRecord.outputSummary ?? lastRecord.errorMessage ?? 'No output'}
          </div>
        </div>
      ) : null}

      {/* Recent executions */}
      {toolRecords.length > 0 ? (
        <section>
          <h2 className="text-[11px] uppercase tracking-wide text-white/40 mb-3">
            Recent Activity
          </h2>
          <ExecutionRecordList
            records={toolRecords.slice(0, 5)}
            toolName={() => tool.displayName}
          />
        </section>
      ) : null}
    </div>
  )
}

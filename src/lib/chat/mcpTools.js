// MCP tool access for Flow.AI chat panels.
import { localMCPStorage } from '../../mcp/storage/localMCPStorage.js'
import { getProvider } from '../../mcp/services/mcpToolRegistry.js'
import { executeDaemonTool } from './daemonTools.js'

export function getActiveMCPTools() {
  try { return localMCPStorage.listTools() } catch { return [] }
}

// Hard budget: ~2 000 chars ≈ 500 tokens. Keeps the combined system message well
// under the 4 096-token num_ctx ceiling even when many MCP servers are connected.
// Without this cap, 90+ Docker MCP tools produce a ~66 k-char block (~16 k tokens)
// that overflows the context window and causes Ollama to return an empty response.
const TOOL_BLOCK_CHAR_BUDGET = 2_000

export function buildToolSystemBlock(tools) {
  if (!tools || tools.length === 0) return ''

  // Trim the list to fit within the char budget so we never overflow num_ctx.
  const lines = []
  let chars = 0
  for (const t of tools) {
    const line = `- **${t.toolName}**: ${t.description ?? 'No description'}`
    if (chars + line.length + 1 > TOOL_BLOCK_CHAR_BUDGET) break
    lines.push(line)
    chars += line.length + 1
  }
  if (lines.length === 0) return ''

  return [
    '',
    '## Tools you can use',
    'When you need to fetch data, run a search, or take an action, emit a tool',
    'call using this exact format (one per line):',
    '',
    '  <tool_call>{"name": "tool_name", "args": {"param": "value"}}</tool_call>',
    '',
    'Wait for the result before continuing. Only use names from the list below.',
    '',
    'Available tools:',
    ...lines,
  ].join('\n')
}

const TOOL_CALL_RE = /<tool_call>([\s\S]*?)<\/tool_call>/g

export function parseToolCalls(text) {
  const calls = []
  TOOL_CALL_RE.lastIndex = 0
  let m
  while ((m = TOOL_CALL_RE.exec(text)) !== null) {
    try {
      const payload = JSON.parse(m[1].trim())
      if (payload && typeof payload.name === 'string') {
        calls.push({ raw: m[0], name: payload.name, args: payload.args ?? {} })
      }
    } catch {}
  }
  return calls
}

export async function runMCPTool(toolName, args) {
  try {
    const tools = localMCPStorage.listTools()
    const tool = tools.find((t) => t.toolName === toolName)
    if (!tool) return { success: false, error: `Tool "${toolName}" not found` }

    const integration = localMCPStorage.getIntegration(tool.integrationId)
    if (!integration) return { success: false, error: `Integration not found for "${toolName}"` }

    const provider = getProvider(integration.type)
    if (!provider) return { success: false, error: `No provider for type "${integration.type}"` }

    return await provider.executeTool({ integration, tool, input: args })
  } catch (err) {
    return { success: false, error: err?.message ?? String(err) }
  }
}

/**
 * @param {string} responseText  Raw LLM output potentially containing <tool_call> blocks
 * @param {Map<string,object>} [daemonToolMap]  Optional map of short toolName → full daemon tool
 *        built by buildDaemonToolMap() in daemonTools.js. When provided, calls whose name
 *        matches a key in this map are routed to the daemon instead of local MCP storage.
 */
export async function processToolCalls(responseText, daemonToolMap = null, customHandlers = null) {
  const calls = parseToolCalls(responseText)
  if (calls.length === 0) return { hasToolCalls: false, processedText: responseText, toolResultBlock: '' }

  let processedText = responseText
  const resultLines = ['[Tool results]']

  for (const call of calls) {
    let result

    // Route: custom handlers first (e.g. generate_image, generate_video)
    if (customHandlers && customHandlers.has(call.name)) {
      try {
        result = await customHandlers.get(call.name)(call.args)
      } catch (err) {
        result = { success: false, error: err?.message ?? String(err) }
      }
    // Route: daemon docker_mcp tools take priority when a map is supplied
    } else if (daemonToolMap && daemonToolMap.has(call.name)) {
      const dt = daemonToolMap.get(call.name)
      result = await executeDaemonTool(dt.id, call.args)
    } else {
      result = await runMCPTool(call.name, call.args)
    }

    const output = result.success
      ? (typeof result.output === 'string' ? result.output : JSON.stringify(result.output, null, 2))
      : `Error: ${result.error}`

    processedText = processedText.replace(
      call.raw,
      `**[${call.name}]**\n\`\`\`\n${output.slice(0, 4000)}\n\`\`\``,
    )
    resultLines.push(`${call.name}: ${output.slice(0, 2000)}`)
  }

  return { hasToolCalls: true, processedText, toolResultBlock: resultLines.join('\n') }
}

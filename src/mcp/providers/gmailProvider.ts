import type { MCPIntegrationProvider } from './types.js'
import type { MCPToolDefinition } from '../types.js'

const TOOLS: Omit<MCPToolDefinition, 'integrationId'>[] = [
  {
    id: 'gmail_search_threads',
    toolName: 'gmail.search',
    displayName: 'Search Gmail Threads',
    description: 'Search Gmail threads by query string.',
    riskLevel: 'read',
    permissionMode: 'read_only',
    inputSchema: {
      query: { type: 'string', description: 'Gmail search query (e.g. "from:boss subject:report")' },
      maxResults: { type: 'number', description: 'Max threads to return (default 10)' },
    },
    tags: ['gmail', 'search', 'read'],
  },
  {
    id: 'gmail_draft_email',
    toolName: 'gmail.draft',
    displayName: 'Draft Email',
    description: 'Create a Gmail draft without sending it.',
    riskLevel: 'write',
    permissionMode: 'auto',
    inputSchema: {
      to: { type: 'string', description: 'Recipient email' },
      subject: { type: 'string', description: 'Subject line' },
      body: { type: 'string', description: 'Email body (plain text or HTML)' },
      cc: { type: 'string', description: 'CC recipients (optional)' },
      bcc: { type: 'string', description: 'BCC recipients (optional)' },
    },
    tags: ['gmail', 'draft', 'write'],
  },
  {
    id: 'gmail_send_email',
    toolName: 'gmail.send',
    displayName: 'Send Email',
    description: 'Send an email via Gmail.',
    riskLevel: 'publish',
    permissionMode: 'approval_required',
    inputSchema: {
      to: { type: 'string', description: 'Recipient email' },
      subject: { type: 'string', description: 'Subject line' },
      body: { type: 'string', description: 'Email body (plain text or HTML)' },
      cc: { type: 'string', description: 'CC recipients (optional)' },
      bcc: { type: 'string', description: 'BCC recipients (optional)' },
    },
    tags: ['gmail', 'send', 'publish'],
  },
]

async function runDaemonTool(toolName: string, params: Record<string, unknown>): Promise<unknown> {
  const { daemonApi } = await import('../services/daemonApi.js')
  return (daemonApi as any).runTool(toolName, params)
}

export const gmailProvider: MCPIntegrationProvider = {
  async listTools(integration) {
    return TOOLS.map((t) => ({ ...t, integrationId: integration.id }))
  },

  async executeTool({ integration, tool, input }) {
    if (integration.status !== 'connected') {
      return {
        success: false,
        error: 'Gmail is not connected. Open Connections → Gmail to authenticate.',
      }
    }
    try {
      const result = await runDaemonTool(tool.toolName ?? tool.id, (input ?? {}) as Record<string, unknown>)
      return { success: true, output: result }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return { success: false, error: msg }
    }
  },

  async testConnection(integration) {
    if (integration.status !== 'connected') return { success: false, error: 'Not connected' }
    try {
      await runDaemonTool('gmail.search', { query: 'is:inbox', maxResults: 1 })
      return { success: true }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },
}

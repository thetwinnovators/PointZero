import type { MCPIntegrationProvider } from './types.js'
import type { MCPToolDefinition } from '../types.js'

const TOOLS: Omit<MCPToolDefinition, 'integrationId'>[] = [
  {
    id: 'gdrive_list_files',
    toolName: 'gdrive.list',
    displayName: 'List Drive Files',
    description: 'List files in a Google Drive folder.',
    riskLevel: 'read',
    permissionMode: 'read_only',
    inputSchema: {
      folderId: { type: 'string', description: 'Folder ID (defaults to root if omitted)' },
      query: { type: 'string', description: 'Search query (optional)' },
      limit: { type: 'number', description: 'Max results (default 20)' },
    },
    tags: ['google-drive', 'list', 'read'],
  },
  {
    id: 'gdrive_create_folder',
    toolName: 'gdrive.create_folder',
    displayName: 'Create Drive Folder',
    description: 'Create a new folder in Google Drive.',
    riskLevel: 'write',
    permissionMode: 'auto',
    inputSchema: {
      name: { type: 'string', description: 'Folder name' },
      parentId: { type: 'string', description: 'Parent folder ID (optional)' },
    },
    tags: ['google-drive', 'create', 'write'],
  },
  {
    id: 'gdrive_upload_file',
    toolName: 'gdrive.upload',
    displayName: 'Upload to Drive',
    description: 'Upload a file or text content to Google Drive.',
    riskLevel: 'write',
    permissionMode: 'auto',
    inputSchema: {
      name: { type: 'string', description: 'File name including extension' },
      content: { type: 'string', description: 'File content (plain text or base64-encoded data)' },
      mimeType: { type: 'string', description: 'MIME type (e.g. text/plain, application/pdf)' },
      folderId: { type: 'string', description: 'Target folder ID (optional)' },
    },
    tags: ['google-drive', 'upload', 'write'],
  },
  {
    id: 'gdrive_download_file',
    toolName: 'gdrive.download',
    displayName: 'Download from Drive',
    description: 'Download a file from Google Drive.',
    riskLevel: 'read',
    permissionMode: 'read_only',
    inputSchema: {
      fileId: { type: 'string', description: 'Drive file ID' },
    },
    tags: ['google-drive', 'download', 'read'],
  },
  {
    id: 'gdrive_share_file',
    toolName: 'gdrive.share',
    displayName: 'Share Drive File',
    description: 'Share a Google Drive file with a user.',
    riskLevel: 'write',
    permissionMode: 'approval_required',
    inputSchema: {
      fileId: { type: 'string', description: 'Drive file ID' },
      email: { type: 'string', description: 'Email to share with' },
      role: { type: 'string', description: 'Permission role: reader, commenter, or writer' },
    },
    tags: ['google-drive', 'share', 'write'],
  },
]

// Lazy-load daemonApi to avoid circular imports
async function runDaemonTool(toolName: string, params: Record<string, unknown>): Promise<unknown> {
  const { daemonApi } = await import('../services/daemonApi.js')
  return (daemonApi as any).runTool(toolName, params)
}

export const googleDriveProvider: MCPIntegrationProvider = {
  async listTools(integration) {
    return TOOLS.map((t) => ({ ...t, integrationId: integration.id }))
  },

  async executeTool({ integration, tool, input }) {
    if (integration.status !== 'connected') {
      return {
        success: false,
        error: `Google Drive is not connected. Open Connections → Google Drive to authenticate.`,
      }
    }
    try {
      const result = await runDaemonTool(tool.toolName, (input ?? {}) as Record<string, unknown>)
      return { success: true, output: result }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return { success: false, error: msg }
    }
  },

  async testConnection(integration) {
    if (integration.status !== 'connected') {
      return { success: false, error: 'Not connected' }
    }
    try {
      await runDaemonTool('gdrive.list', { limit: 1 })
      return { success: true }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return { success: false, error: msg }
    }
  },
}

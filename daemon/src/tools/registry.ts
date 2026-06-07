import { schemas } from './schemas.js'
import { createFileAdapter } from '../adapters/fileAdapter.js'
import { createShellAdapter } from '../adapters/shellAdapter.js'
import { createBrowserAdapter, BrowserAdapter } from '../adapters/browserAdapter.js'
import { createGitAdapter } from '../adapters/gitAdapter.js'
import { createNodeSandboxAdapter } from '../adapters/nodeSandboxAdapter.js'
import { createHttpAdapter } from '../adapters/httpAdapter.js'
import { createMediaAdapter } from '../adapters/mediaAdapter.js'
import { createDocumentAdapter } from '../adapters/documentAdapter.js'
import { createGoogleDriveAdapter } from '../adapters/googleDriveOAuthAdapter.js'
import { createGmailAdapter } from '../adapters/gmailAdapter.js'
import { createAgentMemoryAdapter } from '../adapters/agentMemoryAdapter.js'
import type { MediaService } from '../media/mediaService.js'
import { ServerManager } from '../mcp/serverManager.js'
import type { ToolDefinition, ToolHandler, ToolHandlerContext, RiskLevel, CapabilityGroup } from '../types.js'

const TOOL_META: Record<string, { displayName: string; description: string; risk: RiskLevel; group: CapabilityGroup }> = {
  'file.read':           { displayName: 'Read file',         description: 'Read text contents of a file', risk: 'read', group: 'file' },
  'file.list':           { displayName: 'List directory',    description: 'List entries in a directory',  risk: 'read', group: 'file' },
  'file.exists':         { displayName: 'Check file exists', description: 'Check whether a path exists',  risk: 'read', group: 'file' },
  'file.write':          { displayName: 'Write file',        description: 'Write or append text to a file. Params: path, content, mode (overwrite|append)', risk: 'write', group: 'file' },
  'file.edit':           { displayName: 'Edit file',         description: 'Find-and-replace in a file. Params: path, old_string (exact unique text to replace), new_string (replacement). old_string must appear exactly once.', risk: 'write', group: 'file' },
  'file.delete':         { displayName: 'Delete file',       description: 'Delete a file or directory. Params: path, recursive (bool)', risk: 'publish', group: 'file' },
  'system.exec':         { displayName: 'Run allowlisted command', description: 'Run an allowlisted binary. Params: command (binary name e.g. "git"), args (string array e.g. ["status"]), cwd (optional path)', risk: 'write', group: 'system' },
  'system.exec_inline':  { displayName: 'Run inline script', description: 'Run an arbitrary shell script (approval required)', risk: 'publish', group: 'system' },
  'browser.open':        { displayName: 'Open browser',      description: 'Start a new browser session',   risk: 'read', group: 'browser' },
  'browser.navigate':    { displayName: 'Navigate browser',  description: 'Navigate to a URL',             risk: 'read', group: 'browser' },
  'browser.screenshot':  { displayName: 'Take screenshot',   description: 'Capture page or element as PNG', risk: 'read', group: 'browser' },
  'browser.extract':     { displayName: 'Extract DOM data',  description: 'Read text/html/attrs from elements', risk: 'read', group: 'browser' },
  'browser.evaluate':    { displayName: 'Evaluate JS',       description: 'Run JS in the page context',    risk: 'write', group: 'browser' },
  'browser.click':       { displayName: 'Click element',     description: 'Click an element by selector',   risk: 'write', group: 'browser' },
  'browser.fill':        { displayName: 'Fill input',        description: 'Fill an input field',           risk: 'write', group: 'browser' },
  'browser.close':       { displayName: 'Close browser',     description: 'Close a browser session',       risk: 'read', group: 'browser' },
  'git.status':  { displayName: 'Git status',  description: 'Get working directory status',      risk: 'read',  group: 'git' },
  'git.log':     { displayName: 'Git log',     description: 'Get recent commit history',         risk: 'read',  group: 'git' },
  'git.diff':    { displayName: 'Git diff',    description: 'Show unstaged or staged changes',   risk: 'read',  group: 'git' },
  'git.add':     { displayName: 'Git add',     description: 'Stage files for commit',            risk: 'write', group: 'git' },
  'git.commit':  { displayName: 'Git commit',  description: 'Commit staged changes',             risk: 'write', group: 'git' },
  'code.run_js': { displayName: 'Run Node.js', description: 'Execute JavaScript in a Node.js sandbox', risk: 'publish', group: 'code' },
  'http.get':    { displayName: 'HTTP GET',    description: 'Make an authenticated HTTP GET request. Params: url, headers?, credentialName?, timeoutMs?',   risk: 'read',  group: 'http' },
  'http.post':   { displayName: 'HTTP POST',   description: 'Make an authenticated HTTP POST request. Params: url, headers?, body?, credentialName?, timeoutMs?', risk: 'write', group: 'http' },
  'http.put':    { displayName: 'HTTP PUT',    description: 'Make an authenticated HTTP PUT request. Params: url, headers?, body?, credentialName?, timeoutMs?',  risk: 'write', group: 'http' },
  'http.delete': { displayName: 'HTTP DELETE', description: 'Make an authenticated HTTP DELETE request. Params: url, headers?, credentialName?, timeoutMs?',     risk: 'write', group: 'http' },
  'media.generate_image': { displayName: 'Generate image', description: 'Generate an image from a text prompt using Higgsfield or Fal.ai. Returns a jobId — check status with http.get on the media jobs API.', risk: 'write', group: 'media' },
  'media.generate_video': { displayName: 'Generate video', description: 'Generate a video clip from a text prompt or source image. Returns a jobId. provider defaults to higgsfield.', risk: 'write', group: 'media' },
  'document.create_pdf':  { displayName: 'Create PDF',       description: 'Generate a PDF document from title + sections. Params: title, sections[]{heading?,body}, coverImageUrl?', risk: 'write', group: 'document' },
  'document.create_pptx': { displayName: 'Create PPTX',      description: 'Generate a PowerPoint presentation from slides. Params: slides[]{title,body?,imageUrl?}', risk: 'write', group: 'document' },
  'document.create_docx': { displayName: 'Create DOCX',      description: 'Generate a Word document from title + sections. Params: title, sections[]{heading?,body}', risk: 'write', group: 'document' },
  'document.html_to_pdf': { displayName: 'HTML to PDF',      description: 'Render HTML+CSS to a PDF via headless Chromium. Params: html, css?', risk: 'write', group: 'document' },
  'gdrive.upload':        { displayName: 'Drive Upload',        description: 'Upload a file to Google Drive. Params: name, mimeType, content (utf8 or base64), folderId?', risk: 'write',   group: 'gdrive' },
  'gdrive.list':          { displayName: 'Drive List',          description: 'List files in Google Drive. Params: folderId?, query?, limit?', risk: 'read',    group: 'gdrive' },
  'gdrive.create_folder': { displayName: 'Drive Create Folder', description: 'Create a folder in Google Drive. Params: name, parentId?', risk: 'write',   group: 'gdrive' },
  'gdrive.download':      { displayName: 'Drive Download',      description: 'Download a file from Google Drive. Params: fileId', risk: 'read',    group: 'gdrive' },
  'gdrive.share':         { displayName: 'Drive Share',         description: 'Share a Drive file with a user. Params: fileId, email, role (reader|commenter|writer)', risk: 'publish', group: 'gdrive' },
  'gmail.send':   { displayName: 'Gmail Send',   description: 'Send an email via Gmail. Params: to, subject, body, cc?, bcc?', risk: 'publish', group: 'gmail' },
  'gmail.draft':  { displayName: 'Gmail Draft',  description: 'Create a Gmail draft. Params: to, subject, body, cc?, bcc?',   risk: 'write',   group: 'gmail' },
  'gmail.search': { displayName: 'Gmail Search', description: 'Search Gmail threads. Params: query, maxResults?',              risk: 'read',    group: 'gmail' },
  'memory.set':    { displayName: 'Memory Set',    description: 'Store a value in agent memory. Params: key, value, namespace?, tags?[]',    risk: 'write', group: 'memory' },
  'memory.get':    { displayName: 'Memory Get',    description: 'Retrieve a value from agent memory. Params: key',                           risk: 'read',  group: 'memory' },
  'memory.delete': { displayName: 'Memory Delete', description: 'Delete a key from agent memory. Params: key',                               risk: 'write', group: 'memory' },
  'memory.list':   { displayName: 'Memory List',   description: 'List agent memory entries. Params: namespace?, tag?, limit?, offset?',       risk: 'read',  group: 'memory' },
  'watchlist.add':    { displayName: 'Add to watchlist',      description: 'Add a stock ticker to the Flow Trade watchlist (reactivates if previously removed). Params: symbol (e.g. "AAPL")', risk: 'write', group: 'flowtrade' },
  'watchlist.remove': { displayName: 'Remove from watchlist', description: 'Remove a stock ticker from the Flow Trade watchlist. Params: symbol',                                              risk: 'write', group: 'flowtrade' },
  'watchlist.list':   { displayName: 'List watchlist',        description: 'List all active tickers in the Flow Trade watchlist',                                                              risk: 'read',  group: 'flowtrade' },
}

export interface WatchlistFacade {
  add(symbol: string): { symbol: string }
  remove(symbol: string): void
  list(): Array<{ symbol: string; active: number; pinned: number }>
}

export interface RegistryOptions {
  getAllowedRoots: () => string[]
  commandAllowlist: string[]
  screenshotsDir: string
  documentsDir: string
  configDir: string
  memoryDbPath: string
  mcpManager?: ServerManager
  mediaService?: MediaService
  watchlist?: WatchlistFacade
}

export interface ToolRegistry {
  list(): ToolDefinition[]
  run(toolId: string, params: unknown, ctx: ToolHandlerContext): Promise<unknown>
  shutdown(): Promise<void>
}

export function buildRegistry(opts: RegistryOptions): ToolRegistry {
  const file = createFileAdapter({ getAllowedRoots: opts.getAllowedRoots })
  const shell = createShellAdapter({ allowlist: opts.commandAllowlist })
  const browser: BrowserAdapter = createBrowserAdapter()
  const gitAdapt = createGitAdapter({ getAllowedRoots: opts.getAllowedRoots })
  const nodeSandbox = createNodeSandboxAdapter()
  const http = createHttpAdapter()
  const media = opts.mediaService ? createMediaAdapter(opts.mediaService) : null
  const docAdapt = createDocumentAdapter(opts.documentsDir)
  const gdriveAdapt = createGoogleDriveAdapter(opts.configDir)
  const gmailAdapt = createGmailAdapter(opts.configDir)
  const memAdapt = createAgentMemoryAdapter(opts.memoryDbPath)

  const handlers: Record<string, ToolHandler> = {
    'file.read':           async (p) => file.read(p as any),
    'file.list':           async (p) => file.list(p as any),
    'file.exists':         async (p) => file.exists(p as any),
    'file.write':          async (p) => file.write(p as any),
    'file.edit':           async (p) => file.edit(p as any),
    'file.delete':         async (p) => file.delete(p as any),
    'system.exec':         async (p) => shell.run(p as any),
    'system.exec_inline':  async () => { throw new Error('adapter_failure: exec_inline not implemented in Phase 1') },
    'browser.open':        async (p) => browser.open(p as any),
    'browser.navigate':    async (p) => browser.navigate(p as any),
    'browser.screenshot':  async (p, ctx) => browser.screenshot({ ...(p as any), screenshotsDir: opts.screenshotsDir, jobId: ctx.jobId }),
    'browser.extract':     async (p) => browser.extract(p as any),
    'browser.evaluate':    async (p) => browser.evaluate(p as any),
    'browser.click':       async (p) => browser.click(p as any),
    'browser.fill':        async (p) => browser.fill(p as any),
    'browser.close':       async (p) => browser.close(p as any),
    'git.status':  async (p) => gitAdapt.status(p as any),
    'git.log':     async (p) => gitAdapt.log(p as any),
    'git.diff':    async (p) => gitAdapt.diff(p as any),
    'git.add':     async (p) => gitAdapt.add(p as any),
    'git.commit':  async (p) => gitAdapt.commit(p as any),
    'code.run_js': async (p) => nodeSandbox.runJs(p as any),
    'http.get':    async (p) => http.get(p as any),
    'http.post':   async (p) => http.post(p as any),
    'http.put':    async (p) => http.put(p as any),
    'http.delete': async (p) => http.delete(p as any),
    'media.generate_image': async (p) => {
      if (!media) throw new Error('adapter_failure: media service not configured')
      return media.generateImage(p as any)
    },
    'media.generate_video': async (p) => {
      if (!media) throw new Error('adapter_failure: media service not configured')
      return media.generateVideo(p as any)
    },
    'document.create_pdf':  async (p) => docAdapt.createPdf(p as any),
    'document.create_pptx': async (p) => docAdapt.createPptx(p as any),
    'document.create_docx': async (p) => docAdapt.createDocx(p as any),
    'document.html_to_pdf': async (p) => docAdapt.htmlToPdf(p as any),
    'gdrive.upload':        async (p) => gdriveAdapt.upload(p as any),
    'gdrive.list':          async (p) => gdriveAdapt.list(p as any),
    'gdrive.create_folder': async (p) => gdriveAdapt.createFolder(p as any),
    'gdrive.download':      async (p) => gdriveAdapt.download(p as any),
    'gdrive.share':         async (p) => gdriveAdapt.share(p as any),
    'gmail.send':    async (p) => gmailAdapt.sendEmail(p as any),
    'gmail.draft':   async (p) => gmailAdapt.draftEmail(p as any),
    'gmail.search':  async (p) => gmailAdapt.searchThreads(p as any),
    'memory.set':    async (p) => memAdapt.set(p as any),
    'memory.get':    async (p) => memAdapt.get(p as any),
    'memory.delete': async (p) => memAdapt.delete(p as any),
    'memory.list':   async (p) => memAdapt.list(p as any),
    'watchlist.add':    async (p) => {
      if (!opts.watchlist) throw new Error('adapter_failure: Flow Trade not running')
      return opts.watchlist.add((p as any).symbol)
    },
    'watchlist.remove': async (p) => {
      if (!opts.watchlist) throw new Error('adapter_failure: Flow Trade not running')
      opts.watchlist.remove((p as any).symbol)
      return { ok: true }
    },
    'watchlist.list':   async () => {
      if (!opts.watchlist) throw new Error('adapter_failure: Flow Trade not running')
      return opts.watchlist.list().filter((e) => e.active)
    },
  }

  return {
    list(): ToolDefinition[] {
      return Object.keys(TOOL_META).map((id) => ({
        id,
        displayName: TOOL_META[id]!.displayName,
        description: TOOL_META[id]!.description,
        risk: TOOL_META[id]!.risk,
        group: TOOL_META[id]!.group,
        paramsSchema: null,
      }))
    },

    async run(toolId: string, params: unknown, ctx: ToolHandlerContext): Promise<unknown> {
      // Docker MCP tool — delegate to ServerManager
      if (toolId.startsWith('docker_mcp::')) {
        if (!opts.mcpManager) throw new Error('adapter_failure: docker-mcp not configured')
        const parts = toolId.split('::')
        if (parts.length !== 3) throw new Error(`validation_failed: malformed tool id: ${toolId}`)
        const [, serverId, toolName] = parts as [string, string, string]
        return opts.mcpManager.callTool(serverId, toolName, params as Record<string, unknown>)
      }
      const handler = handlers[toolId]
      if (!handler) throw new Error(`unknown tool: ${toolId}`)
      const schema = schemas[toolId]
      if (!schema) throw new Error(`schema missing for tool: ${toolId}`)
      const parsed = schema.safeParse(params)
      if (!parsed.success) {
        throw new Error(`validation_failed: ${parsed.error.message}`)
      }
      return handler(parsed.data, ctx)
    },

    async shutdown(): Promise<void> {
      await browser.shutdown()
      memAdapt.close()
    },
  }
}

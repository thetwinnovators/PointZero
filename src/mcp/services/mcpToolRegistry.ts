import type { MCPIntegration, MCPToolDefinition, IntegrationType } from '../types.js'
import type { MCPIntegrationProvider } from '../providers/types.js'
import { localMCPStorage } from '../storage/localMCPStorage.js'
import { telegramMCPProvider } from '../providers/telegramMCPProvider.js'
import { googleDocsProvider } from '../providers/googleDocsProvider.js'
import { googleDriveProvider } from '../providers/googleDriveProvider.js'
import { gmailProvider } from '../providers/gmailProvider.js'
import { googleCalendarProvider } from '../providers/googleCalendarProvider.js'
import { figmaProvider } from '../providers/figmaProvider.js'
import { flowagentProvider } from '../providers/flowagentProvider.js'
import { dockerMCPProvider } from '../providers/dockerMCPProvider.js'
import { localProvider } from '../providers/localProvider.js'

// Google providers are stub-only until OAuth ships.
// Filtered from getTools() unless VITE_GOOGLE_OAUTH_READY=true.
const GOOGLE_STUB_TYPES = new Set([
  'google-drive', 'gmail', 'google-docs', 'google-calendar',
])

// Only integrations with a real or mock provider are registered here.
// Adding a new integration to the seed does NOT require a provider entry —
// omit it until the adapter is built.
const PROVIDERS: Partial<Record<IntegrationType, MCPIntegrationProvider>> = {
  telegram: telegramMCPProvider,
  'google-docs': googleDocsProvider,
  'google-drive': googleDriveProvider,
  gmail: gmailProvider,
  'google-calendar': googleCalendarProvider,
  figma: figmaProvider,
  flowagent: flowagentProvider,
  local: localProvider,
  'docker-mcp': dockerMCPProvider,
}

export function getProvider(type: IntegrationType): MCPIntegrationProvider | undefined {
  if (GOOGLE_STUB_TYPES.has(type) && import.meta.env.VITE_GOOGLE_OAUTH_READY !== 'true') {
    return undefined
  }
  return PROVIDERS[type]
}

export async function discoverTools(integration: MCPIntegration): Promise<MCPToolDefinition[]> {
  const provider = getProvider(integration.type)
  if (!provider) {
    throw new Error(
      `No provider registered for integration type: "${integration.type}". ` +
      `Add an adapter in src/mcp/providers/ and register it in PROVIDERS.`,
    )
  }
  const tools = await provider.listTools(integration)
  localMCPStorage.saveTools(integration.id, tools)
  return tools
}

export function getTools(integrationId?: string): MCPToolDefinition[] {
  const tools = localMCPStorage.listTools(integrationId)
  if (import.meta.env.VITE_GOOGLE_OAUTH_READY === 'true') return tools
  return tools.filter((t) => {
    const integration = localMCPStorage.getIntegration(t.integrationId)
    return !integration || !GOOGLE_STUB_TYPES.has(integration.type as string)
  })
}

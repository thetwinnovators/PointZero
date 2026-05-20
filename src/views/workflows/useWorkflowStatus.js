// src/views/workflows/useWorkflowStatus.js
// Derives live connection state for a workflow by checking useMCPIntegrations().

import { useMCPIntegrations } from '../../mcp/hooks/useMCPIntegrations.js'

// Workflow requiredIntegrations key -> MCPIntegration.type
const INTEGRATION_TYPE_MAP = {
  telegram:          'telegram',
  daemon:            'local',
  docker_mcp:        'docker-mcp',
  higgsfield:        'higgsfield',
  fal:               'fal',
  buffer:            'buffer',
  desktop_commander: 'desktop-commander',
}

const INTEGRATION_DISPLAY_NAME = {
  telegram:          'Telegram',
  daemon:            'Daemon',
  docker_mcp:        'Docker MCP',
  higgsfield:        'Higgsfield',
  fal:               'Fal.ai',
  buffer:            'Buffer',
  desktop_commander: 'Desktop Commander',
}

export function useWorkflowStatus(workflow) {
  const { integrations } = useMCPIntegrations()

  const required = workflow.requiredIntegrations ?? []

  if (required.length === 0) {
    return {
      connectionState: 'runnable',
      isRunnable: workflow.isRunnable ?? false,
      connectedCount: 0,
      totalRequired: 0,
      missingIntegrations: [],
    }
  }

  const missingKeys = required.filter((key) => {
    const type = INTEGRATION_TYPE_MAP[key] ?? key
    const integration = integrations.find((i) => i.type === type)
    return !integration || integration.status !== 'connected'
  })

  const connectedCount = required.length - missingKeys.length

  const connectionState =
    missingKeys.length === 0
      ? 'runnable'
      : connectedCount > 0
        ? 'degraded'
        : 'offline'

  return {
    connectionState,
    isRunnable: connectionState === 'runnable' && (workflow.isRunnable ?? false),
    connectedCount,
    totalRequired: required.length,
    missingIntegrations: missingKeys.map((k) => INTEGRATION_DISPLAY_NAME[k] ?? k),
  }
}
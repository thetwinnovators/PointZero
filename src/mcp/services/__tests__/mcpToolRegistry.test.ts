import { beforeEach, describe, expect, it, vi } from 'vitest'
import { discoverTools, getTools, getProvider } from '../mcpToolRegistry.js'
import { localMCPStorage } from '../../storage/localMCPStorage.js'
import type { MCPIntegration } from '../../types.js'

beforeEach(() => {
  localStorage.clear()
})

function makeIntegration(overrides: Partial<MCPIntegration> = {}): MCPIntegration {
  return {
    id: 'integ_telegram',
    type: 'telegram',
    name: 'Telegram',
    status: 'connected',
    updatedAt: new Date().toISOString(),
    ...overrides,
  }
}

describe('getProvider', () => {
  it('returns telegram provider', () => {
    const p = getProvider('telegram')
    expect(p).toBeDefined()
    expect(typeof p!.listTools).toBe('function')
    expect(typeof p!.executeTool).toBe('function')
    expect(typeof p!.testConnection).toBe('function')
  })

  it('returns figma provider', () => {
    const p = getProvider('figma')
    expect(p).toBeDefined()
    expect(typeof p!.listTools).toBe('function')
  })

  // Google providers are stub-gated — hidden until VITE_GOOGLE_OAUTH_READY=true
  it('returns undefined for google-docs when VITE_GOOGLE_OAUTH_READY is not set', () => {
    expect(getProvider('google-docs')).toBeUndefined()
  })

  it('returns undefined for google-drive when VITE_GOOGLE_OAUTH_READY is not set', () => {
    expect(getProvider('google-drive')).toBeUndefined()
  })

  it('returns undefined for gmail when VITE_GOOGLE_OAUTH_READY is not set', () => {
    expect(getProvider('gmail')).toBeUndefined()
  })

  it('returns undefined for google-calendar when VITE_GOOGLE_OAUTH_READY is not set', () => {
    expect(getProvider('google-calendar')).toBeUndefined()
  })

  it('exposes google providers when VITE_GOOGLE_OAUTH_READY=true', () => {
    vi.stubEnv('VITE_GOOGLE_OAUTH_READY', 'true')
    try {
      expect(getProvider('google-docs')).toBeDefined()
      expect(getProvider('google-drive')).toBeDefined()
      expect(getProvider('gmail')).toBeDefined()
      expect(getProvider('google-calendar')).toBeDefined()
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('returns undefined for types without a registered provider', () => {
    expect(getProvider('google-slides')).toBeUndefined()
    expect(getProvider('youtube')).toBeUndefined()
    expect(getProvider('instagram')).toBeUndefined()
    expect(getProvider('facebook')).toBeUndefined()
    expect(getProvider('higgsfield')).toBeUndefined()
  })
})

describe('discoverTools', () => {
  it('saves telegram tools to storage', async () => {
    const integration = makeIntegration()
    const tools = await discoverTools(integration)
    expect(tools.length).toBeGreaterThan(0)
    expect(tools.every((t) => t.integrationId === 'integ_telegram')).toBe(true)
    expect(localMCPStorage.listTools('integ_telegram')).toHaveLength(tools.length)
  })

  it('replaces tools on second discoverTools call (no duplicates)', async () => {
    const integration = makeIntegration()
    await discoverTools(integration)
    await discoverTools(integration)
    expect(localMCPStorage.listTools('integ_telegram')).toHaveLength(3) // 3 telegram tools
  })

  it('discovers correct tool count for non-stub providers', async () => {
    const cases: Array<{ id: string; type: MCPIntegration['type']; expectedCount: number }> = [
      { id: 'integ_telegram', type: 'telegram', expectedCount: 3 },
      { id: 'integ_figma',    type: 'figma',    expectedCount: 4 },
    ]
    for (const { id, type, expectedCount } of cases) {
      const tools = await discoverTools(makeIntegration({ id, type }))
      expect(tools).toHaveLength(expectedCount)
    }
  })

  it('throws for google stub providers when VITE_GOOGLE_OAUTH_READY is not set', async () => {
    const stubTypes = ['google-docs', 'google-drive', 'gmail', 'google-calendar'] as const
    for (const type of stubTypes) {
      await expect(
        discoverTools(makeIntegration({ id: `integ_${type.replace(/-/g, '_')}`, type })),
      ).rejects.toThrow(/no provider/i)
    }
  })

  it('throws when no provider registered for integration type', async () => {
    const integration = makeIntegration({ type: 'youtube' })
    await expect(discoverTools(integration)).rejects.toThrow(/no provider/i)
  })
})

describe('getTools', () => {
  it('returns all tools across non-stub integrations', async () => {
    await discoverTools(makeIntegration({ id: 'integ_telegram', type: 'telegram' }))
    await discoverTools(makeIntegration({ id: 'integ_figma',    type: 'figma' }))
    expect(getTools().length).toBe(7) // 3 telegram + 4 figma
  })

  it('filters by integrationId', async () => {
    await discoverTools(makeIntegration({ id: 'integ_telegram', type: 'telegram' }))
    await discoverTools(makeIntegration({ id: 'integ_figma',    type: 'figma' }))
    expect(getTools('integ_figma')).toHaveLength(4)
    expect(getTools('integ_telegram')).toHaveLength(3)
  })

  it('returns empty array for integration with no discovered tools', () => {
    expect(getTools('integ_unknown')).toHaveLength(0)
  })
})

// The simulated Claude connector (user, 2026-12-04).
import { describe, it, expect } from 'vitest'
import { toolsFor, setClaude, configFor, connectedNote, TOOL_FOR, TOOLS } from '../claudeConnector.js'

const kel = { id: 'tm_kela_1', name: 'Kel A.', role: 'view', colour: 1 }
const mat = { id: 'tm_matk_5', name: 'Mat K.', role: 'edit', colour: 5 }

describe('Claude connector', () => {
  it('gives Claude only the tools the account’s permission allows', () => {
    expect(toolsFor('view').map((t) => t.name)).toEqual(['list_projects', 'get_project', 'read_phase', 'search_project'])
    expect(toolsFor('comment').map((t) => t.name)).toContain('add_comment')
    expect(toolsFor('comment').map((t) => t.name)).not.toContain('update_card')
    expect(toolsFor('edit')).toHaveLength(TOOLS.length)
    expect(toolsFor('nonsense')).toEqual(toolsFor('view'))
  })

  it('connects and disconnects through one account only', () => {
    const on = setClaude([kel, mat], kel.id, true)
    expect(on[0].claude).toBe(true)
    expect(on[1].claude).toBeUndefined()
    const off = setClaude(on, kel.id, false)
    expect('claude' in off[0]).toBe(false)
  })

  it('describes the connection and the settings', () => {
    expect(connectedNote(kel)).toMatch(/^Through Kel A\.'s account, over MCP \(simulated\)\. Can view: list_projects/)
    expect(JSON.parse(configFor(kel)).mcpServers.pointzero.url).toBe('http://127.0.0.1:5180/mcp?account=tm_kela_1')
    for (const a of ['join', 'navigate', 'highlight', 'tap', 'edit']) expect(TOOLS.map((t) => t.name)).toContain(TOOL_FOR[a])
  })
})

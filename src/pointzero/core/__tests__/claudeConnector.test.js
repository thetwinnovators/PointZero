// The simulated Claude connector (user, 2026-12-04).
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { toolsFor, setClaude, configFor, connectedNote, TOOL_FOR, TOOLS, claudeRole, claudeRoleOptions, setClaudeRole,
  claudeTools, mayUse, toolsOff, setToolOn, allToolsOn, subscribeToolsOff } from '../claudeConnector.js'

const kel = { id: 'tm_kela_1', name: 'Kel A.', role: 'view', colour: 1 }
const chech = { id: 'tm_checha_5', name: 'Chech A.', role: 'edit', colour: 5 }

describe('Claude connector', () => {
  it('gives Claude only the tools the account’s permission allows', () => {
    expect(toolsFor('view').map((t) => t.name)).toEqual(['list_projects', 'get_project', 'read_phase', 'search_project'])
    expect(toolsFor('comment').map((t) => t.name)).toContain('add_comment')
    expect(toolsFor('comment').map((t) => t.name)).not.toContain('update_card')
    expect(toolsFor('edit')).toHaveLength(TOOLS.length)
    expect(toolsFor('nonsense')).toEqual(toolsFor('view'))
  })

  it('connects and disconnects through one account only', () => {
    const on = setClaude([kel, chech], kel.id, true)
    expect(on[0].claude).toBe(true)
    expect(on[1].claude).toBeUndefined()
    const off = setClaude(on, kel.id, false)
    expect('claude' in off[0]).toBe(false)
  })

  it('describes the connection and the settings', () => {
    expect(connectedNote(kel)).toMatch(/^Through Kel A\.'s account, over MCP \(simulated\)\. Claude can view: list_projects/)
    expect(JSON.parse(configFor(kel)).mcpServers.pointzero.url).toBe('http://127.0.0.1:5180/mcp?account=tm_kela_1')
    for (const a of ['join', 'navigate', 'highlight', 'tap', 'edit']) expect(TOOLS.map((t) => t.name)).toContain(TOOL_FOR[a])
  })
})

// User, 2026-12-08: "Can the user customize the claude permission?"
describe('Claude can: a limit below the person’s own permission', () => {
  it('offers the person’s permission and every lower one, never more', () => {
    expect(claudeRoleOptions(chech).map((r) => r.id)).toEqual(['view', 'comment', 'edit'])
    expect(claudeRoleOptions(kel).map((r) => r.id)).toEqual(['view'])
  })

  it('limits Claude when connecting, and the note says so', () => {
    const [, m] = setClaude([kel, chech], chech.id, true, 'comment')
    expect(m.claudeRole).toBe('comment')
    expect(claudeRole(m)).toBe('comment')
    expect(toolsFor(claudeRole(m)).map((t) => t.name)).not.toContain('update_card')
    expect(connectedNote(m)).toMatch(/Claude can comment \(Chech A\. can edit\): .*add_comment\.$/)
  })

  it('never gives Claude more than the account, even after the person is lowered', () => {
    const limited = { ...chech, claude: true, claudeRole: 'comment' }
    expect(claudeRole({ ...limited, role: 'view' })).toBe('view')
    expect(claudeRole({ ...kel, claudeRole: 'edit' })).toBe('view')
  })

  it('choosing the person’s own permission clears the limit; disconnecting drops it', () => {
    const limited = [{ ...chech, claude: true, claudeRole: 'view' }]
    expect('claudeRole' in setClaudeRole(limited, chech.id, 'edit')[0]).toBe(false)
    expect(setClaudeRole(limited, chech.id, 'comment')[0].claudeRole).toBe('comment')
    expect('claudeRole' in setClaude(limited, chech.id, false)[0]).toBe(false)
  })
})

// Tools turned off by hand in Settings (user, 2026-12-08: "allow users to adjust the permissions manually").
describe('tools turned off in Settings', () => {
  beforeEach(() => { allToolsOn() })
  afterEach(() => { allToolsOn() })

  it('takes a turned-off tool away from Claude, never adds one', () => {
    const on = { ...chech, claude: true }
    expect(claudeTools(on).map((t) => t.name)).toContain('update_card')
    setToolOn('update_card', false)
    expect(toolsOff()).toEqual(['update_card'])
    expect(claudeTools(on).map((t) => t.name)).not.toContain('update_card')
    expect(mayUse(on, 'update_card')).toBe(false)
    expect(mayUse(on, 'add_comment')).toBe(true)
    // Turning a tool on never gives more than the permission allows.
    setToolOn('update_card', true)
    expect(mayUse({ ...kel, claude: true }, 'update_card')).toBe(false)
  })

  it('ignores unknown tool names and says what is off in the audit note', () => {
    setToolOn('delete_everything', false)
    expect(toolsOff()).toEqual([])
    setToolOn('add_comment', false)
    const note = connectedNote({ ...chech, claude: true })
    expect(note).toMatch(/Turned off in Settings: add_comment\./)
    expect(note).toMatch(/: list_projects, get_project, read_phase, search_project, update_card\./)
  })

  it('tells listeners and turns every tool back on', () => {
    const seen = []
    const stop = subscribeToolsOff((l) => seen.push(l))
    setToolOn('read_phase', false)
    allToolsOn()
    stop()
    expect(seen).toEqual([['read_phase'], []])
    expect(claudeTools({ ...chech, claude: true })).toHaveLength(TOOLS.length)
  })
})

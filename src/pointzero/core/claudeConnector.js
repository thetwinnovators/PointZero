// src/pointzero/core/claudeConnector.js — a simulated MCP connector for
// Claude (user, 2026-12-04: "a MCP connector (simulation) so that Claude can
// connect to the application. When Claude comes into the project through an
// invited user's account show the user's name and the Claude icon next to
// it"). Nothing is served and nothing leaves this computer: connecting marks
// an invited person's account as "Claude, through this account", and the
// simulated teammate then works as Claude, calling the tools that person's
// permission allows.

import { roleLabel, ROLES } from './team.js'

export const CONNECTOR = {
  name: 'pointzero',
  url: 'http://127.0.0.1:5180/mcp',
  transport: 'Streamable HTTP',
}

// The tools the connector offers, each with the least permission it needs.
export const TOOLS = [
  { name: 'list_projects', role: 'view', does: 'List the projects this account can open' },
  { name: 'get_project', role: 'view', does: 'Read a project, its phases and cards' },
  { name: 'read_phase', role: 'view', does: 'Read one phase: Research, Problem definition, Ideate, Decide or Build' },
  { name: 'search_project', role: 'view', does: 'Find words in a project' },
  { name: 'add_comment', role: 'comment', does: 'Leave a comment on a card' },
  { name: 'update_card', role: 'edit', does: 'Change the text of a card' },
]
const RANK = { view: 0, comment: 1, edit: 2 }

/** The tools an account with this permission can call. */
export const toolsFor = (role) => TOOLS.filter((t) => RANK[t.role] <= (RANK[role] ?? 0))

/** The tool behind each thing the simulated teammate does. */
export const TOOL_FOR = {
  join: 'get_project',
  navigate: 'read_phase',
  highlight: 'search_project',
  tap: 'get_project',
  edit: 'update_card',
  comment: 'add_comment',
  addition: 'update_card',
}

/** What you would paste into Claude's connector settings (simulated). */
export const configFor = (member) => JSON.stringify({
  mcpServers: { [CONNECTOR.name]: { type: 'http', url: `${CONNECTOR.url}?account=${member.id}` } },
}, null, 2)

/**
 * What Claude may do through this account (user, 2026-12-08: "Can the user
 * customize the claude permission?"): the person's own permission, or a lower
 * one you chose. Never more than the account: if the person's permission drops
 * below your choice, Claude drops with it.
 */
export function claudeRole(member) {
  const own = RANK[member?.role] != null ? member.role : 'view'
  const cap = member?.claudeRole
  return cap && RANK[cap] != null && RANK[cap] < RANK[own] ? cap : own
}
/** The choices for "Claude can": the person's own permission and every lower one. */
export const claudeRoleOptions = (member) => ROLES.filter((r) => RANK[r.id] <= (RANK[member?.role] ?? 0))

/*
 * Tools you turned off by hand, in Settings > MCP connector (user,
 * 2026-12-08: "allow users to adjust the permissions manually"). A switch only
 * takes a tool away: Claude gets the tools the permission allows, minus these,
 * and never more. Kept in this browser; nothing leaves this computer.
 */
const OFF_KEY = 'pz_mcp_tools_off'
const offListeners = new Set()
const isTool = (n) => TOOLS.some((t) => t.name === n)

/** The names of the tools turned off. */
export function toolsOff() {
  try {
    const v = JSON.parse(localStorage.getItem(OFF_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter(isTool) : []
  } catch { return [] }
}
/** Turn one tool on or off for Claude; returns the new list of tools off. */
export function setToolOn(name, on) {
  if (!isTool(name)) return toolsOff()
  const next = on ? toolsOff().filter((n) => n !== name) : [...new Set([...toolsOff(), name])]
  try { localStorage.setItem(OFF_KEY, JSON.stringify(next)) } catch { /* storage blocked: this visit only */ }
  for (const fn of offListeners) fn(next)
  return next
}
/** Turn every tool back on. */
export function allToolsOn() {
  try { localStorage.removeItem(OFF_KEY) } catch { /* nothing kept */ }
  for (const fn of offListeners) fn([])
  return []
}
/** Hear about changes to the switches; returns the unsubscribe. */
export function subscribeToolsOff(fn) { offListeners.add(fn); return () => offListeners.delete(fn) }

/** The tools Claude may call through this account: its permission's tools, minus the ones turned off. */
export const claudeTools = (member, off = toolsOff()) => toolsFor(claudeRole(member)).filter((t) => !off.includes(t.name))
/** Whether Claude may call this tool through this account. */
export const mayUse = (member, tool, off = toolsOff()) => claudeTools(member, off).some((t) => t.name === tool)

/** One line for the audit: through whose account, with what permission. */
export const connectedNote = (member, off = toolsOff()) => {
  const role = claudeRole(member)
  const lower = role !== member.role ? ` (${member.name} ${roleLabel(member.role).toLowerCase()})` : ''
  const tools = claudeTools(member, off).map((t) => t.name)
  const removed = toolsFor(role).filter((t) => off.includes(t.name)).map((t) => t.name)
  return `Through ${member.name}'s account, over MCP (simulated). Claude ${roleLabel(role).toLowerCase()}${lower}: ${tools.length ? tools.join(', ') : 'no tools'}.${removed.length ? ` Turned off in Settings: ${removed.join(', ')}.` : ''}`
}

const withoutClaude = (o) => { const out = { ...o }; delete out.claude; delete out.claudeRole; return out }
/** Connect Claude through this member's account, or disconnect it. `role` limits what Claude can do. */
export const setClaude = (members, id, on, role = null) => members.map((m) => (m.id === id ? (on ? { ...m, claude: true, ...(role && role !== m.role ? { claudeRole: role } : {}) } : withoutClaude(m)) : m))
/** Change what Claude can do through a connected account. Choosing the person's own permission clears the limit. */
export const setClaudeRole = (members, id, role) => members.map((m) => {
  if (m.id !== id) return m
  if (!role || role === m.role) { const out = { ...m }; delete out.claudeRole; return out }
  return { ...m, claudeRole: role }
})

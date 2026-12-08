// src/pointzero/core/claudeConnector.js — a simulated MCP connector for
// Claude (user, 2026-12-04: "a MCP connector (simulation) so that Claude can
// connect to the application. When Claude comes into the project through an
// invited user's account show the user's name and the Claude icon next to
// it"). Nothing is served and nothing leaves this computer: connecting marks
// an invited person's account as "Claude, through this account", and the
// simulated teammate then works as Claude, calling the tools that person's
// permission allows.

import { roleLabel } from './team.js'

export const CONNECTOR = {
  name: 'pointzero',
  url: 'http://127.0.0.1:5180/mcp',
  transport: 'Streamable HTTP',
}

// The tools the connector offers, each with the least permission it needs.
export const TOOLS = [
  { name: 'list_projects', role: 'view', does: 'List the projects this account can open' },
  { name: 'get_project', role: 'view', does: 'Read a project, its phases and cards' },
  { name: 'read_phase', role: 'view', does: 'Read one phase: Define, Analyze, Decide or Build' },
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

/** One line for the audit: through whose account, with what permission. */
export const connectedNote = (member) =>
  `Through ${member.name}'s account, over MCP (simulated). ${roleLabel(member.role)}: ${toolsFor(member.role).map((t) => t.name).join(', ')}.`

const withoutClaude = (o) => { const out = { ...o }; delete out.claude; return out }
/** Connect Claude through this member's account, or disconnect it. */
export const setClaude = (members, id, on) => members.map((m) => (m.id === id ? (on ? { ...m, claude: true } : withoutClaude(m)) : m))

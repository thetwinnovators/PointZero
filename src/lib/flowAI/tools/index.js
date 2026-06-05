// src/lib/flowAI/tools/index.js
//
// Flow.AI cross-module tool registry (§3). Read-only, synchronous, deterministic
// reads of app state. This is the substance under the persona: §4 (grounded
// conversation), §5 (insights), and §9 (commands) all call runTool() so every
// claim Flow.AI makes traces back to real state instead of being invented.
//
// In DEV, every tool is also reachable at window.__flowAITools.<name>(args) for
// the §3 acceptance checks and manual grounding inspection.

import * as moneyFlow from './moneyFlow.js'
import * as profile from './profile.js'
import * as connections from './connections.js'
import * as plaid from './plaid.js'
import * as flowGlobe from './flowGlobe.js'
import * as flowAgent from './flowAgent.js'
import { SCHEMAS } from './schema.js'

// Cross-cutting: which view the user is on. Path-based so it is deterministic
// and needs no React context.
export function getCurrentView() {
  const path = typeof location !== 'undefined' ? location.pathname || '' : ''
  let view
  if (path.startsWith('/money-flow')) {
    const sub = path.slice('/money-flow'.length).replace(/^\//, '').split('/')[0] || 'dashboard'
    view = `money_flow:${sub}`
  } else if (path.startsWith('/money-flow')) {
    view = 'money_flow:v1'
  } else if (path.startsWith('/globe') || path.startsWith('/flow-globe')) {
    view = 'flow_globe'
  } else if (path.length > 1) {
    view = path.slice(1).replace(/\//g, ':')
  } else {
    view = 'home'
  }
  return { view, path }
}

const IMPLEMENTATIONS = {
  ...moneyFlow,
  ...profile,
  ...connections,
  ...plaid,
  ...flowGlobe,
  ...flowAgent,
  getCurrentView,
}

// Registry: only tools that have BOTH a schema and an implementation. Internal
// helpers (e.g. computeSafeToSpend) are intentionally excluded — no schema.
export const TOOLS = {}
for (const [name, meta] of Object.entries(SCHEMAS)) {
  const run = IMPLEMENTATIONS[name]
  if (typeof run === 'function') TOOLS[name] = { meta, run }
}

/** Metadata for every registered tool (for the §4 planner prompt). */
export function listTools() {
  return Object.values(TOOLS).map((t) => t.meta)
}

/** Whether a tool name is registered. */
export function hasTool(name) {
  return Boolean(TOOLS[name])
}

/**
 * Invoke a tool by name. Always returns a wrapper — never throws — so callers
 * can branch on ok without try/catch (§3.4: no tool throws on empty stores).
 * @returns {{ ok: true, name, data } | { ok: false, name, error }}
 */
export function runTool(name, args = {}) {
  const tool = TOOLS[name]
  if (!tool) return { ok: false, name, error: `unknown tool: ${name}` }
  try {
    return { ok: true, name, data: tool.run(args || {}) }
  } catch (e) {
    return { ok: false, name, error: String(e?.message || e) }
  }
}

// DEV-only direct access for acceptance checks + manual inspection. Each entry
// returns the tool's data directly (per §3 acceptance examples).
if (import.meta.env?.DEV && typeof window !== 'undefined') {
  const direct = {}
  for (const [name, tool] of Object.entries(TOOLS)) {
    direct[name] = (args) => tool.run(args || {})
  }
  direct.__list = listTools
  window.__flowAITools = direct
}

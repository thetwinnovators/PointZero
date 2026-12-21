// src/pointzero/core/claudeProtect.js: whether the simulated Claude MCP
// connector may read a client project (user, 2026-12-20: "make this feature
// optional to the user . They can turn it on or off in the settings"). With the
// protection on (the default), a client-discovery project is open to Claude only
// while Anonymize is on, and then only through the alias. With Anonymize off the
// project is blocked and any connected account is dropped. With the protection
// off, every project is open. Kept in this browser; nothing leaves this computer.

import { isClientProject, aliasOf } from './clientDiscovery.js'
import { setClaude } from './claudeConnector.js'

export const PROTECT_KEY = 'pz_mcp_protect_clients'
const listeners = new Set()

/** Whether client projects are protected from Claude. On unless switched off. */
export function protectClients() {
  try { return localStorage.getItem(PROTECT_KEY) !== 'off' } catch { return true }
}
/** Turn the protection on or off; returns the new value and tells subscribers. */
export function setProtectClients(on) {
  const next = !!on
  try { localStorage.setItem(PROTECT_KEY, next ? 'on' : 'off') } catch { /* storage blocked: this visit only */ }
  for (const fn of listeners) fn(next)
  return next
}
/** Hear about changes to the setting; returns the unsubscribe. */
export function subscribeProtect(fn) { listeners.add(fn); return () => listeners.delete(fn) }

/** Whether a project holds client material: a client-discovery project. */
export const holdsClientMaterial = (item) => isClientProject(item)

/** What Claude may do with a project: 'open', 'masked' (alias only) or 'blocked'. */
export function claudeAccess(item, { protect = protectClients() } = {}) {
  if (!protect || !holdsClientMaterial(item)) return 'open'
  return aliasOf(item) ? 'masked' : 'blocked'
}

/** Disconnect every Claude account when the project is blocked. `dropped` lists the members that were connected. */
export function dropBlockedClaude(item, members, { protect = protectClients() } = {}) {
  if (claudeAccess(item, { protect }) !== 'blocked') return { members, dropped: [] }
  const dropped = members.filter((m) => m.claude)
  if (!dropped.length) return { members, dropped }
  return { members: dropped.reduce((acc, m) => setClaude(acc, m.id, false), members), dropped }
}

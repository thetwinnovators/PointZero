// src/lib/flowAI/tools/connections.js
//
// Connection-status tools (§3 / §1.5). Reads the live cached status from the
// §1.5 connectionsStore (populated by the health loop) merged with the provider
// registry. Synchronous and read-only — the async health checks happen in the
// loop, these just read the latest snapshot.

import { all, get } from '../../connections/registry.js'
import { getConnection } from '../../connections/connectionsStore.js'

export const CONNECTION_SERVICES = all().map((p) => p.id)

function snapshot(p) {
  const live = getConnection(p.id)
  return {
    service: p.id,
    label: p.label,
    category: p.category,
    configured: p.isConfigured(),
    status: live?.status || 'unknown',
    detail: live?.detail || '',
    last_success: live?.last_success || null,
    last_checked: live?.last_checked || null,
  }
}

export function getConnectionStatus({ service } = {}) {
  if (!service) return { ok: false, reason: 'missing_service', services: CONNECTION_SERVICES }
  const p = get(service)
  if (!p) return { ok: false, reason: 'unknown_service', service, services: CONNECTION_SERVICES }
  return snapshot(p)
}

export function getAllConnections() {
  return { count: CONNECTION_SERVICES.length, connections: all().map(snapshot) }
}

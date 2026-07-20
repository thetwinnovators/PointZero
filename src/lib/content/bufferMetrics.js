// src/lib/content/bufferMetrics.js
//
// Best-effort, honest metrics fetch for ledger entries published via Buffer.
//
// Reality check (probed live 2026-07): the token FlowAgent currently holds is a
// new-generation Buffer "Public API" token, and the classic REST API at
// api.bufferapp.com/1 rejects it outright (401 "Public API tokens are not
// accepted for REST API access") — so per-update statistics are NOT reachable.
// This module therefore:
//   - probes availability with ONE read-only call (cached 10 min),
//   - reports the exact reason when stats are unavailable so the UI can say
//     "add metrics manually" instead of showing fake zeros,
//   - keeps the real fetch path in place for tokens that CAN read the classic
//     API (top 20 entries ≤30 days old, sequential — rate-limit friendly).
// Never fabricates numbers: an update with no statistics object stays unmeasured.

import { BUFFER_CONFIG } from '../bufferConfig.js'
import { getLedger, updateLedgerEntry, recomputeTiers, hasMetrics } from './publishLedger.js'

const BASE = '/api/buffer/1'
const MAX_PER_RUN = 20
const MAX_AGE_DAYS = 30
const PROBE_TTL_MS = 10 * 60 * 1000

async function bufferGet(path) {
  const key = BUFFER_CONFIG.key
  if (!key) return { status: 0, body: null, error: 'Buffer is not connected — add your Buffer access token in Connections → Buffer.' }
  const sep = path.includes('?') ? '&' : '?'
  try {
    const res = await fetch(`${BASE}${path}${sep}access_token=${encodeURIComponent(key)}`)
    const body = await res.json().catch(() => null)
    return { status: res.status, body, error: res.ok ? null : (body?.error || body?.message || `Buffer error (HTTP ${res.status})`) }
  } catch (e) {
    return { status: 0, body: null, error: e instanceof Error ? e.message : String(e) }
  }
}

let _probe = null // { at, available, reason }

/**
 * Can this proxy+token reach the Buffer classic API at all?
 * One read-only GET /profiles.json, cached for 10 minutes.
 * Returns { available: boolean, reason: string|null }.
 */
export async function checkBufferStatsAvailability({ force = false } = {}) {
  if (!BUFFER_CONFIG.key) {
    return { available: false, reason: 'No Buffer token connected.' }
  }
  if (!force && _probe && Date.now() - _probe.at < PROBE_TTL_MS) {
    return { available: _probe.available, reason: _probe.reason }
  }
  const res = await bufferGet('/profiles.json')
  const available = res.status === 200 && Array.isArray(res.body)
  const reason = available ? null : (res.error || `Buffer API unreachable (HTTP ${res.status})`)
  _probe = { at: Date.now(), available, reason }
  return { available, reason }
}

/** Test hook — clears the cached probe. */
export function _resetProbeCache() { _probe = null }

function extractMetrics(update) {
  const s = update?.statistics
  if (!s || typeof s !== 'object') return null
  const out = {}
  const likes    = s.likes ?? s.favorites
  const comments = s.comments ?? s.replies
  const clicks   = s.clicks
  const reach    = s.reach
  if (Number.isFinite(likes))    out.likes = likes
  if (Number.isFinite(comments)) out.comments = comments
  if (Number.isFinite(clicks))   out.clicks = clicks
  if (Number.isFinite(reach))    out.reach = reach
  return Object.keys(out).length > 0 ? out : null
}

/**
 * Pull stats for Buffer-published ledger entries ≤30 days old (max 20,
 * sequential). Recomputes tiers when anything changed.
 * Returns { available, reason, attempted, updated, noStats, failed }.
 */
export async function refreshMetrics() {
  const probe = await checkBufferStatsAvailability({ force: true })
  if (!probe.available) {
    return { available: false, reason: probe.reason, attempted: 0, updated: 0, noStats: 0, failed: 0 }
  }

  const cutoff = Date.now() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000
  const candidates = getLedger()
    .filter((e) => e.channel === 'buffer' && e.bufferUpdateId)
    .filter((e) => {
      const t = Date.parse(e.publishedAt)
      return Number.isFinite(t) && t >= cutoff
    })
    .slice(0, MAX_PER_RUN)

  let updated = 0
  let noStats = 0
  let failed = 0
  let lastError = null

  for (const entry of candidates) {
    // Sequential on purpose — Buffer's classic API rate limit is per-minute.
    const res = await bufferGet(`/updates/${encodeURIComponent(entry.bufferUpdateId)}.json`)
    if (res.status !== 200 || !res.body) {
      failed += 1
      lastError = res.error || lastError
      continue
    }
    const metrics = extractMetrics(res.body)
    if (!metrics) {
      noStats += 1 // update exists but exposes no statistics — leave unmeasured
      continue
    }
    updateLedgerEntry(entry.id, {
      metrics: { ...entry.metrics, ...metrics, fetchedAt: new Date().toISOString(), source: 'buffer' },
    })
    updated += 1
  }

  if (updated > 0) recomputeTiers()

  return {
    available: true,
    reason: failed > 0 && updated === 0 && candidates.length > 0 ? lastError : null,
    attempted: candidates.length,
    updated,
    noStats,
    failed,
  }
}

/** Count of ledger entries that carry at least one real metric. */
export function measuredCount() {
  return getLedger().filter(hasMetrics).length
}

// src/lib/sync/sharedSync.js
// Shared KB sync client — pushes/pulls records tagged { shared: true } to/from
// a Cloudflare Worker + D1 database. Requires three env vars in .env.local:
//   VITE_SHARE_WORKER_URL  — e.g. https://flowagent-shared-kb.your-name.workers.dev
//   VITE_SHARE_SECRET      — shared HMAC secret (same on both instances)
//   VITE_INSTANCE_ID       — e.g. 'jeno' or 'brother'
// If VITE_SHARE_WORKER_URL is not set, all functions are no-ops.

import { emitSyncEvent, SyncEvent, onSyncEvent } from './syncStatus.bus.js'

const WORKER_URL = import.meta.env.VITE_SHARE_WORKER_URL
const SECRET     = import.meta.env.VITE_SHARE_SECRET
const INSTANCE   = import.meta.env.VITE_INSTANCE_ID || 'local'

const SLICES = {
  topics:         'userTopics',
  documents:      'documents',
  manual_content: 'manualContent',
  memory_entries: 'memoryEntries',
  briefs:         'briefs',
}

async function sign(body) {
  if (!SECRET) return {}
  const ts = String(Date.now())
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body + ts))
  const hex = [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('')
  return { 'x-sig': hex, 'x-ts': ts }
}

// ── Presence ──────────────────────────────────────────────────────────────────

/** Upsert this instance's last-seen timestamp in the worker. */
export async function heartbeat() {
  if (!WORKER_URL || !SECRET) return
  const body = JSON.stringify({ label: INSTANCE })
  const headers = {
    'Content-Type': 'application/json',
    'x-instance': INSTANCE,
    ...(await sign(body)),
  }
  try {
    await fetch(`${WORKER_URL}/heartbeat`, { method: 'POST', body, headers })
  } catch (e) {
    console.warn('[sharedSync] heartbeat failed', e)
  }
}

/** Fetch peer presence records (excludes this instance). */
export async function fetchPresence() {
  if (!WORKER_URL || !SECRET) return []
  const headers = { 'x-instance': INSTANCE, ...(await sign('')) }
  try {
    const res = await fetch(`${WORKER_URL}/presence`, { headers })
    if (!res.ok) return []
    const { peers } = await res.json()
    return (peers || []).filter(p => p.instance !== INSTANCE)
  } catch {
    return []
  }
}

// ── Push ──────────────────────────────────────────────────────────────────────

export async function pushShared(state) {
  if (!WORKER_URL) { emitSyncEvent(SyncEvent.SKIPPED); return { ok: true, skipped: true } }
  if (!SECRET) {
    console.warn('[sharedSync] VITE_SHARE_SECRET is not set — skipping sync')
    emitSyncEvent(SyncEvent.SKIPPED)
    return { ok: true, skipped: true }
  }
  const records = {}
  for (const [table, slice] of Object.entries(SLICES)) {
    const rows = Object.values(state[slice] || {})
      .filter(r => r?.shared === true)
      .map(r => ({
        id:         r.id,
        instance:   INSTANCE,
        data:       r,
        updated_at: r.updatedAt || Date.now(),
        deleted:    r.deleted ? 1 : 0,
      }))
    if (rows.length) records[table] = rows
  }
  if (!Object.keys(records).length) return { ok: true, skipped: true }
  const body = JSON.stringify({ records })
  const headers = { 'Content-Type': 'application/json', 'x-instance': INSTANCE, ...(await sign(body)) }
  emitSyncEvent(SyncEvent.PUSH_START)
  try {
    const res = await fetch(`${WORKER_URL}/push`, { method: 'POST', body, headers })
    const json = await res.json()
    emitSyncEvent(SyncEvent.PUSH_OK, json)
    return json
  } catch (e) {
    emitSyncEvent(SyncEvent.PUSH_ERROR, e)
    throw e
  }
}

export async function pullShared(setState) {
  if (!WORKER_URL) { emitSyncEvent(SyncEvent.SKIPPED); return { ok: true, skipped: true } }
  if (!SECRET) {
    console.warn('[sharedSync] VITE_SHARE_SECRET is not set — skipping sync')
    emitSyncEvent(SyncEvent.SKIPPED)
    return { ok: true, skipped: true }
  }
  const lastPullKey = `share_lastPull_${INSTANCE}`
  const lastPullAt = Number(localStorage.getItem(lastPullKey) || 0)
  const headers = { 'x-instance': INSTANCE, ...(await sign('')) }
  emitSyncEvent(SyncEvent.PULL_START)
  try {
    const res = await fetch(`${WORKER_URL}/pull?since=${lastPullAt}`, { headers })
    if (!res.ok) {
      emitSyncEvent(SyncEvent.PULL_ERROR, { status: res.status })
      return { error: `HTTP ${res.status}` }
    }
    const { records, serverTime } = await res.json()
    setState(prev => {
      const next = { ...prev }
      for (const [table, slice] of Object.entries(SLICES)) {
        const incoming = records[table] || []
        const merged   = { ...(next[slice] || {}) }
        for (const row of incoming) {
          if (row.deleted) { delete merged[row.id]; continue }
          let parsed
          try { parsed = typeof row.data === 'string' ? JSON.parse(row.data) : row.data }
          catch { continue }
          const existing = merged[row.id]
          if (!existing || (existing.updatedAt || 0) < row.updated_at) {
            merged[row.id] = { ...parsed, shared: true, _fromInstance: row.instance }
          }
        }
        next[slice] = merged
      }
      return next
    })
    localStorage.setItem(lastPullKey, String(serverTime))
    emitSyncEvent(SyncEvent.PULL_OK, { serverTime })
    return { ok: true }
  } catch (e) {
    emitSyncEvent(SyncEvent.PULL_ERROR, e)
    throw e
  }
}

export function startSharedSyncLoop(getState, setState, intervalMs = 30_000) {
  if (!WORKER_URL) return () => {}
  let timer = null

  const tick = async () => {
    clearTimeout(timer)
    // Heartbeat first — lets peers see we're online even if push/pull has nothing to sync
    try { await heartbeat() }            catch (e) { console.warn('[sharedSync] heartbeat failed', e) }
    try { await pushShared(getState()) } catch (e) { console.warn('[sharedSync] push failed', e) }
    try { await pullShared(setState) }   catch (e) { console.warn('[sharedSync] pull failed', e) }
    // Broadcast peer presence so the UI can show who's online
    try {
      const peers = await fetchPresence()
      emitSyncEvent(SyncEvent.PRESENCE_UPDATE, peers)
    } catch (e) { console.warn('[sharedSync] presence failed', e) }
    timer = setTimeout(tick, intervalMs)
  }

  tick()

  // Allow the SyncStatus pill to trigger an immediate retry
  const unsubRetry = onSyncEvent((event) => {
    if (event === SyncEvent.RETRY) tick()
  })

  return () => {
    clearTimeout(timer)
    unsubRetry()
  }
}

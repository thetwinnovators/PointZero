// src/lib/sync/sharedSync.js
// Shared KB sync client — pushes/pulls records to/from a Cloudflare Worker + D1
// database. Requires env vars in .env.local:
//   VITE_SHARE_WORKER_URL  — e.g. https://flowagent-shared-kb.your-name.workers.dev
//   VITE_SHARE_SECRET      — shared HMAC secret (same on both instances)
//   VITE_INSTANCE_ID       — legacy default identity; the user-chosen username in
//                            shareIdentity.js now takes over as the x-instance.
// If VITE_SHARE_WORKER_URL is not set, all functions are no-ops.

import { emitSyncEvent, SyncEvent, onSyncEvent } from './syncStatus.bus.js'
import { getUsername } from './shareIdentity.js'

const WORKER_URL = import.meta.env.VITE_SHARE_WORKER_URL
const SECRET     = import.meta.env.VITE_SHARE_SECRET

/** Current sync identity — the user's chosen username (call-time, so renames take effect). */
export function getInstance() {
  return getUsername()
}

const SLICES = {
  topics:         'userTopics',
  documents:      'documents',
  manual_content: 'manualContent',
  memory_entries: 'memoryEntries',
  briefs:         'briefs',
}

// slice name (store) -> worker table name
const SLICE_TO_TABLE = {
  userTopics:    'topics',
  documents:     'documents',
  manualContent: 'manual_content',
  memoryEntries: 'memory_entries',
  briefs:        'briefs',
}

/**
 * Build one explicit-share record for a single item addressed to `recipient`
 * ('all' or a username). The composite id keeps shares of the same item to
 * different people from colliding on the (table_name, id) primary key.
 */
export function buildShareRecord(item, sliceName, recipient, instance) {
  const table = SLICE_TO_TABLE[sliceName]
  if (!table) throw new Error(`unknown slice for sharing: ${sliceName}`)
  return {
    table,
    record: {
      id:         `${item.id}__${recipient}`,
      instance,
      data:       item,
      updated_at: Date.now(),
      deleted:    0,
      recipient,
    },
  }
}

/**
 * Turn a worker /pull payload into new inbox entries. Pure: returns only the
 * NEW pending entries (keyed by share-record id). Skips my own shares and any
 * record already present in the inbox (so accepted/dismissed never reappear).
 */
export function routeIncomingToInbox(recordsByTable, { me, existingInbox = {} }) {
  const out = {}
  for (const [table, slice] of Object.entries(SLICES)) {
    for (const row of (recordsByTable[table] || [])) {
      if (row.deleted) continue
      if (row.instance === me) continue
      if (existingInbox[row.id]) continue
      let parsed
      try { parsed = typeof row.data === 'string' ? JSON.parse(row.data) : row.data }
      catch { continue }
      out[row.id] = {
        id:         row.id,
        table:      slice,
        sender:     row.instance,
        data:       parsed,
        realId:     parsed.id,
        receivedAt: Date.now(),
        status:     'pending',
      }
    }
  }
  return out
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
  const INSTANCE = getInstance()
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
  const INSTANCE = getInstance()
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
  const INSTANCE = getInstance()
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

/**
 * Explicitly share one item with a recipient ('all' or a username).
 * Independent of the legacy bulk "sweep everything tagged shared" path.
 * Returns { ok, error? }. On failure the caller surfaces a retry message.
 */
export async function shareItem(item, sliceName, recipient) {
  const wurl = import.meta.env.VITE_SHARE_WORKER_URL
  const secret = import.meta.env.VITE_SHARE_SECRET
  if (!wurl || !secret) return { ok: false, error: 'sharing not configured' }
  const instance = getInstance()
  const { table, record } = buildShareRecord(item, sliceName, recipient, instance)
  const body = JSON.stringify({ records: { [table]: [record] } })
  const headers = { 'Content-Type': 'application/json', 'x-instance': instance, ...(await sign(body)) }
  try {
    const res = await fetch(`${wurl}/push`, { method: 'POST', body, headers })
    if (!res.ok) return { ok: false, error: `worker ${res.status}` }
    await res.json().catch(() => ({}))
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e?.message || 'network error' }
  }
}

export async function pullShared(setState) {
  if (!WORKER_URL) { emitSyncEvent(SyncEvent.SKIPPED); return { ok: true, skipped: true } }
  if (!SECRET) {
    console.warn('[sharedSync] VITE_SHARE_SECRET is not set — skipping sync')
    emitSyncEvent(SyncEvent.SKIPPED)
    return { ok: true, skipped: true }
  }
  const INSTANCE = getInstance()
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
    // Approval-inbox model: incoming shares route to inboxShares as pending
    // (not auto-merged into the library). The user accepts/dismisses them.
    setState(prev => {
      const newEntries = routeIncomingToInbox(records, { me: INSTANCE, existingInbox: prev.inboxShares || {} })
      if (!Object.keys(newEntries).length) return prev
      return { ...prev, inboxShares: { ...(prev.inboxShares || {}), ...newEntries } }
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

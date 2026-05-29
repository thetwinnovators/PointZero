// src/lib/sync/sharedSync.js
// Shared KB sync client — pushes/pulls records tagged { shared: true } to/from
// a Cloudflare Worker + D1 database. Requires three env vars in .env.local:
//   VITE_SHARE_WORKER_URL  — e.g. https://flowagent-shared-kb.your-name.workers.dev
//   VITE_SHARE_SECRET      — shared HMAC secret (same on both instances)
//   VITE_INSTANCE_ID       — e.g. 'jeno' or 'brother'
// If VITE_SHARE_WORKER_URL is not set, all functions are no-ops.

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

export async function pushShared(state) {
  if (!WORKER_URL) return { ok: true, skipped: true }
  if (!SECRET) {
    console.warn('[sharedSync] VITE_SHARE_SECRET is not set — skipping sync')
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
  const headers = { 'Content-Type': 'application/json', ...(await sign(body)) }
  const res = await fetch(`${WORKER_URL}/push`, { method: 'POST', body, headers })
  return res.json()
}

export async function pullShared(setState) {
  if (!WORKER_URL) return { ok: true, skipped: true }
  if (!SECRET) {
    console.warn('[sharedSync] VITE_SHARE_SECRET is not set — skipping sync')
    return { ok: true, skipped: true }
  }
  const lastPullKey = `share_lastPull_${INSTANCE}`
  const lastPullAt = Number(localStorage.getItem(lastPullKey) || 0)
  const headers = await sign('')
  const res = await fetch(`${WORKER_URL}/pull?since=${lastPullAt}`, { headers })
  if (!res.ok) return { error: `HTTP ${res.status}` }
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
  return { ok: true }
}

export function startSharedSyncLoop(getState, setState, intervalMs = 30_000) {
  if (!WORKER_URL) return () => {}
  let timer = null
  const tick = async () => {
    try { await pushShared(getState()) } catch (e) { console.warn('[sharedSync] push failed', e) }
    try { await pullShared(setState) }   catch (e) { console.warn('[sharedSync] pull failed', e) }
    timer = setTimeout(tick, intervalMs)
  }
  tick()
  return () => clearTimeout(timer)
}

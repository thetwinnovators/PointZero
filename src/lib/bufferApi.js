// src/lib/bufferApi.js
//
// Buffer (classic) API client. Routed through the /api/buffer dev proxy added in
// vite-plugin-daemon-info.js so calls aren't blocked by browser CORS. Auth uses
// the access_token param (Buffer classic API); the token comes from bufferConfig
// (hydrated at startup from ~/.flowagent/connections.json or VITE_BUFFER_API_KEY).
//
// This is the real execution path behind the Buffer agent tools — get_profiles,
// get_pending_queue, schedule_post, publish_now, delete_post.

import { BUFFER_CONFIG } from './bufferConfig.js'

const BASE = '/api/buffer/1'

function requireKey() {
  if (!BUFFER_CONFIG.key) {
    throw new Error('Buffer is not connected — add your Buffer access token in Connections → Buffer.')
  }
  return BUFFER_CONFIG.key
}

async function bufferGet(path) {
  const key = requireKey()
  const sep = path.includes('?') ? '&' : '?'
  const res = await fetch(`${BASE}${path}${sep}access_token=${encodeURIComponent(key)}`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || data?.message || `Buffer error (HTTP ${res.status})`)
  return data
}

async function bufferPost(path, params) {
  const key = requireKey()
  const body = new URLSearchParams()
  body.set('access_token', key)
  for (const [k, v] of Object.entries(params || {})) {
    if (Array.isArray(v)) v.forEach((item) => body.append(k, String(item)))
    else if (v != null) body.set(k, String(v))
  }
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || data?.message || `Buffer error (HTTP ${res.status})`)
  return data
}

async function firstProfileId() {
  const profiles = await bufferApi.getProfiles()
  const id = profiles[0]?.id
  if (!id) throw new Error('No Buffer profile found — connect a social account in Buffer first.')
  return id
}

export const bufferApi = {
  /** Connected social profiles with their pending/sent counts. */
  async getProfiles() {
    const profiles = await bufferGet('/profiles.json')
    return (Array.isArray(profiles) ? profiles : []).map((p) => ({
      id:       p.id ?? p._id,
      service:  p.service,
      username: p.formatted_username || p.service_username || p.service,
      pending:  p.counts?.pending ?? null,
      sent:     p.counts?.sent ?? null,
    }))
  },

  /** Scheduled (pending) posts for a profile (defaults to the first profile). */
  async getPendingQueue(profileId) {
    const pid = profileId || (await firstProfileId())
    const data = await bufferGet(`/profiles/${encodeURIComponent(pid)}/updates/pending.json`)
    return {
      profileId: pid,
      total:     data?.total ?? (data?.updates?.length ?? 0),
      posts: (data?.updates ?? []).map((u) => ({
        id:          u.id,
        text:        u.text,
        scheduledAt: u.scheduled_at || u.due_at || null,
        status:      u.status,
      })),
    }
  },

  /** Add a post to the queue (optionally at a specific ISO/unix time). */
  async schedulePost({ profileId, text, scheduledAt } = {}) {
    if (!text || !String(text).trim()) throw new Error('Post text is required.')
    const pid = profileId || (await firstProfileId())
    const params = { 'profile_ids[]': pid, text }
    if (scheduledAt) params.scheduled_at = scheduledAt
    const data = await bufferPost('/updates/create.json', params)
    return { success: data?.success ?? true, buffered: data?.buffer_count ?? null, updates: data?.updates ?? [] }
  },

  /** Publish a post immediately, bypassing the queue. */
  async publishNow({ profileId, text } = {}) {
    if (!text || !String(text).trim()) throw new Error('Post text is required.')
    const pid = profileId || (await firstProfileId())
    const data = await bufferPost('/updates/create.json', { 'profile_ids[]': pid, text, now: 'true' })
    return { success: data?.success ?? true, updates: data?.updates ?? [] }
  },

  /** Remove a pending post from the queue by its update id. */
  async deletePost({ updateId } = {}) {
    if (!updateId) throw new Error('A post id is required to delete a queued post.')
    const data = await bufferPost(`/updates/${encodeURIComponent(updateId)}/destroy.json`, {})
    return { success: data?.success ?? true }
  },
}

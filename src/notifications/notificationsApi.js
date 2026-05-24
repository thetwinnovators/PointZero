// src/notifications/notificationsApi.js
const BASE = '/api/daemon-proxy/notifications'

let _tokenCache = null
async function getToken() {
  if (_tokenCache) return _tokenCache
  const r = await fetch('/api/daemon/info')
  if (!r.ok) return ''
  const info = await r.json()
  _tokenCache = info.token ?? ''
  return _tokenCache
}

async function call(path, opts = {}) {
  const { method = 'GET', body, query } = opts
  const url = query
    ? `${BASE}${path}?${new URLSearchParams(Object.fromEntries(Object.entries(query).filter(([, v]) => v != null))).toString()}`
    : `${BASE}${path}`
  const rawBody = body ? JSON.stringify(body) : undefined
  const contentHeader = body ? { 'content-type': 'application/json' } : {}

  async function attempt() {
    const token = await getToken()
    const headers = { ...contentHeader }
    if (token) headers['authorization'] = `Bearer ${token}`
    return fetch(url, { method, headers, body: rawBody })
  }

  let res = await attempt()

  // Daemon restarted and issued a new token — clear cache and retry once.
  if (res.status === 401) {
    _tokenCache = null
    res = await attempt()
  }

  if (!res.ok) throw new Error(`notifications ${path}: HTTP ${res.status}`)
  // 204 No Content or empty body — return empty object instead of throwing a JSON parse error
  const ct = res.headers.get('content-type') ?? ''
  if (res.status === 204 || !ct.includes('json')) return {}
  return res.json()
}

// Alerts
export const getUnreadCount  = () => call('/alerts/unread-count')
export const listAlerts      = (q = {}) => call('/alerts', { query: q })
export const getAlert        = (id)  => call(`/alerts/${id}`)
export const markRead        = (id)  => call(`/alerts/${id}/read`, { method: 'PATCH' })
export const markAllRead     = ()    => call('/alerts/read-all', { method: 'POST' })
export const deleteAlert     = (id)  => call(`/alerts/${id}`, { method: 'DELETE' })
export const deleteAllAlerts = ()    => call('/alerts',       { method: 'DELETE' })

// Emit (browser-originated events)
export const emit = (payload) => call('/emit', { method: 'POST', body: payload })

// Preferences
export const getPreferences = () => call('/preferences')
export const updatePolicy   = (patch) => call('/preferences/policy', { method: 'PUT', body: patch })
export const upsertEventPreference = (pref) =>
  call(`/preferences/events/${pref.eventType}`, { method: 'PUT', body: pref })

// Channels
export const getChannels           = ()              => call('/channels')
export const updateChannel         = (type, patch)   => call(`/channels/${type}`, { method: 'PUT', body: patch })
export const testChannel           = (type)          => call(`/channels/${type}/test`, { method: 'POST' })
export const testChannelEphemeral  = (type, config)  => call(`/channels/${type}/test-ephemeral`, { method: 'POST', body: config })

// Delivery log
export const listDeliveries = (q = {}) => call('/deliveries', { query: q })

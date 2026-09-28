// src/flow-globe/liveSky/liveSkyApi.js
// Thin client for the daemon's /live-sky/* endpoints.
// Follows the same pattern as globeApi.js.

const BASE = '/api/daemon-proxy/live-sky'

let _tokenCache = null
async function getToken() {
  if (_tokenCache) return _tokenCache
  try {
    const r = await fetch('/api/daemon/info')
    if (!r.ok) return ''
    const info = await r.json()
    _tokenCache = info.token ?? ''
    return _tokenCache
  } catch { return '' }
}

async function call(path, opts = {}) {
  const { method = 'GET', body } = opts
  const token = await getToken()
  const headers = { ...(body ? { 'content-type': 'application/json' } : {}) }
  if (token) headers['authorization'] = `Bearer ${token}`

  let res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })

  if (res.status === 401) {
    _tokenCache = null
    const t2 = await getToken()
    headers['authorization'] = `Bearer ${t2}`
    res = await fetch(`${BASE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined })
  }

  if (!res.ok) throw new Error(`liveSkyApi ${path}: HTTP ${res.status}`)
  if (res.status === 204) return {}
  return res.json()
}

/** Returns { flights: ScoredFlight[], updatedAt: string } */
// Sends the browser's own saved routes, places and watches, because that is
// where they live — the daemon has tables of the same name that nothing fills.
// Called with nothing, it falls back to the daemon's store, which is what a
// background caller wants.
export const getFlights    = (saved)               => (saved
  ? call('/flights', { method: 'POST', body: saved })
  : call('/flights'))
export const getTracked    = ()                    => call('/tracked')
export const addTracked    = (callsign, label)     => call('/track', { method: 'POST', body: { callsign, label } })
export const removeTracked = (callsign)            => call(`/track/${callsign}`, { method: 'DELETE' })
export const getSetting    = (key)                 => call(`/settings/${key}`)
export const setSetting    = (key, value)          => call(`/settings/${key}`, { method: 'PUT', body: { value } })

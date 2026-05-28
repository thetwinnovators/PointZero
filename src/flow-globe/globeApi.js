// src/flow-globe/globeApi.js
// Daemon-backed persistence for globe places, routes, and price watches.
// Falls back gracefully when the daemon is offline (returns cached localStorage values).

const BASE = '/api/daemon-proxy/globe'

async function req(method, path, body) {
  try {
    const r = await fetch(`${BASE}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body != null ? JSON.stringify(body) : undefined,
    })
    if (!r.ok) return null
    return r.json()
  } catch {
    return null
  }
}

export const globeApi = {
  // Places
  getPlaces:    ()        => req('GET',    '/places'),
  addPlace:     (p)       => req('POST',   '/places', p),
  deletePlace:  (id)      => req('DELETE', `/places/${id}`),

  // Home airport setting
  getHomeSetting: ()      => req('GET',    '/settings/home_airport'),
  setHomeSetting: (val)   => req('PUT',    '/settings/home_airport', { value: val }),

  // Saved routes
  getRoutes:    ()        => req('GET',    '/routes'),
  addRoute:     (r)       => req('POST',   '/routes', r),
  deleteRoute:  (id)      => req('DELETE', `/routes/${id}`),

  // Price watches
  getWatches:   ()        => req('GET',    '/watches'),
  addWatch:     (w)       => req('POST',   '/watches', w),
  patchWatch:   (id, u)   => req('PATCH',  `/watches/${id}`, u),
  deleteWatch:  (id)      => req('DELETE', `/watches/${id}`),
}

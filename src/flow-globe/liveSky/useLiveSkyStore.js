// src/flow-globe/liveSky/useLiveSkyStore.js
// Self-contained store for Live Sky mode — polling loop, flights state, filter state.
// Does NOT use the global flowagent.v1 store (live data is ephemeral, not persisted).

import { useState, useEffect, useRef, useCallback } from 'react'
import * as api from './liveSkyApi.js'

const DEFAULT_REFRESH_MS = 30_000

// ── Airport city-name lookup from existing airportData ───────────────────────
// We resolve city names for destination IATA codes on the frontend
// to avoid shipping the whole DB to the daemon.
let _airportDataCache = null
async function getAirportCity(iata) {
  if (!iata) return null
  if (!_airportDataCache) {
    try {
      const { AIRPORTS } = await import('../airportData.js')
      _airportDataCache = AIRPORTS ?? []
    } catch { _airportDataCache = [] }
  }
  const found = _airportDataCache.find(a => a.iata === iata)
  return found ? `${found.name}` : iata
}

// ── Enrich destCity on the frontend ─────────────────────────────────────────
async function enrichFlights(flights) {
  return Promise.all(flights.map(async f => ({
    ...f,
    destCity: f.destCity ?? (f.destination ? await getAirportCity(f.destination) : null),
  })))
}

// ── useLiveSkyStore hook ─────────────────────────────────────────────────────

export function useLiveSkyStore() {
  const [enabled,     setEnabled    ] = useState(false)
  const [flights,     setFlights    ] = useState([])
  const [lastUpdated, setLastUpdated] = useState(null)
  const [loading,     setLoading    ] = useState(false)
  const [error,       setError      ] = useState(null)
  const [filters, setFilters] = useState({
    routes:  true,
    places:  true,
    alerts:  true,
    nearby:  true,
  })
  const [trackedCallsigns, setTrackedCallsigns] = useState([])
  const [expandedId,        setExpandedId      ] = useState(null)
  const [trackInput,        setTrackInput      ] = useState('')

  const pollRef    = useRef(null)
  const refreshRef = useRef(null)  // stable reference for the poll function

  // ── Fetch + enrich ──────────────────────────────────────────────────────────
  const fetchFlights = useCallback(async () => {
    if (loading) return
    setLoading(true)
    setError(null)
    try {
      const { flights: raw } = await api.getFlights()
      const enriched = await enrichFlights(raw ?? [])
      setFlights(enriched)
      setLastUpdated(new Date().toISOString())
    } catch (err) {
      setError(err?.message ?? 'Failed to fetch live flights')
    } finally {
      setLoading(false)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  refreshRef.current = fetchFlights

  // ── Polling loop — starts when enabled, stops when disabled ─────────────────
  useEffect(() => {
    if (!enabled) {
      clearInterval(pollRef.current)
      setFlights([])
      setLastUpdated(null)
      setError(null)
      return
    }

    refreshRef.current()  // immediate first fetch

    pollRef.current = setInterval(() => {
      refreshRef.current()
    }, DEFAULT_REFRESH_MS)

    return () => clearInterval(pollRef.current)
  }, [enabled])

  // ── Load tracked callsigns when enabled ─────────────────────────────────────
  useEffect(() => {
    if (!enabled) return
    api.getTracked().then(rows => setTrackedCallsigns(rows ?? [])).catch(() => {})
  }, [enabled])

  // ── Actions ─────────────────────────────────────────────────────────────────

  const toggle = useCallback(() => setEnabled(v => !v), [])

  const toggleFilter = useCallback((key) => {
    setFilters(f => ({ ...f, [key]: !f[key] }))
  }, [])

  const trackFlight = useCallback(async (callsign, label) => {
    if (!callsign.trim()) return
    await api.addTracked(callsign.trim().toUpperCase(), label)
    setTrackedCallsigns(prev => [...prev.filter(t => t.callsign !== callsign.toUpperCase()),
      { callsign: callsign.toUpperCase(), addedAt: new Date().toISOString(), label: label ?? null }])
    refreshRef.current()
  }, [])

  const untrackFlight = useCallback(async (callsign) => {
    await api.removeTracked(callsign)
    setTrackedCallsigns(prev => prev.filter(t => t.callsign !== callsign))
    refreshRef.current()
  }, [])

  // ── Client-side filter application ──────────────────────────────────────────
  const filteredFlights = flights.filter(f => {
    if (f.matchType === 'tracked') return true  // always show manually tracked
    if (f.matchType === 'route'         && !filters.routes)  return false
    if (f.matchType === 'place'         && !filters.places)  return false
    if (f.matchType === 'place_nearby'  && !filters.nearby)  return false
    if (f.matchType === 'alert'         && !filters.alerts)  return false
    return true
  })

  // ── Group by match type for the panel ───────────────────────────────────────
  const grouped = {
    tracked:     filteredFlights.filter(f => f.matchType === 'tracked'),
    places:      filteredFlights.filter(f => f.matchType === 'place' || f.matchType === 'place_nearby'),
    routes:      filteredFlights.filter(f => f.matchType === 'route'),
    alerts:      filteredFlights.filter(f => f.matchType === 'alert'),
  }

  return {
    enabled, toggle,
    flights: filteredFlights,
    grouped,
    loading, error,
    lastUpdated,
    filters, toggleFilter,
    trackedCallsigns,
    trackFlight, untrackFlight,
    expandedId, setExpandedId,
    trackInput,  setTrackInput,
    refresh: () => refreshRef.current(),
  }
}

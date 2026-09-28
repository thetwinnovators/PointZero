// src/flow-globe/liveSky/useLiveSkyStore.js
// Self-contained store for Live Sky mode — polling loop, flights state, filter state.
// Does NOT use the global flowagent.v1 store (live data is ephemeral, not persisted).

import { useState, useEffect, useRef, useCallback } from 'react'
import * as api from './liveSkyApi.js'
import { getState } from '../../store/useStore.js'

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
  const [focusCallsign,     setFocusCallsign   ] = useState(null)  // single-flight focus (flight-number track)
  const [displayLimit,      setDisplayLimitRaw ] = useState(() => {
    try { return Math.max(1, parseInt(localStorage.getItem('liveSky.displayLimit') ?? '25') || 25) }
    catch { return 25 }
  })

  const pollRef    = useRef(null)
  const refreshRef = useRef(null)  // stable reference for the poll function

  // ── Fetch + enrich ──────────────────────────────────────────────────────────
  const fetchFlights = useCallback(async () => {
    if (loading) return
    setLoading(true)
    setError(null)
    try {
      // ── Sent, not assumed ──────────────────────────────────────────────
      //
      // The daemon has its own routes/places/watches tables and nothing fills
      // them, so scoring against them found nothing for a user who had a home
      // airport, seven places and two routes saved right here. The browser is
      // where the current answer lives, so the browser sends it.
      const s = getState()
      const { flights: raw } = await api.getFlights({
        routes:      s.globeSavedRoutes  ?? [],
        places:      s.globePlaces       ?? [],
        watches:     s.globePriceWatches ?? [],
        homeAirport: s.globeHomeAirport  ?? null,
      })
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
      setFocusCallsign(null)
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
    const cs = callsign.trim().toUpperCase()
    await api.addTracked(cs, label)
    setTrackedCallsigns(prev => [...prev.filter(t => t.callsign !== cs),
      { callsign: cs, addedAt: new Date().toISOString(), label: label ?? null }])
    setFocusCallsign(cs)   // entering a flight number focuses the panel + map on just that flight
    refreshRef.current()
  }, [])

  const clearFocus = useCallback(() => setFocusCallsign(null), [])

  const setDisplayLimit = useCallback((n) => {
    const clamped = Math.max(1, Math.min(500, n))
    try { localStorage.setItem('liveSky.displayLimit', String(clamped)) } catch { /* ignore */ }
    setDisplayLimitRaw(clamped)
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

  // ── Caps — the daemon returns flights pre-scored by relevance, so slicing the
  //    head keeps the top matches. displayLimit is user-configurable (persisted);
  //    every group is capped to it so no single match type floods the panel. ─────
  const cap = displayLimit

  // Single-flight focus: the live record for the tracked flight number, if present.
  const focusFlight = focusCallsign
    ? (flights.find(f => (f.callsign || '').toUpperCase() === focusCallsign) ?? null)
    : null

  // ── Group by match type for the panel (each capped to displayLimit) ──────────
  const grouped = {
    tracked: filteredFlights.filter(f => f.matchType === 'tracked'),
    places:  filteredFlights.filter(f => f.matchType === 'place').slice(0, cap),
    nearby:  filteredFlights.filter(f => f.matchType === 'place_nearby').slice(0, cap),
    routes:  filteredFlights.filter(f => f.matchType === 'route').slice(0, cap),
    alerts:  filteredFlights.filter(f => f.matchType === 'alert').slice(0, cap),
  }

  // Flights actually shown — drives the "relevant now" count AND the globe markers.
  // In focus mode that's just the one tracked flight; otherwise the capped union.
  const visibleFlights = focusCallsign
    ? (focusFlight ? [focusFlight] : [])
    : [...grouped.tracked, ...grouped.places, ...grouped.nearby, ...grouped.routes, ...grouped.alerts]

  return {
    enabled, toggle,
    flights: visibleFlights,
    grouped,
    loading, error,
    lastUpdated,
    filters, toggleFilter,
    trackedCallsigns,
    trackFlight, untrackFlight,
    focusCallsign, focusFlight, clearFocus,
    expandedId, setExpandedId,
    trackInput,  setTrackInput,
    displayLimit, setDisplayLimit,
    refresh: () => refreshRef.current(),
  }
}

/**
 * LiveMap — Leaflet map that smoothly follows the globe camera via flyTo().
 * Fully interactive: users can also pan/zoom manually. Globe-driven updates
 * are paused for 4 s after any manual interaction so they don't fight each other.
 */
import { useEffect, useRef } from 'react'
import 'leaflet/dist/leaflet.css'
import L from 'leaflet'

// Esri World Street Map — full-colour, no API key.
//
// ── Why not CARTO any more ───────────────────────────────────────────────────
//
// This was CartoDB Voyager, chosen because it was free and needed no key. CARTO
// since put their basemaps behind one, and the way they did it is worth knowing:
// the tiles still return HTTP 200 with a valid PNG, so nothing here failed or
// logged. They are simply blank apart from "API KEY REQUIRED" printed across
// them diagonally. Measured: a Voyager tile came back at 2,049 bytes where a
// real one of the same square is 17,616.
//
// A provider can do that again, so what protects this is the check rather than
// the choice — `searchConfig`-style key handling would only move the problem.
// If the map goes blank, compare a tile's byte size against a known-good one
// before looking anywhere else in this file.
//
// ── The {y}/{x} is not a typo ────────────────────────────────────────────────
//
// Esri's REST tile endpoint takes row before column, which is the reverse of
// the {z}/{x}/{y} every other provider here uses. Swapped, it serves tiles
// happily — just the wrong ones, mirrored about the diagonal, which looks like
// a projection bug rather than a URL one.
const TILE_URL  = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
// Esri asks for attribution on these tiles, and this is the wording their own
// service metadata gives.
const TILE_ATTR = 'Tiles &copy; <a href="https://www.esri.com/">Esri</a> &mdash; Source: Esri, '
  + 'DeLorme, NAVTEQ, USGS, Intermap, iPC, NRCAN, Esri Japan, METI, Esri China (Hong Kong), '
  + 'Esri (Thailand), TomTom'

// CSS filter applied to the map container to shift the palette toward
// FlowAgent's signature cyan-teal tone without sacrificing readability.
// hue-rotate(8deg) nudges blues/greens toward teal;
// saturate(1.18)   makes water + greenery pop slightly more.
const MAP_FILTER = 'hue-rotate(8deg) saturate(1.18)'

/**
 * Convert globe latSpan (degrees visible) → Leaflet integer zoom level.
 * Calibration (+3 offset) so zooms match what you'd expect visually:
 *   latSpan ~30 (whole country) → zoom 6
 *   latSpan ~5  (US state)      → zoom 8
 *   latSpan ~0.3 (city area)    → zoom 12  ← streets visible
 *   latSpan ~0.08 (street)      → zoom 15
 */
export function latSpanToZoom(latSpan) {
  if (!Number.isFinite(latSpan) || latSpan <= 0) return 6  // guard NaN/0/negative
  const z = Math.round(Math.log2(180 / Math.max(latSpan, 0.05))) + 3
  return Math.max(3, Math.min(17, z))
}

export default function LiveMap({ lat, lng, zoom = 6 }) {
  const containerRef     = useRef(null)
  const mapRef           = useRef(null)
  const mapReadyRef      = useRef(false)   // true once Leaflet fires 'ready' (container has dimensions)
  const lastRef          = useRef({ lat: null, lng: null, zoom: null })
  // Prevent globe-camera updates from fighting manual map interaction
  const pausedRef        = useRef(false)
  const pauseTimerRef    = useRef(null)

  // ── Initialise map once on mount ───────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current, {
      center:             [lat, lng],
      zoom,
      zoomControl:        true,
      attributionControl: true,
    })

    L.tileLayer(TILE_URL, {
      attribution: TILE_ATTR,
      // One host, so no `{s}` and no subdomain list — passing one would put a
      // letter into a URL that has no slot for it.
      maxZoom:     19,
    }).addTo(map)

    // Pause globe-driven flyTo for 4 s while the user interacts manually
    const pauseSync = () => {
      pausedRef.current = true
      clearTimeout(pauseTimerRef.current)
      pauseTimerRef.current = setTimeout(() => {
        pausedRef.current = false
      }, 4000)
    }
    map.on('dragstart', pauseSync)
    map.on('zoomstart', pauseSync)
    // Mark the map ready once Leaflet has laid out the container and its CRS is valid.
    // 'ready' fires after the first frame completes; 'load' is an alias in some versions.
    map.whenReady(() => { mapReadyRef.current = true })

    mapRef.current = map
    lastRef.current = { lat, lng, zoom }

    return () => {
      clearTimeout(pauseTimerRef.current)
      map.remove()
      mapRef.current = null
    }
  // Run once — lat/lng/zoom captured at init intentionally
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Smooth fly-to whenever globe position changes ─────────────────────────
  useEffect(() => {
    const map = mapRef.current
    if (!map || pausedRef.current) return

    const prev = lastRef.current
    if (
      Math.abs((prev.lat ?? 0) - lat) < 0.001 &&
      Math.abs((prev.lng ?? 0) - lng) < 0.001 &&
      prev.zoom === zoom
    ) return

    // Guard: skip if any value is non-finite, or if the map CRS isn't ready yet
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(zoom)) return
    if (!mapReadyRef.current) return
    lastRef.current = { lat, lng, zoom }
    try {
      map.flyTo([lat, lng], zoom, {
        animate:       true,
        duration:      0.7,
        easeLinearity: 0.35,
      })
    } catch {
      // Leaflet can still throw during animation-frame CRS calculations;
      // catch here so it never propagates into React's error boundary.
    }
  }, [lat, lng, zoom])

  return (
    // Outer wrapper carries the colour filter; inner div is the Leaflet mount point.
    // Keeping them separate avoids any stacking-context quirk from applying
    // `filter` directly to the element Leaflet measures for tile positioning.
    <div style={{ width: '100%', height: '100%', filter: MAP_FILTER }}>
      <div
        ref={containerRef}
        style={{ width: '100%', height: '100%' }}
        className="relative"
      />
    </div>
  )
}

import { useState, useRef, useCallback, useEffect, lazy, Suspense } from 'react'
import FlowGlobe from '../flow-globe/FlowGlobe.jsx'
import { GlobeOverlay } from '../flow-globe/GlobeOverlay.jsx'
import { useGlobeState } from '../flow-globe/useGlobeState.js'
import {
  MapPin, Plus, X, Plane, Navigation, Map, ExternalLink,
  GripVertical, PictureInPicture2, LayoutPanelLeft,
  Wind, Droplets, Search, Loader2, Pencil, Radio,
} from 'lucide-react'
import { useLiveSkyStore } from '../flow-globe/liveSky/useLiveSkyStore.js'
import { LiveSkyLayer } from '../flow-globe/liveSky/LiveSkyLayer.jsx'
import { LiveSkyPanel } from '../flow-globe/liveSky/LiveSkyPanel.jsx'
import LiveMap, { latSpanToZoom } from '../flow-globe/LiveMap.jsx'
import BottomBar from '../flow-globe/BottomBar.jsx'
import { fetchWeather } from '../flow-globe/weatherService.js'
import { fetchCheapestPrice, estimateRoundTrip } from '../flow-globe/flightUtils.js'
import { searchAirports } from '../flow-globe/airportData.js'
import { airportCoords } from '../flow-globe/airportCoords.js'
import { globeApi } from '../flow-globe/globeApi.js'

const FlightSearch   = lazy(() => import('../flow-globe/FlightSearch.jsx'))
const MapSearch      = lazy(() => import('../flow-globe/MapSearch.jsx'))

const TABS = [
  { id: 'flights',    label: 'Flights',    icon: Plane      },
  { id: 'directions', label: 'Directions', icon: Navigation },
  { id: 'places',     label: 'My Places',  icon: MapPin     },
  { id: 'map',        label: 'Map',        icon: Map        },
]

// ── My Places ─────────────────────────────────────────────────────────────────
const PLACES_KEY = 'flowagent_my_places'
const HOME_KEY   = 'flowagent_home_airport'

function daysFromNow(n) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

function PlaceCard({ place, homeAirport, onRemove, onBookFlight, onFlyTo }) {
  const [price,           setPrice          ] = useState(null)
  const [priceIsEstimate, setPriceIsEstimate] = useState(false)
  const [priceLoading,    setPriceLoading   ] = useState(false)

  useEffect(() => {
    if (!homeAirport) { setPrice(null); setPriceIsEstimate(false); return }
    const destAirport = searchAirports(place.name, 1)[0]
    if (!destAirport || destAirport.iata === homeAirport) { setPrice(null); setPriceIsEstimate(false); return }
    let cancelled = false

    // Show a distance-based estimate immediately (when the home airport's coords
    // are known) so a price is always on the card, then upgrade to the live fare.
    const home = airportCoords(homeAirport)
    const est = home
      ? estimateRoundTrip({ fromLat: home.lat, fromLng: home.lng, toLat: place.lat, toLng: place.lng })
      : null
    setPrice(est)
    setPriceIsEstimate(est != null)
    setPriceLoading(true)

    fetchCheapestPrice({
      origin:     homeAirport,
      dest:       destAirport.iata,
      departDate: daysFromNow(14),
      returnDate: daysFromNow(21),
      tripType:   'roundtrip',
    }).then(({ price: p }) => {
      if (cancelled) return
      setPriceLoading(false)
      if (p != null) { setPrice(p); setPriceIsEstimate(false) } // live fare wins over the estimate
    })
    return () => { cancelled = true }
  }, [homeAirport, place.name, place.lat, place.lng])

  return (
    <div
      className="glass-panel p-3 flex items-stretch gap-3 cursor-pointer hover:bg-white/[0.03] transition-colors"
      onClick={onFlyTo}
    >
      {/* Left: location details */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 mb-0.5">
          <MapPin size={11} className="text-teal-400/60 flex-shrink-0" />
          <span className="text-[13px] font-medium text-white/80 truncate flex-1">{place.name}</span>
          <button
            onClick={e => { e.stopPropagation(); onRemove() }}
            className="flex-shrink-0 text-white/20 hover:text-white/60 transition-colors"
          >
            <X size={12} />
          </button>
        </div>
        <div className="text-[10px] text-white/30 font-mono ml-[19px]">
          {place.lat.toFixed(3)}°, {place.lng.toFixed(3)}°
        </div>
        <div className="ml-[19px] mt-1 h-4 flex items-center gap-1.5">
          {price != null && (
            <span
              className="text-[11px] font-mono font-semibold"
              style={{ color: 'rgba(52,211,153,0.82)' }}
              title={priceIsEstimate
                ? 'Distance-based estimate from your home airport — updates to a live fare when available'
                : 'Live cheapest round-trip from your home airport'}
            >
              {priceIsEstimate ? '~' : ''}${price.toLocaleString()}{' '}
              <span className="text-[10px] text-white/25 font-normal">{priceIsEstimate ? 'est' : 'rt'}</span>
            </span>
          )}
          {priceLoading && <Loader2 size={9} className="animate-spin text-white/25" />}
          {!priceLoading && price == null && homeAirport && (
            <span className="text-[10px] text-white/25">price unavailable</span>
          )}
        </div>
      </div>

      {/* Right: Book a Flight */}
      <button
        onClick={e => { e.stopPropagation(); onBookFlight() }}
        className="flex-shrink-0 flex flex-col items-center justify-center gap-1 px-3 rounded-md transition-all hover:opacity-90 active:scale-95"
        style={{
          background: 'linear-gradient(135deg, rgba(14,210,238,0.10), rgba(99,102,241,0.10))',
          border: '1px solid rgba(14,210,238,0.16)',
          color: 'rgba(14,210,238,0.80)',
          width: 100, minWidth: 100,
        }}
      >
        <Plane size={13} />
        <span className="text-[10px] font-medium whitespace-nowrap">Book a Flight</span>
      </button>
    </div>
  )
}

function MyPlaces({ selectedLoc, flyTo, onFlyToPlace, onBookFlight }) {
  const [places, setPlaces] = useState([])
  const [homeAirport, setHomeAirport] = useState('')
  const [editingHome, setEditingHome] = useState(false)
  const [homeInput,   setHomeInput  ] = useState('')
  const [searchQuery,   setSearchQuery  ] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searchLoading, setSearchLoading] = useState(false)
  const searchTimer = useRef(null)

  // ── Load places from daemon on mount (with localStorage migration) ────────
  useEffect(() => {
    globeApi.getPlaces().then(async (data) => {
      if (data && Array.isArray(data) && data.length > 0) {
        setPlaces(data)
        localStorage.setItem(PLACES_KEY, JSON.stringify(data))
      } else {
        // Migrate from localStorage if daemon returned nothing
        const local = JSON.parse(localStorage.getItem(PLACES_KEY) || '[]')
        for (const p of local) {
          await globeApi.addPlace({ id: String(p.id), name: p.name, lat: p.lat, lng: p.lng })
        }
        if (local.length > 0) setPlaces(local)
      }
    })
  }, [])

  // ── Flow.AI "add place" command (§9): a place added from the assistant shows
  //    here immediately (the daemon write happens in the action). ─────────────
  useEffect(() => {
    function onAddPlace(e) {
      const place = e.detail
      if (!place?.name) return
      setPlaces((prev) => {
        if (prev.some((x) => String(x.id) === String(place.id) || x.name === place.name)) return prev
        const next = [...prev, place]
        try { localStorage.setItem(PLACES_KEY, JSON.stringify(next)) } catch { /* ignore */ }
        return next
      })
    }
    window.addEventListener('globe:add-place', onAddPlace)
    return () => window.removeEventListener('globe:add-place', onAddPlace)
  }, [])

  // ── Load home airport from daemon on mount (with localStorage migration) ──
  useEffect(() => {
    globeApi.getHomeSetting().then(data => {
      if (data?.value) {
        setHomeAirport(data.value)
        localStorage.setItem(HOME_KEY, data.value)
      } else {
        // Seed from localStorage if daemon has nothing
        const local = localStorage.getItem(HOME_KEY) || ''
        if (local) {
          setHomeAirport(local)
          globeApi.setHomeSetting(local) // migrate to daemon
        }
      }
    })
  }, [])

  function save(list) {
    setPlaces(list)
    localStorage.setItem(PLACES_KEY, JSON.stringify(list))
  }

  function remove(id) {
    save(places.filter(p => p.id !== id))
    globeApi.deletePlace(String(id)) // fire-and-forget
  }

  function saveHome(val) {
    const v = val.trim().toUpperCase().slice(0, 4)
    setHomeAirport(v)
    if (v) {
      localStorage.setItem(HOME_KEY, v)
      globeApi.setHomeSetting(v)
    } else {
      localStorage.removeItem(HOME_KEY)
      globeApi.setHomeSetting('')
    }
    setEditingHome(false)
  }

  const alreadySaved = selectedLoc
    ? places.some(p => p.lat === selectedLoc.lat && p.lng === selectedLoc.lng)
    : false

  function addCurrent() {
    if (!selectedLoc || alreadySaved) return
    const newPlace = { ...selectedLoc, id: Date.now() }
    save([...places, newPlace])
    globeApi.addPlace({ id: String(newPlace.id), name: newPlace.name, lat: newPlace.lat, lng: newPlace.lng }) // fire-and-forget
  }

  function handleSearchChange(val) {
    setSearchQuery(val)
    setSearchResults([])
    clearTimeout(searchTimer.current)
    if (!val.trim()) { setSearchLoading(false); return }
    setSearchLoading(true)
    searchTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(val.trim())}&format=json&limit=4&addressdetails=1`,
          { headers: { 'Accept-Language': 'en' } }
        )
        const data = await res.json()
        setSearchResults(data.map(r => ({
          name: (
            r.address?.city || r.address?.town || r.address?.village ||
            r.address?.county || r.address?.state || r.address?.country ||
            r.display_name.split(',')[0]
          ).trim(),
          country: r.address?.country || '',
          lat: parseFloat(r.lat),
          lng: parseFloat(r.lon),
        })))
      } catch { /* ignore network errors */ }
      setSearchLoading(false)
    }, 350)
  }

  function addSearchResult(result) {
    if (places.some(p =>
      Math.abs(p.lat - result.lat) < 0.01 &&
      Math.abs(p.lng - result.lng) < 0.01
    )) return
    const newPlace = { id: Date.now(), name: result.name, lat: result.lat, lng: result.lng }
    save([...places, newPlace])
    globeApi.addPlace({ id: String(newPlace.id), name: newPlace.name, lat: newPlace.lat, lng: newPlace.lng }) // fire-and-forget
    setSearchQuery('')
    setSearchResults([])
    flyTo({ lat: result.lat, lng: result.lng, altitude: 1.8, label: result.name })
  }

  function handleBookFlight(place) {
    const destAirport = searchAirports(place.name, 1)[0]
    flyTo({ lat: place.lat, lng: place.lng, altitude: 2.5, label: place.name })
    onBookFlight({
      dest:   destAirport?.iata || '',
      origin: homeAirport || '',
    })
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Home airport row */}
      <div
        className="flex-shrink-0 px-3 py-2 border-b flex items-center gap-2"
        style={{ borderColor: 'var(--color-border-subtle)' }}
      >
        <span className="text-[10px] text-white/25 uppercase tracking-wide flex-shrink-0">From</span>
        {editingHome ? (
          <input
            value={homeInput}
            onChange={e => setHomeInput(e.target.value.toUpperCase().slice(0, 4))}
            onKeyDown={e => {
              if (e.key === 'Enter')  saveHome(homeInput)
              if (e.key === 'Escape') setEditingHome(false)
            }}
            onBlur={() => homeInput.length >= 2 ? saveHome(homeInput) : setEditingHome(false)}
            placeholder="LHR"
            maxLength={4}
            autoFocus
            className="flex-1 text-[12px] font-mono bg-transparent border-b outline-none py-0.5 text-white/80"
            style={{ borderColor: 'rgba(14,210,238,0.35)' }}
          />
        ) : (
          <button
            onClick={() => { setHomeInput(homeAirport); setEditingHome(true) }}
            className="flex items-center gap-1.5 text-[12px] font-mono group"
            style={{ color: homeAirport ? 'rgba(14,210,238,0.75)' : 'rgba(255,255,255,0.22)' }}
          >
            {homeAirport || 'Set home airport'}
            <Pencil size={9} className="opacity-0 group-hover:opacity-60 transition-opacity" />
          </button>
        )}
      </div>

      {/* City / country search input */}
      <div
        className="flex-shrink-0 px-3 py-2 border-b relative"
        style={{ borderColor: 'var(--color-border-subtle)' }}
      >
        <div
          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg"
          style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}
        >
          {searchLoading
            ? <Loader2 size={11} className="animate-spin text-white/30 flex-shrink-0" />
            : <Search  size={11} className="text-white/25 flex-shrink-0" />}
          <input
            value={searchQuery}
            onChange={e => handleSearchChange(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') { setSearchQuery(''); setSearchResults([]) }
            }}
            placeholder="Search city or country…"
            className="flex-1 bg-transparent text-[12px] outline-none placeholder-white/20"
            style={{ color: 'rgba(255,255,255,0.72)' }}
          />
          {searchQuery && (
            <button
              onMouseDown={e => { e.preventDefault(); setSearchQuery(''); setSearchResults([]) }}
              className="text-white/25 hover:text-white/55 transition-colors"
            >
              <X size={10} />
            </button>
          )}
        </div>
        {searchResults.length > 0 && (
          <div
            className="absolute left-3 right-3 z-50 rounded-lg overflow-hidden"
            style={{
              top: '100%',
              marginTop: 2,
              background: 'rgba(4,12,26,0.97)',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              border: '1px solid var(--color-border-subtle)',
              boxShadow: '0 12px 40px rgba(0,0,0,0.7)',
            }}
          >
            {searchResults.map((r, i) => (
              <button
                key={i}
                onMouseDown={e => { e.preventDefault(); addSearchResult(r) }}
                className="w-full text-left px-3 py-2 flex items-center gap-2 hover:bg-white/[0.05] transition-colors"
                style={{ borderBottom: i < searchResults.length - 1 ? '1px solid rgba(255,255,255,0.05)' : 'none' }}
              >
                <MapPin size={10} className="text-teal-400/50 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[12px] text-white/70 truncate">{r.name}</p>
                  {r.country && <p className="text-[10px] text-white/30 truncate">{r.country}</p>}
                </div>
                <Plus size={10} className="text-white/25 flex-shrink-0" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Save globe-selected location — only rendered when a location is active */}
      {selectedLoc && (
        <div
          className="flex-shrink-0 px-3 py-2 border-b"
          style={{ borderColor: 'var(--color-border-subtle)' }}
        >
          <button
            onClick={addCurrent}
            disabled={alreadySaved}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[12px] font-medium transition-all disabled:opacity-30 disabled:cursor-not-allowed"
            style={{
              background: 'rgba(14,210,238,0.08)',
              border: '1px solid rgba(14,210,238,0.15)',
              color: 'rgba(14,210,238,0.75)',
            }}
          >
            <Plus size={13} />
            {alreadySaved ? `"${selectedLoc.name}" already saved` : `Save "${selectedLoc.name}"`}
          </button>
        </div>
      )}

      {/* Places list */}
      <div className="flex-1 overflow-y-auto min-h-0 p-3 space-y-2">
        {places.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center pt-8">
            <MapPin size={26} className="text-white/12" />
            <p className="text-[12px] text-white/25 leading-relaxed max-w-[180px]">
              Search above or click the globe to save places.
            </p>
          </div>
        ) : (
          places.map(place => (
            <PlaceCard
              key={place.id}
              place={place}
              homeAirport={homeAirport}
              onRemove={() => remove(place.id)}
              onFlyTo={() => onFlyToPlace?.(place)}
              onBookFlight={() => handleBookFlight(place)}
            />
          ))
        )}
      </div>

      {/* Footer note */}
      <div
        className="flex-shrink-0 px-3 py-2 border-t text-[10px] text-white/20 text-center"
        style={{ borderColor: 'var(--color-border-subtle)' }}
      >
        {homeAirport
          ? `From ${homeAirport} · round-trip · ~2 weeks out · est = estimate, rt = live fare`
          : 'Set home airport above to see estimated round-trip prices'}
      </div>
    </div>
  )
}


function PanelLoader() {
  return <div className="p-4 text-[12px] text-white/25">Loading…</div>
}

// Default floating size / position
const DEFAULT_FLOAT = { x: 60, y: 52, w: 620, h: 440 }

export default function GlobeView() {
  const { pins, arcs, labels, viewpoint, focusLabel, addPins, addArcs, flyTo } = useGlobeState()
  const liveSky    = useLiveSkyStore()
  const globeRef   = useRef(null)   // passed to FlowGlobe so LiveSkyLayer can access Three.js scene
  const [activeTab,    setActiveTab   ] = useState('flights')
  const [mapOverlay,   setMapOverlay  ] = useState(null)
  const [mapView,      setMapView     ] = useState({ lat: 20, lng: 0, latSpan: 120, lngSpan: 120, name: '' })
  // Explicitly-selected location (label click / feature click) — drives weather fetch
  const [selectedLoc,  setSelectedLoc ] = useState(null)   // { lat, lng, name }
  const [mapWeather,   setMapWeather  ] = useState(null)
  const [flightPrefill, setFlightPrefill] = useState(null)
  const mapWeatherRef  = useRef({ lat: null, lng: null })

  // ── Fetch weather when user explicitly selects a location ────────────────────
  useEffect(() => {
    if (!selectedLoc) { setMapWeather(null); return }
    const { lat, lng } = selectedLoc
    if (lat === mapWeatherRef.current.lat && lng === mapWeatherRef.current.lng) return
    mapWeatherRef.current = { lat, lng }
    setMapWeather(null)
    fetchWeather(lat, lng).then(setMapWeather).catch(() => setMapWeather(null))
  }, [selectedLoc])

  // ── Panel width — persisted so the user's resize survives navigation ─────────
  const [panelWidth, setPanelWidth] = useState(() => {
    const saved = parseInt(localStorage.getItem('flowagent_panel_width') ?? '', 10)
    return isNaN(saved) ? 372 : Math.max(372, Math.min(700, saved))
  })

  // ── Floating state ──────────────────────────────────────────────────────────
  const [floating, setFloating] = useState(false)
  const [floatPos, setFloatPos] = useState({ x: DEFAULT_FLOAT.x, y: DEFAULT_FLOAT.y })
  const [floatW,   setFloatW  ] = useState(DEFAULT_FLOAT.w)
  const [floatH,   setFloatH  ] = useState(DEFAULT_FLOAT.h)

  const interactRef    = useRef(null) // { kind, startX, startY, ox, oy, ow, oh }
  const prevAltRef     = useRef(999)
  const mapDebounceRef = useRef(null)

  // ── Drag (move) ─────────────────────────────────────────────────────────────
  const onDragMouseDown = useCallback((e) => {
    if (e.button !== 0) return
    e.preventDefault()
    interactRef.current = {
      kind:   'drag',
      startX: e.clientX,
      startY: e.clientY,
      ox:     floatPos.x,
      oy:     floatPos.y,
    }
    bindInteract()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floatPos])

  // ── Resize edges ────────────────────────────────────────────────────────────
  const onResizeMouseDown = useCallback((kind) => (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    interactRef.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      ox: floatPos.x,
      oy: floatPos.y,
      ow: floatW,
      oh: floatH,
    }
    bindInteract()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floatPos, floatW, floatH])

  // ── Docked panel resize (left edge) ─────────────────────────────────────────
  const onPanelResizeMouseDown = useCallback((e) => {
    if (e.button !== 0) return
    e.preventDefault()
    interactRef.current = { kind: 'resize-panel', startX: e.clientX, ow: panelWidth }
    bindInteract()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelWidth])

  function bindInteract() {
    const onMove = (e) => {
      const r = interactRef.current
      if (!r) return
      const dx = e.clientX - r.startX
      const dy = e.clientY - r.startY
      if (r.kind === 'drag') {
        setFloatPos({ x: r.ox + dx, y: r.oy + dy })
      } else if (r.kind === 'resize-right') {
        setFloatW(Math.max(280, r.ow + dx))
      } else if (r.kind === 'resize-bottom') {
        setFloatH(Math.max(220, r.oh + dy))
      } else if (r.kind === 'resize-corner') {
        setFloatW(Math.max(280, r.ow + dx))
        setFloatH(Math.max(220, r.oh + dy))
      } else if (r.kind === 'resize-panel') {
        // Panel is anchored to the right — dragging LEFT widens it (dx < 0 → width grows)
        const next = Math.max(372, Math.min(700, r.ow - dx))
        setPanelWidth(next)
        localStorage.setItem('flowagent_panel_width', String(next))
      }
    }
    const onUp = () => {
      interactRef.current = null
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup',   onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup',   onUp)
  }

  function toggleFloat() {
    setFloating((f) => {
      if (!f) {
        // Reset to default position when popping out
        setFloatPos({ x: DEFAULT_FLOAT.x, y: DEFAULT_FLOAT.y })
        setFloatW(DEFAULT_FLOAT.w)
        setFloatH(DEFAULT_FLOAT.h)
      }
      return !f
    })
  }

  // ── Globe interactions ──────────────────────────────────────────────────────
  function handleGlobeClick() {
    // Ocean / empty-space click → dismiss any open overlay card (globe itself resets)
    setMapOverlay(null)
  }

  function handleLabelClick(label) {
    if (label.lat != null && label.lng != null) {
      flyTo({ lat: label.lat, lng: label.lng, altitude: 1.8, label: label.text })
      setMapOverlay({ type: 'location', lat: label.lat, lng: label.lng, address: label.text })
      // Zoom the Leaflet map to street level for this city
      setMapView({ lat: label.lat, lng: label.lng, latSpan: 0.25, lngSpan: 0.25, name: label.text })
      setSelectedLoc({ lat: label.lat, lng: label.lng, name: label.text })
      setActiveTab('map')
    }
  }

  // Map always mirrors the globe camera — no altitude gate.
  // Auto-switches to the Map tab the first time the user zooms in past altitude 0.9.
  const handleCameraChange = useCallback(({ lat, lng, altitude }) => {
    const wasAbove = prevAltRef.current > 0.9
    prevAltRef.current = altitude
    clearTimeout(mapDebounceRef.current)
    mapDebounceRef.current = setTimeout(() => {
      const span = Math.max(1, altitude * 35)
      setMapView((prev) => ({
        lat, lng,
        latSpan: span,
        lngSpan: span,
        // Keep the explicit name (from a click) while the camera is near that point;
        // clear it once the globe has moved far enough away.
        name: prev?.name && prev.lat != null &&
              Math.abs(prev.lat - lat) < span * 0.5 &&
              Math.abs(prev.lng - lng) < span * 0.5
                ? prev.name : '',
      }))
      if (wasAbove && altitude < 0.9) setActiveTab('map')
    }, 200)
  }, [])

  function handleFeatureClick({ lat, lng, name, latSpan, lngSpan }) {
    setMapOverlay({ type: 'location', lat, lng, address: name })
    setMapView({ lat, lng, latSpan: latSpan ?? 20, lngSpan: lngSpan ?? 20, name })
    setSelectedLoc({ lat, lng, name })
    setActiveTab('map')
  }

  // ── Shared globe panel JSX ──────────────────────────────────────────────────
  const floatToggleBtn = (
    <button
      type="button"
      onClick={toggleFloat}
      onMouseDown={(e) => e.stopPropagation()}
      title={floating ? 'Dock back' : 'Float — drag anywhere on screen'}
      className="flex-shrink-0 opacity-30 hover:opacity-75 transition-opacity"
    >
      {floating
        ? <LayoutPanelLeft size={11} />
        : <PictureInPicture2 size={11} />}
    </button>
  )

  const globeContent = (
    <>
      {/* Focus header — drag handle when floating */}
      <div
        className={`
          flex-shrink-0 flex items-center gap-2 px-3 py-2 text-[12px] text-white/40 font-mono
          border-b border-white/[0.06] select-none
          ${floating ? 'cursor-grab active:cursor-grabbing' : ''}
        `}
        style={{ background: 'rgba(0,0,0,0.35)' }}
        onMouseDown={floating ? onDragMouseDown : undefined}
      >
        {floating && (
          <GripVertical size={12} className="text-white/25 flex-shrink-0" />
        )}
        <span className="flex-1 truncate text-[11px]">
          {focusLabel || 'Globe — click a label or anywhere to explore'}
        </span>
        {floatToggleBtn}
      </div>

      {/* Globe canvas area */}
      <div className="flex-1 relative min-h-0 overflow-hidden">
        {/* Blurred colour haze */}
        <div
          className="absolute inset-0 overflow-hidden pointer-events-none"
          style={{
            background: `
              radial-gradient(ellipse at 30% 62%, rgba(0,92,128,0.60) 0%, transparent 52%),
              radial-gradient(ellipse at 70% 92%, rgba(130,0,105,0.58) 0%, transparent 46%),
              rgba(2,9,20,0.94)
            `,
            filter: 'blur(88px)',
            transform: 'scale(1.18)',
          }}
        />
        {/* Backdrop-filter wrapper — blurs the colour haze through transparent ocean pixels */}
        <div style={{
          position: 'absolute', inset: 0,
          backdropFilter:       'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
        }}>
          <FlowGlobe
            pins={pins}
            arcs={arcs}
            labels={labels}
            viewpoint={viewpoint}
            onGlobeClick={handleGlobeClick}
            onLabelClick={handleLabelClick}
            onFeatureClick={handleFeatureClick}
            onCameraChange={handleCameraChange}
            innerRef={globeRef}
          />
          {/* ── Live Sky aircraft overlay ───────────────────────────────────── */}
          {liveSky.enabled && (
            <LiveSkyLayer
              globeRef={globeRef}
              flights={liveSky.flights}
              expandedId={liveSky.expandedId}
              onAircraftClick={(callsign) => {
                liveSky.setExpandedId(liveSky.expandedId === callsign ? null : callsign)
              }}
            />
          )}
        </div>
        <GlobeOverlay overlay={mapOverlay} onDismiss={() => setMapOverlay(null)} />
      </div>
    </>
  )

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div
      className="h-full w-full flex flex-col overflow-hidden"
      style={{ background: '#020b16' }}
    >
    {/* Main content — globe + side panel (flex-1 so BottomBar sits below) */}
    <div
      className="relative flex-1 min-h-0 overflow-hidden"
      style={{
        background: `
          radial-gradient(ellipse at 18% 78%, rgba(0,52,80,0.28) 0%, transparent 50%),
          radial-gradient(ellipse at 72% 92%, rgba(100,0,82,0.30) 0%, transparent 44%),
          radial-gradient(ellipse at 40% 96%, rgba(80,0,100,0.18) 0%, transparent 38%),
          transparent
        `,
      }}
    >
      {/* ── Globe — full-screen background ───────────────────────────────────── */}
      {floating ? (
        /* Floating window — fixed-position, draggable, resizable */
        <div
          style={{
            position: 'fixed',
            left:     floatPos.x,
            top:      floatPos.y,
            width:    floatW,
            height:   floatH,
            zIndex:   9998,
            display:  'flex',
            flexDirection: 'column',
            borderRadius: 'var(--radius-lg)',
            overflow: 'hidden',
            border: '1px solid rgba(255,255,255,0.13)',
            boxShadow: '0 28px 80px rgba(0,0,0,0.85), 0 0 0 1px rgba(14,210,238,0.06)',
          }}
        >
          {globeContent}

          {/* Resize — right edge */}
          <div
            className="absolute right-0 top-8 bottom-3 w-1.5 cursor-ew-resize"
            onMouseDown={onResizeMouseDown('resize-right')}
          />
          {/* Resize — bottom edge */}
          <div
            className="absolute bottom-0 left-3 right-3 h-1.5 cursor-ns-resize"
            onMouseDown={onResizeMouseDown('resize-bottom')}
          />
          {/* Resize — bottom-right corner */}
          <div
            className="absolute bottom-0 right-0 w-3 h-3 cursor-nwse-resize"
            onMouseDown={onResizeMouseDown('resize-corner')}
            style={{
              background: 'linear-gradient(135deg, transparent 50%, rgba(14,210,238,0.25) 50%)',
              borderBottomRightRadius: '12px',
            }}
          />
        </div>
      ) : (
        /* Docked — globe fills only the visible area left of the side panel */
        <div className="absolute inset-0 flex flex-col" style={{ right: panelWidth }}>
          {globeContent}
        </div>
      )}

      {/* ── Side panel — glass overlay pinned to the right ───────────────────── */}
      <div
        className="absolute top-0 right-0 bottom-0 flex flex-col"
        style={{
          width: floating ? '100%' : panelWidth,
          background: 'rgba(3,8,20,0.48)',
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
          borderLeft: '1px solid var(--color-border-subtle)',
          zIndex: 10,
        }}
      >
        {/* Resize handle — left edge, only in docked mode */}
        {!floating && (
          <div
            className="absolute top-0 bottom-0 z-20 flex items-center justify-center group"
            style={{ left: -5, width: 10, cursor: 'ew-resize' }}
            onMouseDown={onPanelResizeMouseDown}
          >
            {/* Pill indicator — grows and lights up on hover */}
            <div className="h-8 w-0.5 rounded-full bg-white/10 transition-all duration-150 group-hover:h-14 group-hover:w-[3px] group-hover:bg-teal-400/50" />
          </div>
        )}
        {/* Tab switcher */}
        <div className="flex border-b border-[color:var(--color-border-subtle)] flex-shrink-0">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`relative flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-medium transition-colors ${
                activeTab === id ? 'text-white' : 'text-[color:var(--color-text-tertiary)] hover:text-white'
              }`}
            >
              <Icon size={11} />
              {label}
              {activeTab === id && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                  style={{ background: 'linear-gradient(90deg, var(--color-topic), #6366f1)' }} />
              )}
            </button>
          ))}
          {/* Live Sky toggle — sits alongside tabs */}
          <button
            onClick={liveSky.toggle}
            title={liveSky.enabled ? 'Disable Live Sky Mode' : 'Enable Live Sky Mode'}
            className="relative flex items-center justify-center gap-1.5 px-3 py-2.5 text-[11px] font-medium transition-colors flex-shrink-0"
            style={{
              color:      liveSky.enabled ? '#2dd4bf' : 'rgba(255,255,255,0.35)',
              background: liveSky.enabled ? 'rgba(45,212,191,0.08)' : 'transparent',
              borderLeft: '1px solid rgba(255,255,255,0.07)',
            }}
          >
            <Radio size={11} className={liveSky.enabled ? 'animate-pulse' : ''} />
            <span className="hidden sm:inline">Live Sky</span>
            {liveSky.enabled && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                style={{ background: 'linear-gradient(90deg, #2dd4bf, #6366f1)' }} />
            )}
          </button>
        </div>

        {/* Live Sky panel — slides in when enabled, replacing the normal panel content */}
        {liveSky.enabled && (
          <LiveSkyPanel
            store={liveSky}
            onClose={liveSky.toggle}
            onOpenDest={(flight) => {
              if (flight.destination) {
                const coords = airportCoords(flight.destination)
                if (coords) flyTo({ lat: coords.lat, lng: coords.lng, altitude: 1.5, label: flight.destCity ?? flight.destination })
              }
            }}
          />
        )}

        {/* Panel content — hidden when Live Sky panel is showing */}
        <div className="flex-1 overflow-hidden min-h-0" style={{ display: liveSky.enabled ? 'none' : undefined }}>
          {activeTab === 'places' && (
            <MyPlaces
              selectedLoc={selectedLoc}
              flyTo={flyTo}
              onFlyToPlace={(place) => {
                flyTo({ lat: place.lat, lng: place.lng, altitude: 1.8, label: place.name })
                setMapOverlay({ type: 'location', lat: place.lat, lng: place.lng, address: place.name })
                setSelectedLoc({ lat: place.lat, lng: place.lng, name: place.name })
              }}
              onBookFlight={(prefill) => {
                setFlightPrefill(prefill)
                setActiveTab('flights')
              }}
            />
          )}
          {activeTab === 'flights' && (
            <Suspense fallback={<PanelLoader />}>
              <FlightSearch prefill={flightPrefill} />
            </Suspense>
          )}
          {activeTab === 'directions' && (
            <Suspense fallback={<PanelLoader />}>
              <MapSearch addPins={addPins} addArcs={addArcs} flyTo={flyTo} onResult={setMapOverlay} />
            </Suspense>
          )}
          {activeTab === 'map' && (
            <div className="flex flex-col h-full overflow-hidden">
              {/* Name / coordinates + external link header */}
              <div
                className="flex-shrink-0 flex items-center gap-2 px-3 py-2 border-b"
                style={{ borderColor: 'var(--color-bg-glass-strong)' }}
              >
                <Map size={10} className="text-teal-400/60 flex-shrink-0" />
                <span className="flex-1 text-[11px] text-white/55 truncate font-mono">
                  {mapView.name || `${mapView.lat.toFixed(2)}°, ${mapView.lng.toFixed(2)}°`}
                </span>
                <a
                  href={`https://www.openstreetmap.org/#map=${latSpanToZoom(mapView.latSpan ?? 20)}/${mapView.lat.toFixed(3)}/${mapView.lng.toFixed(3)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 text-[10px] text-teal-400/45 hover:text-teal-400/85 transition-colors flex-shrink-0"
                >
                  <ExternalLink size={9} />
                  Full map
                </a>
              </div>

              {/* Weather strip — only shown when we have data for an explicit location */}
              {mapWeather && selectedLoc && (
                <div
                  className="flex-shrink-0 flex items-center gap-2.5 px-3 py-1.5 border-b"
                  style={{
                    borderColor: 'rgba(255,255,255,0.05)',
                    background: 'rgba(0,0,0,0.18)',
                    fontSize: 11,
                    color: 'rgba(255,255,255,0.40)',
                    userSelect: 'none',
                  }}
                >
                  <span style={{ fontSize: 15, lineHeight: 1 }}>{mapWeather.icon}</span>
                  <span style={{ color: 'rgba(255,255,255,0.72)', fontWeight: 600, fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>
                    {mapWeather.temp}°F
                  </span>
                  <span style={{ color: 'rgba(255,255,255,0.38)' }}>{mapWeather.condition}</span>
                  <span style={{ color: 'rgba(255,255,255,0.12)' }}>·</span>
                  <span style={{ color: 'rgba(255,255,255,0.28)', fontSize: 10 }}>Feels like {mapWeather.feelsLike}°F</span>
                  <div style={{ flex: 1 }} />
                  <Wind size={9} style={{ color: 'rgba(255,255,255,0.28)', flexShrink: 0 }} />
                  <span style={{ color: 'rgba(255,255,255,0.35)', fontVariantNumeric: 'tabular-nums' }}>{mapWeather.wind} mph</span>
                  <Droplets size={9} style={{ color: 'rgba(255,255,255,0.28)', flexShrink: 0 }} />
                  <span style={{ color: 'rgba(255,255,255,0.35)', fontVariantNumeric: 'tabular-nums' }}>{mapWeather.humidity}%</span>
                </div>
              )}

              {/* Live Leaflet map — always mirrors globe camera */}
              <div className="flex-1 relative min-h-0">
                <LiveMap
                  lat={mapView.lat}
                  lng={mapView.lng}
                  zoom={latSpanToZoom(mapView.latSpan ?? 20)}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>{/* end main content */}

    <BottomBar selectedLoc={selectedLoc} selectedWeather={mapWeather} />
    </div>
  )
}

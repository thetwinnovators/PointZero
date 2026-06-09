// src/flow-globe/liveSky/LiveSkyPanel.jsx
// Right-side panel for Live Sky mode.
// Shows grouped flight cards: tracked, arriving near places, matching routes, alerts.

import { RefreshCw, X, Wifi, WifiOff, Home, Route, MapPin, ScanSearch, Plane, Radio, Navigation, DollarSign } from 'lucide-react'
import { LiveSkyCard } from './LiveSkyCard.jsx'

function SectionHeader({ icon: Icon, label, count }) {
  if (count === 0) return null
  return (
    <div className="flex items-center gap-1.5 mb-2 mt-4 first:mt-0">
      <Icon size={11} className="text-white/25 flex-shrink-0" />
      <span className="text-[10px] font-bold uppercase tracking-widest text-white/35">{label}</span>
      <span className="text-[10px] text-white/20">· {count}</span>
    </div>
  )
}

export function LiveSkyPanel({ store, onClose, onOpenDest, airportCoords }) {
  const {
    flights, grouped, loading, error, lastUpdated,
    filters, toggleFilter,
    trackInput, setTrackInput, trackFlight,
    focusCallsign, focusFlight, clearFocus,
    expandedId, setExpandedId,
    displayLimit, setDisplayLimit,
    refresh,
  } = store

  const totalRelevant = flights.length

  function handleTrack(e) {
    e.preventDefault()
    if (!trackInput.trim()) return
    trackFlight(trackInput.trim())
    setTrackInput('')
  }

  function handleSaveFlight(flight) {
    store.trackFlight(flight.callsign)
  }

  function handleWatchRoute(flight) {
    // Opens the FlightSearch tab pre-filled — delegate to GlobeView via callback
    // For now, just show a toast-style note (full integration in GlobeView wiring)
    console.info('[LiveSky] Watch route:', flight.origin, '→', flight.destination)
  }

  const fmtTime = (iso) => {
    if (!iso) return null
    try { return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
    catch { return iso }
  }

  return (
    <div
      className="flex flex-col h-full w-full overflow-hidden"
      style={{
        background: '#0a0e18',
        borderLeft: '1px solid rgba(255,255,255,0.07)',
      }}
    >
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2 flex-shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-bold text-white/90">Live Sky</span>
          {loading
            ? <RefreshCw size={11} className="animate-spin text-white/30" />
            : error
              ? <WifiOff size={11} className="text-rose-400/70" />
              : <Wifi size={11} className="text-teal-400/70" />
          }
          {totalRelevant > 0 && (
            <span className="text-[11px] font-semibold text-teal-300/80">{totalRelevant} relevant now</span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={refresh}
            disabled={loading}
            className="p-1.5 rounded-lg text-white/25 hover:text-white/60 hover:bg-white/[0.05] transition-colors disabled:opacity-40"
            title="Refresh now"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/25 hover:text-white/60 hover:bg-white/[0.05] transition-colors"
            title="Close Live Sky"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* ── Flight number input ─────────────────────────────────────────────── */}
      <form onSubmit={handleTrack} className="flex gap-1.5 px-3 pb-2 flex-shrink-0">
        <input
          value={trackInput}
          onChange={e => setTrackInput(e.target.value)}
          placeholder="Enter flight number e.g. BA286"
          className="flex-1 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold tracking-wide text-white/85 placeholder:text-white/20 placeholder:font-normal outline-none transition-colors"
          style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
          onFocus={e => { e.target.style.borderColor = 'rgba(45,212,191,0.45)'; e.target.style.background = 'rgba(45,212,191,0.05)' }}
          onBlur={e =>  { e.target.style.borderColor = 'rgba(255,255,255,0.1)';  e.target.style.background = 'rgba(255,255,255,0.05)' }}
        />
        <button
          type="submit"
          disabled={!trackInput.trim()}
          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-30"
          style={{ background: 'rgba(45,212,191,0.16)', border: '1px solid rgba(45,212,191,0.35)', color: '#8df3e3' }}
        >
          Track
        </button>
      </form>

      {/* ── Error banner ────────────────────────────────────────────────────── */}
      {error && (
        <div className="mx-3 mb-2 px-3 py-2 rounded-lg text-[11px] text-rose-300/80 flex-shrink-0"
          style={{ background: 'rgba(251,113,133,0.08)', border: '1px solid rgba(251,113,133,0.2)' }}>
          Live data unavailable — {error}
        </div>
      )}

      {/* ── Filter toggles ──────────────────────────────────────────────────── */}
      <div className="flex flex-wrap gap-1.5 px-3 pb-2 flex-shrink-0">
        {[
          { key: 'routes',  label: 'My routes'       },
          { key: 'places',  label: 'My places'       },
          { key: 'nearby',  label: 'Nearby arrivals' },
          { key: 'alerts',  label: 'Fare alerts'     },
        ].map(({ key, label }) => (
          <button
            key={key}
            onClick={() => toggleFilter(key)}
            className="text-[10px] px-2.5 py-1 rounded-full transition-colors"
            style={{
              background: filters[key] ? 'rgba(45,212,191,0.15)' : 'rgba(255,255,255,0.04)',
              border:     filters[key] ? '1px solid rgba(45,212,191,0.4)' : '1px solid rgba(255,255,255,0.1)',
              color:      filters[key] ? '#8df3e3' : 'rgba(255,255,255,0.4)',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ── Per-section flight limit ────────────────────────────────────────── */}
      <div className="flex items-center gap-2 px-3 pb-2 flex-shrink-0">
        <span className="text-[10px] text-white/25">Show up to</span>
        <input
          type="number"
          min="1"
          max="500"
          value={displayLimit}
          onChange={e => setDisplayLimit(parseInt(e.target.value) || 1)}
          className="w-14 rounded px-1.5 py-0.5 text-[11px] text-white/70 text-center font-mono outline-none transition-colors"
          style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
          onFocus={e => { e.target.style.borderColor = 'rgba(45,212,191,0.45)'; e.target.style.background = 'rgba(45,212,191,0.05)' }}
          onBlur={e =>  { e.target.style.borderColor = 'rgba(255,255,255,0.1)';  e.target.style.background = 'rgba(255,255,255,0.05)' }}
        />
        <span className="text-[10px] text-white/25">flights per section</span>
      </div>

      {/* ── Flight cards ────────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto px-3 pb-3">

        {/* Loading skeleton */}
        {loading && flights.length === 0 && (
          <div className="space-y-2 mt-2">
            {[1,2,3].map(i => (
              <div key={i} className="rounded-xl h-20 skeleton-bar" />
            ))}
          </div>
        )}

        {/* ── FOCUS MODE: one tracked flight number, departure → arrival ──── */}
        {focusCallsign ? (
          <div className="mt-1">
            <button
              onClick={clearFocus}
              className="flex items-center gap-1.5 text-[11px] text-white/45 hover:text-white/85 mb-3 transition-colors"
            >
              ← Back to all flights
            </button>
            <SectionHeader icon={Radio} label={`Tracking ${focusCallsign}`} count={focusFlight ? 1 : 0} />
            {focusFlight ? (
              <LiveSkyCard
                flight={focusFlight}
                expanded={expandedId === focusFlight.callsign}
                onToggle={() => setExpandedId(expandedId === focusFlight.callsign ? null : focusFlight.callsign)}
                onSave={handleSaveFlight}
                onWatchRoute={handleWatchRoute}
                onOpenDest={onOpenDest}
              />
            ) : (
              <div className="rounded-xl px-3 py-5 text-center" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <Plane size={24} className="mx-auto mb-2 text-white/25" />
                <p className="text-[12px] text-white/55 font-medium">Tracking {focusCallsign}</p>
                <p className="text-[11px] text-white/30 mt-1 leading-relaxed">
                  Waiting for a live position — its departure → arrival progress appears once it's airborne and in range.
                </p>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Empty state */}
            {!loading && !error && flights.length === 0 && (
              <div className="py-8 px-2 text-center">
                <Plane size={28} className="mx-auto mb-3 text-white/20" />
                <p className="text-[12px] text-white/50 font-medium mb-1">No relevant flights yet</p>
                <p className="text-[11px] text-white/30 leading-relaxed mb-5">
                  Live Sky surfaces flights arriving near your saved data. To see flights:
                </p>
                <div className="text-left space-y-2.5 mb-5">
                  {[
                    [Home,       'Set a home airport in the Flights tab'],
                    [Route,      'Save a route in Flights → Saved Routes'],
                    [MapPin,     'Add a place in the My Places tab'],
                    [ScanSearch, 'Or track any flight number above'],
                  ].map(([Icon, text]) => (
                    <div key={text} className="flex items-center gap-2 text-[11px] text-white/35">
                      <Icon size={12} className="flex-shrink-0 text-white/25" />
                      <span>{text}</span>
                    </div>
                  ))}
                </div>
                <button
                  onClick={refresh}
                  className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
                  style={{ border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.45)' }}
                >
                  Refresh now
                </button>
              </div>
            )}

            {/* Tracked by you */}
            <SectionHeader icon={Radio} label="Tracked by you" count={grouped.tracked.length} />
            {grouped.tracked.map(f => (
              <LiveSkyCard
                key={f.callsign}
                flight={f}
                expanded={expandedId === f.callsign}
                onToggle={() => setExpandedId(expandedId === f.callsign ? null : f.callsign)}
                onSave={handleSaveFlight}
                onWatchRoute={handleWatchRoute}
                onOpenDest={onOpenDest}
              />
            ))}

            {/* Arriving near your places (top 25) */}
            <SectionHeader icon={MapPin} label="Arriving near your places now" count={grouped.places.length} />
            {grouped.places.map(f => (
              <LiveSkyCard
                key={f.callsign}
                flight={f}
                expanded={expandedId === f.callsign}
                onToggle={() => setExpandedId(expandedId === f.callsign ? null : f.callsign)}
                onSave={handleSaveFlight}
                onWatchRoute={handleWatchRoute}
                onOpenDest={onOpenDest}
              />
            ))}

            {/* Nearby arrivals (top 15) */}
            <SectionHeader icon={Plane} label="Nearby arrivals" count={grouped.nearby.length} />
            {grouped.nearby.map(f => (
              <LiveSkyCard
                key={f.callsign}
                flight={f}
                expanded={expandedId === f.callsign}
                onToggle={() => setExpandedId(expandedId === f.callsign ? null : f.callsign)}
                onSave={handleSaveFlight}
                onWatchRoute={handleWatchRoute}
                onOpenDest={onOpenDest}
              />
            ))}

            {/* Matching saved routes */}
            <SectionHeader icon={Navigation} label="Matching saved routes" count={grouped.routes.length} />
            {grouped.routes.map(f => (
              <LiveSkyCard
                key={f.callsign}
                flight={f}
                expanded={expandedId === f.callsign}
                onToggle={() => setExpandedId(expandedId === f.callsign ? null : f.callsign)}
                onSave={handleSaveFlight}
                onWatchRoute={handleWatchRoute}
                onOpenDest={onOpenDest}
              />
            ))}

            {/* Fare-alert matches */}
            <SectionHeader icon={DollarSign} label="Nearby fare-alert match" count={grouped.alerts.length} />
            {grouped.alerts.map(f => (
              <LiveSkyCard
                key={f.callsign}
                flight={f}
                expanded={expandedId === f.callsign}
                onToggle={() => setExpandedId(expandedId === f.callsign ? null : f.callsign)}
                onSave={handleSaveFlight}
                onWatchRoute={handleWatchRoute}
                onOpenDest={onOpenDest}
              />
            ))}
          </>
        )}

        {/* Last updated */}
        {lastUpdated && (
          <p className="text-[10px] text-white/15 text-center mt-4">
            Updated {new Date(lastUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </p>
        )}
      </div>
    </div>
  )
}

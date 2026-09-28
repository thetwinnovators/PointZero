// daemon/src/live-sky/service.ts
//
// Polls an ADS-B feed for aircraft near the user's relevant destination airports,
// enriches callsigns via adsbdb.com to get origin/destination, scores each flight
// against the user's saved data, and caches everything in SQLite.

import Database from 'better-sqlite3'
import { initLiveSkyTables } from './db.js'

/**
 * Where the aircraft come from.
 *
 * ── Why this moved ──────────────────────────────────────────────────────────
 *
 * The previous feed began answering 403 to every request — measured across four
 * of its endpoints on the same afternoon, all refused. Nothing here was wrong:
 * Live Sky reported "No relevant flights yet" with a checklist of things to set
 * up, to somebody who had already set all of them up, because an empty list is
 * what a refused feed and an empty sky look like from in here.
 *
 * adsb.lol is a drop-in: the same `/v2/point/{lat}/{lng}/{radius}` and
 * `/v2/callsign/{callsign}` paths, the same `{ ac: [...] }` envelope, the same
 * field names on each aircraft. Verified against the live service over Atlanta —
 * 28 aircraft where the old one gave a 403. adsb.fi answers the same query with
 * the same count if this one ever goes the same way.
 *
 * One host, named once, so the next migration is one line rather than three.
 */
const ADSB_BASE = 'https://api.adsb.lol/v2'

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ScoredFlight {
  callsign:    string
  airline:     string
  flightNo:    string
  origin:      string | null
  destination: string | null
  destCity:    string | null
  lat:         number
  lng:         number
  altitude:    number   // feet
  speed:       number   // knots
  heading:     number   // degrees 0-360
  depTime:     string | null
  arrTime:     string | null
  progress:    number   // 0-1 fraction of journey elapsed
  score:       number   // 0-100
  tier:        'teal' | 'indigo' | 'rose'
  matchReason: string
  matchType:   'route' | 'place' | 'place_nearby' | 'alert' | 'tracked'
}

interface SavedRoute { origin: string; dest: string }
interface SavedPlace { name: string; lat: number; lng: number }
interface PriceWatch { dest: string }
interface AirportCoord { iata: string; lat: number; lng: number }
interface RouteCache { callsign: string; origin: string | null; destination: string | null }

// ── Great-circle intermediate points ─────────────────────────────────────────
// Returns evenly-spaced lat/lng samples along the great circle from A to B,
// including A and B. spacingKm controls density (default 800 km).
// Used to find aircraft anywhere along a saved route, not just near airports.

function sampleGreatCirclePoints(
  lat1: number, lng1: number,
  lat2: number, lng2: number,
  spacingKm = 800,
): Array<{ lat: number; lng: number }> {
  const R  = 6371
  const toRad = (d: number) => (d * Math.PI) / 180
  const toDeg = (r: number) => (r * 180) / Math.PI

  const φ1 = toRad(lat1), λ1 = toRad(lng1)
  const φ2 = toRad(lat2), λ2 = toRad(lng2)

  const Δφ = φ2 - φ1
  const Δλ = λ2 - λ1
  const a  = Math.sin(Δφ/2)**2 + Math.cos(φ1)*Math.cos(φ2)*Math.sin(Δλ/2)**2
  const totalKm = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a))

  if (totalKm < spacingKm) return [{ lat: lat1, lng: lng1 }, { lat: lat2, lng: lng2 }]

  const steps = Math.min(Math.ceil(totalKm / spacingKm), 20)   // cap at 20 points
  const points: Array<{ lat: number; lng: number }> = []

  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const δ = 2 * Math.asin(Math.sqrt(a))
    if (δ === 0) { points.push({ lat: lat1, lng: lng1 }); continue }

    const A = Math.sin((1-f)*δ) / Math.sin(δ)
    const B = Math.sin(f*δ)     / Math.sin(δ)

    const x = A*Math.cos(φ1)*Math.cos(λ1) + B*Math.cos(φ2)*Math.cos(λ2)
    const y = A*Math.cos(φ1)*Math.sin(λ1) + B*Math.cos(φ2)*Math.sin(λ2)
    const z = A*Math.sin(φ1)              + B*Math.sin(φ2)

    const φ = Math.atan2(z, Math.sqrt(x*x + y*y))
    const λ = Math.atan2(y, x)
    points.push({ lat: toDeg(φ), lng: toDeg(λ) })
  }

  return points
}

// ── Radial departure corridor scan ───────────────────────────────────────────
// When a home airport is set but no explicit saved routes exist, we can still
// find flights that departed from (or are arriving at) that airport by scanning
// outward in multiple compass directions. Generates a grid of sample points
// radiating from the hub in `numBearings` directions, up to `maxDistKm` away
// with `spacingKm` between rings.
//
// Example: ATL, 8 bearings, spacing 800 km, max 3200 km →
//   ring 1 (800 km):  8 points  — flights 1-2 h out
//   ring 2 (1600 km): 8 points  — flights 3-4 h out (mid-Atlantic starts here)
//   ring 3 (2400 km): 8 points  — flights 5-6 h out
//   ring 4 (3200 km): 8 points  — flights 7-8 h out (Europe/Pacific)
// = 32 query points covering the whole sky from that hub

function buildRadialScanPoints(
  lat: number, lng: number,
  numBearings = 8,
  spacingKm   = 800,
  maxDistKm   = 3200,
): Array<{ lat: number; lng: number }> {
  const R      = 6371
  const toRad  = (d: number) => (d * Math.PI) / 180
  const toDeg  = (r: number) => (r * 180) / Math.PI
  const φ1     = toRad(lat)
  const λ1     = toRad(lng)
  const points: Array<{ lat: number; lng: number }> = []

  const rings = Math.ceil(maxDistKm / spacingKm)
  for (let ring = 1; ring <= rings; ring++) {
    const distKm = ring * spacingKm
    const d = distKm / R   // angular distance in radians

    for (let b = 0; b < numBearings; b++) {
      const bearing = toRad((b * 360) / numBearings)   // evenly spaced bearings

      const φ2 = Math.asin(
        Math.sin(φ1) * Math.cos(d) + Math.cos(φ1) * Math.sin(d) * Math.cos(bearing)
      )
      const λ2 = λ1 + Math.atan2(
        Math.sin(bearing) * Math.sin(d) * Math.cos(φ1),
        Math.cos(d) - Math.sin(φ1) * Math.sin(φ2),
      )

      const outLat = toDeg(φ2)
      const outLng = ((toDeg(λ2) + 540) % 360) - 180   // normalise to -180..180
      if (Number.isFinite(outLat) && Number.isFinite(outLng)) {
        points.push({ lat: outLat, lng: outLng })
      }
    }
  }

  return points
}

// ── Haversine distance (km) ───────────────────────────────────────────────────

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

// ── Airline name from 2-letter ICAO prefix (best-effort) ─────────────────────

const AIRLINE_NAMES: Record<string, string> = {
  AA:'American', UA:'United', DL:'Delta', WN:'Southwest', B6:'JetBlue',
  AS:'Alaska', F9:'Frontier', NK:'Spirit', G4:'Allegiant', HA:'Hawaiian',
  BA:'British Airways', LH:'Lufthansa', AF:'Air France', KL:'KLM',
  EK:'Emirates', QR:'Qatar', NH:'ANA', JL:'JAL', SQ:'Singapore',
  CX:'Cathay Pacific', QF:'Qantas', NZ:'Air New Zealand', AC:'Air Canada',
  IB:'Iberia', AZ:'ITA Airways', TK:'Turkish', SU:'Aeroflot',
  ET:'Ethiopian', KQ:'Kenya', MS:'EgyptAir', RJ:'Royal Jordanian',
}

function airlineFromCallsign(callsign: string): string {
  const prefix2 = callsign.slice(0, 2).toUpperCase()
  const prefix3 = callsign.slice(0, 3).toUpperCase()
  return AIRLINE_NAMES[prefix2] ?? AIRLINE_NAMES[prefix3] ?? prefix2
}

// ── LiveSkyService ────────────────────────────────────────────────────────────

export class LiveSkyService {
  private db: Database.Database
  // Airport coords passed in from the daemon (loaded from airportCoords.js equivalent)
  private airportCoords: AirportCoord[]

  constructor(dbPath: string, airportCoords: AirportCoord[] = []) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    initLiveSkyTables(this.db)
    this.airportCoords = airportCoords
  }

  // ── Settings ────────────────────────────────────────────────────────────────

  getSetting(key: string): string | null {
    const row = this.db.prepare(`SELECT value FROM live_sky_settings WHERE key = ?`).get(key) as any
    return row?.value ?? null
  }

  setSetting(key: string, value: string): void {
    this.db.prepare(`INSERT OR REPLACE INTO live_sky_settings (key, value) VALUES (?, ?)`).run(key, value)
  }

  getNearbyRadiusKm(): number {
    return Number(this.getSetting('nearby_radius_km') ?? '50')
  }

  // ── Tracked flights ──────────────────────────────────────────────────────────

  listTracked(): { callsign: string; addedAt: string; label: string | null }[] {
    return (this.db.prepare(`SELECT * FROM live_sky_tracked ORDER BY added_at DESC`).all() as any[])
      .map(r => ({ callsign: r.callsign, addedAt: r.added_at, label: r.label ?? null }))
  }

  addTracked(callsign: string, label?: string): void {
    this.db.prepare(
      `INSERT OR REPLACE INTO live_sky_tracked (callsign, added_at, label) VALUES (?, ?, ?)`
    ).run(callsign.toUpperCase(), new Date().toISOString(), label ?? null)
  }

  removeTracked(callsign: string): void {
    this.db.prepare(`DELETE FROM live_sky_tracked WHERE callsign = ?`).run(callsign.toUpperCase())
  }

  // ── Route-enrichment cache ───────────────────────────────────────────────────

  private getCachedRoute(callsign: string): RouteCache | null {
    const SIX_HOURS = 6 * 60 * 60 * 1000
    const row = this.db.prepare(`SELECT * FROM live_sky_route_cache WHERE callsign = ?`).get(callsign) as any
    if (!row) return null
    if (Date.now() - new Date(row.fetched_at).getTime() > SIX_HOURS) return null
    return { callsign: row.callsign, origin: row.origin ?? null, destination: row.destination ?? null }
  }

  private setCachedRoute(callsign: string, origin: string | null, destination: string | null): void {
    this.db.prepare(
      `INSERT OR REPLACE INTO live_sky_route_cache (callsign, origin, destination, fetched_at) VALUES (?,?,?,?)`
    ).run(callsign, origin, destination, new Date().toISOString())
  }

  // ── Airport coord helpers ────────────────────────────────────────────────────

  private coordsForIata(iata: string): { lat: number; lng: number } | null {
    return this.airportCoords.find(a => a.iata === iata) ?? null
  }

  private nearestAirportIata(lat: number, lng: number, maxKm: number): string | null {
    let best: string | null = null
    let bestDist = Infinity
    for (const a of this.airportCoords) {
      const d = haversineKm(lat, lng, a.lat, a.lng)
      if (d < bestDist && d <= maxKm) { bestDist = d; best = a.iata }
    }
    return best
  }

  private airportsWithinKm(lat: number, lng: number, km: number): string[] {
    return this.airportCoords
      .filter(a => haversineKm(lat, lng, a.lat, a.lng) <= km)
      .map(a => a.iata)
  }

  // ── Fetch live aircraft from airplanes.live ───────────────────────────────────
  // Uses the internal fetch available in Node 18+/Fastify environment.
  // Queries a 1° bounding box around each target airport.

  private async fetchAircraftNear(lat: number, lng: number): Promise<any[]> {
    const deg = 1.0
    const url = `${ADSB_BASE}/point/${lat}/${lng}/${Math.round(deg * 111)}`
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'FlowAgent/1.0 (personal flight tracker)' },
      })
      if (!res.ok) return []
      const data = await res.json() as any
      // The feed returns { ac: [...] }
      return Array.isArray(data?.ac) ? data.ac : []
    } catch { return [] }
  }

  // ── Enrich callsign → route via adsbdb.com ───────────────────────────────────

  private async enrichCallsign(callsign: string): Promise<RouteCache> {
    const cached = this.getCachedRoute(callsign)
    if (cached) return cached

    try {
      const res = await fetch(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(callsign)}`, {
        signal: AbortSignal.timeout(5000),
        headers: { 'User-Agent': 'FlowAgent/1.0' },
      })
      if (!res.ok) { this.setCachedRoute(callsign, null, null); return { callsign, origin: null, destination: null } }
      const data = await res.json() as any
      // Response shape: { response: { flightroute: { origin: { iata_code }, destination: { iata_code } } } }
      const fr = data?.response?.flightroute
      const origin = fr?.origin?.iata_code ?? null
      const dest   = fr?.destination?.iata_code ?? null
      this.setCachedRoute(callsign, origin, dest)
      return { callsign, origin, destination: dest }
    } catch {
      this.setCachedRoute(callsign, null, null)
      return { callsign, origin: null, destination: null }
    }
  }

  // ── Build target airport set from saved data ─────────────────────────────────

  buildTargetAirports(
    routes:  SavedRoute[],
    places:  SavedPlace[],
    watches: PriceWatch[],
    radiusKm: number,
  ): Set<string> {
    const targets = new Set<string>()

    // Route destinations
    for (const r of routes) if (r.dest) targets.add(r.dest.toUpperCase())

    // Watch destinations
    for (const w of watches) if (w.dest) targets.add(w.dest.toUpperCase())

    // Place nearest airports + radius expansion
    for (const p of places) {
      const nearest = this.nearestAirportIata(p.lat, p.lng, 100)
      if (nearest) targets.add(nearest)
      const nearby = this.airportsWithinKm(p.lat, p.lng, radiusKm)
      for (const a of nearby) targets.add(a)
    }

    return targets
  }

  // ── Score a flight against saved data ───────────────────────────────────────

  private scoreFlightAgainstData(
    destination: string,
    altitude: number,
    routes: SavedRoute[],
    places: SavedPlace[],
    watches: PriceWatch[],
    radiusKm: number,
    trackedCallsigns: Set<string>,
    callsign: string,
    homeAirport?: string | null,
  ): { score: number; matchReason: string; matchType: ScoredFlight['matchType'] } | null {

    let score = 0
    let matchReason = ''
    let matchType: ScoredFlight['matchType'] = 'route'

    // Home airport arrival — always surfaced even with no saved routes
    if (homeAirport && destination === homeAirport.toUpperCase()) {
      score += 30
      matchReason = `Arriving at your home airport (${homeAirport.toUpperCase()})`
      matchType = 'place'
    }

    // Exact saved-route destination
    const routeMatch = routes.find(r => r.dest?.toUpperCase() === destination)
    if (routeMatch) {
      score += 50
      matchReason = `Matches your saved route ${routeMatch.origin} → ${destination}`
      matchType = 'route'
    }

    // Exact saved-place airport
    const destCoords = this.coordsForIata(destination)
    if (destCoords) {
      for (const p of places) {
        const dist = haversineKm(p.lat, p.lng, destCoords.lat, destCoords.lng)
        if (dist <= 15) {
          score += 40
          matchReason = `Arriving near your saved place "${p.name}" (${destination} is ${Math.round(dist)} km away)`
          matchType = 'place'
          break
        } else if (dist <= radiusKm) {
          score += 25
          matchReason = `Arriving within ${radiusKm} km of your saved place "${p.name}"`
          matchType = 'place_nearby'
          break
        }
      }
    }

    // Price-alert destination
    const alertMatch = watches.find(w => w.dest?.toUpperCase() === destination)
    if (alertMatch) {
      score += 20
      if (!matchReason) {
        matchReason = `Destination has an active fare alert`
        matchType = 'alert'
      }
    }

    // On approach bonus
    if (altitude > 0 && altitude < 10000) score += 10

    // Manually tracked
    if (trackedCallsigns.has(callsign.toUpperCase())) {
      score += 100 // always surfaced
      matchReason = `Tracked by you`
      matchType = 'tracked'
    }

    if (score === 0) return null

    return { score: Math.min(score, 100), matchReason, matchType }
  }

  // ── Fetch a single aircraft by callsign from airplanes.live ─────────────────

  private async fetchAircraftByCallsign(callsign: string): Promise<any | null> {
    try {
      const res = await fetch(`${ADSB_BASE}/callsign/${encodeURIComponent(callsign)}`, {
        signal: AbortSignal.timeout(6000),
        headers: { 'User-Agent': 'FlowAgent/1.0 (personal flight tracker)' },
      })
      if (!res.ok) return null
      const data = await res.json() as any
      const ac = Array.isArray(data?.ac) ? data.ac[0] : null
      return ac ?? null
    } catch { return null }
  }

  // ── Main method: get scored flights ─────────────────────────────────────────

  async getScoredFlights(
    routes:    SavedRoute[],
    places:    SavedPlace[],
    watches:   PriceWatch[],
    homeAirport?: string | null,
  ): Promise<ScoredFlight[]> {
    const radiusKm = this.getNearbyRadiusKm()
    const trackedRows = this.listTracked()
    const trackedCallsigns = new Set(trackedRows.map(t => t.callsign.toUpperCase()))

    const targetAirports = this.buildTargetAirports(routes, places, watches, radiusKm)

    // Seed with home airport if set (so Live Sky is useful even with no saved routes)
    if (homeAirport) {
      const uc = homeAirport.toUpperCase()
      const coords = this.coordsForIata(uc)
      if (coords) targetAirports.add(uc)
    }

    // ── Build full query-point list ──────────────────────────────────────────
    // 1. Points near each target airport (destination area)
    // 2. Points sampled along each saved route's great-circle path (full-route coverage)
    const queryPoints: Array<{ lat: number; lng: number; label: string }> = []

    for (const iata of targetAirports) {
      const coords = this.coordsForIata(iata)
      if (coords) queryPoints.push({ ...coords, label: iata })
    }

    // Radial departure corridor: when a home airport is set, scan outward in 8 compass
    // directions at 800 km intervals (up to 3200 km). This finds flights that departed
    // from (or are arriving at) the home hub even if they are currently far away — no
    // saved routes needed. Covers roughly 8 h of flight time in every direction.
    if (homeAirport) {
      const uc = homeAirport.toUpperCase()
      const coords = this.coordsForIata(uc)
      if (coords) {
        const radialPts = buildRadialScanPoints(coords.lat, coords.lng, 8, 800, 3200)
        for (const pt of radialPts) {
          queryPoints.push({ lat: pt.lat, lng: pt.lng, label: `${uc}-radial` })
        }
      }
    }

    // Great-circle sampling: covers aircraft anywhere on the route, not just near airports.
    // We use 800 km spacing → ATL→NRT (~11,000 km) generates ~14 sample points.
    for (const route of routes) {
      const oCoords = route.origin ? this.coordsForIata(route.origin.toUpperCase()) : null
      const dCoords = route.dest   ? this.coordsForIata(route.dest.toUpperCase())   : null
      if (!oCoords || !dCoords) continue

      const samples = sampleGreatCirclePoints(oCoords.lat, oCoords.lng, dCoords.lat, dCoords.lng, 800)
      // Skip the first and last point — already covered by airport queries above
      for (let i = 1; i < samples.length - 1; i++) {
        queryPoints.push({ ...samples[i], label: `${route.origin}-${route.dest}-${i}` })
      }
    }

    // Fetch aircraft near all query points (deduplicated by callsign)
    const seen = new Map<string, any>()
    for (const point of queryPoints) {
      const aircraft = await this.fetchAircraftNear(point.lat, point.lng)
      for (const ac of aircraft) {
        const cs = (ac.flight ?? ac.callsign ?? '').trim().toUpperCase()
        if (!cs || seen.has(cs)) continue
        if (ac.on_ground || ac.gnd) continue  // skip ground traffic
        seen.set(cs, ac)
      }
    }

    // Manually tracked flights — fetch directly by callsign regardless of target airports
    for (const tracked of trackedRows) {
      const cs = tracked.callsign.toUpperCase()
      if (seen.has(cs)) continue
      const ac = await this.fetchAircraftByCallsign(cs)
      if (ac && !ac.on_ground && !ac.gnd) {
        seen.set(cs, { ...ac, flight: cs })
      }
    }

    // Enrich in batches of 5 to avoid hammering adsbdb
    const callsigns = [...seen.keys()]
    const enriched = new Map<string, RouteCache>()
    for (let i = 0; i < callsigns.length; i += 5) {
      const batch = callsigns.slice(i, i + 5)
      const results = await Promise.all(batch.map(cs => this.enrichCallsign(cs)))
      for (const r of results) enriched.set(r.callsign.toUpperCase(), r)
      // Small delay between batches to be polite
      if (i + 5 < callsigns.length) await new Promise(r => setTimeout(r, 200))
    }

    // Score and assemble
    const scored: ScoredFlight[] = []
    for (const [callsign, ac] of seen.entries()) {
      if (ac._tracked_stub) continue  // skip stubs with no position

      const route = enriched.get(callsign)
      const destination = route?.destination?.toUpperCase() ?? null

      const lat      = Number(ac.lat ?? ac.latitude  ?? 0)
      const lng      = Number(ac.lon ?? ac.longitude ?? 0)
      const altitude = Number(ac.alt_baro ?? ac.altitude ?? ac.alt ?? 0)
      const speed    = Number(ac.gs ?? ac.speed ?? 0)
      const heading  = Number(ac.track ?? ac.heading ?? 0)

      // Only include flights with a resolved destination that matches our targets,
      // OR manually tracked flights, OR flights near the home airport (even if
      // enrichment couldn't resolve their destination yet)
      const isTracked    = trackedCallsigns.has(callsign)
      const targetMatch  = destination && targetAirports.has(destination)
      const nearHomeApproach = homeAirport && !destination && (() => {
        const coords = this.coordsForIata(homeAirport.toUpperCase())
        if (!coords) return false
        return haversineKm(lat, lng, coords.lat, coords.lng) <= 200
      })()
      if (!destination && !isTracked && !nearHomeApproach) continue
      if (!targetMatch && !isTracked && !nearHomeApproach) continue

      const scoreResult = this.scoreFlightAgainstData(
        destination ?? '',
        altitude,
        routes, places, watches,
        radiusKm, trackedCallsigns, callsign,
        homeAirport,
      )
      if (!scoreResult && !isTracked && !nearHomeApproach) continue

      const { score, matchReason, matchType } = scoreResult ?? (isTracked ? {
        score: 100,
        matchReason: 'Tracked by you',
        matchType: 'tracked' as const,
      } : {
        score: 20,
        matchReason: `Near your home airport (${homeAirport?.toUpperCase()})`,
        matchType: 'place_nearby' as const,
      })

      const tier: ScoredFlight['tier'] =
        score >= 50 ? 'teal' :
        score >= 25 ? 'indigo' : 'rose'

      const destCoords = destination ? this.coordsForIata(destination) : null
      const originCoords = route?.origin ? this.coordsForIata(route.origin) : null

      // Estimate journey progress from position (rough great-circle interpolation)
      let progress = 0.5
      if (destCoords && originCoords && lat && lng) {
        const totalDist = haversineKm(originCoords.lat, originCoords.lng, destCoords.lat, destCoords.lng)
        const remaining = haversineKm(lat, lng, destCoords.lat, destCoords.lng)
        if (totalDist > 0) progress = Math.max(0, Math.min(1, 1 - remaining / totalDist))
      }

      scored.push({
        callsign,
        airline:     airlineFromCallsign(callsign),
        flightNo:    callsign,
        origin:      route?.origin ?? null,
        destination: destination ?? null,
        destCity:    null,   // enriched by frontend from airportData.js
        lat, lng, altitude, speed, heading,
        depTime:  null,  // adsbdb free tier does not include schedule times
        arrTime:  null,
        progress,
        score,
        tier,
        matchReason,
        matchType,
      })
    }

    // Sort by score descending
    scored.sort((a, b) => b.score - a.score)
    return scored
  }

  /** Wrapper that adds diagnostic info to the response for troubleshooting */
  async getScoredFlightsWithDebug(
    routes: SavedRoute[], places: SavedPlace[], watches: PriceWatch[], homeAirport?: string | null
  ): Promise<{ flights: ScoredFlight[]; debug: Record<string, any> }> {
    const radiusKm = this.getNearbyRadiusKm()
    const targetAirports = this.buildTargetAirports(routes, places, watches, radiusKm)
    if (homeAirport) {
      const uc = homeAirport.toUpperCase()
      if (this.coordsForIata(uc)) targetAirports.add(uc)
    }

    // Test one airport to check API reachability
    let apiTest: Record<string, any> = { tried: false }
    const testAirport = [...targetAirports][0]
    if (testAirport) {
      const coords = this.coordsForIata(testAirport)
      if (coords) {
        try {
          const url = `${ADSB_BASE}/point/${coords.lat}/${coords.lng}/150`
          const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'FlowAgent/1.0' } })
          const data = res.ok ? await res.json() : null
          apiTest = { tried: true, airport: testAirport, url, status: res.status, acCount: Array.isArray(data?.ac) ? data.ac.length : null, rawKeys: data ? Object.keys(data) : null }
        } catch (e: any) {
          apiTest = { tried: true, airport: testAirport, error: e?.message }
        }
      }
    }

    const flights = await this.getScoredFlights(routes, places, watches, homeAirport)
    return {
      flights,
      debug: {
        targetAirports: [...targetAirports],
        radialScanPoints: (() => {
          if (!homeAirport) return 0
          const coords = this.coordsForIata(homeAirport.toUpperCase())
          return coords ? buildRadialScanPoints(coords.lat, coords.lng, 8, 800, 3200).length : 0
        })(),
        // Count intermediate route sample points (on top of airport queries)
        routeSamplePoints: routes.reduce((sum, r) => {
          const o = r.origin ? this.coordsForIata(r.origin.toUpperCase()) : null
          const d = r.dest   ? this.coordsForIata(r.dest.toUpperCase())   : null
          if (!o || !d) return sum
          const pts = sampleGreatCirclePoints(o.lat, o.lng, d.lat, d.lng, 800)
          return sum + Math.max(0, pts.length - 2)  // exclude endpoints (already in targetAirports)
        }, 0),
        savedRoutes: routes.length, savedPlaces: places.length, priceWatches: watches.length,
        homeAirport: homeAirport ?? null,
        tracked: this.listTracked().map(t => t.callsign),
        apiTest,
      }
    }
  }

  close(): void { this.db.close() }
}

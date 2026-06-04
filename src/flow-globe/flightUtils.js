// ── Date helpers ──────────────────────────────────────────────────────────────

export function dateOffset(days) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

export function shortDate(iso) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export function timeAgo(iso) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60)    return 'just now'
  if (s < 3600)  return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

// ── Daemon helpers ─────────────────────────────────────────────────────────────

async function getDaemonInfo() {
  try {
    const r = await fetch('/api/daemon/info')
    if (!r.ok) return null
    return await r.json()
  } catch { return null }
}

// ── Price parsing helpers ──────────────────────────────────────────────────────

function extractFlightPrice(result, tripType) {
  let data = result
  if (Array.isArray(result)) {
    for (const item of result) {
      if (item?.type === 'text' && item?.text) {
        try { data = JSON.parse(item.text); break } catch { /* skip */ }
      }
    }
  }
  const raw = tripType === 'roundtrip'
    ? data?.cheapest_round_trip_option?.[0]?.price
    : data?.cheapest_flight?.[0]?.price
  if (!raw) return null
  const n = parseInt(String(raw).replace(/[^0-9]/g, ''), 10)
  return isNaN(n) ? null : n
}

function extractFlightOptions(result, tripType) {
  let data = result
  if (Array.isArray(result)) {
    for (const item of result) {
      if (item?.type === 'text' && item?.text) {
        try { data = JSON.parse(item.text); break } catch { /* skip */ }
      }
    }
  }
  const arr = tripType === 'roundtrip'
    ? (data?.cheapest_round_trip_option ?? data?.best_flights ?? [])
    : (data?.cheapest_flight ?? data?.best_flights ?? [])
  if (!Array.isArray(arr) || arr.length === 0) return []

  return arr.slice(0, 3).map((f) => {
    const priceStr = String(f?.price ?? '')
    const price    = parseInt(priceStr.replace(/[^0-9]/g, ''), 10)
    const airline  = Array.isArray(f?.airlines) ? f.airlines.join(', ')
      : (f?.airline ?? f?.operated_by ?? f?.carrier ?? null)
    const stops    = f?.stops != null ? Number(f.stops)
      : Array.isArray(f?.layovers) ? f.layovers.length
      : null
    return {
      price:       isNaN(price) ? null : price,
      airline,
      duration:    f?.duration ?? f?.total_duration ?? f?.flight_duration ?? null,
      stops,
      departTime:  f?.departure_time ?? f?.depart_time ?? null,
      arrivalTime: f?.arrival_time   ?? f?.arrive_time  ?? null,
    }
  }).filter((f) => f.price != null)
}

// ── Distance-based fare estimate ────────────────────────────────────────────────
// Shown immediately on a place card (and kept when the live flights MCP is offline)
// so a cheapest-price figure always appears, then upgraded to the live fare when it
// loads. Great-circle distance → a rough round-trip economy fare.

export function haversineMiles(lat1, lng1, lat2, lng2) {
  const R = 3958.8 // Earth radius, miles
  const toRad = (d) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

/**
 * Rough round-trip economy fare from origin/destination coordinates. Calibrated so
 * short domestic hops land ~$120–200 and long-haul intercontinental ~$850–1300.
 * Returns null for same-metro pairs or missing coordinates. Ballpark only — the UI
 * labels it "est" and replaces it with the live fare when available.
 */
export function estimateRoundTrip({ fromLat, fromLng, toLat, toLng }) {
  if ([fromLat, fromLng, toLat, toLng].some((n) => typeof n !== 'number' || Number.isNaN(n))) return null
  const miles = haversineMiles(fromLat, fromLng, toLat, toLng)
  if (miles < 25) return null
  const fare = 80 + miles * 2 * 0.07 // ~$0.07/mi each way + $80 base
  return Math.max(60, Math.round(fare / 5) * 5) // tidy to nearest $5
}

// ── Price fetching ─────────────────────────────────────────────────────────────

export async function fetchCheapestPrice({ origin, dest, departDate, returnDate, tripType }) {
  const empty = (reason) => ({ price: null, options: [], reason })

  try {
    const info = await getDaemonInfo()
    if (!info) return empty('daemon_offline')

    const toolId = tripType === 'roundtrip'
      ? 'docker_mcp::google-flights::get_round_trip_flights'
      : 'docker_mcp::google-flights::get_flights_on_date'

    const params = tripType === 'roundtrip'
      ? { origin, destination: dest, departure_date: departDate, return_date: returnDate, return_cheapest_only: true }
      : { origin, destination: dest, date: departDate, return_cheapest_only: true }

    const jobRes = await fetch('/api/daemon-proxy/jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${info.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolId, params }),
    })
    if (!jobRes.ok) return empty('daemon_error')
    const { jobId } = await jobRes.json()
    if (!jobId) return empty('daemon_error')

    const sseRes = await fetch(`/api/daemon-proxy/jobs/${jobId}`, {
      headers: { Authorization: `Bearer ${info.token}`, Accept: 'text/event-stream' },
      signal: AbortSignal.timeout(20_000),
    })
    if (!sseRes.ok || !sseRes.body) return empty('daemon_error')

    const reader  = sseRes.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      const chunks = buf.split('\n\n')
      buf = chunks.pop() ?? ''
      for (const chunk of chunks) {
        if (!chunk.startsWith('data: ')) continue
        try {
          const evt = JSON.parse(chunk.slice(6))
          if (evt.type === 'done') {
            reader.cancel().catch(() => {})
            return {
              price:   extractFlightPrice(evt.result, tripType),
              options: extractFlightOptions(evt.result, tripType),
              reason:  null,
            }
          }
          if (evt.type === 'failed' || evt.type === 'cancelled') {
            reader.cancel().catch(() => {})
            const reason = evt.error?.code === 'adapter_failure' ? 'mcp_unavailable' : 'mcp_failed'
            return empty(reason)
          }
        } catch { /* ignore malformed SSE frame */ }
      }
    }
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return empty('timeout')
    return empty('network_error')
  }
  return empty('mcp_failed')
}

// ── Link builders ──────────────────────────────────────────────────────────────

export function buildLinks({ origin, dest, departDate, returnDate, tripType }) {
  const org = origin.toUpperCase()
  const dst = dest.toUpperCase()
  const rt  = tripType === 'roundtrip'
  return [
    {
      name:         'Google Flights',
      hint:         'google.com/travel/flights',
      accent:       'rgba(14,210,238,0.70)',
      bg:           'rgba(14,210,238,0.07)',
      border:       'rgba(14,210,238,0.18)',
      url:          `https://www.google.com/travel/flights?q=Flights+from+${org}+to+${dst}`,
      hasLivePrice: true,
    },
    {
      name:         'Kayak',
      hint:         'kayak.com',
      accent:       'rgba(255,106,0,0.85)',
      bg:           'rgba(255,106,0,0.06)',
      border:       'rgba(255,106,0,0.18)',
      url: rt
        ? `https://www.kayak.com/flights/${org}-${dst}/${departDate}/${returnDate}`
        : `https://www.kayak.com/flights/${org}-${dst}/${departDate}`,
      hasLivePrice: false,
    },
  ]
}

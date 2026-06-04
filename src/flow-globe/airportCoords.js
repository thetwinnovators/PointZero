// Approximate coordinates for resolving a HOME airport (the flight origin) to a
// lat/lng so we can show a distance-based round-trip price estimate on saved
// places when a live fare isn't available. City-level precision is plenty here —
// a few miles of error changes the ballpark fare by under a dollar.
//
// Destinations don't need this map: saved places already carry their own
// lat/lng. Covers all US airports in airportData.js (a US user's home airport)
// plus Canada and the major global hubs. Unknown codes return null → the card
// falls back to live-only pricing.

export const AIRPORT_COORDS = {
  // ── United States ──────────────────────────────────────────────────────────
  ATL: { lat: 33.64, lng: -84.43 }, LAX: { lat: 33.94, lng: -118.41 },
  ORD: { lat: 41.98, lng: -87.90 }, DFW: { lat: 32.90, lng: -97.04 },
  DEN: { lat: 39.86, lng: -104.67 }, JFK: { lat: 40.64, lng: -73.78 },
  LGA: { lat: 40.78, lng: -73.87 }, EWR: { lat: 40.69, lng: -74.17 },
  SFO: { lat: 37.62, lng: -122.38 }, SEA: { lat: 47.45, lng: -122.31 },
  LAS: { lat: 36.08, lng: -115.15 }, MCO: { lat: 28.43, lng: -81.31 },
  MIA: { lat: 25.79, lng: -80.29 }, CLT: { lat: 35.21, lng: -80.94 },
  PHX: { lat: 33.43, lng: -112.01 }, IAH: { lat: 29.99, lng: -95.34 },
  HOU: { lat: 29.65, lng: -95.28 }, BOS: { lat: 42.36, lng: -71.01 },
  MSP: { lat: 44.88, lng: -93.22 }, DTW: { lat: 42.21, lng: -83.35 },
  FLL: { lat: 26.07, lng: -80.15 }, PHL: { lat: 39.87, lng: -75.24 },
  BWI: { lat: 39.18, lng: -76.67 }, DCA: { lat: 38.85, lng: -77.04 },
  IAD: { lat: 38.95, lng: -77.46 }, MDW: { lat: 41.79, lng: -87.75 },
  SAN: { lat: 32.73, lng: -117.19 }, TPA: { lat: 27.98, lng: -82.53 },
  PDX: { lat: 45.59, lng: -122.60 }, HNL: { lat: 21.32, lng: -157.92 },
  AUS: { lat: 30.19, lng: -97.67 }, BNA: { lat: 36.12, lng: -86.68 },
  SLC: { lat: 40.79, lng: -111.98 }, STL: { lat: 38.75, lng: -90.37 },
  MCI: { lat: 39.30, lng: -94.71 }, RDU: { lat: 35.88, lng: -78.79 },
  MSY: { lat: 29.99, lng: -90.26 }, SMF: { lat: 38.69, lng: -121.59 },
  SJC: { lat: 37.36, lng: -121.93 }, OAK: { lat: 37.71, lng: -122.22 },
  RSW: { lat: 26.54, lng: -81.76 }, MKE: { lat: 42.95, lng: -87.90 },
  PIT: { lat: 40.49, lng: -80.23 }, CLE: { lat: 41.41, lng: -81.85 },
  IND: { lat: 39.72, lng: -86.29 }, CVG: { lat: 39.05, lng: -84.67 },
  CMH: { lat: 40.00, lng: -82.89 }, SAT: { lat: 29.53, lng: -98.47 },
  SNA: { lat: 33.68, lng: -117.87 }, BUR: { lat: 34.20, lng: -118.36 },
  LGB: { lat: 33.82, lng: -118.15 }, ONT: { lat: 34.06, lng: -117.60 },
  OGG: { lat: 20.90, lng: -156.43 }, ABQ: { lat: 35.04, lng: -106.61 },
  TUL: { lat: 36.20, lng: -95.89 }, OKC: { lat: 35.39, lng: -97.60 },
  GRR: { lat: 42.88, lng: -85.52 }, BDL: { lat: 41.94, lng: -72.68 },
  PVD: { lat: 41.73, lng: -71.43 }, MEM: { lat: 35.04, lng: -89.98 },
  JAX: { lat: 30.49, lng: -81.69 },

  // ── Canada ───────────────────────────────────────────────────────────────
  YYZ: { lat: 43.68, lng: -79.63 }, YVR: { lat: 49.19, lng: -123.18 },
  YUL: { lat: 45.47, lng: -73.74 }, YYC: { lat: 51.13, lng: -114.01 },
  YEG: { lat: 53.31, lng: -113.58 }, YOW: { lat: 45.32, lng: -75.67 },
  YHZ: { lat: 44.88, lng: -63.51 },

  // ── Major global hubs (likely origins / common saved homes) ─────────────────
  MEX: { lat: 19.44, lng: -99.07 }, CUN: { lat: 21.04, lng: -86.87 },
  LHR: { lat: 51.47, lng: -0.45 }, LGW: { lat: 51.15, lng: -0.19 },
  MAN: { lat: 53.36, lng: -2.27 }, DUB: { lat: 53.42, lng: -6.27 },
  CDG: { lat: 49.01, lng: 2.55 }, AMS: { lat: 52.31, lng: 4.76 },
  FRA: { lat: 50.04, lng: 8.56 }, MAD: { lat: 40.47, lng: -3.56 },
  BCN: { lat: 41.30, lng: 2.08 }, FCO: { lat: 41.80, lng: 12.25 },
  ZRH: { lat: 47.46, lng: 8.55 }, LIS: { lat: 38.77, lng: -9.13 },
  DXB: { lat: 25.25, lng: 55.36 }, DOH: { lat: 25.27, lng: 51.61 },
  IST: { lat: 41.28, lng: 28.75 }, TLV: { lat: 32.01, lng: 34.89 },
  NRT: { lat: 35.77, lng: 140.39 }, HND: { lat: 35.55, lng: 139.78 },
  ICN: { lat: 37.46, lng: 126.44 }, PEK: { lat: 40.08, lng: 116.58 },
  PVG: { lat: 31.14, lng: 121.81 }, HKG: { lat: 22.31, lng: 113.91 },
  SIN: { lat: 1.36, lng: 103.99 }, BKK: { lat: 13.69, lng: 100.75 },
  DEL: { lat: 28.56, lng: 77.10 }, BOM: { lat: 19.09, lng: 72.87 },
  SYD: { lat: -33.94, lng: 151.18 }, MEL: { lat: -37.67, lng: 144.84 },
  AKL: { lat: -37.01, lng: 174.79 }, GRU: { lat: -23.43, lng: -46.47 },
  EZE: { lat: -34.82, lng: -58.54 }, JNB: { lat: -26.13, lng: 28.24 },
  CPT: { lat: -33.97, lng: 18.60 }, NBO: { lat: -1.32, lng: 36.93 },
  LOS: { lat: 6.58, lng: 3.32 }, ABV: { lat: 9.01, lng: 7.27 },
  CAI: { lat: 30.11, lng: 31.41 }, ADD: { lat: 8.98, lng: 38.80 },
  ACC: { lat: 5.61, lng: -0.17 },
}

/** Returns { lat, lng } for an IATA code, or null when unknown. */
export function airportCoords(iata) {
  if (!iata) return null
  return AIRPORT_COORDS[String(iata).trim().toUpperCase()] ?? null
}

// src/data-flow/geo/detectGeo.ts
//
// Working out whether a dataset is about places, and which columns say so.
//
// ── Name and values both have to agree ───────────────────────────────────────
//
// A column called `lat` of values between -90 and 90 is a latitude. A column
// called `lat` of values in the thousands is something else — a lattice index, a
// laterality code, a truncated header — and plotting it on a map would put
// points in the sea and label them confidently. Neither signal decides alone,
// which is the same rule `inferFieldTypes` uses for identifiers and for the same
// reason: the confident wrong answer is the expensive one.
//
// ── Matching is against the map that will actually be drawn ──────────────────
//
// Country matching uses the ISO codes and names in `world.geo.json` rather than
// a list kept somewhere else. A dataset matches if the map has the places in it,
// which is the only question that matters, and the count of what did not match
// is reported so a chart of half the data never looks like a chart of all of it.

import type { Dataset, DataField } from '../types/dataset.js'

export type GeoKind = 'latitude' | 'longitude' | 'countryCode' | 'countryName'

export interface GeoField {
  field: DataField
  kind: GeoKind
  /** 0–1. How many non-blank values fit the kind. */
  confidence: number
}

const LAT_WORDS = new Set(['lat', 'latitude', 'y'])
const LON_WORDS = new Set(['lon', 'lng', 'long', 'longitude', 'x'])
const CODE_WORDS = new Set([
  'iso', 'iso2', 'iso3', 'country', 'countrycode', 'alpha2', 'alpha3', 'cca2', 'cca3',
])
const NAME_WORDS = new Set(['country', 'nation', 'countryname', 'state', 'territory', 'market'])

const words = (name: string): string[] =>
  name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

/** Loaded lazily by the renderer; here only its shape matters. */
export interface WorldFeature {
  properties: { name: string; iso_a2: string | null; iso_a3: string | null }
}

/** Every spelling of a place the bundled map knows, lowercased. */
export function worldIndex(features: WorldFeature[]): {
  byCode: Map<string, string>
  byName: Map<string, string>
} {
  const byCode = new Map<string, string>()
  const byName = new Map<string, string>()
  for (const f of features) {
    const { name, iso_a2: a2, iso_a3: a3 } = f.properties
    if (a2) byCode.set(a2.toLowerCase(), name)
    if (a3) byCode.set(a3.toLowerCase(), name)
    byName.set(name.toLowerCase(), name)
  }
  return { byCode, byName }
}

const nonBlank = (ds: Dataset, f: DataField): string[] =>
  ds.normalizedRows
    .map((r) => r[f.id])
    .filter((v): v is string | number => v !== null && v !== undefined && String(v).trim() !== '')
    .map(String)

/** How many values sit inside a numeric range. */
function shareInRange(values: string[], lo: number, hi: number): number {
  if (values.length === 0) return 0
  let ok = 0
  for (const v of values) {
    const n = Number(v)
    if (Number.isFinite(n) && n >= lo && n <= hi) ok += 1
  }
  return ok / values.length
}

/**
 * The geographic columns in a dataset.
 *
 * `world` is the bundled map's features, used to decide whether a text column
 * really holds places this map can draw. Omitting it skips country detection
 * and still finds coordinate pairs, which need no map to be meaningful.
 */
export function detectGeoFields(ds: Dataset, world?: WorldFeature[]): GeoField[] {
  const out: GeoField[] = []
  const index = world ? worldIndex(world) : null

  for (const f of ds.fields) {
    const w = words(f.name)
    const values = nonBlank(ds, f)
    if (values.length === 0) continue

    // ── Coordinates ──
    if (f.role === 'measure' || f.type === 'number') {
      // Latitude and longitude ranges overlap, so a column inside -90..90 could
      // be either. The name is what separates them, which is why a numeric
      // column with no naming signal is not treated as a coordinate at all.
      const namedLat = w.some((x) => LAT_WORDS.has(x))
      const namedLon = w.some((x) => LON_WORDS.has(x))
      if (namedLat) {
        const c = shareInRange(values, -90, 90)
        if (c >= 0.9) { out.push({ field: f, kind: 'latitude', confidence: c }); continue }
      }
      if (namedLon) {
        const c = shareInRange(values, -180, 180)
        if (c >= 0.9) { out.push({ field: f, kind: 'longitude', confidence: c }); continue }
      }
      continue
    }

    if (!index) continue

    // ── Places ──
    const lower = values.map((v) => v.trim().toLowerCase())
    const codeHits = lower.filter((v) => index.byCode.has(v)).length / lower.length
    const nameHits = lower.filter((v) => index.byName.has(v)).length / lower.length

    // A high threshold on purpose. A column where a third of the values happen
    // to be country names is not a country column, and a map of it would draw
    // the third that matched as though it were the whole dataset.
    const namedCode = w.some((x) => CODE_WORDS.has(x))
    const namedName = w.some((x) => NAME_WORDS.has(x))

    if (codeHits >= 0.8 || (namedCode && codeHits >= 0.6)) {
      out.push({ field: f, kind: 'countryCode', confidence: codeHits })
    } else if (nameHits >= 0.8 || (namedName && nameHits >= 0.6)) {
      out.push({ field: f, kind: 'countryName', confidence: nameHits })
    }
  }

  return out
}

export interface GeoShape {
  latitude: DataField | null
  longitude: DataField | null
  /** The best place column, whichever way it names places. */
  place: DataField | null
  placeKind: 'countryCode' | 'countryName' | null
  /** True when a point can be plotted — both coordinates present. */
  hasPoints: boolean
  /** True when regions can be shaded — a place column the map recognises. */
  hasRegions: boolean
}

export function describeGeo(ds: Dataset, world?: WorldFeature[]): GeoShape {
  const found = detectGeoFields(ds, world)
  const of = (kind: GeoKind) =>
    found.filter((g) => g.kind === kind).sort((a, b) => b.confidence - a.confidence)[0]?.field
      ?? null

  const latitude = of('latitude')
  const longitude = of('longitude')
  const byCode = found.filter((g) => g.kind === 'countryCode')
    .sort((a, b) => b.confidence - a.confidence)[0]
  const byName = found.filter((g) => g.kind === 'countryName')
    .sort((a, b) => b.confidence - a.confidence)[0]
  const best = byCode ?? byName

  return {
    latitude,
    longitude,
    place: best?.field ?? null,
    placeKind: best ? (best.kind as 'countryCode' | 'countryName') : null,
    hasPoints: Boolean(latitude && longitude),
    hasRegions: Boolean(best),
  }
}

/**
 * Resolve a value to the map's own name for that place, or null.
 *
 * Returning null rather than the original value is deliberate: an unmatched
 * place must not be drawn, and the caller counts what it could not resolve so
 * the chart can say how much of the data is missing from it.
 */
export function resolvePlace(
  raw: unknown,
  kind: 'countryCode' | 'countryName',
  index: { byCode: Map<string, string>; byName: Map<string, string> },
): string | null {
  if (raw === null || raw === undefined) return null
  const key = String(raw).trim().toLowerCase()
  if (key === '') return null
  // Both maps are consulted whichever way the column was classified: a column
  // of codes with a few full names in it should still place those rows.
  return (kind === 'countryCode'
    ? index.byCode.get(key) ?? index.byName.get(key)
    : index.byName.get(key) ?? index.byCode.get(key)) ?? null
}

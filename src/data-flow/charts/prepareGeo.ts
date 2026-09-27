// src/data-flow/charts/prepareGeo.ts
//
// Rows, turned into the marks a map draws — and a record of what it could not
// place.
//
// ── A place the map does not know is counted, not dropped ────────────────────
//
// This is the whole risk of mapping somebody's data. A dataset of 200 countries
// where 40 spellings do not match the base map draws 160 countries and looks
// complete: the missing ones are simply blank, which on a map is
// indistinguishable from zero. So every unmatched value is counted, the first
// few are named, and the note reaches the reader under the chart.
//
// ── Coordinates outside the world are not plotted ────────────────────────────
//
// A latitude of 200 is not a place. Clamping it would put a point at the pole
// and assert something false; it is excluded and counted like any other value
// the chart could not use.

import type { Dataset } from '../types/dataset.js'
import type { ChartSpec, Aggregate } from '../schemas/chartSpec.js'
import { aggregate } from './prepareData.js'
import { resolvePlace, worldIndex, type WorldFeature } from '../geo/detectGeo.js'

export interface GeoPoint {
  lon: number
  lat: number
  value: number | null
  series: string
  label: string
}

export interface GeoRegion {
  /** The map's own name for the place, which is what ECharts matches on. */
  name: string
  value: number | null
}

export interface PreparedGeo {
  points: GeoPoint[]
  regions: GeoRegion[]
  notes: string[]
  droppedRows: number
  usedRows: number
  /** Names that did not match anything on the map, first few, for the note. */
  unmatched: string[]
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

const asText = (v: unknown): string =>
  v === null || v === undefined ? '' : String(v)

const AGG_WORD: Record<Aggregate, string> = {
  sum: 'Totalled', average: 'Averaged', median: 'Took the median of',
  min: 'Took the smallest', max: 'Took the largest', count: 'Counted',
}

/**
 * The marks for a map, plus the sentences explaining what is not on it.
 *
 * `world` is the loaded base map. A point map does not strictly need it — a
 * coordinate is a coordinate — but it is required here anyway so one function
 * handles all three map types and nothing has to branch on whether the map
 * finished loading.
 */
export function prepareGeo(
  spec: ChartSpec,
  ds: Dataset,
  world: WorldFeature[],
): PreparedGeo {
  const notes: string[] = []
  const name = (id: string): string => ds.fields.find((f) => f.id === id)?.name ?? id
  const rows = ds.normalizedRows

  // ── Regions ──
  if (spec.chartType === 'choropleth') {
    const place = spec.encoding.place
    const value = spec.encoding.y
    if (!place) {
      return { points: [], regions: [], notes, droppedRows: 0, usedRows: 0, unmatched: [] }
    }

    const index = worldIndex(world)
    const kind = place.places ?? 'countryName'
    const how: Aggregate = value?.aggregate ?? (value ? 'sum' : 'count')

    const grouped = new Map<string, Array<number | null>>()
    const unmatched = new Set<string>()
    let dropped = 0
    let used = 0

    for (const r of rows) {
      const raw = r[place.field]
      const text = asText(raw)
      if (text.trim() === '') { dropped += 1; continue }
      const resolved = resolvePlace(raw, kind, index)
      if (!resolved) {
        // Named, not just counted: "40 rows could not be placed" is a dead end,
        // while "Czechia, Côte d'Ivoire, Eswatini could not be placed" is
        // something somebody can fix in their data.
        unmatched.add(text)
        dropped += 1
        continue
      }
      if (!grouped.has(resolved)) grouped.set(resolved, [])
      grouped.get(resolved)!.push(value ? num(r[value.field]) : 1)
      used += 1
    }

    const regions: GeoRegion[] = [...grouped.entries()]
      .map(([n, values]) => ({ name: n, value: aggregate(values, how) }))

    if (unmatched.size > 0) {
      const shown = [...unmatched].slice(0, 4)
      notes.push(
        `${unmatched.size} value${unmatched.size === 1 ? '' : 's'} in ${name(place.field)} `
        + `did not match anywhere on this map — ${shown.map((u) => `"${u}"`).join(', ')}`
        + `${unmatched.size > shown.length ? ', and others' : ''}. Those rows are not shaded, and `
        + 'a blank country on a map looks the same as a country with nothing in it.')
    }
    if (value) {
      notes.push(`${AGG_WORD[how]} ${name(value.field)} by ${name(place.field)}, `
        + `across ${regions.length} place${regions.length === 1 ? '' : 's'}.`)
    }

    return {
      points: [], regions, notes,
      droppedRows: dropped, usedRows: used,
      unmatched: [...unmatched],
    }
  }

  // ── Points ──
  const lat = spec.encoding.latitude
  const lon = spec.encoding.longitude
  if (!lat || !lon) {
    return { points: [], regions: [], notes, droppedRows: 0, usedRows: 0, unmatched: [] }
  }

  const size = spec.encoding.size
  const color = spec.encoding.color
  const label = spec.encoding.label ?? color

  const points: GeoPoint[] = []
  let dropped = 0
  let offWorld = 0

  for (const r of rows) {
    const y = num(r[lat.field])
    const x = num(r[lon.field])
    if (y === null || x === null) { dropped += 1; continue }
    // A latitude of 200 is not a place. Clamping it would put a point at the
    // pole and assert something the data does not say.
    if (y < -90 || y > 90 || x < -180 || x > 180) { offWorld += 1; dropped += 1; continue }
    const v = size ? num(r[size.field]) : null
    if (size && v === null) { dropped += 1; continue }
    points.push({
      lon: x,
      lat: y,
      value: v,
      series: color ? (asText(r[color.field]) || '(blank)') : name(lat.field),
      label: label ? asText(r[label.field]) : '',
    })
  }

  if (dropped - offWorld > 0) {
    const n = dropped - offWorld
    notes.push(`${n} row${n === 1 ? ' is' : 's are'} missing a coordinate${size
      ? ` or a ${name(size.field)} value` : ''} and ${n === 1 ? 'is' : 'are'} not on this map.`)
  }
  if (offWorld > 0) {
    notes.push(`${offWorld} row${offWorld === 1 ? ' has' : 's have'} coordinates outside the `
      + 'world — a latitude past 90 or a longitude past 180 — so they are left off rather than '
      + 'pinned to the edge.')
  }
  notes.push(`${points.length} point${points.length === 1 ? '' : 's'} plotted.`)

  return { points, regions: [], notes, droppedRows: dropped, usedRows: points.length, unmatched: [] }
}

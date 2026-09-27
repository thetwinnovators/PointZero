// src/data-flow/__tests__/geo.test.ts
//
// Maps. The two rules that matter here:
//
// A column is geographic only when its name and its values agree, because a
// confident wrong answer puts points in the sea and labels them.
//
// A place the map does not recognise is counted and named, never quietly
// dropped — a blank country on a map is indistinguishable from a country with
// nothing in it, so a chart of 160 of 200 countries would look complete.

import { describe, it, expect } from 'vitest'
import worldJson from '../geo/world.geo.json'
import { parseDelimited } from '../data/parseDelimited.js'
import { inferFields } from '../data/inferFieldTypes.js'
import { normalizeDataset } from '../data/normalizeDataset.js'
import {
  describeGeo, detectGeoFields, resolvePlace, worldIndex, type WorldFeature,
} from '../geo/detectGeo.js'
import { prepareGeo } from '../charts/prepareGeo.js'
import { buildMapOption, isMapChart } from '../charts/mapRegistry.js'
import { recommendCharts, unavailableCharts, describeShape } from '../charts/recommend.js'
import { buildSpec } from '../charts/buildSpec.js'
import { validateChartSpec } from '../schemas/chartSpec.js'
import type { Dataset } from '../types/dataset.js'

const WORLD = (worldJson as { features: WorldFeature[] }).features

const build = (csv: string, name = 'test'): Dataset => {
  const t = parseDelimited(csv)
  const fields = inferFields(t.headers, t.rows)
  return normalizeDataset({ name, sourceType: 'paste', headers: t.headers, rows: t.rows, fields })
}

const POINTS = build([
  'City,lat,lon,Revenue',
  'London,51.5,-0.13,1200',
  'Paris,48.86,2.35,980',
  'Tokyo,35.68,139.65,1450',
  'New York,40.71,-74.01,1600',
].join('\n'))

const COUNTRIES = build([
  'Country,Revenue',
  'France,1200', 'Germany,980', 'Japan,1450', 'Brazil,700',
].join('\n'))

const CODES = build([
  'iso_a2,Revenue',
  'FR,1200', 'DE,980', 'JP,1450', 'BR,700',
].join('\n'))

describe('the bundled world map', () => {
  it('is a feature collection of countries', () => {
    expect(WORLD.length).toBeGreaterThan(150)
  })

  it('gives every country a name, which is what a map region is keyed on', () => {
    for (const f of WORLD) expect(typeof f.properties.name).toBe('string')
  })

  it('carries ISO codes for nearly all of them', () => {
    const withCode = WORLD.filter((f) => f.properties.iso_a2).length
    expect(withCode / WORLD.length).toBeGreaterThan(0.95)
  })

  // Natural Earth writes -99 rather than leaving these blank, and the first
  // attempt at filling them in from neighbouring fields gave Norway "N" from
  // its postal abbreviation — which matched nothing, so a dataset saying NO
  // silently lost Norway.
  it('has the right code for the countries Natural Earth leaves out', () => {
    const codeOf = (name: string) =>
      WORLD.find((f) => f.properties.name === name)?.properties.iso_a2
    expect(codeOf('France')).toBe('FR')
    expect(codeOf('Norway')).toBe('NO')
  })

  it('leaves a code blank rather than inventing one where no ISO exists', () => {
    const blank = WORLD.filter((f) => !f.properties.iso_a2).map((f) => f.properties.name)
    expect(blank.sort()).toEqual(['N. Cyprus', 'Somaliland'])
  })

  it('has every code the right length, so nothing half-matches', () => {
    for (const f of WORLD) {
      if (f.properties.iso_a2) expect(f.properties.iso_a2).toHaveLength(2)
      if (f.properties.iso_a3) expect(f.properties.iso_a3).toHaveLength(3)
    }
  })
})

describe('finding the geographic columns', () => {
  it('reads a lat/lon pair', () => {
    const g = describeGeo(POINTS, WORLD)
    expect(g.latitude?.id).toBe('lat')
    expect(g.longitude?.id).toBe('lon')
    expect(g.hasPoints).toBe(true)
  })

  // The expensive mistake this file exists to prevent.
  it('refuses a column named lat whose values are not latitudes', () => {
    const fake = build('lat,Revenue\n4200,10\n5100,20\n6300,30\n7700,40')
    expect(describeGeo(fake, WORLD).latitude).toBeNull()
  })

  it('refuses a numeric column that only looks like a coordinate by chance', () => {
    // In range, but nothing in the name says it is a coordinate.
    const ambiguous = build('Score,Revenue\n45.2,10\n61.7,20\n33.1,30\n12.4,40')
    const g = describeGeo(ambiguous, WORLD)
    expect(g.latitude).toBeNull()
    expect(g.longitude).toBeNull()
  })

  it('recognises country names against the map that will be drawn', () => {
    const g = describeGeo(COUNTRIES, WORLD)
    expect(g.hasRegions).toBe(true)
    expect(g.placeKind).toBe('countryName')
  })

  it('recognises ISO codes', () => {
    const g = describeGeo(CODES, WORLD)
    expect(g.hasRegions).toBe(true)
    expect(g.placeKind).toBe('countryCode')
  })

  // A column where a third of the values happen to be country names is not a
  // country column, and a map of it would draw that third as the whole dataset.
  it('refuses a column that only sometimes holds places', () => {
    const mixed = build([
      'Label,Revenue',
      'France,1', 'widget,2', 'sprocket,3', 'gadget,4', 'thing,5', 'item,6',
    ].join('\n'))
    expect(describeGeo(mixed, WORLD).hasRegions).toBe(false)
  })

  // Without the map there is nothing to check names against, so names are not
  // guessed at — but a coordinate is a coordinate.
  it('finds coordinates without the map, and does not guess at places', () => {
    const g = describeGeo(POINTS)
    expect(g.hasPoints).toBe(true)
    expect(g.hasRegions).toBe(false)
  })

  it('reports how confident it is', () => {
    const found = detectGeoFields(COUNTRIES, WORLD)
    expect(found[0]!.confidence).toBe(1)
  })

  // A latitude is a number, so without this it is the first measure in the list
  // — which is how a bubble map came to be sized by latitude, and a bar chart
  // came to be offered as "latitude by city". Both render; both mean nothing.
  it('keeps a coordinate out of the pool of numbers to measure', () => {
    const geo = describeGeo(POINTS, WORLD)
    const shape = describeShape(POINTS, geo)
    expect(shape.measures.map((f) => f.id)).toEqual(['revenue'])
  })

  it('leaves the coordinates in the pool when nothing claims them as geography', () => {
    const notGeo = build('lat,Revenue\n4200,10\n5100,20\n6300,30\n7700,40')
    const shape = describeShape(notGeo, describeGeo(notGeo, WORLD))
    expect(shape.measures.map((f) => f.id)).toContain('lat')
  })
})

describe('resolving a place to the map', () => {
  const index = worldIndex(WORLD)

  it('matches a name and a code to the same country', () => {
    expect(resolvePlace('France', 'countryName', index)).toBe('France')
    expect(resolvePlace('FR', 'countryCode', index)).toBe('France')
    expect(resolvePlace('FRA', 'countryCode', index)).toBe('France')
  })

  it('does not care about case or surrounding space', () => {
    expect(resolvePlace('  japan  ', 'countryName', index)).toBe('Japan')
  })

  // A column of codes with a few full names in it should still place those rows.
  it('falls back to the other spelling rather than failing', () => {
    expect(resolvePlace('France', 'countryCode', index)).toBe('France')
  })

  // Returning the original value would draw a region the map does not have,
  // which ECharts silently ignores — and nothing would say so.
  it('returns null for something it cannot place', () => {
    expect(resolvePlace('Atlantis', 'countryName', index)).toBeNull()
    expect(resolvePlace('', 'countryName', index)).toBeNull()
    expect(resolvePlace(null, 'countryName', index)).toBeNull()
  })
})

describe('what gets recommended for places', () => {
  it('leads with a point map when there are coordinates', () => {
    const types = recommendCharts(POINTS, WORLD).map((r) => r.chartType)
    expect(types).toContain('pointMap')
    expect(types).toContain('bubbleMap')
  })

  it('offers a choropleth when the map recognises the places', () => {
    expect(recommendCharts(COUNTRIES, WORLD).map((r) => r.chartType)).toContain('choropleth')
  })

  it('offers no map at all when there is no geography', () => {
    const plain = build('Region,Revenue\nNorth,100\nSouth,200\nEast,300')
    const types = recommendCharts(plain, WORLD).map((r) => r.chartType)
    expect(types).not.toContain('pointMap')
    expect(types).not.toContain('choropleth')
  })

  it('explains what a map would need rather than omitting it', () => {
    const plain = build('Region,Revenue\nNorth,100\nSouth,200\nEast,300')
    const blocked = unavailableCharts(plain, WORLD)
    expect(blocked.find((u) => u.chartType === 'pointMap')!.reason)
      .toMatch(/latitude and a longitude/)
    expect(blocked.find((u) => u.chartType === 'choropleth')!.reason)
      .toMatch(/country names or codes/)
  })

  it('warns that a choropleth reads as area rather than as amount', () => {
    const rec = recommendCharts(COUNTRIES, WORLD).find((r) => r.chartType === 'choropleth')!
    expect(rec.caveats.join(' ')).toMatch(/large country with a small value still dominates/)
  })
})

describe('preparing a map', () => {
  const specFor = (ds: Dataset, chartType: string) => {
    const rec = recommendCharts(ds, WORLD).find((r) => r.chartType === chartType)
    if (!rec) throw new Error(`${chartType} is not recommended here`)
    const places = describeGeo(ds, WORLD).placeKind ?? undefined
    const r = buildSpec(rec, ds, places ? { places } : {})
    if (!r.ok) throw new Error(JSON.stringify(r.problems))
    return r.spec
  }

  it('plots a point per row', () => {
    const geo = prepareGeo(specFor(POINTS, 'pointMap'), POINTS, WORLD)
    expect(geo.points).toHaveLength(4)
    expect(geo.points[0]).toMatchObject({ lat: 51.5, lon: -0.13 })
  })

  it('shades a region per place', () => {
    const geo = prepareGeo(specFor(COUNTRIES, 'choropleth'), COUNTRIES, WORLD)
    expect(geo.regions).toHaveLength(4)
    expect(geo.regions.find((r) => r.name === 'France')!.value).toBe(1200)
  })

  it('aggregates repeated places rather than shading one twice', () => {
    const repeated = build('Country,Revenue\nFrance,100\nFrance,50\nJapan,200')
    const geo = prepareGeo(specFor(repeated, 'choropleth'), repeated, WORLD)
    expect(geo.regions.find((r) => r.name === 'France')!.value).toBe(150)
  })

  // The whole risk of mapping somebody's data.
  it('names the places it could not put on the map', () => {
    const partly = build([
      'Country,Revenue',
      'France,1', 'Germany,2', 'Japan,3', 'Atlantis,4', 'Freedonia,5',
      'Brazil,6', 'Kenya,7', 'Chile,8', 'India,9', 'Mexico,10',
    ].join('\n'))
    const geo = prepareGeo(specFor(partly, 'choropleth'), partly, WORLD)
    expect(geo.unmatched).toContain('Atlantis')
    expect(geo.notes.join(' ')).toMatch(/did not match anywhere on this map/)
    expect(geo.notes.join(' ')).toMatch(/Atlantis/)
    expect(geo.notes.join(' ')).toMatch(/blank country on a map looks the same/)
  })

  // Clamping would put a point at the pole and assert something false. One bad
  // row in a dozen, because a third of the column being out of range is a
  // column that is not a latitude at all — which detection correctly refuses.
  it('leaves off a coordinate outside the world, and says so', () => {
    const rows = Array.from({ length: 11 }, (_, i) =>
      `City${i},${40 + i * 0.5},${-5 + i},${100 + i}`)
    const wrong = build(['City,lat,lon,Revenue', ...rows, 'Nowhere,200,400,99'].join('\n'))
    const geo = prepareGeo(specFor(wrong, 'pointMap'), wrong, WORLD)
    expect(geo.points).toHaveLength(11)
    expect(geo.notes.join(' ')).toMatch(/outside the world/)
  })

  it('counts a row missing a coordinate', () => {
    const gappy = build('City,lat,lon\nLondon,51.5,-0.13\nUnknown,,\nTokyo,35.68,139.65')
    const geo = prepareGeo(specFor(gappy, 'pointMap'), gappy, WORLD)
    expect(geo.points).toHaveLength(2)
    expect(geo.notes.join(' ')).toMatch(/missing a coordinate/)
  })

  it('sizes a bubble map by the measure', () => {
    const geo = prepareGeo(specFor(POINTS, 'bubbleMap'), POINTS, WORLD)
    expect(geo.points.map((p) => p.value)).toContain(1450)
  })

  // Eleven countries, eleven colours, eleven legend entries and no grouping
  // conveyed. Colour has to collapse rows into a few groups to earn a channel.
  it('does not colour by a column where every row is its own group', () => {
    const spec = specFor(POINTS, 'pointMap')
    expect(spec.encoding.color).toBeUndefined()
    // The name still reaches the point, so nothing is lost by not colouring.
    expect(spec.encoding.label?.field).toBe('city')
    const geo = prepareGeo(spec, POINTS, WORLD)
    expect(new Set(geo.points.map((p) => p.series)).size).toBe(1)
    expect(geo.points[0]!.label).toBe('London')
  })

  it('does colour by a column that genuinely groups', () => {
    const grouped = build([
      'City,Region,lat,lon,Revenue',
      'London,Europe,51.5,-0.13,1', 'Paris,Europe,48.86,2.35,2',
      'Tokyo,Asia,35.68,139.65,3', 'Osaka,Asia,34.69,135.5,4',
      'Lima,Americas,-12.05,-77.04,5', 'Quito,Americas,-0.18,-78.47,6',
    ].join('\n'))
    const spec = specFor(grouped, 'pointMap')
    expect(spec.encoding.color?.field).toBe('region')
    const geo = prepareGeo(spec, grouped, WORLD)
    expect(new Set(geo.points.map((p) => p.series)).size).toBe(3)
  })
})

describe('the map options', () => {
  const specFor = (ds: Dataset, chartType: string) => {
    const rec = recommendCharts(ds, WORLD).find((r) => r.chartType === chartType)!
    const places = describeGeo(ds, WORLD).placeKind ?? undefined
    const r = buildSpec(rec, ds, places ? { places } : {})
    if (!r.ok) throw new Error(JSON.stringify(r.problems))
    return r.spec
  }

  it('knows which chart types are maps', () => {
    expect(isMapChart('pointMap')).toBe(true)
    expect(isMapChart('choropleth')).toBe(true)
    expect(isMapChart('bar')).toBe(false)
  })

  it('builds nothing for a chart that is not a map', () => {
    const plain = build('Region,Revenue\nNorth,100\nSouth,200')
    const rec = recommendCharts(plain, WORLD)[0]!
    const r = buildSpec(rec, plain)
    if (!r.ok) throw new Error('build failed')
    expect(buildMapOption(r.spec, {
      points: [], regions: [], notes: [], droppedRows: 0, usedRows: 0, unmatched: [],
    })).toBeNull()
  })

  // A country with no data is not a country with a low value.
  it('leaves an unshaded country the colour of land, not the bottom of the scale', () => {
    const spec = specFor(COUNTRIES, 'choropleth')
    const option = buildMapOption(spec, prepareGeo(spec, COUNTRIES, WORLD)) as {
      visualMap: { outOfRange: { color: string } }
    }
    expect(option.visualMap.outOfRange.color).toMatch(/rgba/)
  })

  it('sizes bubbles by area rather than radius', () => {
    const spec = specFor(POINTS, 'bubbleMap')
    const option = buildMapOption(spec, prepareGeo(spec, POINTS, WORLD)) as {
      series: Array<{ symbolSize: (v: [number, number, number]) => number }>
    }
    const size = option.series[0]!.symbolSize
    const small = size([0, 0, 400])
    const large = size([0, 0, 1600])
    expect(large / small).toBeLessThan(4)
  })
})

describe('a map spec passes the gate', () => {
  it('validates for every map a dataset supports', () => {
    for (const ds of [POINTS, COUNTRIES, CODES]) {
      const places = describeGeo(ds, WORLD).placeKind ?? undefined
      for (const rec of recommendCharts(ds, WORLD)) {
        const r = buildSpec(rec, ds, places ? { places } : {})
        expect(r.ok, `${rec.chartType}: ${r.ok ? '' : JSON.stringify(r.problems)}`).toBe(true)
        if (r.ok) expect(validateChartSpec(r.spec, ds.fields).ok).toBe(true)
      }
    }
  })

  it('writes a summary saying where the points are', () => {
    const rec = recommendCharts(POINTS, WORLD).find((r) => r.chartType === 'pointMap')!
    const r = buildSpec(rec, POINTS)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.spec.accessibility.summary).toMatch(/Plots 4 points on a world map/)
    expect(r.spec.accessibility.summary).toMatch(/latitudes/)
  })

  it('records how a place column names places', () => {
    const rec = recommendCharts(CODES, WORLD).find((r) => r.chartType === 'choropleth')!
    const r = buildSpec(rec, CODES, { places: 'countryCode' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.spec.encoding.place?.places).toBe('countryCode')
  })
})

// One Start, Curated Path update, phase P1: the output catalog (CP-3) and the
// deterministic path builder (CP-5, CP-7). Tests 3, 4 and 5 of §7.

import { describe, it, expect } from 'vitest'
import { CATALOG, GROUPS, PRESETS, DEPTHS, OUTPUT_KEYS, outputOf, searchCatalog } from '../outputs.js'
import { buildPath, prerequisitesOf, removalEffect, removeOutput, moveStep, estimateText, addOutput, pathPlanOf } from '../pathBuilder.js'

const keys = (p) => p.steps.map((s) => s.key)

describe('the output catalog', () => {
  it('describes every output fully, in plain words (CP-3)', () => {
    for (const o of CATALOG) {
      for (const f of ['name', 'description', 'goodFor', 'why']) expect(o[f], `${o.key}.${f}`).toMatch(/\S/)
      expect(GROUPS.map((g) => g.key), o.key).toContain(o.group)
      expect(o.minutes, o.key).toBeGreaterThan(0)
      expect(o.runs, o.key).toBeGreaterThanOrEqual(0)
      expect(o.labels.length, `${o.key} carries its labels`).toBeGreaterThan(0)
    }
    expect(new Set(OUTPUT_KEYS).size).toBe(CATALOG.length)
  })

  it('has only real, acyclic dependencies', () => {
    for (const o of CATALOG) {
      for (const n of o.needs) expect(outputOf(n), `${o.key} needs ${n}`).not.toBeNull()
      expect(prerequisitesOf(o.key), `${o.key} needs itself`).not.toContain(o.key)
    }
  })

  it('names outputs the way people know them, not stage names (UX §5)', () => {
    for (const o of CATALOG) expect(o.name, o.key).not.toMatch(/stage\s*\d/i)
    expect(CATALOG.map((o) => o.name)).toEqual(expect.arrayContaining(['Empathy map', 'Value proposition', 'Journey map', 'Idea scorecard and verdict']))
  })

  it('gives every depth a one-line description', () => {
    for (const d of DEPTHS) expect(d.text, d.key).toMatch(/\S/)
  })

  it('has presets made of catalog outputs, two of them the intents\' paths', () => {
    expect(PRESETS.map((p) => p.name)).toEqual(['Prep for a client meeting', 'Should I build this?', 'Understand my users', 'Solve a problem', "Understand a client's needs"])
    for (const p of PRESETS) for (const k of p.outputs) expect(outputOf(k), `${p.key}: ${k}`).not.toBeNull()
  })

  it('is searchable', () => {
    expect(searchCatalog('empathy').map((o) => o.key)).toEqual(['empathyMap'])
    expect(searchCatalog('').length).toBe(CATALOG.length)
  })
})

describe('the path builder', () => {
  it('is deterministic: the same choices in any order give the same path (§7 test 3)', () => {
    const a = buildPath(['journey', 'interviewGuide', 'scorecard'])
    const b = buildPath(['scorecard', 'journey', 'interviewGuide'])
    expect(b).toEqual(a)
    expect(buildPath(['scorecard', 'journey', 'interviewGuide'])).toEqual(a)
  })

  it('adds what an output needs, marked and explained', () => {
    const p = buildPath(['journey'])
    expect(keys(p)).toEqual(['tracker', 'personas', 'journey'])
    const personas = p.steps.find((s) => s.key === 'personas')
    expect(personas.autoAdded).toBe(true)
    expect(personas.reason).toBe('Journey map needs Personas (hypothesis), so it was added.')
    expect(p.steps.find((s) => s.key === 'journey').autoAdded).toBe(false)
  })

  it('puts every step after what it needs', () => {
    const p = buildPath(OUTPUT_KEYS)
    const at = Object.fromEntries(keys(p).map((k, i) => [k, i]))
    for (const s of p.steps) for (const n of outputOf(s.key).needs) expect(at[n], `${n} before ${s.key}`).toBeLessThan(at[s.key])
    expect(p.alsoAvailable).toEqual([])
  })

  it('Empathy map without Value proposition: no value-proposition step, nothing dangling (§7 test 4)', () => {
    const p = buildPath(['empathyMap'])
    expect(keys(p)).not.toContain('valueProp')
    expect(keys(p)).toEqual(['tracker', 'personas', 'empathyMap'])
    for (const s of p.steps) for (const n of outputOf(s.key).needs) expect(keys(p)).toContain(n)
    expect(p.alsoAvailable).toContain('valueProp')
  })

  it('lists everything not in the path under Also available', () => {
    const p = buildPath(['framing'])
    expect(p.alsoAvailable.length).toBe(CATALOG.length - 1)
  })

  it('runs only the analysis stages the path needs (CP-8 plan)', () => {
    expect(buildPath(['painMap']).stages).toEqual(['stage1', 'stage2'])
    expect(buildPath(['summary']).stages).toEqual(['stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6'])
    expect(buildPath(['personas', 'interviewGuide']).stages).toEqual([])
  })

  it('gives a verdict only when the scorecard is in the path (CP-11)', () => {
    expect(buildPath(['concepts']).verdict).toBe(false)
    expect(buildPath(['scorecard']).verdict).toBe(true)
    expect(buildPath(['summary']).verdict).toBe(true)
    expect(buildPath([{ key: 'scorecard', skip: true }]).verdict).toBe(false)
  })

  it('computes time and model runs, by depth, and leaves skipped steps out', () => {
    const std = buildPath(['painMap'])
    expect(std.totals).toEqual({ steps: 2, minutes: 6, runs: 2 })
    expect(estimateText(std.totals)).toBe('about 6 minutes, 2 model runs')
    const deep = buildPath([{ key: 'painMap', depth: 'deep' }])
    expect(deep.steps.find((s) => s.key === 'painMap').minutes).toBe(5)
    const skipped = buildPath([{ key: 'painMap', skip: true }])
    expect(skipped.totals).toEqual({ steps: 1, minutes: 3, runs: 1 })
  })

  it('says when a step\'s prerequisite is skipped', () => {
    const p = buildPath([{ key: 'personas', skip: true }, 'journey'])
    expect(p.steps.find((s) => s.key === 'journey').blockedBy).toEqual(['Personas (hypothesis)'])
  })

  it('warns and asks for a missing input rather than blocking (decision 4)', () => {
    const p = buildPath(['usability'], { item: { uxSource: null } })
    expect(keys(p)).toEqual(['usability'])
    expect(p.steps[0].warning).toMatch(/screenshots or describe/)
    expect(buildPath(['usability'], { item: { uxSource: { text: 'A form' } } }).steps[0].warning).toBeNull()
  })

  it('keeps unknown keys out and says which', () => {
    const p = buildPath(['framing', 'service-blueprint'])
    expect(keys(p)).toEqual(['framing'])
    expect(p.ignored).toEqual(['service-blueprint'])
  })

  it('marks outputs that are not built yet', () => {
    expect(buildPath(['jobs']).steps.find((s) => s.key === 'jobs').ready).toBe(false)
  })

  it('keeps integrity labels on every step, whatever the path (CP-12)', () => {
    for (const s of buildPath(OUTPUT_KEYS).steps) expect(s.labels.length, s.key).toBeGreaterThan(0)
    for (const s of buildPath(['register']).steps) expect(s.labels).toContain('hypothesis')
  })
})

describe('changing the path', () => {
  it('asks before removing an output others need, and shows the effect (§7 test 5)', () => {
    const sel = ['personas', 'empathyMap', 'journey', 'interviewGuide']
    const e = removalEffect(sel, 'personas')
    expect(e.confirm).toBe(true)
    expect(e.dependents).toEqual(['empathyMap', 'journey'])
    expect(e.text).toBe('Removing Personas (hypothesis) also removes Empathy map and Journey map, which need it.')
    expect(() => removeOutput(sel, 'personas')).toThrow(/also removes/)
    expect(removeOutput(sel, 'personas', { confirmed: true })).toEqual(['interviewGuide'])
  })

  it('removes an output nothing needs without asking, and frees its prerequisites', () => {
    const e = removalEffect(['journey', 'interviewGuide'], 'journey')
    expect(e.confirm).toBe(false)
    expect(e.orphans).toEqual(['tracker', 'personas'])
    expect(removeOutput(['journey', 'interviewGuide'], 'journey')).toEqual(['interviewGuide'])
  })

  it('reorders steps that do not depend on each other, and refuses the rest', () => {
    const p = buildPath(['interviewGuide', 'framing'])
    expect(keys(p)).toEqual(['framing', 'interviewGuide'])
    const m = moveStep(p, 'interviewGuide', -1)
    expect(keys(buildPath(['interviewGuide', 'framing'], { order: m.order }))).toEqual(['interviewGuide', 'framing'])
    expect(moveStep(buildPath(['painMap']), 'painMap', -1).error).toBe('Pain point map needs Problem statement and framing, so it has to come after it.')
  })

  it('keeps the person\'s order only where dependencies allow', () => {
    const p = buildPath(['painMap', 'interviewGuide'], { order: ['painMap', 'interviewGuide', 'framing'] })
    expect(keys(p)).toEqual(['framing', 'painMap', 'interviewGuide'])
  })
})

describe('settings and the stored plan (P3)', () => {
  it('sets depth and skip on an added prerequisite without making it chosen', () => {
    const p = buildPath(['journey'], { settings: { personas: { depth: 'quick', skip: true } } })
    const personas = p.steps.find((s) => s.key === 'personas')
    expect(personas).toMatchObject({ autoAdded: true, depth: 'quick', skip: true })
    expect(p.steps.find((s) => s.key === 'journey').blockedBy).toEqual(['Personas (hypothesis)'])
  })

  it('adds an output once', () => {
    expect(addOutput(['framing'], 'painMap')).toEqual(['framing', 'painMap'])
    expect(addOutput(['framing'], 'framing')).toEqual(['framing'])
    expect(addOutput(['framing'], 'nope')).toEqual(['framing'])
  })

  it('stores the path with a version history, adding a version only when the steps change', () => {
    const a = pathPlanOf(buildPath(['journey']), { at: 'T1' })
    expect(a).toMatchObject({ version: 1, verdict: false, approvedBy: 'you' })
    expect(a.steps.map((s) => s.key)).toEqual(['tracker', 'personas', 'journey'])
    expect(a.steps[1]).toMatchObject({ autoAdded: true, reason: expect.stringMatching(/needs Personas/) })
    expect(pathPlanOf(buildPath(['journey']), { previous: a, at: 'T2' }).history).toHaveLength(1)
    const b = pathPlanOf(buildPath(['journey', 'scorecard']), { previous: a, at: 'T3', change: 'added Idea scorecard' })
    expect(b.version).toBe(2)
    expect(b.history.map((h) => h.change)).toEqual(['approved', 'added Idea scorecard'])
  })
})

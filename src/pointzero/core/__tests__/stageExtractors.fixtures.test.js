// Parsers and the six stage extractors, run against real model output.
//
// The fixtures in ./fixtures/stage-raw are complete, unparsed qwen2.5:7b
// responses to the app's own six stage prompts, captured by
// scripts/pointzero/capture-stage-fixtures.mjs from a synthetic problem
// statement. The database cannot supply these: the runner keeps only the last
// 600 characters of each stage; sprints imported from it carry only those tails.
//
// These tests pin today's behaviour, including the imperfect parts (stage 2
// is model-incomplete here, as it is on most stored sprints), so that the
// PointZero extraction and later refactors cannot change it unnoticed.

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { stripFences, repairTruncated, greedyExtractObjects, extractFirstBlock } from '../stages/parseUtils.js'
import { extractStage1 } from '../stages/stage1ProblemDecon.js'
import { extractStage2 } from '../stages/stage2PainPoints.js'
import { extractStage3 } from '../stages/stage3Solutions.js'
import { extractStage4 } from '../stages/stage4Feasibility.js'
import { extractStage5 } from '../stages/stage5Scorecard.js'
import { extractStage6 } from '../stages/stage6Report.js'
import { computeCompositeScore } from '../shared.js'

const here = dirname(fileURLToPath(import.meta.url))
const raw = (n) => readFileSync(join(here, 'fixtures', 'stage-raw', `stage${n}.txt`), 'utf8')

const STAGES = [
  { n: 1, extract: extractStage1, status: 'success',          shape: (d) => expect(Object.keys(d)).toEqual(expect.arrayContaining(['who', 'what', 'when', 'where', 'whyHow', 'evidence'])) },
  { n: 2, extract: extractStage2, status: 'model-incomplete', shape: (d) => { expect(d).toHaveLength(5); expect(d[0]).toHaveProperty('severity') } },
  { n: 3, extract: extractStage3, status: 'success',          shape: (d) => { expect(d).toHaveLength(3); expect(d[0]).toHaveProperty('addressesPainIds') } },
  { n: 4, extract: extractStage4, status: 'success',          shape: (d) => { expect(d).toHaveLength(9); expect(d[0]).toHaveProperty('weightPct') } },
  { n: 5, extract: extractStage5, status: 'success',          shape: (d) => expect(Object.keys(d)).toEqual(expect.arrayContaining(['pillars', 'compositeScore', 'drivers', 'detractors'])) },
  { n: 6, extract: extractStage6, status: 'success',          shape: (d) => expect(Object.keys(d)).toEqual(expect.arrayContaining(['conceptTitle', 'shortSummary', 'wedge', 'assumptions'])) },
]

describe('stage extractors on complete model output', () => {
  for (const { n, extract, status, shape } of STAGES) {
    it(`stage ${n} parses to the expected shape with status ${status}`, () => {
      const r = extract(raw(n))
      expect(r.status).toBe(status)
      shape(r.data)
    })

    it(`stage ${n} gives the same result when wrapped in fences and prose`, () => {
      const wrapped = `Here is the output you asked for:\n\n\`\`\`json\n${raw(n)}\n\`\`\`\n\nLet me know if you need changes.`
      expect(extract(wrapped)).toEqual(extract(raw(n)))
    })

    it(`stage ${n} never throws on empty, garbage, or truncated input`, () => {
      const full = raw(n)
      for (const input of ['', '   ', 'no json here at all', full.slice(0, 40), full.slice(0, Math.floor(full.length * 0.7)), full.slice(-600)]) {
        const r = extract(input)
        expect(['success', 'model-incomplete', 'parse-failed']).toContain(r.status)
      }
    })
  }

  it('stage 5: the composite is the code-computed value from the parsed pillars', () => {
    const { data } = extractStage5(raw(5))
    expect(data.compositeScore).toBe(computeCompositeScore(data.pillars))
    expect(data.compositeScore).toBe(61) // (8·25 + 6·25 + 4·20 + 7·15 + 5·15) / 100 × 10
  })
})

// What sprints imported from the previous release hold: the last 600 characters.
// Recorded here so a change to how much raw output is kept is a visible,
// deliberate change rather than an accident.
describe('stage extractors on a 600-character tail (imported projects)', () => {
  const expected = { 1: 'model-incomplete', 2: 'model-incomplete', 3: 'model-incomplete', 4: 'success', 5: 'model-incomplete', 6: 'parse-failed' }
  for (const { n, extract } of STAGES) {
    it(`stage ${n} tail → ${expected[n]}`, () => {
      expect(extract(raw(n).slice(-600)).status).toBe(expected[n])
    })
  }
})

describe('parseUtils', () => {
  it('stripFences removes ```json fences and surrounding whitespace', () => {
    expect(stripFences('```json\n{"a":1}\n```')).toBe('{"a":1}')
    expect(stripFences('{"a":1}')).toBe('{"a":1}')
  })

  it('repairTruncated closes an object cut mid-string so it parses', () => {
    const repaired = repairTruncated('{"a": 1, "b": "unfinished')
    expect(() => JSON.parse(repaired)).not.toThrow()
    expect(JSON.parse(repaired).a).toBe(1)
  })

  it('greedyExtractObjects keeps the complete objects before a cut', () => {
    const objs = greedyExtractObjects('[{"id":1},{"id":2},{"id":3')
    expect(objs.map((o) => o.id)).toEqual([1, 2])
  })

  it('extractFirstBlock finds the first array or object inside prose', () => {
    expect(extractFirstBlock('Sure! [1,2,3] done', '[')).toContain('[1,2,3]')
    expect(extractFirstBlock('Result: {"x":1} end', '{')).toContain('{"x":1}')
  })
})

// The producer runs every half hour forever. Its most important property is
// therefore restraint: a run over unchanged data must write nothing at all.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ProducerService, MAX_WRITES_PER_RUN, type ProducerDeps } from '../producerService.js'

describe('ProducerService', () => {
  let dir: string
  let learned: any[]
  let signals: any[]
  let proposed: any[]

  const deps = (over: Partial<ProducerDeps> = {}): ProducerDeps => ({
    listDocuments: () => [{ id: 'd1', title: 'Loop engineering', tags: ['agents'] }],
    listVentureItems: () => [],
    listScorecard: () => [],
    listSearches: () => [],
    learn: (i) => { learned.push(i); return i },
    ingest: (i) => { signals.push(i); return i },
    suggestMemory: (i) => { proposed.push(i); return i },
    ...over,
  })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'prod-'))
    learned = []
    signals = []
    proposed = []
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const svc = (d: ProducerDeps) => new ProducerService(join(dir, 'producers.db'), d)

  it('learns from what it finds on the first run', () => {
    const s = svc(deps())
    const r = s.runOnce()
    expect(r.learned).toBe(1)
    expect(learned).toHaveLength(1)
    expect(r.summary).toMatch(/1 thing learned/)
    s.close()
  })

  it('writes nothing on a second run over unchanged data', () => {
    const s = svc(deps())
    s.runOnce()
    const r = s.runOnce()
    expect(r.learned).toBe(0)
    expect(r.unchanged).toBe(1)
    expect(learned).toHaveLength(1)
    expect(r.summary).toMatch(/Nothing new/)
    s.close()
  })

  it('picks the document back up once it actually changes', () => {
    let title = 'Loop engineering'
    const s = svc(deps({ listDocuments: () => [{ id: 'd1', title, tags: ['agents'] }] }))
    s.runOnce()
    title = 'Loop engineering, revised'
    const r = s.runOnce()
    expect(r.learned).toBe(1)
    expect(learned).toHaveLength(2)
    s.close()
  })

  // A write that threw must not be remembered as done, or the observation is
  // lost forever and the graph is quietly missing something.
  it('retries an observation whose write failed', () => {
    let fail = true
    const s = svc(deps({ learn: (i) => { if (fail) throw new Error('db locked'); learned.push(i); return i } }))
    const first = s.runOnce()
    expect(first.failed).toBe(1)
    expect(learned).toHaveLength(0)

    fail = false
    const second = s.runOnce()
    expect(second.learned).toBe(1)
    expect(learned).toHaveLength(1)
    s.close()
  })

  // A losing strategy goes to the graph and to memory, never to the venture
  // problem detector — that ladder needs two independent source families and
  // Flow Trade is permanently one, so such a card could never resolve.
  it('sends a losing strategy to the graph and memory, never to venture intel', () => {
    const s = svc(deps({
      listDocuments: () => [],
      listScorecard: () => [{ strategy: 'failed_breakout_fade', regime: 'no_trade_chop', sample_size: 43, expectancy_r: -0.31, max_dd_r: 4.2 }],
    }))
    const r = s.runOnce()
    expect(r.signals).toBe(0)
    expect(signals).toHaveLength(0)
    expect(r.learned).toBe(1)
    // Sample 43 clears the memory floor, and 4.2R drawdown is under the alarm,
    // so exactly one pattern_performance memory and no risk rule.
    expect(r.memories).toBe(1)
    expect(proposed[0].category).toBe('pattern_performance')
    expect(proposed[0].validation.sampleSize).toBe(43)
    s.close()
  })

  it('proposes a standing risk rule when drawdown passes the ceiling', () => {
    const s = svc(deps({
      listDocuments: () => [],
      listScorecard: () => [{ strategy: 'momentum_breakout', regime: 'trend_expansion', sample_size: 60, expectancy_r: 0.1, max_dd_r: 31 }],
    }))
    s.runOnce()
    expect(proposed.map((p) => p.category).sort()).toEqual(['pattern_performance', 'risk_rule'])
    expect(proposed.find((p) => p.category === 'risk_rule').content).toMatch(/ratchets up/)
    s.close()
  })

  // Counting tags and sourceTypes produced cards that failed the only question
  // that matters — what would FlowAgent do differently if this were saved?
  // "Upload is a main source" names which button was pressed; "Actively
  // researching One pager" names a document format. Neither improves an answer.
  it('proposes nothing from document counts alone', () => {
    const s = svc(deps({
      listScorecard: () => [],
      listDocuments: () => Array.from({ length: 40 }, (_, i) => ({
        id: `d${i}`, title: `Doc ${i}`, sourceType: 'upload', tags: ['one-pager', 'build-kit'],
      })),
    }))
    const r = s.runOnce()
    expect(r.memories).toBe(0)
    expect(proposed).toHaveLength(0)
    // The documents are still learned as graph nodes — that part was fine.
    expect(r.learned).toBeGreaterThan(0)
    s.close()
  })

  it('will not propose a memory from too few trades to mean anything', () => {
    const s = svc(deps({
      listDocuments: () => [],
      listScorecard: () => [{ strategy: 'vwap_reclaim', regime: 'trend_pullback', sample_size: 12, expectancy_r: -0.4 }],
    }))
    const r = s.runOnce()
    expect(r.memories).toBe(0)
    // Still a graph edge — 12 trades is enough to relate, not to codify.
    expect(r.learned).toBe(1)
    s.close()
  })

  // One module throwing must not cost the run everything the others had.
  it('keeps going when a source is broken, and says which one', () => {
    const s = svc(deps({ listVentureItems: () => { throw new Error('venture db gone') } }))
    const r = s.runOnce()
    expect(r.learned).toBe(1)
    const broken = r.sources.find((x) => x.source === 'venture_flow')
    expect(broken?.error).toMatch(/venture db gone/)
    s.close()
  })

  it('defers work past the per-run ceiling rather than dropping it', () => {
    const many = Array.from({ length: MAX_WRITES_PER_RUN + 20 }, (_, i) => ({ id: `d${i}`, title: `Doc ${i}` }))
    const s = svc(deps({ listDocuments: () => many }))
    const first = s.runOnce()
    expect(first.learned).toBe(MAX_WRITES_PER_RUN)
    expect(first.deferred).toBe(20)
    expect(first.summary).toMatch(/held for the next run/)

    const second = s.runOnce()
    expect(second.learned).toBe(20)          // the remainder, not lost
    expect(second.deferred).toBe(0)
    s.close()
  })

  // The problem ladder needs two independent source families before anything
  // can reach validated. Repeated searches are the telemetry half — a query
  // asked twice is a need the answer did not meet.
  it('raises a repeated search as an unmet need', () => {
    const s = svc(deps({
      listDocuments: () => [],
      listSearches: () => [
        { query: 'claude code tutorial', count: 3, lastAt: '2026-08-14T00:00:00Z' },
        { query: 'anthropic', count: 1 },                       // once is curiosity
        { query: 'best pizza in town', count: 5 },               // off-mission
      ],
    }))
    const r = s.runOnce()
    expect(r.signals).toBe(1)
    expect(signals[0].source).toBe('usage_pattern')
    expect(signals[0].raw).toMatch(/claude code tutorial.*3 times/)
    s.close()
  })

  it('re-signals a need only when it is searched again', () => {
    let count = 2
    const s = svc(deps({ listDocuments: () => [], listSearches: () => [{ query: 'claude code hooks', count }] }))
    expect(s.runOnce().signals).toBe(1)
    expect(s.runOnce().signals).toBe(0)      // unchanged
    count = 5
    expect(s.runOnce().signals).toBe(1)      // asked again — climbs
    s.close()
  })

  it('reports per-source counts', () => {
    const s = svc(deps())
    const r = s.runOnce()
    expect(r.sources.map((x) => x.source)).toEqual(['documents', 'venture_flow', 'flow_trade', 'memory', 'unmet_needs'])
    expect(r.sources[0]!.written).toBe(1)
    expect(s.lastResult()?.learned).toBe(1)
    s.close()
  })
})

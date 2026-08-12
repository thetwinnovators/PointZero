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

  const deps = (over: Partial<ProducerDeps> = {}): ProducerDeps => ({
    listDocuments: () => [{ id: 'd1', title: 'Loop engineering', tags: ['agents'] }],
    listVentureItems: () => [],
    listScorecard: () => [],
    learn: (i) => { learned.push(i); return i },
    ingest: (i) => { signals.push(i); return i },
    ...over,
  })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'prod-'))
    learned = []
    signals = []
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

  it('raises trade signals through the intel loop, not the graph', () => {
    const s = svc(deps({
      listScorecard: () => [{ strategy: 'failed_breakout_fade', regime: 'no_trade_chop', sample_size: 43, expectancy_r: -0.31, max_dd_r: 4.2 }],
    }))
    const r = s.runOnce()
    expect(r.signals).toBe(1)
    expect(signals[0].source).toBe('flow_trade')
    expect(signals[0].raw).toMatch(/loses money/)
    // The same row is also a fact about the strategy, so it lands in both.
    expect(r.learned).toBe(2)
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

  it('reports per-source counts', () => {
    const s = svc(deps())
    const r = s.runOnce()
    expect(r.sources.map((x) => x.source)).toEqual(['documents', 'venture_flow', 'flow_trade'])
    expect(r.sources[0]!.written).toBe(1)
    expect(s.lastResult()?.learned).toBe(1)
    s.close()
  })
})

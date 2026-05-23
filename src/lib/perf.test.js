import { describe, it, expect, beforeEach } from 'vitest'
import { mark, getMeasures, clearMeasures, measure, recordRaw, getAvg } from './perf.js'

describe('perf', () => {
  beforeEach(() => clearMeasures())

  it('mark() does not throw', () => {
    expect(() => mark('test.start')).not.toThrow()
  })

  it('measure() records a sample with duration >= 0', () => {
    mark('test.start')
    const result = measure('test.start', 'test.start')
    expect(result).toBeGreaterThanOrEqual(0)
  })

  it('getMeasures() returns samples keyed by name', () => {
    mark('llm.first_token')
    measure('llm.first_token', 'llm.first_token')
    const samples = getMeasures('llm.first_token')
    expect(samples.length).toBeGreaterThan(0)
    expect(samples[0]).toHaveProperty('durationMs')
    expect(samples[0]).toHaveProperty('timestamp')
  })

  it('circular buffer keeps only last 20 samples', () => {
    for (let i = 0; i < 25; i++) {
      mark('perf.test')
      measure('perf.test', 'perf.test')
    }
    expect(getMeasures('perf.test').length).toBe(20)
  })

  it('recordRaw() stores a sample directly', () => {
    recordRaw('raw.test', 42)
    const samples = getMeasures('raw.test')
    expect(samples.length).toBe(1)
    expect(samples[0].durationMs).toBe(42)
  })

  it('getAvg() returns the average of recent samples', () => {
    recordRaw('avg.test', 100)
    recordRaw('avg.test', 200)
    recordRaw('avg.test', 300)
    expect(getAvg('avg.test', 3)).toBe(200)
  })

  it('clearMeasures() empties all stored samples', () => {
    recordRaw('clear.test', 10)
    clearMeasures()
    expect(getMeasures('clear.test').length).toBe(0)
  })
})

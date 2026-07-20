// src/lib/content/__tests__/bufferMetrics.test.js
// Honest availability probing + best-effort stats fetch. The key contract:
// when the token can't reach Buffer's classic API (the live situation today —
// 401 "Public API tokens are not accepted for REST API access"), refreshMetrics
// reports available:false with the real reason and touches nothing.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { checkBufferStatsAvailability, refreshMetrics, _resetProbeCache } from '../bufferMetrics.js'
import { setBufferKey } from '../../bufferConfig.js'
import { getLedger, recordPublish } from '../publishLedger.js'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

function jsonRes(body, status = 200) {
  return Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) })
}

beforeEach(() => {
  localStorage.clear()
  mockFetch.mockReset()
  _resetProbeCache()
  setBufferKey('test-token')
})

describe('checkBufferStatsAvailability', () => {
  it('no token → unavailable without any network call', async () => {
    setBufferKey('')
    const s = await checkBufferStatsAvailability({ force: true })
    expect(s.available).toBe(false)
    expect(s.reason).toContain('No Buffer token')
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('401 public-token rejection → unavailable with the real API reason', async () => {
    mockFetch.mockImplementation(() => jsonRes({ error: 'Public API tokens are not accepted for REST API access', code: 401 }, 401))
    const s = await checkBufferStatsAvailability({ force: true })
    expect(s.available).toBe(false)
    expect(s.reason).toContain('Public API tokens are not accepted')
  })

  it('200 profile list → available, and the probe result is cached', async () => {
    mockFetch.mockImplementation(() => jsonRes([{ id: 'p1', service: 'linkedin' }]))
    const first = await checkBufferStatsAvailability({ force: true })
    expect(first.available).toBe(true)
    const callsAfterFirst = mockFetch.mock.calls.length
    const second = await checkBufferStatsAvailability()
    expect(second.available).toBe(true)
    expect(mockFetch.mock.calls.length).toBe(callsAfterFirst) // cache hit — no extra call
  })

  it('never leaks the token anywhere but the request itself', async () => {
    mockFetch.mockImplementation(() => jsonRes([]))
    const s = await checkBufferStatsAvailability({ force: true })
    expect(JSON.stringify(s)).not.toContain('test-token')
  })
})

describe('refreshMetrics', () => {
  it('unavailable API → reports reason, attempts nothing, fabricates nothing', async () => {
    mockFetch.mockImplementation(() => jsonRes({ error: 'Public API tokens are not accepted for REST API access' }, 401))
    recordPublish({ text: 'buffer post', channel: 'buffer', bufferUpdateId: 'bu_1' })
    const r = await refreshMetrics()
    expect(r.available).toBe(false)
    expect(r.reason).toContain('Public API tokens are not accepted')
    expect(r.attempted).toBe(0)
    expect(getLedger()[0].metrics).toBeUndefined()
  })

  it('available API → pulls statistics for recent buffer entries and stores real numbers only', async () => {
    recordPublish({ text: 'fresh post', channel: 'buffer', bufferUpdateId: 'bu_new' })
    // Old post (>30 days) must be skipped
    recordPublish({ text: 'ancient post', channel: 'buffer', bufferUpdateId: 'bu_old', publishedAt: '2020-01-01T12:00:00Z' })
    // Manual post has no update id — not a candidate
    recordPublish({ text: 'manual post', channel: 'manual' })

    mockFetch.mockImplementation((url) => {
      const u = String(url)
      if (u.includes('/profiles.json')) return jsonRes([{ id: 'p1', service: 'linkedin' }])
      if (u.includes('/updates/bu_new.json')) return jsonRes({ id: 'bu_new', statistics: { favorites: 7, comments: 2, clicks: 5, reach: 400 } })
      return jsonRes({ error: 'not found' }, 404)
    })

    const r = await refreshMetrics()
    expect(r.available).toBe(true)
    expect(r.attempted).toBe(1) // only the fresh buffer post qualifies
    expect(r.updated).toBe(1)

    const entry = getLedger().find((e) => e.bufferUpdateId === 'bu_new')
    expect(entry.metrics.likes).toBe(7)     // favorites mapped to likes
    expect(entry.metrics.comments).toBe(2)
    expect(entry.metrics.clicks).toBe(5)
    expect(entry.metrics.reach).toBe(400)
    expect(entry.metrics.source).toBe('buffer')
  })

  it('update without a statistics object stays unmeasured — no fake zeros', async () => {
    recordPublish({ text: 'no stats yet', channel: 'buffer', bufferUpdateId: 'bu_nostats' })
    mockFetch.mockImplementation((url) => {
      const u = String(url)
      if (u.includes('/profiles.json')) return jsonRes([{ id: 'p1' }])
      if (u.includes('/updates/bu_nostats.json')) return jsonRes({ id: 'bu_nostats', text: 'no stats yet' })
      return jsonRes({ error: 'not found' }, 404)
    })
    const r = await refreshMetrics()
    expect(r.updated).toBe(0)
    expect(r.noStats).toBe(1)
    expect(getLedger()[0].metrics).toBeUndefined()
  })
})

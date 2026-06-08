// src/flow-trade/ai/__tests__/tradeRiskGate.test.js
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../alpacaApi.js', () => ({
  alpacaApi: {
    getAccount:    vi.fn(),
    getPositions:  vi.fn(),
    getOpenOrders: vi.fn(),
  },
}))

import { alpacaApi } from '../alpacaApi.js'
import { checkTradeAllowed } from '../tradeRiskGate.js'

const GOOD_IDEA = {
  symbol: 'NVDA', score: 4, protocol: 'B',
  plan: { entry: 152.45, stop: 151.80, target: 154.90, shares: 125, dollar_risk: 500, exposure_pct: 38.1, rr: 2.21 },
  clientOrderId: 'smc-NVDA-B-1',
}
const GOOD_ACCOUNT  = { equity: '50000', buying_power: '100000' }
const GOOD_SETTINGS = {
  mode: 'autopilot', threshold: 4, maxPositions: 3, dailyLossPct: 0.02,
  cooldowns: new Map(), realizedPnl: 0,
}

function mockGoodAlpaca() {
  alpacaApi.getAccount.mockResolvedValue(GOOD_ACCOUNT)
  alpacaApi.getPositions.mockResolvedValue([])
  alpacaApi.getOpenOrders.mockResolvedValue([])
}

describe('checkTradeAllowed', () => {
  // Pin the clock to mid-session (14:00 ET on a 2026 EDT date) so the market-hours
  // check is deterministic regardless of when the suite runs.
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ['Date'] }) // fake only the clock — leave timers/microtasks real
    vi.setSystemTime(new Date('2026-06-05T18:00:00Z')) // 14:00 America/New_York (EDT)
  })
  afterEach(() => vi.useRealTimers())

  it('allows a valid autopilot trade', async () => {
    mockGoodAlpaca()
    const result = await checkTradeAllowed(GOOD_IDEA, GOOD_SETTINGS)
    expect(result.allowed).toBe(true)
  })

  it('vetoes when mode is analyst', async () => {
    mockGoodAlpaca()
    const result = await checkTradeAllowed(GOOD_IDEA, { ...GOOD_SETTINGS, mode: 'analyst' })
    expect(result.allowed).toBe(false)
    expect(result.reason).toMatch(/analyst/i)
  })

  it('vetoes when position count is at max', async () => {
    alpacaApi.getAccount.mockResolvedValue(GOOD_ACCOUNT)
    alpacaApi.getPositions.mockResolvedValue([{}, {}, {}]) // 3 open
    alpacaApi.getOpenOrders.mockResolvedValue([])
    const result = await checkTradeAllowed(GOOD_IDEA, GOOD_SETTINGS)
    expect(result.allowed).toBe(false)
    expect(result.reason).toMatch(/position count/i)
  })

  it('vetoes when daily loss limit is hit', async () => {
    mockGoodAlpaca()
    // equity=50000, limit=2% = $1000. realizedPnl = -1500 → blocked
    const result = await checkTradeAllowed(GOOD_IDEA, { ...GOOD_SETTINGS, realizedPnl: -1500 })
    expect(result.allowed).toBe(false)
    expect(result.reason).toMatch(/daily loss/i)
  })

  it('vetoes when symbol already has an open order', async () => {
    alpacaApi.getAccount.mockResolvedValue(GOOD_ACCOUNT)
    alpacaApi.getPositions.mockResolvedValue([])
    alpacaApi.getOpenOrders.mockResolvedValue([{ symbol: 'NVDA', status: 'open' }])
    const result = await checkTradeAllowed(GOOD_IDEA, GOOD_SETTINGS)
    expect(result.allowed).toBe(false)
    expect(result.reason).toMatch(/open order/i)
  })

  it('vetoes when in cooldown', async () => {
    mockGoodAlpaca()
    const cooldowns = new Map([['NVDA', Date.now() + 20 * 60 * 1000]]) // 20 min left
    const result = await checkTradeAllowed(GOOD_IDEA, { ...GOOD_SETTINGS, cooldowns })
    expect(result.allowed).toBe(false)
    expect(result.reason).toMatch(/cooldown/i)
  })
})

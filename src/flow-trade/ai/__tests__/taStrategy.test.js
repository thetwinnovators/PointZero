// src/flow-trade/ai/__tests__/taStrategy.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../../lib/llm/ollama.js', () => ({
  chatJson: vi.fn(),
}))

import { chatJson } from '../../../lib/llm/ollama.js'
import { analyzeSymbol } from '../taStrategy.js'

const FEATURES = {
  currentPrice: 152.50,
  ltf: {
    fvgs: [{ type: 'bullish', low: 152.30, high: 152.55 }],
    bos: { type: 'bullish_BOS', level: 153.40, price: 153.50 },
    pivots: [{ type: 'low', price: 151.80 }],
    liquidityZones: [{ type: 'equal_highs', price: 154.90, swept: false }],
    trendlines: [],
    engulfings: [],
  },
}

const GOOD_RESPONSE = {
  marketStructure: 'Bullish HTF trend',
  trendlineValidity: 'Three wick touches on descending line',
  confluenceMatrix: { supportResistance: '$152.30', fvgPresence: 'yes', fibAlignment: '61.8%' },
  candleBehavior: 'Bullish engulfing at FVG',
  verdict: 'Protocol B — fakeout sweep, long into FVG',
  confluenceScore: 4,
  protocolMatched: 'B',
  tradePlan: { side: 'long', entryRationale: 'FVG mid', stopRationale: 'pivot low', targetRationale: 'liquidity', invalidation: 'below $151.80' },
}

describe('analyzeSymbol', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns a TradeIdea with JS-anchored prices when score >= threshold', async () => {
    chatJson.mockResolvedValue(GOOD_RESPONSE)
    const settings = { threshold: 4, equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea).not.toBeNull()
    expect(idea.tradePlan).not.toBeNull()
    // Prices come from JS features, not LLM
    expect(idea.tradePlan.entry).toBeCloseTo(152.425, 0) // FVG midpoint
    expect(idea.tradePlan.stop).toBe(151.80)             // pivot low
    expect(idea.tradePlan.target).toBe(154.90)           // liquidity zone
    expect(idea.tradePlan.qty).toBeGreaterThan(0)
    expect(idea.tradePlan.clientOrderId).toMatch(/^smc-NVDA-B-/)
  })

  it('force-nulls tradePlan when score < threshold', async () => {
    chatJson.mockResolvedValue({ ...GOOD_RESPONSE, confluenceScore: 2 })
    const settings = { threshold: 4, equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea.tradePlan).toBeNull()
  })

  it('force-nulls tradePlan when protocolMatched is none', async () => {
    chatJson.mockResolvedValue({ ...GOOD_RESPONSE, protocolMatched: 'none' })
    const settings = { threshold: 4, equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea.tradePlan).toBeNull()
  })

  it('returns null when LLM returns null', async () => {
    chatJson.mockResolvedValue(null)
    const settings = { threshold: 4, equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea).toBeNull()
  })
})

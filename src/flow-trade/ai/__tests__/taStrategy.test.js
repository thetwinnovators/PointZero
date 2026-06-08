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
    structure: 'BULLISH',
    fvgs: [{ type: 'bullish', low: 152.30, high: 152.55, mitigated: true, filled: false }],
    bos: { type: 'bullish_BOS', level: 153.40, price: 153.50 },
    pivots: [{ type: 'low', price: 151.80 }],
    liquidityZones: [{ type: 'equal_highs', price: 154.90, swept: false }],
    trendlines: [],
    engulfings: [],
  },
}

const GOOD_RESPONSE = {
  verdict_type: 'TRADE',
  protocol: 'B',
  direction: 'LONG',
  score: 4,
  structure: 'Bullish HTF trend, LTF fakeout sweep',
  trendline: { type: 'DESCENDING', basis: 'WICKS', anchors: 2, touches: 3 },
  confluence: {
    sr_level: null,
    fvg: { range: [152.30, 152.55], mitigated: true, timeframe: 'LTF' },
    liquidity_sweep: true,
    fib_alignment: null,
  },
  entry_candle: 'Bullish engulfing at FVG mid',
  rejection_reason: null,
}

describe('analyzeSymbol', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns a TradeIdea with JS-anchored prices when score >= threshold', async () => {
    chatJson.mockResolvedValue(GOOD_RESPONSE)
    const settings = { equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea).not.toBeNull()
    expect(idea.plan).not.toBeNull()
    // Prices come from JS features, not LLM
    expect(idea.plan.entry).toBeCloseTo(152.425, 0) // FVG midpoint
    expect(idea.plan.stop).toBe(151.80)             // pivot low
    expect(idea.plan.target).toBe(154.90)           // liquidity zone
    expect(idea.plan.shares).toBeGreaterThan(0)
    expect(idea.clientOrderId).toMatch(/^smc-NVDA-B-/)
  })

  it('returns NO_SETUP when score < threshold', async () => {
    chatJson.mockResolvedValue({ ...GOOD_RESPONSE, score: 2 })
    const settings = { equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea.plan).toBeNull()
    expect(idea.verdict_type).toBe('NO_SETUP')
  })

  it('passes through NO_SETUP verdict when model returns it', async () => {
    chatJson.mockResolvedValue({ ...GOOD_RESPONSE, verdict_type: 'NO_SETUP', protocol: 'NONE', direction: 'NONE', score: 1 })
    const settings = { equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea.plan).toBeNull()
    expect(idea.verdict_type).toBe('NO_SETUP')
  })

  it('returns null when LLM returns null', async () => {
    chatJson.mockResolvedValue(null)
    const settings = { equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', FEATURES, settings)
    expect(idea).toBeNull()
  })

  it('enforces DIRECTION_CONFLICT gate (LONG against BEARISH structure)', async () => {
    chatJson.mockResolvedValue(GOOD_RESPONSE) // LONG, score 4
    const bearishFeatures = { ...FEATURES, ltf: { ...FEATURES.ltf, structure: 'BEARISH' } }
    const settings = { equity: 50000, riskPct: 0.01 }
    const idea = await analyzeSymbol('NVDA', 'mock tokens', bearishFeatures, settings)
    expect(idea.verdict_type).toBe('DIRECTION_CONFLICT')
    expect(idea.plan).toBeNull()
  })
})

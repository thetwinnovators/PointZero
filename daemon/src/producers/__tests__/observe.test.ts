import { describe, it, expect } from 'vitest'
import {
  MIN_SAMPLE_FOR_EDGE, MIN_SAMPLE_FOR_PROBLEM, MAX_TAGS_PER_DOC, MIN_VENTURE_SCORE,
  humanise, observeDocuments, observeTradePerformance, observeVentureItems,
} from '../observe.js'

describe('humanise', () => {
  it('turns machine enums into something a person reads', () => {
    expect(humanise('no_trade_chop')).toBe('No trade chop')
    expect(humanise('momentum-breakout')).toBe('Momentum breakout')
    expect(humanise('')).toBe('')
  })
})

describe('observeDocuments', () => {
  const doc = { id: 'd1', title: 'Loop engineering', tags: ['agents', 'ops'], updatedAt: '2026-08-01T00:00:00Z' }

  it('records one relationship per subject, each with its own citation', () => {
    const { graph } = observeDocuments([doc])
    expect(graph).toHaveLength(2)
    expect(graph.map((g) => g.input.relatesTo?.label).sort()).toEqual(['Agents', 'Ops'])
    for (const obs of graph) {
      expect(obs.input.evidence.sourceId).toBe('d1')
      expect(obs.input.evidence.detail).toMatch(/Loop engineering/)
    }
  })

  it('still records an untagged document, with no relationship', () => {
    const { graph } = observeDocuments([{ id: 'd2', title: 'Orphan' }])
    expect(graph).toHaveLength(1)
    expect(graph[0]!.input.relatesTo).toBeUndefined()
    expect(graph[0]!.input.category).toBe('low_risk_knowledge_updates')
  })

  it('caps how much one document can contribute', () => {
    const many = { id: 'd3', title: 'Tagged to death', tags: Array.from({ length: 20 }, (_, i) => `t${i}`) }
    expect(observeDocuments([many]).graph).toHaveLength(MAX_TAGS_PER_DOC)
  })

  // Dedup depends entirely on this: the hash must be stable for unchanged
  // content and must move when the document is edited.
  it('hashes stably until the document changes', () => {
    const a = observeDocuments([doc]).graph[0]!
    const b = observeDocuments([doc]).graph[0]!
    expect(a.hash).toBe(b.hash)
    const edited = observeDocuments([{ ...doc, updatedAt: '2026-08-09T00:00:00Z' }]).graph[0]!
    expect(edited.hash).not.toBe(a.hash)
    expect(edited.key).toBe(a.key)
  })

  it('ignores rows with no id', () => {
    expect(observeDocuments([{ id: '' }]).graph).toHaveLength(0)
  })
})

describe('observeVentureItems', () => {
  it('records analysed ideas that cleared the bar', () => {
    const { graph } = observeVentureItems([
      { id: 'v1', title: 'Audit Kit', problemStatement: 'Teams cannot show what an agent did after the fact.', verdict: 'build', compositeScore: 88 },
    ])
    expect(graph).toHaveLength(1)
    expect(graph[0]!.input.node.type).toBe('venture_opportunity')
    expect(graph[0]!.input.relatesTo?.relation).toBe('solves')
    expect(graph[0]!.input.evidence.detail).toMatch(/BUILD/)
  })

  // An idea its own scoring rejected must not come back as a decision to make.
  it('ignores an idea that scored below the bar', () => {
    const under = observeVentureItems([{ id: 'v9', title: 'Weak', verdict: 'build', compositeScore: MIN_VENTURE_SCORE - 1 }])
    expect(under.graph).toHaveLength(0)
    const at = observeVentureItems([{ id: 'v10', title: 'Exactly at the bar', verdict: 'build', compositeScore: MIN_VENTURE_SCORE }])
    expect(at.graph).toHaveLength(1)
  })

  it('ignores an idea with a verdict but no score at all', () => {
    // Unscored means unevaluated, which cannot have cleared anything.
    expect(observeVentureItems([{ id: 'v11', title: 'Verdict only', verdict: 'build' }]).graph).toHaveLength(0)
  })

  it('ignores drafts nobody has evaluated', () => {
    expect(observeVentureItems([{ id: 'v2', title: 'Just a thought', status: 'draft' }]).graph).toHaveLength(0)
  })

  // The permission gate must hold on every path, not just the one the UI uses.
  it('never reads a proposal that is still awaiting approval', () => {
    const { graph } = observeVentureItems([
      { id: 'v3', title: 'Scouted', status: 'proposed', verdict: 'build', compositeScore: 88 },
    ])
    expect(graph).toHaveLength(0)
  })
})

describe('observeTradePerformance', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    strategy: 'momentum_breakout', regime: 'trend_expansion',
    sample_size: 40, expectancy_r: 0.2, max_dd_r: 2.1, status: 'shadow', ...over,
  })

  it('records a winning cell as an improvement', () => {
    const { graph } = observeTradePerformance([row()])
    expect(graph[0]!.input.relatesTo?.relation).toBe('improves')
    expect(graph[0]!.input.evidence.stance).toBe('supports')
  })

  it('records a losing cell as underperformance', () => {
    const { graph } = observeTradePerformance([row({ expectancy_r: -0.3 })])
    expect(graph[0]!.input.relatesTo?.relation).toBe('underperforms_in')
  })

  // The relation is chosen from the measurement, so the measurement always
  // supports it. Filing a loss as a contradiction drove these edges to zero
  // strength and hid every one of them from the graph.
  it('treats a loss as evidence FOR underperformance, not against it', () => {
    const { graph } = observeTradePerformance([row({ expectancy_r: -0.3 })])
    expect(graph[0]!.input.evidence.stance).toBe('supports')
  })

  it('will not build an edge on too few trades', () => {
    expect(observeTradePerformance([row({ sample_size: MIN_SAMPLE_FOR_EDGE - 1 })]).graph).toHaveLength(0)
  })

  it('raises a problem only for a measured, sustained loss', () => {
    expect(observeTradePerformance([row({ expectancy_r: -0.3 })]).intel).toHaveLength(1)
    // Losing, but not on enough trades to call it a problem.
    expect(observeTradePerformance([row({ expectancy_r: -0.3, sample_size: MIN_SAMPLE_FOR_PROBLEM - 1 })]).intel).toHaveLength(0)
    // Winning cells are never problems.
    expect(observeTradePerformance([row()]).intel).toHaveLength(0)
  })

  it('scales severity with the size of the loss', () => {
    expect(observeTradePerformance([row({ expectancy_r: -0.4 })]).intel[0]!.input.severity).toBe('high')
    expect(observeTradePerformance([row({ expectancy_r: -0.15 })]).intel[0]!.input.severity).toBe('medium')
    expect(observeTradePerformance([row({ expectancy_r: -0.02 })]).intel[0]!.input.severity).toBe('low')
  })

  // Live data caught this: the scorecard keeps a row per symbol bucket, so
  // three buckets wrote three different verdicts onto the same edge and
  // whichever ran last won.
  it('collapses symbol buckets into one verdict per strategy and regime', () => {
    const { graph } = observeTradePerformance([
      row({ symbol_bucket: 'etf',   sample_size: 90, expectancy_r: -0.30, max_dd_r: 32 }),
      row({ symbol_bucket: 'stock', sample_size: 10, expectancy_r: 0.50,  max_dd_r: 2 }),
    ])
    expect(graph).toHaveLength(1)
    const obs = graph[0]!
    // 90 trades at -0.30 and 10 at +0.50 is -0.22 overall, not the +0.10 a
    // flat average of the two buckets would claim.
    expect(obs.input.evidence.detail).toMatch(/100 trades, expectancy -0\.22R/)
    expect(obs.input.relatesTo?.relation).toBe('underperforms_in')
    // Worst drawdown, not the average — that is the risk actually taken.
    expect(obs.input.evidence.detail).toMatch(/max drawdown 32\.00R/)
  })

  it('gives different regimes their own edges', () => {
    const { graph } = observeTradePerformance([
      row({ regime: 'trend_expansion' }),
      row({ regime: 'range_mean_reversion' }),
    ])
    expect(graph).toHaveLength(2)
    expect(new Set(graph.map((g) => g.key)).size).toBe(2)
  })

  // Re-recording an edge because the fourth decimal moved is churn, not
  // learning — the hash rounds before comparing.
  it('does not treat a rounding-level move as new information', () => {
    const a = observeTradePerformance([row({ expectancy_r: 0.2001 })]).graph[0]!
    const b = observeTradePerformance([row({ expectancy_r: 0.2004 })]).graph[0]!
    expect(a.hash).toBe(b.hash)
    const real = observeTradePerformance([row({ expectancy_r: 0.35 })]).graph[0]!
    expect(real.hash).not.toBe(a.hash)
  })
})

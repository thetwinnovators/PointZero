// Flow Trade reads the scorecard and reports it. The tests are almost entirely
// about what it cannot do.
//
// §22.2's restrictions — no real-money trading, no changing risk policy or
// limits, no autonomous execution, no promoting a strategy, no silently moving
// stops or targets — are every one of them a WRITE. So the enforcement is that
// this agent has nowhere to write, and these tests assert the absence rather
// than trusting the prose.

import { describe, it, expect } from 'vitest'
import {
  createFlowTradeAgent, summarise, FLOW_TRADE_DEFINITION,
  MIN_SAMPLE_TO_REPORT, type ScorecardRow,
} from '../flowTradeAgent.js'
import type { AgentContext } from '../../contracts/index.js'

const row = (over: Partial<ScorecardRow> = {}): ScorecardRow => ({
  strategy: 'failed_breakout_fade', regime: 'no_trade_chop', symbol_bucket: 'etf_large',
  sample_size: 56, expectancy_r: 0.12, max_dd_r: 4.2, profit_factor_r: 1.4,
  status: 'shadow', ...over,
})

const ctx = (): AgentContext => ({
  task: {
    id: 'task_1', title: 'T', type: 'trade_report', objective: 'report on strategy performance',
    requestedBy: 'user', status: 'running', priority: 'medium',
    childTaskIds: [], goalIds: [], relatedEntityIds: [], inputs: {},
    requiredPermissions: [], dependencies: [], attempts: 1, createdAt: '', updatedAt: '',
  },
  taskObjective: 'report on strategy performance',
  goals: [], relevantMemoryIds: [], relevantGraphEntityIds: [], relevantEvidenceIds: [],
  evidence: [], priorOutputs: {}, permissions: [], tools: [], constraints: [],
})

// ── What it may not do ───────────────────────────────────────────────────────

describe('the restrictions are structural', () => {
  it('has nowhere to write, which is how every §22.2 restriction is enforced', () => {
    expect(FLOW_TRADE_DEFINITION.writableScopes).toEqual([])
    expect(FLOW_TRADE_DEFINITION.requiredPermissionLevel).toBe('read_only')
  })

  // It cannot even ask. There is no action about someone's trading that is
  // appropriate for an agent to propose.
  it('cannot request approval for anything', () => {
    expect(FLOW_TRADE_DEFINITION.canRequestApproval).toBe(false)
    expect(FLOW_TRADE_DEFINITION.canCreateChildTasks).toBe(false)
    expect(FLOW_TRADE_DEFINITION.canCreateMemoryCandidates).toBe(false)
  })

  // §10.2: restricted is "available only under strict permission, safety, or
  // policy controls". The label should carry that warning on the page.
  it('is labelled restricted rather than prototype', () => {
    expect(FLOW_TRADE_DEFINITION.maturity).toBe('restricted')
  })

  it('returns nothing that could change anything, whatever the scorecard says', async () => {
    const r = await createFlowTradeAgent({
      listScorecard: () => [row({ sample_size: 400, expectancy_r: 2.5, status: 'full' })],
    }).execute(ctx())
    expect(r.approvalRequests ?? []).toHaveLength(0)
    expect(r.memoryCandidates ?? []).toHaveLength(0)
    expect(r.createdTasks ?? []).toHaveLength(0)
    expect(r.graphProposals ?? []).toHaveLength(0)
    expect(r.evidenceCandidates ?? []).toHaveLength(0)
  })

  // A lesson drawn from trading results belongs to the scorecard's own ladder.
  // Creating one here would be a second route to the same conclusion at a
  // lower bar, which is precisely what prove-first exists to prevent.
  it('draws no lesson from a run of good results', async () => {
    const r = await createFlowTradeAgent({
      listScorecard: () => Array.from({ length: 10 }, () =>
        row({ sample_size: 200, expectancy_r: 1.8, status: 'full' })),
    }).execute(ctx())
    expect(r.memoryCandidates ?? []).toHaveLength(0)
  })
})

// ── What it reports ──────────────────────────────────────────────────────────

describe('summarise', () => {
  it('ignores lanes too thin to be a result', () => {
    const s = summarise([row({ sample_size: MIN_SAMPLE_TO_REPORT - 1 })])
    expect(s.lanesTotal).toBe(1)
    expect(s.lanesWithEvidence).toBe(0)
    expect(s.worst).toBeNull()
  })

  it('counts placing against shadow', () => {
    const s = summarise([
      row({ status: 'full' }), row({ status: 'limited' }), row({ status: 'shadow' }), row({ status: undefined }),
    ])
    expect(s.placing).toBe(2)
    expect(s.shadowOnly).toBe(2)
  })

  it('names the weakest lane by expectancy and the deepest by sample', () => {
    const s = summarise([
      row({ strategy: 'a', sample_size: 60, expectancy_r: -0.4 }),
      row({ strategy: 'b', sample_size: 300, expectancy_r: 0.1 }),
    ])
    expect(s.worst!.lane).toMatch(/^a/)
    expect(s.deepest!.lane).toMatch(/^b/)
  })

  it('says plainly whether a lane makes or loses', () => {
    expect(summarise([row({ expectancy_r: -0.2, sample_size: 56 })]).worst!.reading)
      .toBe('loses 0.20R per trade over 56 trades')
    expect(summarise([row({ expectancy_r: 0.3, sample_size: 56 })]).worst!.reading)
      .toBe('makes 0.30R per trade over 56 trades')
  })

  // Found live: the worst and deepest lanes printed the same name while
  // carrying different numbers, because they were different buckets of one
  // strategy × regime pair.
  it('keeps two buckets of one pair distinguishable', () => {
    const s = summarise([
      row({ symbol_bucket: 'etf_large', sample_size: 56, expectancy_r: -0.2 }),
      row({ symbol_bucket: 'etf_small', sample_size: 276, expectancy_r: 0 }),
    ])
    expect(s.worst!.lane).not.toBe(s.deepest!.lane)
    expect(s.worst!.lane).toMatch(/etf large/)
    expect(s.deepest!.lane).toMatch(/etf small/)
  })

  it('totals the trades behind the board', () => {
    expect(summarise([row({ sample_size: 56 }), row({ sample_size: 276 })]).totalTrades).toBe(332)
  })
})

describe('reporting', () => {
  it('blocks when the scorecard is unreachable', async () => {
    const r = await createFlowTradeAgent({}).execute(ctx())
    expect(r.status).toBe('blocked')
  })

  // "There is no board" and "nothing on the board can be judged" are different
  // facts, and neither is a neutral zero.
  it('tells an empty board apart from an unjudgeable one', async () => {
    const empty = await createFlowTradeAgent({ listScorecard: () => [] }).execute(ctx())
    expect(empty.summary).toMatch(/no strategy has traded yet/)

    const thin = await createFlowTradeAgent({
      listScorecard: () => [row({ sample_size: 3 })],
    }).execute(ctx())
    expect(thin.summary).toMatch(/none with the 20 trades needed/)
  })

  // Shadow trading is the design working. Left unsaid it reads as a fault.
  it('says that an all-shadow board is the ladder working, not a failure', async () => {
    const r = await createFlowTradeAgent({
      listScorecard: () => [row({ status: 'shadow', sample_size: 60 })],
    }).execute(ctx())
    expect(r.risks!.join(' ')).toMatch(/prove-first ladder working, not a fault/)
  })

  it('does not say that when something is already placing', async () => {
    const r = await createFlowTradeAgent({
      listScorecard: () => [row({ status: 'full', sample_size: 60 })],
    }).execute(ctx())
    expect(r.risks!.join(' ')).not.toMatch(/ladder working/)
  })

  it('states the sample floor it applied rather than leaving it implied', async () => {
    const r = await createFlowTradeAgent({
      listScorecard: () => [row({ sample_size: 60 })],
    }).execute(ctx())
    expect(r.assumptions!.join(' ')).toMatch(new RegExp(`${MIN_SAMPLE_TO_REPORT} trades`))
    expect(r.assumptions!.join(' ')).toMatch(/nothing here re-judges/)
  })

  it('is fully confident, because it only repeats stored numbers', async () => {
    const r = await createFlowTradeAgent({
      listScorecard: () => [row({ sample_size: 60 })],
    }).execute(ctx())
    expect(r.confidence).toBe(1)
  })
})

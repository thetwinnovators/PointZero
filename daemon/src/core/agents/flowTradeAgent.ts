// daemon/src/core/agents/flowTradeAgent.ts
//
// Reads the trading scorecard and reports what it says. Nothing else.
//
// ── The restrictions are the specification ───────────────────────────────────
//
// §22.2 lists what Flow Trade must not do, and the list is the design:
//
//   no real-money trading          no changing risk policy or limits
//   no autonomous execution        no promoting a strategy to autonomous
//   no silently changing stops,    no treating a few good outcomes as
//   targets or permissions            validation
//
// Every one of those is a WRITE, so the enforcement is that this agent has
// nowhere to write. `writableScopes` is empty, the Alpaca tool's agent
// allow-list is empty, and this file imports no service that can place an
// order or alter a limit. A rule you cannot break is better than a rule you
// remember not to break.
//
// ── Why it does not decide anything ──────────────────────────────────────────
//
// Flow Trade already has a promotion ladder: a setup trades only once its own
// record clears sample, expectancy and drawdown gates, and the whole point of
// that design is that no judgement outside the scorecard can advance a lane.
// An agent that offered its own opinion on whether a strategy is "ready" would
// be a second, softer ladder running alongside the strict one — so this reports
// what the scorecard already concluded, in words, and stops there.

import type {
  AgentContext, AgentResult, FlowAgentCapability, AgentDefinition, AgentTask,
} from '../contracts/index.js'

export interface ScorecardRow {
  strategy: string
  regime: string
  symbol_bucket?: string
  sample_size: number
  expectancy_r?: number
  max_dd_r?: number
  profit_factor_r?: number
  status?: string
}

export interface TradeDeps {
  listScorecard?: () => ScorecardRow[]
}

/** Below this a lane's numbers are noise, and quoting them as a finding would
 *  dress up a run of luck as a result. The scorecard uses the same floor. */
export const MIN_SAMPLE_TO_REPORT = 20

export interface LaneReading {
  lane: string
  sample: number
  expectancyR: number
  maxDDR: number
  tier: string
  reading: string
}

export interface TradeReport {
  lanesTotal: number
  lanesWithEvidence: number
  placing: number
  shadowOnly: number
  worst: LaneReading | null
  deepest: LaneReading | null
  totalTrades: number
}

/**
 * A lane's name, including its symbol bucket.
 *
 * The bucket was left out at first, and the live scorecard showed why it
 * cannot be: the worst lane and the deepest lane both printed as "failed
 * breakout fade × no trade chop" while carrying different numbers — 56 trades
 * against 276 — because they are different buckets of the same pair. Two
 * distinct rows that render identically are worse than a longer label.
 */
const laneName = (r: ScorecardRow) =>
  [r.strategy, r.regime, r.symbol_bucket].filter(Boolean).join(' × ').replace(/_/g, ' ')

function read(r: ScorecardRow): LaneReading {
  const expectancyR = Number(r.expectancy_r ?? 0)
  const maxDDR = Number(r.max_dd_r ?? 0)
  const tier = r.status ?? 'shadow'
  return {
    lane: laneName(r),
    sample: r.sample_size,
    expectancyR,
    maxDDR,
    tier,
    reading: expectancyR >= 0
      ? `makes ${expectancyR.toFixed(2)}R per trade over ${r.sample_size} trades`
      : `loses ${Math.abs(expectancyR).toFixed(2)}R per trade over ${r.sample_size} trades`,
  }
}

/**
 * What the scorecard says, summarised.
 *
 * Pure and exported so the reading can be checked without a trading database.
 * It reports and does not rank: "worst" and "deepest" are facts about
 * expectancy and sample size, not recommendations about what to do next.
 */
export function summarise(rows: ScorecardRow[]): TradeReport {
  const withEvidence = (rows ?? []).filter((r) => (r.sample_size ?? 0) >= MIN_SAMPLE_TO_REPORT)
  const byExpectancy = [...withEvidence].sort(
    (a, b) => Number(a.expectancy_r ?? 0) - Number(b.expectancy_r ?? 0),
  )
  const bySample = [...withEvidence].sort((a, b) => (b.sample_size ?? 0) - (a.sample_size ?? 0))

  return {
    lanesTotal: (rows ?? []).length,
    lanesWithEvidence: withEvidence.length,
    placing: (rows ?? []).filter((r) => r.status === 'full' || r.status === 'limited').length,
    shadowOnly: (rows ?? []).filter((r) => !r.status || r.status === 'shadow').length,
    worst: byExpectancy[0] ? read(byExpectancy[0]) : null,
    deepest: bySample[0] ? read(bySample[0]) : null,
    totalTrades: (rows ?? []).reduce((n, r) => n + (r.sample_size ?? 0), 0),
  }
}

export const FLOW_TRADE_DEFINITION: AgentDefinition = {
  id: 'flow-trade',
  name: 'Flow Trade',
  shortName: 'Trade',
  category: 'domain',
  // Restricted, not prototype: §10.2 defines restricted as "available only
  // under strict permission, safety, or policy controls", which is exactly
  // what this is. The label should carry that warning on the page.
  maturity: 'restricted',
  description: 'Reports what the trading scorecard already concluded. Cannot trade, and cannot change any limit.',
  capabilities: ['strategy performance reporting', 'risk and confidence reporting'],
  readableScopes: ['flow_trade'],
  // Empty, and that is the enforcement of every restriction in §22.2 — all of
  // them are writes, and there is nowhere for this to write.
  writableScopes: [],
  requiredPermissionLevel: 'read_only',
  supportsBackgroundExecution: true,
  canCreateChildTasks: false,
  canCreateMemoryCandidates: false,
  // It cannot even ask. There is no action it could propose that would be
  // appropriate for an agent to propose about someone's trading.
  canRequestApproval: false,
  toolIds: [],
  status: 'available',
  statusMessage: 'Read-only. It cannot place a trade, move a stop, or alter a risk limit — it has no writable scope at all.',
}

export function createFlowTradeAgent(deps: TradeDeps): FlowAgentCapability {
  return {
    definition: FLOW_TRADE_DEFINITION,

    canHandle(task: AgentTask): boolean {
      const text = `${task.type} ${task.objective}`.toLowerCase()
      return /trade|trading|strategy performance|scorecard|expectancy|drawdown/.test(text)
    },

    async execute(context: AgentContext): Promise<AgentResult> {
      if (!deps.listScorecard) {
        return {
          status: 'blocked',
          summary: 'The trading scorecard is not reachable, so there is nothing to report.',
          outputs: {},
          nextRecommendedAction: 'Check that Flow Trade started.',
        }
      }

      const rows = deps.listScorecard()
      const report = summarise(rows)

      if (report.lanesWithEvidence === 0) {
        // Said plainly rather than reported as a neutral zero. No lane having
        // enough trades is a real and useful state — it means nothing on the
        // board can be judged yet.
        return {
          status: 'completed',
          summary: report.lanesTotal === 0
            ? 'The scorecard is empty — no strategy has traded yet.'
            : `${report.lanesTotal} lane(s) on the board, none with the ${MIN_SAMPLE_TO_REPORT} trades needed to say anything about them.`,
          outputs: { report },
          assumptions: [`A lane under ${MIN_SAMPLE_TO_REPORT} trades is treated as noise, not as a result.`],
          confidence: 1,
          nextRecommendedAction: 'Nothing to conclude yet. More shadow trades will settle it.',
        }
      }

      const risks: string[] = []
      if (report.worst && report.worst.expectancyR < 0) {
        risks.push(`${report.worst.lane} ${report.worst.reading}.`)
      }
      // Stated as a fact about the ladder, not as a complaint about it. Shadow
      // trading is the design working, and it reads as a fault if nobody says so.
      if (report.placing === 0) {
        risks.push('No lane has cleared its gate, so everything is still shadow trading. That is the prove-first ladder working, not a fault.')
      }

      return {
        status: 'completed',
        summary: `${report.lanesWithEvidence} of ${report.lanesTotal} lane(s) have enough trades to judge · `
          + `${report.placing} placing, ${report.shadowOnly} shadow · ${report.totalTrades} trades on record.`,
        outputs: { report },
        assumptions: [
          `A lane under ${MIN_SAMPLE_TO_REPORT} trades is treated as noise.`,
          'These are the scorecard\'s own numbers — nothing here re-judges whether a strategy is ready.',
        ],
        risks,
        confidence: 1,
        // No memory candidates, no approvals, no graph proposals. A lesson
        // drawn from trading results belongs to the scorecard's ladder, and
        // creating one here would be a second route to the same conclusion
        // with a lower bar.
        nextRecommendedAction: report.worst && report.worst.expectancyR < 0
          ? `Review ${report.worst.lane} — it is the weakest lane with real evidence behind it.`
          : 'Nothing needs attention on the board.',
      }
    },
  }
}

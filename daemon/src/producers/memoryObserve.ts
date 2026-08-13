// daemon/src/producers/memoryObserve.ts
//
// Why the Memory Center was permanently empty: `suggest()` was the only way in
// and nothing ever called it. This is the caller.
//
// The bar for proposing a durable memory is higher than for a graph node. A
// graph edge says "these two things are related, here is the evidence"; a
// memory says "this is how things ARE, use it when you answer". Getting that
// wrong means FlowAgent reasons from a rule it invented, so every suggestion
// here is arithmetic over recorded outcomes — never an inference about what
// the user probably thinks. The service enforces its own floor too, rejecting
// measured categories with fewer than five samples.

import { hashOf, humanise, type Observation } from './observe.js'
import type { SuggestInput } from '../flow-memory/memoryService.js'
import type { ObservableDocument, ObservableScorecardRow } from './observe.js'
import { aggregateByStrategyRegime } from './observe.js'

export type MemoryObservation = Observation<SuggestInput>

/** Below this a strategy/regime result is not a durable fact about how the
 *  system behaves — it is a run of luck in either direction. */
export const MIN_SAMPLE_FOR_MEMORY = 25
/** Drawdown in R past which a cell is a standing risk note, not a stat. */
export const DRAWDOWN_R_ALARM = 5
// There are deliberately no library observers here any more.
//
// The first version counted document tags and sourceTypes. Both produced cards
// that could not survive the question "what would FlowAgent do differently if
// this were saved?".
//
// sourceType only ever holds an ingestion mechanism — upload, workflow,
// pasted, ai_summary. "Upload is a main source" describes which button was
// pressed, not where an idea came from, and no answer improves by knowing it.
//
// Tags mix real subjects with document formats and internal markers, so
// counting them proposed "Actively researching One pager" beside "Actively
// researching Agentic AI" with no way to tell them apart. And the honest
// version of the good half is already known: followed topics are declared
// explicitly, so a memory restating them adds nothing.
//
// What survives is what is both measured and not otherwise durable: trading
// outcomes. If library memories return, they need a real subject taxonomy
// behind them, not a tag histogram.

/** Measured trading outcomes → pattern performance and risk rules. */
export function observeTradeMemories(rows: ObservableScorecardRow[]): MemoryObservation[] {
  const out: MemoryObservation[] = []

  for (const row of aggregateByStrategyRegime(rows ?? [])) {
    const sample = Number(row.sample_size ?? 0)
    if (sample < MIN_SAMPLE_FOR_MEMORY) continue

    const expR = Number(row.expectancy_r ?? 0)
    const ddR = Number(row.max_dd_r ?? 0)
    const strategy = humanise(row.strategy)
    const regime = humanise(row.regime)
    const verdict = expR > 0 ? 'makes money' : 'loses money'

    out.push({
      key: `mem:pattern:${row.strategy}:${row.regime}`,
      hash: hashOf(sample, expR.toFixed(2)),
      input: {
        title: `${strategy} in ${regime}`,
        content: `${strategy} ${verdict} in ${regime}: ${expR.toFixed(2)}R expectancy over ${sample} resolved trades.`,
        category: 'pattern_performance',
        // The card heads this "Why this is useful", so it has to answer that
        // and not describe where the number came from.
        rationale: `Saving this lets FlowAgent answer "how does ${strategy} do in ${regime}?" straight from the record, and give the same answer every time instead of re-deriving it.`,
        evidenceSummary: `${sample} resolved trades · expectancy ${expR.toFixed(2)}R · max drawdown ${ddR.toFixed(2)}R`,
        validation: { sampleSize: sample },
        source: { type: 'trade_history' },
        tags: [row.strategy, row.regime],
      },
    })

    // A drawdown past the promotion ceiling is a standing constraint: the cell
    // cannot qualify no matter how its expectancy recovers, because peak
    // drawdown only ratchets upward.
    if (ddR > DRAWDOWN_R_ALARM) {
      out.push({
        key: `mem:risk:${row.strategy}:${row.regime}`,
        hash: hashOf(ddR.toFixed(2)),
        input: {
          title: `${strategy} × ${regime} cannot clear the drawdown ceiling`,
          content: `${strategy} in ${regime} has drawn down ${ddR.toFixed(2)}R against a ceiling of ${DRAWDOWN_R_ALARM}R. Peak drawdown only ratchets up, so this pairing cannot be promoted on its current record however its expectancy moves.`,
          category: 'risk_rule',
          rationale: `Saving this explains why ${strategy} × ${regime} stays out of autopilot, so asking "why isn't this trading?" gets the real constraint rather than a fresh guess.`,
          evidenceSummary: `${sample} trades · peak drawdown ${ddR.toFixed(2)}R · ceiling ${DRAWDOWN_R_ALARM}R`,
          validation: { sampleSize: sample },
          source: { type: 'trade_history' },
          tags: [row.strategy, row.regime, 'drawdown'],
        },
      })
    }
  }

  return out
}

/** `docs` is accepted and unused: the signature is the producer's contract and
 *  a real subject taxonomy would use it. Dropping the parameter now would only
 *  have to be added back. */
export function observeMemories(
  rows: ObservableScorecardRow[],
  _docs: ObservableDocument[],
): MemoryObservation[] {
  return observeTradeMemories(rows)
}

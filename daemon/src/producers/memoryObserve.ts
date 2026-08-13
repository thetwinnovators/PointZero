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
/** Documents on one subject before it counts as something being researched. */
export const MIN_DOCS_FOR_TOPIC = 3
/** Documents from one source before a preference is real rather than a habit
 *  of a single afternoon. */
export const MIN_DOCS_FOR_SOURCE = 5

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
        rationale: 'Measured from resolved trades in the validation scorecard, not from a model opinion.',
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
          rationale: 'Recorded peak drawdown against the promotion ceiling.',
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

/** What the library says is actually being researched, and where it comes
 *  from. Both are counts over documents the user chose to keep. */
export function observeLibraryMemories(docs: ObservableDocument[]): MemoryObservation[] {
  const out: MemoryObservation[] = []
  const byTag = new Map<string, number>()
  const bySource = new Map<string, number>()

  for (const d of docs ?? []) {
    if (!d?.id) continue
    for (const t of d.tags ?? []) {
      const tag = String(t ?? '').trim()
      if (tag) byTag.set(tag, (byTag.get(tag) ?? 0) + 1)
    }
    const src = String(d.sourceType ?? '').trim()
    if (src && src !== 'auto_research') bySource.set(src, (bySource.get(src) ?? 0) + 1)
  }

  for (const [tag, n] of byTag) {
    if (n < MIN_DOCS_FOR_TOPIC) continue
    out.push({
      key: `mem:topic:${tag.toLowerCase()}`,
      // Bucket the count so one new document does not re-propose the memory.
      hash: hashOf(Math.floor(n / 5)),
      input: {
        title: `Actively researching ${humanise(tag)}`,
        content: `${n} documents in the library are filed under ${humanise(tag)}.`,
        category: 'research_topic',
        rationale: 'Counted from documents you saved, not inferred from browsing.',
        evidenceSummary: `${n} saved documents tagged ${tag}`,
        validation: { sampleSize: n },
        source: { type: 'research' },
        tags: [tag],
      },
    })
  }

  const totalSourced = [...bySource.values()].reduce((a, b) => a + b, 0)
  for (const [src, n] of bySource) {
    if (n < MIN_DOCS_FOR_SOURCE) continue
    const share = totalSourced > 0 ? Math.round((n / totalSourced) * 100) : 0
    out.push({
      key: `mem:source:${src.toLowerCase()}`,
      hash: hashOf(Math.floor(n / 5)),
      input: {
        title: `${humanise(src)} is a main source`,
        content: `${n} of ${totalSourced} saved documents (${share}%) come from ${humanise(src)}.`,
        category: 'source_preference',
        rationale: 'Counted from the source of documents you kept.',
        evidenceSummary: `${n}/${totalSourced} documents · ${share}%`,
        validation: { sampleSize: n },
        source: { type: 'research' },
        tags: [src],
      },
    })
  }

  return out
}

export function observeMemories(
  rows: ObservableScorecardRow[],
  docs: ObservableDocument[],
): MemoryObservation[] {
  return [...observeTradeMemories(rows), ...observeLibraryMemories(docs)]
}

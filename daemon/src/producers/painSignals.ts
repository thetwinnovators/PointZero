// daemon/src/producers/painSignals.ts
//
// The two inputs the problem loop was missing.
//
// It needs two INDEPENDENT source families to mature anything — that rule is
// what killed the trading card, which could only ever be one. So the pair here
// is chosen to be genuinely independent, and both have real data behind them:
//
//   usage_pattern (family telemetry) — a query the user searched more than
//     once. Searching "claude code tutorial" three times is evidence the
//     answer was not found the first time. It is the user's own unmet need, in
//     their own words, observed rather than reported.
//
//   web_search (family research) — pain stated plainly inside the articles the
//     research job already fetches. Someone writing "teams struggle to..." in
//     a published piece is a second, outside witness to the same kind of
//     problem.
//
// Deliberately NOT included: workflow failures. Eighteen workflows exist and
// not one has ever executed, so that source would contribute nothing while
// looking like coverage.

import type { IngestInput } from '../venture-intel/intelService.js'
import { judgeMission } from './mission.js'

/** Searched this many times before it counts as an unmet need. Once is
 *  curiosity; twice is not finding the answer. */
export const MIN_SEARCH_REPEATS = 2

/** Phrases that mark a sentence as describing a difficulty rather than a
 *  feature. Chosen to need a subject alongside them — "hard to" on its own
 *  says nothing, so the sentence must also land in a priority area. */
const PAIN_MARKERS = [
  'struggle', 'struggles', 'struggling', 'pain point', 'frustrat',
  'no good solution', 'no easy way', 'there is no', 'hard to', 'difficult to',
  'lack of', 'the problem is', 'biggest challenge', 'wastes time',
  'waste of time', 'manual process', 'error-prone', 'bottleneck',
  'cannot easily', 'time-consuming', 'tedious', 'falls short', 'breaks down',
]

/** A usable sentence: long enough to carry a claim, short enough to be one. */
const MIN_SENTENCE = 45
const MAX_SENTENCE = 280
/** Cap per article. One opinionated blog post should not flood the ladder. */
export const MAX_PAIN_PER_ARTICLE = 2

export interface ObservedSearch {
  query: string
  count?: number
  lastAt?: string
}

/**
 * Repeated searches as unmet needs. The subject is the query itself, so the
 * same need searched again next week clusters with this one and climbs.
 */
export function fromRepeatedSearches(searches: ObservedSearch[]): IngestInput[] {
  const out: IngestInput[] = []
  for (const s of searches ?? []) {
    const query = String(s?.query ?? '').trim()
    const count = Number(s?.count ?? 0)
    if (!query || query.length < 6 || count < MIN_SEARCH_REPEATS) continue

    // Only needs inside the priority areas — a repeated search for a film
    // title is a real unmet need and none of FlowAgent's business.
    const mission = judgeMission(query, query)
    if (!mission.ok) continue

    out.push({
      raw: `Searched "${query}" ${count} times — the answer was not found the first time.`,
      source: 'usage_pattern',
      sourceRef: `search:${query.toLowerCase()}`,
      severity: count >= 4 ? 'medium' : 'low',
      types: ['workflow_friction'],
      occurredAt: s.lastAt,
      metadata: { query, searchCount: count, areas: mission.areas },
    })
  }
  return out
}

/** Split into sentences without swallowing decimals or abbreviations whole. */
function sentences(text: string): string[] {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z“"])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= MIN_SENTENCE && s.length <= MAX_SENTENCE)
}

/**
 * Pain stated inside an article. Requires a marker AND a priority-area
 * subject, because "this is hard to do" with no subject is not evidence of
 * anything, and the loop's whole value is that a signal can be cited.
 */
export function fromArticleComplaints(
  article: { url: string; title: string; text: string },
): IngestInput[] {
  const out: IngestInput[] = []
  for (const sentence of sentences(article?.text ?? '')) {
    if (out.length >= MAX_PAIN_PER_ARTICLE) break
    const lower = sentence.toLowerCase()
    if (!PAIN_MARKERS.some((m) => lower.includes(m))) continue

    // The SENTENCE must be on-mission, not merely the article it sits in.
    // Passing the article title here let "travellers struggle with airport
    // queues" qualify because the headline said "Agentic AI" — the title
    // vouched for a claim it had nothing to do with. Judged with no title, the
    // sentence has to carry two domain terms of its own.
    const mission = judgeMission('', sentence)
    if (!mission.ok) continue

    out.push({
      raw: sentence,
      source: 'web_search',
      sourceRef: article.url,
      severity: 'low',
      types: ['user_pain_point'],
      metadata: { url: article.url, title: article.title, areas: mission.areas },
    })
  }
  return out
}

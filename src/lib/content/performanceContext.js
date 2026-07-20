// src/lib/content/performanceContext.js
//
// Turns the published-post ledger into (a) structured "what's working" data for
// the ContentDrafts performance panel and (b) a compact text block injected into
// AI drafting prompts. Deterministic — computed ONLY from entries that carry
// real metrics. With fewer than 4 measured posts it says so honestly instead of
// inventing insights.

import { getLedger, hasMetrics, engagementScore } from './publishLedger.js'

export const MIN_MEASURED = 4
export const NOT_ENOUGH_DATA_MESSAGE =
  'Not enough performance data yet — publishing consistently unlocks feedback.'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const LENGTH_BANDS = [
  { id: 'short',  label: 'short (<300 chars)',    test: (n) => n < 300 },
  { id: 'medium', label: 'medium (300–800 chars)', test: (n) => n >= 300 && n <= 800 },
  { id: 'long',   label: 'long (>800 chars)',      test: (n) => n > 800 },
]

function entryLength(e) {
  return Number.isFinite(e.textLength) ? e.textLength : (e.text ?? '').length
}

function avg(nums) {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0
}

function round1(n) {
  return Math.round(n * 10) / 10
}

/**
 * Structured summary for the performance panel.
 * Returns { totalCount, measuredCount, enough, topPosts, byWeekday, byLengthBand }.
 * All groups are computed only from measured entries; groups with no measured
 * posts are simply absent (n=0 rows are not returned — nothing to average).
 */
export function summarizePerformance(entries = getLedger()) {
  const measured = entries.filter(hasMetrics)

  const topPosts = [...measured]
    .sort((a, b) => engagementScore(b) - engagementScore(a))
    .slice(0, 3)
    .map((e) => ({
      id: e.id,
      text: e.text,
      score: engagementScore(e),
      tier: e.performanceTier ?? null,
      publishedAt: e.publishedAt,
      channel: e.channel,
    }))

  const byWeekday = WEEKDAYS.map((day, idx) => {
    const scores = measured
      .filter((e) => {
        const t = new Date(e.publishedAt)
        return !Number.isNaN(t.getTime()) && t.getDay() === idx
      })
      .map(engagementScore)
    return { day, n: scores.length, avg: round1(avg(scores)) }
  }).filter((r) => r.n > 0)
    .sort((a, b) => b.avg - a.avg)

  const byLengthBand = LENGTH_BANDS.map((band) => {
    const scores = measured.filter((e) => band.test(entryLength(e))).map(engagementScore)
    return { band: band.id, label: band.label, n: scores.length, avg: round1(avg(scores)) }
  }).filter((r) => r.n > 0)
    .sort((a, b) => b.avg - a.avg)

  return {
    totalCount: entries.length,
    measuredCount: measured.length,
    enough: measured.length >= MIN_MEASURED,
    topPosts,
    byWeekday,
    byLengthBand,
  }
}

/**
 * Compact text block (≤600 chars) for AI drafting prompts.
 * With <4 measured posts: the honest "not enough data" message — generation
 * proceeds without invented insights.
 */
export function buildPerformanceContext(entries = getLedger()) {
  const s = summarizePerformance(entries)

  if (!s.enough) {
    return `${NOT_ENOUGH_DATA_MESSAGE} Do not invent performance claims; draft on brand fundamentals.`
  }

  const top = s.topPosts
    .map((p, i) => `${i + 1}) "${p.text.slice(0, 60).replace(/\s+/g, ' ').trim()}${p.text.length > 60 ? '…' : ''}" (eng ${p.score})`)
    .join(' ')

  const patterns = []
  if (s.byWeekday.length > 0) {
    const w = s.byWeekday[0]
    patterns.push(`best weekday ${w.day} (avg ${w.avg}, n=${w.n})`)
  }
  if (s.byLengthBand.length > 0) {
    const b = s.byLengthBand[0]
    patterns.push(`best length ${b.label} (avg ${b.avg}, n=${b.n})`)
  }

  const block = [
    `Recent post performance (${s.measuredCount} measured posts).`,
    `Top performers: ${top}.`,
    patterns.length ? `Patterns: ${patterns.join('; ')}.` : '',
    'Lean toward what performed; keep the user\'s voice.',
  ].filter(Boolean).join(' ')

  return block.length > 600 ? `${block.slice(0, 599)}…` : block
}

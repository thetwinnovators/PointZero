// src/pointzero/core/stages/stage2PainPoints.js

import { stripFences, extractFirstBlock, repairTruncated, greedyExtractObjects } from './parseUtils.js'

/**
 * Why every `catch {}` below is empty on purpose.
 *
 * A local model is asked for JSON and does not reliably produce it. So this is
 * a cascade: parse it directly, then with code fences stripped, then the first
 * balanced block pulled out by regex, then that block repaired if it was cut
 * off mid-token. Each `catch` means "that strategy did not apply, try the next
 * one" — an error there is the expected outcome for every attempt but the one
 * that works, and reporting it would report nothing but the shape of the
 * cascade.
 *
 * What is NOT swallowed is the cascade running out. When no strategy parses,
 * the caller returns a `parse-failed` or `model-incomplete` status with the raw
 * tail attached, and that reaches the Error Log as `sprint.stage-parse`.
 * The failure that matters is reported once, at the end, rather than four times
 * on the way there.
 */
function tryParseArray(rawBlock) {
  const trimmed = rawBlock.trim()

  // Strategy 1: direct parse
  try {
    const p = JSON.parse(trimmed)
    if (Array.isArray(p)) return { parsed: p, strategy: 'direct' }
  } catch { /* nothing to do: best effort */ }

  // Strategy 2: strip fences
  const fenceStripped = stripFences(trimmed)
  try {
    const p = JSON.parse(fenceStripped)
    if (Array.isArray(p)) return { parsed: p, strategy: 'fence-stripped' }
  } catch { /* nothing to do: best effort */ }

  // Strategy 3: extract first [...] block
  const arrBlock = extractFirstBlock(fenceStripped, '[')
  if (arrBlock) {
    try {
      const p = JSON.parse(arrBlock)
      if (Array.isArray(p)) return { parsed: p, strategy: 'regex-extracted' }
    } catch { /* nothing to do: best effort */ }
  }

  // Strategy 4: repair truncated JSON (missing closing bracket at end)
  const repaired = repairTruncated(fenceStripped)
  if (repaired !== fenceStripped) {
    try {
      const p = JSON.parse(repaired)
      if (Array.isArray(p)) return { parsed: p, strategy: 'repaired' }
    } catch { /* nothing to do: best effort */ }
    const repairedBlock = extractFirstBlock(repaired, '[')
    if (repairedBlock) {
      try {
        const p = JSON.parse(repairedBlock)
        if (Array.isArray(p)) return { parsed: p, strategy: 'repaired-block' }
      } catch { /* nothing to do: best effort */ }
    }
  }

  // Strategy 5: greedy object extraction — handles truncated or wrong-closer last item.
  // Finds all complete {…} blocks regardless of surrounding array syntax.
  const objects = greedyExtractObjects(fenceStripped)
  if (objects.length > 0) return { parsed: objects, strategy: 'greedy' }

  return null
}

const VALID_SEVERITIES = new Set(['critical', 'significant', 'minor'])
const VALID_CATEGORIES = new Set(['financial', 'emotional', 'time', 'risk', 'social', 'productivity'])

// Near synonyms a local model writes for the six categories, mostly on business
// problems (a HamCom run wrote "communication", "quality" and "reputation").
// The answer is complete, so the stage is not failed for the word: it is mapped
// to the category it belongs to, and the word written is kept beside it.
const CATEGORY_ALIASES = {
  communication: 'productivity', coordination: 'productivity', operational: 'productivity', operations: 'productivity',
  process: 'productivity', efficiency: 'productivity', workflow: 'productivity', visibility: 'productivity',
  quality: 'risk', compliance: 'risk', regulatory: 'risk', safety: 'risk', security: 'risk',
  reputation: 'social', trust: 'social', relationship: 'social', customer: 'social',
  cost: 'financial', revenue: 'financial', money: 'financial',
  delay: 'time', delays: 'time', speed: 'time', schedule: 'time', scheduling: 'time',
  stress: 'emotional', frustration: 'emotional',
  // Operational words from industry runs (telecom towers, 2026-12-18: "diagnostic", "training").
  diagnostic: 'productivity', diagnostics: 'productivity', technical: 'productivity', technology: 'productivity',
  data: 'productivity', information: 'productivity', maintenance: 'productivity', training: 'productivity',
  skills: 'productivity', staffing: 'productivity', resources: 'productivity', logistics: 'productivity',
  equipment: 'productivity', infrastructure: 'productivity',
  downtime: 'time', availability: 'time', outage: 'time',
  legal: 'risk', privacy: 'risk',
}

function normaliseCategory(pp) {
  if (!pp || typeof pp !== 'object' || typeof pp.category !== 'string') return pp
  const word = pp.category.trim().toLowerCase()
  if (VALID_CATEGORIES.has(word)) return word === pp.category ? pp : { ...pp, category: word }
  const mapped = CATEGORY_ALIASES[word]
  return mapped ? { ...pp, category: mapped, categoryAsWritten: pp.category } : pp
}

/**
 * Validate a single pain point entry.
 * @param {any} pp
 * @returns {boolean}
 */
function isValidPainPoint(pp) {
  if (!pp || typeof pp !== 'object') return false
  if (typeof pp.id !== 'string' || !pp.id) return false
  if (typeof pp.title !== 'string' || !pp.title) return false
  if (typeof pp.description !== 'string') return false
  if (!VALID_SEVERITIES.has(pp.severity)) return false
  if (!VALID_CATEGORIES.has(pp.category)) return false
  return true
}

/**
 * Extract and validate Stage 2: Pain Point Map.
 *
 * @param {string} rawBlock  Text between <<<STAGE_2_PAIN_POINTS>>> and <<<END_STAGE_2>>>
 * @returns {{ data: object[] | null, status: 'success' | 'parse-failed' | 'model-incomplete' }}
 */
export function extractStage2(rawBlock) {
  if (!rawBlock || !rawBlock.trim()) {
    return { data: null, status: 'parse-failed' }
  }

  const result = tryParseArray(rawBlock)
  if (!result) return { data: null, status: 'parse-failed' }

  const parsed = Array.isArray(result.parsed) ? result.parsed.map(normaliseCategory) : result.parsed

  // Must be an array with 6–10 items
  if (!Array.isArray(parsed) || parsed.length < 6 || parsed.length > 10) {
    return { data: parsed, status: 'model-incomplete' }
  }

  // Each item must have required fields
  const allValid = parsed.every(isValidPainPoint)
  if (!allValid) {
    return { data: parsed, status: 'model-incomplete' }
  }

  return { data: parsed, status: 'success' }
}

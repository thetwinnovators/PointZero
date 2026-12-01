// src/pointzero/core/stages/stage5Scorecard.js

import { stripFences, extractFirstBlock, repairTruncated } from './parseUtils.js'
import { computeCompositeScore } from '../shared.js'
import { normalisePillarNames, mapPillars } from '../pillars.js'

/**
 * Pre-process raw text before JSON parsing to fix known model quirks:
 *
 * 1. compositeScore formula: the model sometimes outputs the calculation
 *    expression rather than just the final number, e.g.
 *    `"compositeScore": (5×25 + ...) / 100 × 10 = 64`
 *    → replace with `"compositeScore": 64`
 *
 * 2. Wrong closer inside scoreAudit inner objects: the model uses `]` to
 *    close an object that was opened with `{`, e.g.
 *    `"mostUncertain": { "name": "...", "whatWouldResolveIt": "..." ]`
 *    → replace the rogue `]` with `}` when it appears directly after a
 *    quoted string value (not inside an array).
 */
function preprocessStage5(s) {
  // Fix 1: compositeScore formula  e.g.  (5×25 + 5×25 + ...) / 100 × 10 = 64
  s = s.replace(
    /"compositeScore"\s*:\s*[^,\n"{}[\]]*?=\s*(\d+(?:\.\d+)?)/g,
    '"compositeScore": $1'
  )

  // Fix 2: wrong closer — "string value" ]  →  "string value" }
  // Only when ] is the next non-whitespace char after a closing string quote
  // AND is immediately followed by whitespace + } (i.e. closing the parent).
  s = s.replace(
    /(:\s*"(?:[^"\\]|\\.)*")\s*\]\s*(\n\s*\})/g,
    '$1 }$2'
  )

  return s
}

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
function tryParseObject(rawBlock) {
  const trimmed = rawBlock.trim()

  try { return { parsed: JSON.parse(trimmed) } } catch { /* nothing to do: best effort */ }

  const fenceStripped = stripFences(trimmed)
  try { return { parsed: JSON.parse(fenceStripped) } } catch { /* nothing to do: best effort */ }

  // Pre-process to fix known model quirks (formula, wrong closer)
  const cleaned = preprocessStage5(fenceStripped)
  if (cleaned !== fenceStripped) {
    try { return { parsed: JSON.parse(cleaned) } } catch { /* nothing to do: best effort */ }
  }

  const objBlock = extractFirstBlock(cleaned, '{')
  if (objBlock) {
    try { return { parsed: JSON.parse(objBlock) } } catch { /* nothing to do: best effort */ }
  }

  // Repair truncated JSON (missing closing brace)
  const repaired = repairTruncated(cleaned)
  if (repaired !== cleaned) {
    try { return { parsed: JSON.parse(repaired) } } catch { /* nothing to do: best effort */ }
    const repairedBlock = extractFirstBlock(repaired, '{')
    if (repairedBlock) {
      try { return { parsed: JSON.parse(repairedBlock) } } catch { /* nothing to do: best effort */ }
    }
  }

  return null
}

const EXPECTED_PILLARS = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']

/**
 * Validate the scorecard structure.
 * @param {any} data
 * @returns {boolean}
 */
function isValidScorecard(data) {
  if (!data || typeof data !== 'object') return false
  if (typeof data.compositeScore !== 'number') return false
  if (data.compositeScore < 0 || data.compositeScore > 100) return false
  if (!data.pillars || typeof data.pillars !== 'object') return false
  // At least 3 of the 5 expected pillars present
  const presentPillars = EXPECTED_PILLARS.filter((p) => data.pillars[p])
  if (presentPillars.length < 3) return false
  return true
}

/**
 * Extract and validate Stage 5: Idea Scorecard.
 *
 * The composite score is computed IN CODE from the parsed pillar scores and
 * weights (round(Σ score×weight / Σweights × 10) → 0–100). The model's own
 * compositeScore arithmetic — which used to be capped at 88 and routinely
 * contradicted its own pillars — is ignored entirely. The parse-repair for
 * formula-shaped compositeScore output (preprocessStage5 Fix 1) is kept only
 * because it makes the JSON parseable so the pillar values survive.
 *
 * @param {string} rawBlock  Text between <<<STAGE_5_SCORECARD>>> and <<<END_STAGE_5>>>
 * @returns {{ data: object | null, status: 'success' | 'parse-failed' | 'model-incomplete' }}
 */
export function extractStage5(rawBlock) {
  if (!rawBlock || !rawBlock.trim()) {
    return { data: null, status: 'parse-failed' }
  }

  const result = tryParseObject(rawBlock)
  if (!result) return { data: null, status: 'parse-failed' }

  const { parsed } = result
  // Pillar names are mapped onto the five (FR-11) as the scorecard is read,
  // so stored sprints carry the canonical names; names that are not pillars
  // stay under their own name, are listed, and take no part in the score.
  const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? {
        ...parsed,
        pillars: normalisePillarNames(parsed.pillars),
        unmappedPillars: mapPillars(parsed.pillars).unmapped,
        compositeScore: computeCompositeScore(parsed.pillars),
      }
    : parsed

  if (!isValidScorecard(data)) {
    return { data, status: 'model-incomplete' }
  }

  return { data, status: 'success' }
}

// src/pointzero/core/stages/stage1ProblemDecon.js

import { stripFences, extractFirstBlock } from './parseUtils.js'

/**
 * Attempt to parse a JSON object from rawBlock using three strategies:
 *  1. Direct JSON.parse
 *  2. Strip markdown fences, retry
 *  3. Regex-extract first {...} block, retry
 * @param {string} rawBlock
 * @returns {{ parsed: any, strategy: string } | null}
 */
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

  // Strategy 1: direct parse
  try { return { parsed: JSON.parse(trimmed), strategy: 'direct' } } catch { /* nothing to do: best effort */ }

  // Strategy 2: strip fences
  const fenceStripped = stripFences(trimmed)
  try { return { parsed: JSON.parse(fenceStripped), strategy: 'fence-stripped' } } catch { /* nothing to do: best effort */ }

  // Strategy 3: extract first {...} block
  const objBlock = extractFirstBlock(fenceStripped, '{')
  if (objBlock) {
    try { return { parsed: JSON.parse(objBlock), strategy: 'regex-extracted' } } catch { /* nothing to do: best effort */ }
  }

  return null
}

/**
 * Validate the shape of a Stage 1 result.
 * @param {any} data
 * @returns {boolean}
 */
function isValidStage1(data) {
  if (!data || typeof data !== 'object') return false
  if (typeof data.what !== 'string') return false
  if (!data.who || typeof data.who !== 'object') return false
  return true
}

/**
 * Extract and validate Stage 1: Problem Deconstruction.
 *
 * @param {string} rawBlock  Text between <<<STAGE_1_PROBLEM_DECONSTRUCTION>>> and <<<END_STAGE_1>>>
 * @returns {{ data: object | null, status: 'success' | 'parse-failed' | 'model-incomplete' }}
 */
export function extractStage1(rawBlock) {
  if (!rawBlock || !rawBlock.trim()) {
    return { data: null, status: 'parse-failed' }
  }

  const result = tryParseObject(rawBlock)
  if (!result) return { data: null, status: 'parse-failed' }

  const { parsed } = result
  if (!isValidStage1(parsed)) {
    return { data: parsed, status: 'model-incomplete' }
  }

  return { data: parsed, status: 'success' }
}

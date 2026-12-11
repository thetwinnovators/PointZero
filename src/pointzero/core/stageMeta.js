// src/pointzero/core/stageMeta.js — the six analysis stages, for display.
// The runner's STAGES table is the source for execution; this is the same
// order and labels without the runner's imports, so views stay light.

export const STAGE_KEYS = ['stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6']

/**
 * The stages this project's path needs (curated path CP-8): those in its
 * saved `pathPlan`, in stage order. A project without a saved path (made
 * before paths, or a draft) needs all six, as it always did.
 */
export function pathStagesOf(item) {
  const planned = item?.pathPlan?.stages
  if (!Array.isArray(planned)) return STAGE_KEYS
  return STAGE_KEYS.filter((k) => planned.includes(k))
}

export const STAGE_LABELS = {
  // The names your path uses (core/outputs.js), so the path and the analysis agree (usability test, 2026-12-03).
  stage1: 'Problem framing',
  stage2: 'Pain points',
  stage3: 'Solution concepts',
  stage4: 'Feasibility matrix',
  stage5: 'Idea scorecard and verdict',
  stage6: 'Executive summary',
}

export const STAGE_EXPECTED = {
  stage1: 'Who has the problem, what is broken, five whys, the root cause and evidence.',
  stage2: 'Customer pain points with severity.',
  stage3: 'Solution concepts that address the pain points.',
  stage4: 'A weighted feasibility matrix.',
  stage5: 'Five pillar scores; the code computes the score and verdict from them.',
  stage6: 'A concept summary, a 30-day plan and the assumptions made.',
}

/** What a stage error means, and what to do (FR-17: empty responses get their own message). */
export const STAGE_ERROR_TEXT = {
  'thinking-empty': 'The model spent its whole answer thinking and wrote no answer. This is how thinking models (for example the qwen3 family) fail at this budget. Pick a non-thinking model in Settings, then retry.',
  'empty-response': 'The model answered with nothing. This often happens with thinking models, or when the model is still loading. Retry, or pick another model.',
  'model-incomplete': 'The answer did not match what this stage asks for: too few or too many items, a missing field, or a value outside the allowed list. Retrying usually fixes this. Later stages did not use it.',
  'prompt-cut': 'The request was longer than the model can read at once, so it lost the start, where the instructions are, and its answer was not used. Shorten the problem statement, then retry.',
  'parse-failed': 'The model\'s answer could not be read as the expected structure. Retrying, or a larger model, usually fixes this.',
  missing: 'This stage produced no output on the last run.',
}

// src/pointzero/core/runner.js
//
// PointZero 6-stage analysis runner.
//
// Architecture: 6 sequential focused Ollama calls (one per stage).
// This replaces the previous single monolithic call that asked the model
// to generate all 6 stages at once.  Smaller output per call = far more
// reliable JSON generation on smaller models (llama3.2:3b etc.).

import { streamChat }          from '../lib/llm/ollama.js'
import { OLLAMA_CONFIG }        from '../lib/llm/ollamaConfig.js'
import { saveItem }            from './storage.js'
import { buildStageMessages }  from './prompts.js'
import { computeVerdict }      from './shared.js'

// Stage problems are recorded on the item (stageErrors) for the UI; this is
// the developer-facing trace of the same event.
function captureError({ type, message }) {
  console.warn(`[PointZero] ${type}: ${message}`)
}
import { extractStage1 }       from './stages/stage1ProblemDecon.js'
import { extractStage2 }       from './stages/stage2PainPoints.js'
import { extractStage3 }       from './stages/stage3Solutions.js'
import { extractStage4 }       from './stages/stage4Feasibility.js'
import { extractStage5 }       from './stages/stage5Scorecard.js'
import { extractStage6 }       from './stages/stage6Report.js'

// ---------------------------------------------------------------------------
// Stage descriptor table
// ---------------------------------------------------------------------------

const STAGES = [
  { n: 1, key: 'stage1', label: 'Problem Deconstruction', extract: extractStage1 },
  { n: 2, key: 'stage2', label: 'Pain Point Map',         extract: extractStage2 },
  { n: 3, key: 'stage3', label: 'Solution Concepts',      extract: extractStage3 },
  { n: 4, key: 'stage4', label: 'Feasibility Matrix',     extract: extractStage4 },
  { n: 5, key: 'stage5', label: 'Idea Scorecard',         extract: extractStage5 },
  { n: 6, key: 'stage6', label: 'Sprint Report',          extract: extractStage6 },
]

// ---------------------------------------------------------------------------
// Token estimation (§3) — rough guard against context overflow on small models
// ---------------------------------------------------------------------------

/**
 * Estimate the token count for a messages array (1 token ≈ 4 chars).
 * Logs a warning when the prompt is close to the configured num_ctx limit so
 * the developer knows context truncation may be occurring.
 */
function warnIfContextTight(messages, num_ctx = 8192, stageLabel = '') {
  const chars = messages.reduce((n, m) => n + (m.content?.length ?? 0), 0)
  const estimatedTokens = Math.ceil(chars / 4)
  if (estimatedTokens > num_ctx - 1500) {
    console.warn(
      `[PointZero] ${stageLabel}: estimated prompt ~${estimatedTokens} tokens ` +
      `(num_ctx=${num_ctx}). Risk of truncation — context summaries may be too long.`
    )
  }
}

// ---------------------------------------------------------------------------
// Stream a single stage call and collect the full response text
// ---------------------------------------------------------------------------

async function streamStage(messages, signal) {
  let text = ''
  for await (const chunk of streamChat(messages, {
    signal,
    temperature: 0.35,
    // num_ctx is clamped to OLLAMA_CONFIG.numCtx (GPU-safe ceiling) in the
    // bridge. Each stage prompt (system + compact prior-stage summary + output)
    // fits the window; asking for more hung the call on VRAM-overflow reloads.
  })) {
    text += chunk
    if (signal?.aborted) break
  }
  return text.trim()
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------

/**
 * Run a PointZero analysis for `item`.
 *
 * Makes 6 sequential focused Ollama calls — one per stage.  Each call
 * receives only the schema for that stage plus a compact summary of prior
 * stage outputs, keeping prompts small enough for 3B-class models.
 *
 * @param {object}      item        SprintItem from storage.createItem()
 * @param {Function}    onProgress  Called with a status string as analysis progresses
 * @param {AbortSignal} signal      Optional AbortSignal to cancel mid-stream
 */
export async function runSprint(item, onProgress, signal) {
  if (!item?.title || !item?.problemStatement) {
    throw new Error(
      'SprintItem is missing required fields: title and problemStatement must be set.',
    )
  }

  // ── Initial save — mark as running ────────────────────────────────────────
  await saveItem({
    ...item,
    status:    'running',
    updatedAt: new Date().toISOString(),
    runLogs:   ['Starting analysis…'],
  })
  onProgress?.('Starting analysis…')

  const stageData   = {}  // { stage1: <parsed>, stage2: <parsed>, … }
  const stageErrors = {}
  const stageRaw    = {}

  try {
    // ── 6 sequential stage calls ──────────────────────────────────────────
    for (const { n, key, label, extract } of STAGES) {
      if (signal?.aborted) throw new DOMException('Cancelled by user', 'AbortError')

      onProgress?.(`Stage ${n}: ${label}…`)

      // Build messages for this stage, passing all prior parsed data as context
      const messages = buildStageMessages(n, item, stageData)

      // §3 — warn if the prompt is approaching the context window limit
      warnIfContextTight(messages, OLLAMA_CONFIG.numCtx, `stage${n}`)

      // Stream the response
      const rawText = await streamStage(messages, signal)

      if (signal?.aborted) throw new DOMException('Cancelled by user', 'AbortError')

      // Parse
      if (!rawText) {
        stageErrors[key] = 'empty-response'
        stageRaw[key]    = ''
        captureError({
          type:    'sprint.stage-empty',
          message: `${key}: Ollama returned an empty response`,
          source:  'runner.js',
        })
        // Don't abort — continue with remaining stages using null for this one
        stageData[key] = null
        continue
      }

      const { data, status } = extract(rawText)
      stageData[key]   = data
      stageErrors[key] = status === 'success' ? null : status
      // The complete response (PRD FR-19): a parser bug can be diagnosed, and
      // the parsers re-tested, from what the model actually wrote. A stage is
      // 1–3 KB at the 4096-token context ceiling.
      stageRaw[key]    = rawText

      if (status !== 'success') {
        captureError({
          type:    'sprint.stage-parse',
          message: `${key} parse status: ${status}. Raw tail: ${rawText.slice(-200)}`,
          source:  'runner.js',
        })
      }

      // ── Incremental save after each stage ──────────────────────────────
      // S4: Only write stage keys that have actually been processed so far.
      // This preserves the previous run's data for stages not yet overwritten
      // (pairs with C1's "keep prior data visible" rerun strategy).
      const processedStages = {}
      for (const { key: k } of STAGES) {
        if (k in stageData) processedStages[k] = stageData[k]
      }
      // §4.3 — Normalize stageErrors to be exhaustive so the UI never sees
      // undefined and falls through to the empty-state branch.
      const normalizedStageErrors = Object.fromEntries(
        STAGES.map(({ key: k }) => [k, stageErrors[k] ?? (stageData[k] == null ? 'not-run' : null)])
      )
      await saveItem({
        ...item,
        status:    'running',
        updatedAt: new Date().toISOString(),
        runLogs:   [`Stage ${n}: ${label} complete`],
        ...processedStages,
        stageErrors: normalizedStageErrors,
        stageRaw:    { ...stageRaw },
      })
    }

    // ── Guard: all stages empty → treat as Ollama failure ────────────────
    const successCount = STAGES.filter(({ key }) => stageData[key] != null).length
    if (successCount === 0) {
      throw new Error(
        'No output received from the model. Make sure Ollama is running and a model is installed (ollama list).',
      )
    }

    // §4.2 — Reflect completeness honestly: partial run if any stages failed.
    const finalStatus = successCount === STAGES.length ? 'complete' : 'partial'

    // ── Extract top-level convenience fields ──────────────────────────────
    onProgress?.('Finalising report…')

    const s5data = stageData.stage5
    const s6data = stageData.stage6

    // compositeScore is computed in code by extractStage5 (0–100 domain);
    // the LLM's own arithmetic never reaches this point.
    const compositeScore = typeof s5data?.compositeScore === 'number'
      ? s5data.compositeScore
      : null

    // Deterministic verdict (spec §3.2) — stored on the item so cards and the
    // Compare view don't have to recompute it on every render.
    const verdictInfo = computeVerdict({ stage5: s5data, compositeScore })

    const conceptTitle = typeof s6data?.conceptTitle === 'string' && s6data.conceptTitle
      ? s6data.conceptTitle
      : null

    const shortSummary = typeof s6data?.shortSummary === 'string'
      ? s6data.shortSummary
      : ''

    const wedge = typeof s6data?.wedge === 'string' && s6data.wedge
      ? s6data.wedge.replace(/[\s-]+/g, '_').toUpperCase()   // Co1: normalise spaces/hyphens
      : null

    const assumptions = Array.isArray(s6data?.assumptions) ? s6data.assumptions : []

    // ── Final save ───────────────────────────────────────────────────────
    // §4.3 — Normalize stageErrors exhaustively for the final save too.
    const finalStageErrors = Object.fromEntries(
      STAGES.map(({ key: k }) => [k, stageErrors[k] ?? (stageData[k] == null ? 'not-run' : null)])
    )
    const finalRunLog = finalStatus === 'complete'
      ? 'Analysis complete'
      : `Partial run: ${successCount}/6 stages completed. Re-run to retry.`

    await saveItem({
      ...item,
      status:       finalStatus,
      stage1:       stageData.stage1,
      stage2:       stageData.stage2,
      stage3:       stageData.stage3,
      stage4:       stageData.stage4,
      stage5:       stageData.stage5,
      stage6:       stageData.stage6,
      stageErrors:  finalStageErrors,
      stageRaw,
      compositeScore,
      verdict:          verdictInfo?.verdict ?? null,
      verdictRationale: verdictInfo?.rationale ?? null,
      conceptTitle,
      shortSummary,
      wedge,
      assumptions,
      toolsUsed:    ['ollama'],
      updatedAt:    new Date().toISOString(),
      runLogs:      [finalRunLog],
      error:        null,
    })

  } catch (err) {
    const isAbort = err?.name === 'AbortError'
    const msg     = isAbort ? 'Cancelled by user' : (err?.message ?? 'Unknown error')

    await saveItem({
      ...item,
      status:    isAbort ? 'draft' : 'failed',
      error:     msg,
      updatedAt: new Date().toISOString(),
      runLogs:   [msg],
    })
    throw err
  }
}

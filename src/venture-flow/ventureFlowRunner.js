// src/venture-flow/ventureFlowRunner.js
import { streamChat }                       from '../lib/llm/ollama.js'
import { saveItem }                         from './ventureFlowStorage.js'
import { buildVentureFlowSystemPrompt }     from './ventureFlowPrompt.js'
import { captureError }                     from '../diagnostics/errorStore.js'
import { extractStage1 }                    from './stages/stage1ProblemDecon.js'
import { extractStage2 }                    from './stages/stage2PainPoints.js'
import { extractStage3 }                    from './stages/stage3Solutions.js'
import { extractStage4 }                    from './stages/stage4Feasibility.js'
import { extractStage5 }                    from './stages/stage5Scorecard.js'
import { extractStage6 }                    from './stages/stage6Report.js'

// ---------------------------------------------------------------------------
// Stage descriptor table — order determines parse priority
// ---------------------------------------------------------------------------

const STAGE_DELIMITERS = [
  {
    start:   '<<<STAGE_1_PROBLEM_DECONSTRUCTION>>>',
    end:     '<<<END_STAGE_1>>>',
    key:     'stage1',
    extract: extractStage1,
    label:   'Problem Deconstruction',
  },
  {
    start:   '<<<STAGE_2_PAIN_POINTS>>>',
    end:     '<<<END_STAGE_2>>>',
    key:     'stage2',
    extract: extractStage2,
    label:   'Pain Point Map',
  },
  {
    start:   '<<<STAGE_3_SOLUTION_CONCEPTS>>>',
    end:     '<<<END_STAGE_3>>>',
    key:     'stage3',
    extract: extractStage3,
    label:   'Solution Concepts',
  },
  {
    start:   '<<<STAGE_4_FEASIBILITY_MATRIX>>>',
    end:     '<<<END_STAGE_4>>>',
    key:     'stage4',
    extract: extractStage4,
    label:   'Feasibility Matrix',
  },
  {
    start:   '<<<STAGE_5_SCORECARD>>>',
    end:     '<<<END_STAGE_5>>>',
    key:     'stage5',
    extract: extractStage5,
    label:   'Idea Scorecard',
  },
  {
    start:   '<<<STAGE_6_REPORT>>>',
    end:     '<<<END_STAGE_6>>>',
    key:     'stage6',
    extract: extractStage6,
    label:   'Sprint Report',
  },
]

// ---------------------------------------------------------------------------
// Parse all stage blocks from the accumulated full response
// ---------------------------------------------------------------------------

/**
 * Extract the raw text between a start delimiter and its matching end delimiter.
 * Returns empty string if either delimiter is not present.
 *
 * @param {string} fullText
 * @param {string} startDelim
 * @param {string} endDelim
 * @returns {string}
 */
function sliceBlock(fullText, startDelim, endDelim) {
  const si = fullText.indexOf(startDelim)
  if (si === -1) return ''
  const contentStart = si + startDelim.length
  const ei = fullText.indexOf(endDelim, contentStart)
  if (ei === -1) return ''
  return fullText.slice(contentStart, ei).trim()
}

/**
 * Parse all 6 stage blocks from the full LLM response string.
 *
 * @param {string} fullText
 * @returns {object}  Map of { stage1..stage6: { data, status, rawBlock } }
 */
function parseAllStages(fullText) {
  const results = {}
  for (const { start, end, key, extract } of STAGE_DELIMITERS) {
    const rawBlock = sliceBlock(fullText, start, end)
    const { data, status } = extract(rawBlock)
    results[key] = { data, status, rawBlock }
  }
  return results
}

// ---------------------------------------------------------------------------
// Progress detection — scan a tail buffer for stage start delimiters
// ---------------------------------------------------------------------------

/**
 * Check if any stage start delimiter has appeared for the first time in the
 * rolling tail buffer. Returns the label of the first newly detected stage,
 * or null.
 *
 * @param {string}  tailBuf         Last N chars of accumulated response
 * @param {Set}     reportedStages  Stage keys already reported (mutated in-place)
 * @returns {string | null}  Progress message, or null if nothing new
 */
function detectProgressFromTail(tailBuf, reportedStages) {
  for (let i = 0; i < STAGE_DELIMITERS.length; i++) {
    const { start, key, label } = STAGE_DELIMITERS[i]
    if (!reportedStages.has(key) && tailBuf.includes(start)) {
      reportedStages.add(key)
      return `Stage ${i + 1}: ${label}…`
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------

/**
 * Run a Venture Flow analysis for `item`.
 *
 * Streams the LLM response, detects stage delimiter progress in real time,
 * then parses all 6 stage blocks from the completed response. Saves a rich
 * result object that includes per-stage data, stageErrors, stageRaw, and
 * top-level convenience fields (compositeScore, conceptTitle, etc.).
 *
 * @param {object}      item        VentureFlowItem from ventureFlowStorage.createItem()
 * @param {Function}    onProgress  Called with a status string as analysis progresses
 * @param {AbortSignal} signal      Optional AbortSignal to cancel mid-stream
 */
export async function runVentureFlow(item, onProgress, signal) {
  if (!item?.title || !item?.problemStatement) {
    throw new Error(
      'VentureFlowItem is missing required fields: title and problemStatement must be set.',
    )
  }

  const systemPrompt = buildVentureFlowSystemPrompt()
  const userMessage  =
    `## Problem Title\n${item.title}\n\n## Problem Statement\n${item.problemStatement}`

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user',   content: userMessage  },
  ]

  let fullResponse  = ''
  let tailBuf       = ''
  const reportedStages = new Set()

  try {
    await saveItem({
      ...item,
      status:    'running',
      updatedAt: new Date().toISOString(),
      runLogs:   ['Starting analysis…'],
    })
    onProgress?.('Starting analysis…')

    // ── Stream accumulation ──────────────────────────────────────────────────
    // Use a larger context window (16k) to fit the full 6-stage response, and
    // bump temperature slightly vs. the default 0.3 for more varied sub-scores.
    for await (const chunk of streamChat(messages, {
      signal,
      temperature: 0.4,
      num_ctx:     16384,
    })) {
      fullResponse += chunk

      // Keep a rolling tail buffer (last 300 chars) to detect stage delimiters
      // that may span chunk boundaries without re-scanning the full string.
      tailBuf = (tailBuf + chunk).slice(-300)

      const progressMsg = detectProgressFromTail(tailBuf, reportedStages)
      if (progressMsg) onProgress?.(progressMsg)
    }

    // ── Abort guard ─────────────────────────────────────────────────────────
    // streamChat returns silently on abort — detect it here.
    if (signal?.aborted) {
      throw new DOMException('Cancelled by user', 'AbortError')
    }

    if (!fullResponse.trim()) {
      throw new Error(
        'No output received from Flow AI. Make sure Ollama is running and a model is loaded (Settings → System).',
      )
    }

    // ── Parse all 6 stage blocks ─────────────────────────────────────────────
    onProgress?.('Parsing stage results…')
    const stageResults = parseAllStages(fullResponse)

    // ── Build stageErrors and stageRaw objects ───────────────────────────────
    const stageErrors = {}
    const stageRaw    = {}

    for (const { key } of STAGE_DELIMITERS) {
      const r = stageResults[key]
      stageErrors[key] = r.status === 'success' ? null : r.status
      stageRaw[key]    = r.rawBlock ? r.rawBlock.slice(-400) : ''

      // Log any stage parse failures to the diagnostics error store
      if (r.status !== 'success') {
        captureError({
          type:    'venture-flow.stage-parse',
          message: `VentureFlow ${key} parse status: ${r.status}. Raw tail: ${(r.rawBlock ?? '').slice(-200)}`,
          source:  'ventureFlowRunner.js',
        })
      }
    }

    // ── Extract convenience fields from stage results ────────────────────────
    const s5data = stageResults.stage5?.data
    const s6data = stageResults.stage6?.data

    const compositeScore = typeof s5data?.compositeScore === 'number'
      ? s5data.compositeScore
      : null

    const conceptTitle  = typeof s6data?.conceptTitle === 'string' && s6data.conceptTitle
      ? s6data.conceptTitle
      : null

    const shortSummary  = typeof s6data?.shortSummary === 'string'
      ? s6data.shortSummary
      : ''

    const wedge         = typeof s6data?.wedge === 'string' && s6data.wedge
      ? s6data.wedge.toUpperCase()
      : null

    const assumptions   = Array.isArray(s6data?.assumptions) ? s6data.assumptions : []

    // ── Persist complete item ────────────────────────────────────────────────
    await saveItem({
      ...item,
      status:         'complete',
      stage1:         stageResults.stage1.data,
      stage2:         stageResults.stage2.data,
      stage3:         stageResults.stage3.data,
      stage4:         stageResults.stage4.data,
      stage5:         stageResults.stage5.data,
      stage6:         stageResults.stage6.data,
      stageErrors,
      stageRaw,
      compositeScore,
      conceptTitle,
      shortSummary,
      wedge,
      assumptions,
      toolsUsed:      ['ollama'],
      updatedAt:      new Date().toISOString(),
      runLogs:        ['Analysis complete'],
      error:          null,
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

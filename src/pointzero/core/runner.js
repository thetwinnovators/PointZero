// src/pointzero/core/runner.js
//
// PointZero 6-stage analysis runner.
//
// Architecture: 6 sequential focused Ollama calls (one per stage).
// This replaces the previous single monolithic call that asked the model
// to generate all 6 stages at once.  Smaller output per call = far more
// reliable JSON generation on smaller models (llama3.2:3b etc.).

import { callStage }           from './stageCall.js'
import { OLLAMA_CONFIG }        from '../lib/llm/ollamaConfig.js'
import { saveItem, loadItem }  from './storage.js'
import { buildStageMessages }  from './prompts.js'
import { contextPressure }     from '../lib/llm/context.js'
import { recompute }           from './evidenceOps.js'
import { markAI }              from './provenance.js'
import { pathStagesOf }        from './stageMeta.js'
import { loadFileKnowledge }   from './fileKnowledge.js'
import { withSourceFiles, noteRefs } from './sourceFiles.js'
import { ITEM_STAGES, keptItems, mergeKept } from './keepMine.js'
import { protectedField, keptText } from './protect.js'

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

export const STAGES = [
  { n: 1, key: 'stage1', label: 'Problem Deconstruction', extract: extractStage1 },
  { n: 2, key: 'stage2', label: 'Pain Point Map',         extract: extractStage2 },
  { n: 3, key: 'stage3', label: 'Solution Concepts',      extract: extractStage3 },
  { n: 4, key: 'stage4', label: 'Feasibility Matrix',     extract: extractStage4 },
  { n: 5, key: 'stage5', label: 'Idea Scorecard',         extract: extractStage5 },
  { n: 6, key: 'stage6', label: 'Project Report',          extract: extractStage6 },
]

// ---------------------------------------------------------------------------
// Token estimation (§3) — rough guard against context overflow on small models
// ---------------------------------------------------------------------------

/**
 * Estimate the token count for a messages array (1 token ≈ 4 chars).
 * Logs a warning when the prompt is close to the configured num_ctx limit so
 * the developer knows context truncation may be occurring.
 */
function warnIfContextTight(messages, num_ctx = 4096, stageLabel = '') {
  const p = contextPressure(messages, num_ctx)
  if (p.tight) {
    console.warn(`[PointZero] ${stageLabel}: estimated prompt ~${p.estimatedTokens} tokens (num_ctx=${num_ctx}). Risk of truncation.`)
  }
  return p
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------

const STAGE_NAMES = { stage1: 'Problem framing', stage2: 'The pain point map', stage3: 'The solution concepts', stage4: 'The feasibility matrix', stage5: 'The scorecard', stage6: 'The report' }

/**
 * The project as it is now. A run takes minutes and you may change other parts
 * meanwhile, so every save goes onto the latest copy, never the one the run
 * started from (user, 2026-12-09: never override what a person entered).
 */
async function latestOf(item) {
  try { return (await loadItem(item.id)) ?? item } catch { return item }
}

/**
 * Save `patch` onto the latest copy. Stage keys in it are dropped when that
 * stage is now yours (you wrote or edited it during the run); `ai` are the
 * stages the model wrote, marked as AI content.
 */
async function saveOnto(item, patch, ai = [], fresh = {}) {
  const cur = await latestOf(item)
  const next = { ...patch }
  // A regenerate that keeps your items (keepMine.js): merged onto what is
  // stored now, so an item you added or edited during the run is kept too.
  const mergedOver = new Set()
  for (const [k, items] of Object.entries(fresh)) {
    if (!(k in next) || !Array.isArray(items)) continue
    const kept = keptItems(cur[k], protectedField(cur, k))
    next[k] = mergeKept(k, kept, items)
    if (kept.length) mergedOver.add(k)
  }
  for (const { key } of STAGES) if (key in next && !(key in fresh) && protectedField(cur, key)) delete next[key]
  // With your items in it, the stage stays yours; the fresh items are AI by having no mark.
  const written = ai.filter((k) => k in next && !mergedOver.has(k))
  const provenance = written.length ? markAI(cur, written, { model: OLLAMA_CONFIG.model, via: 'analysis' }).provenance : cur.provenance
  await saveItem({ ...cur, ...next, ...(provenance ? { provenance } : {}) })
  return { ...cur, ...next }
}

/**
 * A re-generated scorecard rebuilds the pillars; the evidence on them (the
 * user's discovery records, confirmed or rejected sources, drafts) belongs to
 * the user and is carried across by pillar name. Evidence on a pillar the new
 * scorecard does not name stays on an unscored entry, which scoring ignores.
 * The server keeps it the same way on save (sprints/merge.ts).
 */
export function carryEvidence(next, prev) {
  const prevPillars = prev?.pillars
  if (!next || typeof next !== 'object' || !prevPillars || typeof prevPillars !== 'object') return next
  const pillars = { ...(next.pillars ?? {}) }
  for (const [name, p] of Object.entries(prevPillars)) {
    const ev = Array.isArray(p?.evidence) ? p.evidence : []
    if (!ev.length) continue
    const have = Array.isArray(pillars[name]?.evidence) ? pillars[name].evidence : []
    const ids = new Set(have.map((e) => e?.id).filter(Boolean))
    const merged = [...have, ...ev.filter((e) => !e?.id || !ids.has(e.id))]
    pillars[name] = pillars[name] && typeof pillars[name] === 'object' ? { ...pillars[name], evidence: merged } : { evidence: merged }
  }
  return { ...next, pillars }
}

/**
 * Run a PointZero analysis for `item`.
 *
 * Makes one focused Ollama call per stage the project's path needs (all six
 * for a project without a path; CP-8), in order.  Each call
 * receives only the schema for that stage plus a compact summary of prior
 * stage outputs, keeping prompts small enough for 3B-class models.
 *
 * @param {object}      item        SprintItem from storage.createItem()
 * @param {Function}    onProgress  Called with a status string as analysis progresses
 * @param {AbortSignal} signal      Optional AbortSignal to cancel mid-stream
 * @param {{ only?: string[] }} [opts]  Per-stage retry (FR-4): run only these
 *        stage keys ('stage1'…'stage6'). The other stages keep their stored
 *        output and serve as context. A failed or cancelled retry leaves the
 *        sprint's status as it was and records the error; it never marks a
 *        sprint failed that had output before.
 */
export async function runSprint(item, onProgress, signal, { only, keepMine = false } = {}) {
  if (!item?.title || !item?.problemStatement) {
    throw new Error(
      'SprintItem is missing required fields: title and problemStatement must be set.',
    )
  }

  const retry = Array.isArray(only) && only.length
  // The stages this project's path needs (CP-8): a full run runs only those;
  // the others keep what they have. A project without a path needs all six.
  const needed = pathStagesOf(item)
  if (!retry && needed.length === 0) throw new Error('Your path has no analysis stages to run. Add one with Edit path.')
  // A stage you wrote or edited is never replaced, on a full run or a retry
  // (user, 2026-12-09: PointZero NEVER overrides what a person entered). It
  // stays and feeds the later stages.
  // keepMine (user, 2026-12-10: regenerate the concepts): a list stage being
  // regenerated keeps your items and replaces only .0's (keepMine.js).
  const merging = new Set(retry && keepMine ? only.filter((k) => ITEM_STAGES.includes(k)) : [])
  const yours = STAGES.map((s) => s.key).filter((k) => protectedField(item, k) && !merging.has(k))
  let selected = retry
    ? new Set(STAGES.map((s) => s.key).filter((k) => only.includes(k)))
    : needed.length < STAGES.length ? new Set(needed) : null
  if (retry && selected.size === 0) throw new Error(`Unknown stage: ${only.join(', ')}`)
  if (yours.length) {
    selected = new Set([...(selected ?? STAGES.map((s) => s.key))].filter((k) => !yours.includes(k)))
    if (selected.size === 0) {
      throw new Error(yours.length === 1 ? keptText(STAGE_NAMES[yours[0]]) : 'Every stage this run would replace has your writing or edits, so PointZero kept them as they are. Change them yourself, or clear one to run it again.')
    }
  }
  const statusBefore = item.status
  // The notes on this project's files, fresh, for every stage (a run can start before the project page loads them).
  await loadFileKnowledge(item.id)

  // ── Initial save — mark as running ────────────────────────────────────────
  await saveOnto(item, {
    status:    'running',
    updatedAt: new Date().toISOString(),
    runLogs:   ['Starting analysis…'],
  })
  onProgress?.('Starting analysis…')

  // Prompts that came close to the context limit on this run (FR-18).
  const contextWarnings = selected ? { ...(item.contextWarnings ?? {}) } : {}
  const stageData   = {}  // { stage1: <parsed>, stage2: <parsed>, … }
  const stageErrors = {}
  const stageRaw    = {}
  // Stages the model wrote on this run: they are AI content (provenance.js).
  const aiDone      = []
  // The model's new items for a stage that keeps yours, merged at each save.
  const fresh       = {}
  // The stages this run asked the model for: only these are written back.
  const ran         = new Set()
  // Stages whose answer did not pass their check: shown, never built on (agent-quality F3).
  const incomplete  = new Set()
  const usable      = () => Object.fromEntries(Object.entries(stageData).filter(([k]) => !incomplete.has(k)))
  if (selected) {
    // Stages not being retried keep what they have, and feed the ones that are.
    for (const { key } of STAGES) {
      if (selected.has(key)) continue
      stageData[key]   = item[key] ?? null
      stageErrors[key] = item.stageErrors?.[key] ?? null
      if (stageErrors[key]) incomplete.add(key)
      if (item.stageRaw?.[key] != null) stageRaw[key] = item.stageRaw[key]
    }
  }

  try {
    // ── 6 sequential stage calls ──────────────────────────────────────────
    for (const { n, key, label, extract } of STAGES) {
      if (selected && !selected.has(key)) continue
      if (signal?.aborted) throw new DOMException('Cancelled by user', 'AbortError')

      onProgress?.(`Stage ${n}: ${label}…`)
      ran.add(key)

      // Build messages for this stage, passing all prior parsed data as context
      const messages = buildStageMessages(n, item, usable())

      // §3 — warn if the prompt is approaching the context window limit
      const pressure = warnIfContextTight(messages, OLLAMA_CONFIG.numCtx, `stage${n}`)
      if (pressure.tight) contextWarnings[key] = { estimatedTokens: pressure.estimatedTokens, numCtx: pressure.numCtx }
      else delete contextWarnings[key]

      // Ask through the model-call layer (F-2): structured output where the
      // stage has a schema, the stage's parser as the check, one repair.
      const meta = {}
      let rawText
      try {
        ;({ rawText } = await callStage({ n, key, label, extract, messages, signal, meta }))
      } catch (err) {
        if (err?.name !== 'PromptCutError') throw err
        // Ollama cut the prompt (agent-quality F1): the answer lost its
        // instructions, so the stage failed. Later stages run without it.
        stageErrors[key] = 'prompt-cut'
        stageRaw[key]    = ''
        stageData[key]   = null
        captureError({ type: 'sprint.stage-prompt-cut', message: `${key}: ${err.message}`, source: 'runner.js' })
        continue
      }

      if (signal?.aborted) throw new DOMException('Cancelled by user', 'AbortError')

      // Parse
      if (!rawText) {
        // A thinking model can spend its whole answer thinking (FR-17).
        stageErrors[key] = meta.thinking ? 'thinking-empty' : 'empty-response'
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
      // The file each part names (user, 2026-12-10), as the notes were numbered in this prompt.
      stageData[key]   = key === 'stage5' ? carryEvidence(data, item.stage5) : withSourceFiles(key, data, noteRefs(item.id))
      if (merging.has(key) && Array.isArray(stageData[key])) {
        fresh[key] = stageData[key]
        stageData[key] = mergeKept(key, keptItems(item[key], protectedField(item, key)), fresh[key])
      }
      stageErrors[key] = status === 'success' ? null : status
      // The complete response (PRD FR-19): a parser bug can be diagnosed, and
      // the parsers re-tested, from what the model actually wrote. A stage is
      // 1–3 KB at the 4096-token context ceiling.
      stageRaw[key]    = rawText
      if (stageData[key] != null) aiDone.push(key)
      // An incomplete answer is kept and shown as failed, but it is not done
      // and later stages do not build on it (agent-quality F3).
      if (status !== 'success') incomplete.add(key)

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
        if (ran.has(k) && k in stageData) processedStages[k] = stageData[k]
      }
      // §4.3 — Normalize stageErrors to be exhaustive so the UI never sees
      // undefined and falls through to the empty-state branch.
      const normalizedStageErrors = Object.fromEntries(
        STAGES.map(({ key: k }) => [k, stageErrors[k] ?? (stageData[k] == null && needed.includes(k) ? 'not-run' : null)])
      )
      await saveOnto(item, {
        status:    'running',
        updatedAt: new Date().toISOString(),
        runLogs:   [`Stage ${n}: ${label} complete`],
        ...processedStages,
        stageErrors: normalizedStageErrors,
        stageRaw:    { ...stageRaw },
        contextWarnings: { ...contextWarnings },
      }, aiDone, fresh)
    }

    // ── Guard: all stages empty → treat as Ollama failure ────────────────
    const successCount = STAGES.filter(({ key }) => stageData[key] != null).length
    const retriedOk = selected ? [...selected].some((k) => stageData[k] != null) : successCount > 0
    if (successCount === 0 || !retriedOk) {
      throw new Error(
        'No output received from the model. Make sure Ollama is running and a model is installed (ollama list).',
      )
    }

    // §4.2 — Reflect completeness honestly: partial run if any stage the
    // path needs failed. Stages outside the path do not count (CP-8).
    const neededDone = needed.filter((k) => stageData[k] != null && !incomplete.has(k)).length
    const finalStatus = neededDone === needed.length ? 'complete' : 'partial'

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
    // views don't have to recompute it on every render.
    // Score, verdict, rationale and pillar coverage, by code, with the
    // sprint's evidence and freshness settings (so a re-run does not forget
    // confirmed evidence); a changed verdict is recorded with why (FR-10).
    const now = await latestOf(item)
    const s5written = ran.has('stage5') && !protectedField(now, 'stage5')
    const s5 = s5written ? s5data : now.stage5
    const derived = recompute(now, { ...now, stage5: s5, compositeScore: s5written ? compositeScore : now.compositeScore }, new Date(), 'analysis').item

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
      STAGES.map(({ key: k }) => [k, stageErrors[k] ?? (stageData[k] == null && needed.includes(k) ? 'not-run' : null)])
    )
    const finalRunLog = finalStatus === 'complete'
      ? 'Analysis complete'
      : `Partial run: ${neededDone}/${needed.length} stages completed. Re-run to retry.`

    const s6written = ran.has('stage6') && !protectedField(now, 'stage6')
    await saveOnto(item, {
      status:       finalStatus,
      ...Object.fromEntries([...ran].map((k) => [k, stageData[k]])),
      stageErrors:  finalStageErrors,
      stageRaw,
      compositeScore:   s5 ? derived.compositeScore : compositeScore,
      verdict:          derived.verdict,
      verdictRationale: derived.verdictRationale,
      pillarCoverage:   derived.pillarCoverage,
      verdictHistory:   derived.verdictHistory ?? item.verdictHistory ?? [],
      contextWarnings,
      // The report's fields come with the report: kept when stage 6 was not rewritten.
      ...(s6written ? { conceptTitle, shortSummary, wedge, assumptions } : {}),
      toolsUsed:    ['ollama'],
      updatedAt:    new Date().toISOString(),
      runLogs:      [finalRunLog],
      error:        null,
    }, aiDone, fresh)

  } catch (err) {
    const isAbort = err?.name === 'AbortError'
    const msg     = isAbort ? 'Cancelled by user' : (err?.message ?? 'Unknown error')

    // A retry of some stages never fails the sprint: what it had stays.
    const hadOutput = STAGES.some(({ key }) => item[key] != null)
    const status = retry && hadOutput
      ? (statusBefore === 'running' ? 'partial' : statusBefore)
      : (isAbort ? 'draft' : 'failed')
    await saveOnto(item, {
      ...(retry ? { stageErrors: { ...(item.stageErrors ?? {}) } } : {}),
      status,
      error:     msg,
      updatedAt: new Date().toISOString(),
      runLogs:   [msg],
    })
    throw err
  }
}

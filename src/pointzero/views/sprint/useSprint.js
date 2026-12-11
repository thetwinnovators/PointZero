// src/pointzero/views/sprint/useSprint.js — one sprint's state and actions,
// shared by the four phases of the workspace.
//
// What it keeps from the old sprint page, unchanged in behaviour:
//  - save after every change; text fields save debounced (600 ms). A save
//    made at once replaces a waiting text save (it carries the same text);
//    leaving the page or closing the tab sends the waiting one instead of
//    losing it, and saves go out one at a time, in order;
//  - a project past the first page of the list is read by its id;
//  - generations stream into the field and save when they finish; an empty
//    answer without a Stop is reported as a failure, never a silent reset;
//  - the intent-driven discovery runs as four calls (one per exercise) to
//    stay inside the 4096-token context;
//  - a run keeps the previous stage output visible until each stage is
//    replaced; the runner saves after every stage.
// New: per-stage retry (runSprint `only`), evidence and disposition actions
// that recompute the verdict in code and report a change (FR-10), and a
// refresh from the server after web research writes evidence there.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadItem, loadItems, saveItem, stashItem } from '../../core/storage.js'
import { runSprint, STAGES } from '../../core/runner.js'
import { researchSearch } from '../../core/api.js'
import { streamChat } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { contextPressure } from '../../lib/llm/context.js'
import { debounce } from '../../lib/debounce.js'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import { DISCOVERY_STAGES, INTENTS_STAGE, withIntents, resolveIntentSources } from '../../core/intentDiscovery.js'
import { fileNotes } from '../../core/fileKnowledge.js'
import { buildCompetitiveResearchPayload, buildFollowUpQuestionsPayload } from '../../core/sprintDocs.js'
import { syncDerived } from '../../core/evidenceOps.js'
import { markAI, markEdited } from '../../core/provenance.js'
import { withOutputStatus } from '../../core/outputState.js'
import { needsRewrite, rewriteAsQuestions } from '../../core/questionRewrite.js'
import { protectedField, keptText } from '../../core/protect.js'
import { undoChange, undoMessage } from '../../core/agentUndo.js'
import { recordAgent, agentEntry, markUndone, setUndoer } from './agentUndoStore.js'

// What a regenerate refused to replace is called in its message.
const FIELD_NAME = {
  followUpQuestions: 'The discovery questions', problemDiscovery: 'The interview answers', competitiveResearch: 'Competitors & market',
  aiConcept: 'The concept', userTestingNotes: 'The user testing notes', prdNotes: 'The PRD', techSpecNotes: 'The technical specification',
  intentDiscovery: 'Intent discovery', problemStatement: 'The problem statement',
}

// Never over what you wrote or edited (user, 2026-12-09): the regenerate is
// refused and says why; you change it yourself, or clear it to draft again.
function refuseKept(base, field) {
  if (!protectedField(base, field)) return false
  showToast({ severity: 'info', title: 'Kept as it is', body: keptText(FIELD_NAME[field] ?? 'This'), durationMs: 9000 })
  return true
}

export const TEXT_FIELDS = [
  'followUpQuestions', 'problemDiscovery', 'competitiveResearch', 'intentDiscovery',
  'aiConcept', 'userTestingNotes', 'prdNotes', 'techSpecNotes',
]

const now = () => new Date().toISOString()

// A run lives in the tab that started it. A project still marked running with
// no save for this long lost its tab (reloaded or closed), so it is released.
const STALE_RUN_MS = 10 * 60 * 1000

/** The project as it is once an interrupted run is released: what the run finished stays. */
export function releaseRun(item) {
  const done = STAGES.filter(({ key }) => item?.[key] != null).length
  return {
    ...item,
    status: done ? 'partial' : 'failed',
    error: 'The analysis stopped before it finished (the page was reloaded or closed). Run it again to finish the remaining stages.',
    runLogs: [...(Array.isArray(item?.runLogs) ? item.runLogs : []), 'Run interrupted'],
    updatedAt: now(),
  }
}

function reportSaveError(e) {
  showToast({ severity: 'error', title: 'Could not save', body: `${e?.message ?? e}. Your change is shown here but not stored.` })
}

/**
 * Saves go out one after another, so an earlier one can never land last; the
 * text save waits 600 ms after typing stops.
 */
function makeSaver() {
  let chain = Promise.resolve()
  const store = (next) => {
    const done = chain.then(() => saveItem(next))
    chain = done.catch(() => {})
    return done
  }
  return { store, debouncedSave: debounce((next) => store(next).catch(reportSaveError), 600) }
}

export function useSprint(id) {
  const [item, setItemState] = useState(null)
  const [missing, setMissing] = useState(false)
  const [running, setRunning] = useState(false)
  const [runningStage, setRunningStage] = useState(null)
  const [progress, setProgress] = useState('')
  const [runStartedAt, setRunStartedAt] = useState(null)
  const [generating, setGenerating] = useState(null)
  const [discoveryStep, setDiscoveryStep] = useState(null)
  const [generateError, setGenerateError] = useState(null)
  const runAbort = useRef(null)
  const runRef = useRef(null)
  const genAbort = useRef(null)
  const latest = useRef(null)
  // While .0 works, the fields you type in are noted, so its Undo leaves them alone.
  const editing = useRef(new Set())
  const undoRef = useRef(null)

  // The item shown carries what each output was made from (outputState.js),
  // so a save from it never loses a stale mark the server has.
  const setItem = useCallback((given) => { const next = withOutputStatus(given); latest.current = next; setItemState(next) }, [])

  const fetchItem = useCallback(async () => {
    const all = await loadItems()
    // The list stops at the newest 100; older projects are read by id.
    return all.find((x) => x.id === id) ?? await loadItem(id)
  }, [id])

  const { store, debouncedSave } = useMemo(() => makeSaver(), [])

  useEffect(() => {
    let live = true
    fetchItem()
      .then((found) => {
        if (!live) return
        if (!found) { setMissing(true); return }
        // A sprint scored by older rules gets its stored score, verdict and
        // coverage brought in line with the code (recorded in its history),
        // so exports and lists show what this page shows.
        const stale = found.status === 'running' && Date.now() - new Date(found.updatedAt).getTime() > STALE_RUN_MS
        const synced = syncDerived(stale ? releaseRun(found) : found)
        setItem(synced.item)
        if (stale || (synced.changed && found.status !== 'running')) store(synced.item).catch(() => {})
      })
      .catch(() => { if (live) setMissing(true) })
    return () => { live = false; runAbort.current?.abort(); genAbort.current?.abort() }
  }, [fetchItem, setItem, store])

  /** Re-read the sprint from the server (after web research wrote evidence there). */
  const refresh = useCallback(async () => {
    const found = await fetchItem().catch(() => null)
    if (found) setItem({ ...found })
    return found
  }, [fetchItem, setItem])

  // A run driven from another tab or page: follow it by re-reading the project.
  const watching = item?.status === 'running' && !running
  useEffect(() => {
    if (!watching) return
    const t = setInterval(() => { refresh() }, 5000)
    return () => clearInterval(t)
  }, [watching, refresh])

  const save = useCallback(async (next) => {
    // `next` is built from the latest item, typed text included: the waiting
    // text save is older and must not land after it.
    debouncedSave.cancel()
    setItem(next)
    try { await store(next) } catch (e) { reportSaveError(e) }
  }, [setItem, store, debouncedSave])

  // Leaving the page sends the waiting text save; closing the tab also keeps
  // it in the browser first, since the request may not finish (storage.js
  // sends it on the next load if it did not).
  useEffect(() => {
    const onHide = () => {
      if (!debouncedSave.pending()) return
      if (latest.current) stashItem(latest.current)
      debouncedSave.flush()
    }
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      debouncedSave.flush()
    }
  }, [debouncedSave])

  /**
   * Edit a text field: shows at once, saves 600 ms after typing stops. Your
   * edit makes AI content "AI, edited by you" (provenance.js); Copilot's own
   * typing animation passes { by: 'ai' } and leaves the origin to its Apply.
   */
  const editField = useCallback((field, value, { by = 'you' } = {}) => {
    const base = latest.current
    if (!base) return
    const edited = by === 'you' ? markEdited(base, field) : base
    if (by === 'you') editing.current.forEach((mine) => mine.add(field))
    const next = { ...edited, [field]: value, updatedAt: now() }
    setItem(next)
    debouncedSave(next)
  }, [debouncedSave, setItem])

  // ── Undo what .0 did (user, 2026-12-10: "Allow users to undo anything that .0 does") ──

  /** Undo for a .0 result's toast; none when .0 changed nothing. */
  const undoActions = useCallback((entry) => (entry ? [{ label: 'Undo', onClick: (tid) => { dismissToast(tid); undoRef.current?.(entry.id) } }] : undefined), [])

  /**
   * Run a .0 action and record what it changed (core/agentUndo.js). `keys`
   * limits the record to the fields it writes. Returns { result, entry }.
   */
  const agentDo = useCallback(async (label, fn, { keys = null } = {}) => {
    const before = latest.current
    const mine = new Set()
    editing.current.add(mine)
    let result
    try { result = await fn() } finally { editing.current.delete(mine) }
    const entry = recordAgent(id, label, before, latest.current, { keys, except: [...mine] })
    return { result, entry }
  }, [id])

  /** The same, with a toast that says what .0 did and offers Undo. */
  const tracked = useCallback(async (label, fn, opts) => {
    const { result, entry } = await agentDo(label, fn, opts)
    if (entry) showToast({ severity: 'success', title: entry.label, body: 'Undo puts back what was there before. Anything you change afterwards is kept.', durationMs: 8000, actions: undoActions(entry) })
    return result
  }, [agentDo, undoActions])

  /** Undo one recorded .0 change. Only what is still as .0 left it goes back. */
  const undoAgent = useCallback(async (entryId) => {
    const e = agentEntry(id, entryId)
    if (!e || e.undone) return
    if (running || generating) { showToast({ severity: 'info', title: 'Not undone yet', body: 'Wait until .0 finishes, then undo.', durationMs: 5000 }); return }
    const r = undoChange(latest.current, e.change)
    if (r.restored) await save(r.item)
    markUndone(id, entryId)
    showToast({ severity: r.restored ? 'success' : 'info', ...undoMessage(r), durationMs: 6000 })
  }, [id, save, running, generating])
  useEffect(() => { undoRef.current = undoAgent }, [undoAgent])
  // The .0 panel's Activities tab undoes through the open project.
  useEffect(() => setUndoer(id, (entryId) => undoRef.current?.(entryId)), [id])

  /** Apply an evidence/disposition operation result ({ item, change } or an item). */
  const apply = useCallback(async (result) => {
    const next = result?.item ?? result
    await save(next)
    if (result?.change) showToast({ severity: 'info', title: 'Verdict changed', body: result.change.note, durationMs: 8000 })
    return result?.change ?? null
  }, [save])

  // ── Analysis runs ──
  const run = useCallback(async ({ only, keepMine = false } = {}) => {
    const base = latest.current
    if (!base || running) return
    const ctrl = new AbortController()
    runAbort.current = ctrl
    setRunning(true)
    setRunningStage(only?.[0] ?? null)
    setRunStartedAt(Date.now())
    const reset = { ...base, status: only ? base.status : 'running', runLogs: [only ? `Retrying ${only.join(', ')}…` : 'Starting analysis…'], error: null, legacy: undefined, updatedAt: now() }
    debouncedSave.cancel()   // `reset` carries the typed text
    if (!only) await store(reset).catch(() => {})
    setItem(reset)
    // What the run changes can be undone; fields you type in meanwhile stay yours.
    const mine = new Set()
    editing.current.add(mine)
    let failure = null
    try {
      await runSprint(reset, (msg) => { setProgress(msg); refresh() }, ctrl.signal, only ? (keepMine ? { only, keepMine } : { only }) : undefined)
    } catch (err) {
      failure = err
    } finally {
      setRunning(false); setRunningStage(null); setProgress(''); setRunStartedAt(null)
      runAbort.current = null
      await refresh()
      editing.current.delete(mine)
    }
    const entry = recordAgent(id, keepMine ? 'Regenerated by .0' : only ? 'Stage redone by .0' : 'Analysis by .0', base, latest.current, { except: [...mine] })
    if (!failure) {
      showToast(keepMine
        ? { severity: 'success', title: 'Regenerated', body: 'Anything you added or edited was kept as it is.', durationMs: 8000, actions: undoActions(entry) }
        : { severity: 'success', title: only ? 'Stage retried' : 'Analysis finished', durationMs: entry ? 8000 : 4000, actions: undoActions(entry) })
    } else if (failure?.name !== 'AbortError') {
      showToast({ severity: 'error', title: only ? 'The retry did not produce output' : 'The analysis stopped', body: `${failure?.message ?? failure}`,
        actions: [{ label: only ? 'Retry it again' : 'Run it again', onClick: (tid) => { dismissToast(tid); runRef.current?.(keepMine ? { only, keepMine } : { only }) } }, ...(undoActions(entry) ?? [])] })
    }
  }, [id, running, refresh, setItem, store, debouncedSave, undoActions])
  // The failure toast's "Run it again" calls the current run, not the one it was made in.
  useEffect(() => { runRef.current = run }, [run])

  // With no run live in this tab, Cancel releases a project left marked running.
  const cancelRun = useCallback(() => {
    if (running && runAbort.current) { runAbort.current.abort(); return }
    const base = latest.current
    if (!base || base.status !== 'running') return
    const next = releaseRun(base)
    setItem(next)
    store(next).catch(reportSaveError)
  }, [running, setItem, store])

  // ── Generated text ──
  const generate = useCallback(async (field, payload) => {
    const base = latest.current
    if (!base) return
    if (refuseKept(base, field)) return { text: '', stopped: false, kept: true }
    genAbort.current?.abort()
    const ctrl = new AbortController()
    genAbort.current = ctrl
    setGenerating(field)
    setGenerateError(null)
    setItem({ ...base, [field]: '' })
    let text = ''
    const meta = {}
    // A list of payloads runs one call after another, each part added to the
    // same text (user, 2026-12-07: the answers in calls of 20 questions).
    const parts = Array.isArray(payload) ? payload : [payload]
    let told = false
    try {
      for (const p of parts) {
        if (ctrl.signal.aborted) break
        const messages = [
          { role: 'system', content: p.systemOverride },
          { role: 'user', content: p.message },
        ]
        // The statement was shortened to fit (agent-quality F2): say so once.
        if (p.shortened && !told) {
          told = true
          showToast({ severity: 'info', title: 'Problem statement shortened', body: `The model can read about ${OLLAMA_CONFIG.numCtx} tokens at once, so it was given the first ${p.shortened.keptWords} of ${p.shortened.totalWords} words.`, durationMs: 9000 })
        }
        // FR-18: say so before sending a prompt that leaves little room to answer.
        const pressure = contextPressure(messages, OLLAMA_CONFIG.numCtx)
        if (pressure.tight && !p.shortened) showToast({ severity: 'warning', title: 'Long prompt', body: `This uses about ${pressure.estimatedTokens} of the model's ${pressure.numCtx} tokens, so the answer may be cut short. Shorter source text leaves more room.`, durationMs: 9000 })
        const kept = text
        const lead = text.trim() ? `${text.trimEnd()}\n\n` : ''
        let part = ''
        const callMeta = {}
        try {
          for await (const chunk of streamChat(messages, { signal: ctrl.signal, meta: callMeta })) {
            if (ctrl.signal.aborted) break
            part += chunk
            text = lead + part
            setItem({ ...latest.current, [field]: text })
          }
        } catch (err) {
          // A cut prompt (agent-quality F1): this part is dropped, earlier parts stay.
          text = kept
          throw err
        } finally {
          if (callMeta.thinking) meta.thinking = true
        }
        // The answer ran out of room (agent-quality F3): drop this part and say so.
        if (callMeta.answerCut && !ctrl.signal.aborted) {
          text = kept
          setGenerateError({ field, message: `The model ran out of room part-way through${parts.length > 1 ? ` part ${parts.indexOf(p) + 1} of ${parts.length}` : ''}, so that part was not used${kept ? '; the parts before it were kept' : ''}. Try again, or shorten the problem statement.` })
          break
        }
        if (p.promptVersion) meta.promptVersion = p.promptVersion
      }
    } catch (err) {
      if (!ctrl.signal.aborted) setGenerateError({ field, message: String(err?.message ?? err) })
    } finally {
      setGenerating(null)
      genAbort.current = null
      if (!text && !ctrl.signal.aborted) {
        setGenerateError((prev) => prev ?? { field, message: meta.thinking
          ? 'The model spent its whole answer thinking and wrote nothing. Thinking models (for example qwen3) do this; pick a non-thinking model in Settings.'
          : 'The model sent back nothing. Ollama may be offline, or the model failed to load.' })
      }
      // Keep what was there if nothing came back; otherwise save the new text, written by the AI.
      const written = text ? markAI(latest.current, field, { model: OLLAMA_CONFIG.model, via: 'generate', prompt: meta.promptVersion ? `${field}@${meta.promptVersion}` : null }) : latest.current
      await save({ ...written, [field]: text || base[field] || '', updatedAt: now() })
    }
    return { text, stopped: ctrl.signal.aborted, thinking: !!meta.thinking }
  }, [save, setItem])

  const stopGenerating = useCallback(() => genAbort.current?.abort(), [])

  /**
   * Every item in the questions as a coherent question (user, 2026-12-07):
   * labels and statements the model wrote among them are rewritten by the
   * model, 20 per call, and saved. Nothing to do when all are questions.
   */
  const rewriteQuestions = useCallback(async () => {
    const base = latest.current
    if (!base || !needsRewrite(base.followUpQuestions)) return { ok: true, rewritten: 0 }
    // Only questions the model wrote are reworded; once you wrote or edited them, they are yours.
    if (protectedField(base, 'followUpQuestions')) return { ok: true, rewritten: 0, kept: true }
    genAbort.current?.abort()
    const ctrl = new AbortController()
    genAbort.current = ctrl
    setGenerating('followUpQuestions')
    setGenerateError(null)
    let r = { text: base.followUpQuestions, rewritten: 0, total: 0 }
    try {
      r = await rewriteAsQuestions(base.followUpQuestions, { chat: streamChat, signal: ctrl.signal, problem: base.problemStatement })
    } catch (err) {
      if (!ctrl.signal.aborted) setGenerateError({ field: 'followUpQuestions', message: `The questions could not be rewritten: ${err?.message ?? err}` })
    } finally {
      setGenerating(null)
      genAbort.current = null
    }
    if (r.rewritten) {
      const written = markAI(latest.current, 'followUpQuestions', { model: OLLAMA_CONFIG.model, via: 'generate' })
      await save({ ...written, followUpQuestions: r.text, updatedAt: now() })
    }
    return { ok: !ctrl.signal.aborted, rewritten: r.rewritten, total: r.total }
  }, [save])

  /**
   * The questionnaire's questions, after the framing (user, 2026-12-04): with
   * no framing yet, Frame the problem runs first, and the questions are then
   * written from the statement and the framing. A failed framing still lets
   * the questions be written from the statement alone.
   */
  const generateQuestions = useCallback(async () => {
    const base = latest.current
    if (!base) return undefined
    if (base.stage1 == null && String(base.problemStatement ?? '').trim()) await run({ only: ['stage1'] })
    const r = await generate('followUpQuestions', buildFollowUpQuestionsPayload(latest.current))
    if (r?.text && !r.stopped) await rewriteQuestions()
    return r
  }, [run, generate, rewriteQuestions])

  /** Competitive research: live results through the server first, then the cited synthesis. */
  const generateCompetitors = useCallback(async () => {
    const base = latest.current
    if (!base) return
    let results = []
    try {
      const title = (base.conceptTitle || base.title || '').trim()
      const frag = (base.problemStatement || '').split(/[.\n]/)[0].slice(0, 90).trim()
      const queries = [title ? `${title} competitors alternatives` : null, frag.length > 8 ? `${frag} software tools` : null].filter(Boolean)
      const settled = await Promise.allSettled(queries.map((q) => researchSearch(q)))
      const seen = new Set()
      results = settled.flatMap((s) => (s.status === 'fulfilled' ? (s.value.results ?? []).slice(0, 8) : []))
        .map((r) => ({ title: r.title, url: r.url, summary: r.snippet }))
        .filter((r) => r.url && !seen.has(r.url) && seen.add(r.url))
        .slice(0, 10)
    } catch { /* search unreachable: the prompt labels everything as model memory */ }
    return generate('competitiveResearch', buildCompetitiveResearchPayload(base, results))
  }, [generate])

  /**
   * Intent-driven discovery: one call per exercise, each reading the previous ones.
   * Resolves to { ok, stopped, steps, of, message } (Do it for me reads it).
   */
  const generateIntentDiscovery = useCallback(async () => {
    const base = latest.current
    if (!base) return { ok: false, message: 'Open a project first.' }
    if (refuseKept(base, 'intentDiscovery')) return { ok: false, stopped: false, kept: true, message: keptText(FIELD_NAME.intentDiscovery) }
    genAbort.current?.abort()
    const ctrl = new AbortController()
    genAbort.current = ctrl
    setGenerating('intentDiscovery')
    setGenerateError(null)
    const head = `# Intent-Driven Discovery: ${base.conceptTitle || base.title || 'Request'}\n\n`
    let doc = head
    let steps = 0
    const files = fileNotes(base.id)
    let failure = null
    setItem({ ...base, intentDiscovery: doc })
    try {
      for (const [i, stage] of DISCOVERY_STAGES.entries()) {
        if (ctrl.signal.aborted) break
        setDiscoveryStep({ n: i + 1, of: DISCOVERY_STAGES.length, label: stage.label })
        const { systemOverride, message } = stage.payload(base, doc.slice(head.length))
        let part = ''
        for await (const chunk of streamChat([{ role: 'system', content: systemOverride }, { role: 'user', content: message }], { signal: ctrl.signal })) {
          if (ctrl.signal.aborted) break
          part += chunk
          setItem({ ...latest.current, intentDiscovery: doc + part })
        }
        if (!part.trim() && !ctrl.signal.aborted) throw new Error(`The model sent back nothing on the "${stage.label}" step. Ollama may be offline, or the model failed to load.`)
        // The intents' file numbers become the names of the files that were sent.
        if (stage.id === 'intents') part = resolveIntentSources(part, files)
        doc += `${part.trim()}\n\n`
        if (!ctrl.signal.aborted) steps++
      }
    } catch (err) {
      if (!ctrl.signal.aborted) { failure = String(err?.message ?? err); setGenerateError({ field: 'intentDiscovery', message: failure }) }
    } finally {
      setGenerating(null)
      setDiscoveryStep(null)
      genAbort.current = null
      // A stopped run keeps the exercises it finished.
      const done = doc.trim() !== head.trim()
      const written = done ? markAI(latest.current, 'intentDiscovery', { model: OLLAMA_CONFIG.model, via: 'generate' }) : latest.current
      await save({ ...written, intentDiscovery: done ? doc.trim() : (base.intentDiscovery ?? ''), updatedAt: now() })
    }
    const of = DISCOVERY_STAGES.length
    const stopped = ctrl.signal.aborted
    return { ok: steps === of, stopped, steps, of, message: failure ?? (stopped ? 'Discovery was stopped.' : null) }
  }, [save, setItem])

  /**
   * The intents step alone, on a discovery that already exists: writes (or
   * rewrites) its "## Intents" section and leaves the rest as it was.
   */
  const generateDiscoveryIntents = useCallback(async () => {
    const base = latest.current
    const prior = String(base?.intentDiscovery ?? '')
    if (!base || !prior.trim()) return { ok: false, message: 'Run the discovery first.' }
    if (refuseKept(base, 'intentDiscovery')) return { ok: false, stopped: false, kept: true, message: keptText(FIELD_NAME.intentDiscovery) }
    genAbort.current?.abort()
    const ctrl = new AbortController()
    genAbort.current = ctrl
    setGenerating('intentDiscovery')
    setGenerateError(null)
    setDiscoveryStep({ n: 1, of: 1, label: INTENTS_STAGE.label })
    let part = ''
    let failure = null
    const files = fileNotes(base.id)
    try {
      const { systemOverride, message } = INTENTS_STAGE.payload(base, prior)
      for await (const chunk of streamChat([{ role: 'system', content: systemOverride }, { role: 'user', content: message }], { signal: ctrl.signal })) {
        if (ctrl.signal.aborted) break
        part += chunk
      }
      if (!part.trim() && !ctrl.signal.aborted) throw new Error('The model sent back nothing on the intents step. Ollama may be offline, or the model failed to load.')
    } catch (err) {
      if (!ctrl.signal.aborted) { failure = String(err?.message ?? err); setGenerateError({ field: 'intentDiscovery', message: failure }) }
    } finally {
      setGenerating(null)
      setDiscoveryStep(null)
      genAbort.current = null
    }
    const stopped = ctrl.signal.aborted
    if (failure || stopped || !part.trim()) return { ok: false, stopped, message: failure ?? 'Stopped.' }
    const written = markAI(latest.current, 'intentDiscovery', { model: OLLAMA_CONFIG.model, via: 'generate' })
    await save({ ...written, intentDiscovery: withIntents(prior, resolveIntentSources(part, files)), updatedAt: now() })
    return { ok: true, stopped: false, message: null }
  }, [save])

  const trackedGenerate = useCallback((field, payload) => tracked(`${FIELD_NAME[field] ?? 'Text'} written by .0`, () => generate(field, payload), { keys: [field, 'provenance'] }), [tracked, generate])
  const trackedQuestions = useCallback(() => tracked('Questions drafted by .0', generateQuestions), [tracked, generateQuestions])
  const trackedRewrite = useCallback(() => tracked('Questions reworded by .0', rewriteQuestions, { keys: ['followUpQuestions', 'provenance'] }), [tracked, rewriteQuestions])
  const trackedCompetitors = useCallback(() => tracked('Competitive research by .0', generateCompetitors), [tracked, generateCompetitors])
  const trackedDiscovery = useCallback(() => tracked('Intent discovery by .0', generateIntentDiscovery, { keys: ['intentDiscovery', 'provenance'] }), [tracked, generateIntentDiscovery])
  const trackedIntents = useCallback(() => tracked('Intents drafted by .0', generateDiscoveryIntents, { keys: ['intentDiscovery', 'provenance'] }), [tracked, generateDiscoveryIntents])

  return {
    item, missing, latest,
    save, editField, apply, refresh,
    run, cancelRun, running, runningStage, progress, runStartedAt,
    // Each .0 writer is recorded, and its toast offers Undo (user, 2026-12-10).
    generate: trackedGenerate,
    generateQuestions: trackedQuestions,
    rewriteQuestions: trackedRewrite,
    generateCompetitors: trackedCompetitors,
    generateIntentDiscovery: trackedDiscovery,
    generateDiscoveryIntents: trackedIntents,
    stopGenerating,
    agentDo, undoActions, undoAgent,
    generating, discoveryStep, generateError, clearGenerateError: () => setGenerateError(null),
    reportError: (field, message) => setGenerateError({ field, message }),
  }
}

// src/pointzero/views/sprint/useSprint.js — one sprint's state and actions,
// shared by the four phases of the workspace.
//
// What it keeps from the old sprint page, unchanged in behaviour:
//  - save after every change; text fields save debounced (600 ms);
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
import { loadItems, saveItem } from '../../core/storage.js'
import { runSprint } from '../../core/runner.js'
import { researchSearch } from '../../core/api.js'
import { streamChat } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { contextPressure } from '../../lib/llm/context.js'
import { debounce } from '../../lib/debounce.js'
import { showToast } from '../../ui/toastStore.js'
import { DISCOVERY_STAGES } from '../../core/intentDiscovery.js'
import { buildCompetitiveResearchPayload } from '../../core/sprintDocs.js'
import { syncDerived } from '../../core/evidenceOps.js'
import { markAI, markEdited } from '../../core/provenance.js'

export const TEXT_FIELDS = [
  'followUpQuestions', 'problemDiscovery', 'competitiveResearch', 'intentDiscovery',
  'aiConcept', 'userTestingNotes', 'prdNotes', 'techSpecNotes',
]

const now = () => new Date().toISOString()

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
  const genAbort = useRef(null)
  const latest = useRef(null)

  const setItem = useCallback((next) => { latest.current = next; setItemState(next) }, [])

  const fetchItem = useCallback(async () => {
    const all = await loadItems()
    return all.find((x) => x.id === id) ?? null
  }, [id])

  useEffect(() => {
    let live = true
    fetchItem()
      .then((found) => {
        if (!live) return
        if (!found) { setMissing(true); return }
        // A sprint scored by older rules gets its stored score, verdict and
        // coverage brought in line with the code (recorded in its history),
        // so exports and lists show what this page shows.
        const synced = syncDerived(found)
        setItem(synced.item)
        if (synced.changed && found.status !== 'running') saveItem(synced.item).catch(() => {})
      })
      .catch(() => { if (live) setMissing(true) })
    return () => { live = false; runAbort.current?.abort(); genAbort.current?.abort() }
  }, [fetchItem, setItem])

  /** Re-read the sprint from the server (after web research wrote evidence there). */
  const refresh = useCallback(async () => {
    const found = await fetchItem().catch(() => null)
    if (found) setItem({ ...found })
    return found
  }, [fetchItem, setItem])

  const save = useCallback(async (next) => {
    setItem(next)
    try { await saveItem(next) } catch (e) {
      showToast({ severity: 'error', title: 'Could not save', body: `${e?.message ?? e}. Your change is shown here but not stored; check that the PointZero server is running.` })
    }
  }, [setItem])

  const debouncedSave = useMemo(() => debounce((next) => { saveItem(next).catch(() => {}) }, 600), [])

  /**
   * Edit a text field: shows at once, saves 600 ms after typing stops. Your
   * edit makes AI content "AI, edited by you" (provenance.js); Copilot's own
   * typing animation passes { by: 'ai' } and leaves the origin to its Apply.
   */
  const editField = useCallback((field, value, { by = 'you' } = {}) => {
    const base = latest.current
    if (!base) return
    const edited = by === 'you' ? markEdited(base, field) : base
    const next = { ...edited, [field]: value, updatedAt: now() }
    setItem(next)
    debouncedSave(next)
  }, [debouncedSave, setItem])

  /** Apply an evidence/disposition operation result ({ item, change } or an item). */
  const apply = useCallback(async (result) => {
    const next = result?.item ?? result
    await save(next)
    if (result?.change) showToast({ severity: 'info', title: 'Verdict changed', body: result.change.note, durationMs: 8000 })
    return result?.change ?? null
  }, [save])

  // ── Analysis runs ──
  const run = useCallback(async ({ only } = {}) => {
    const base = latest.current
    if (!base || running) return
    const ctrl = new AbortController()
    runAbort.current = ctrl
    setRunning(true)
    setRunningStage(only?.[0] ?? null)
    setRunStartedAt(Date.now())
    const reset = { ...base, status: only ? base.status : 'running', runLogs: [only ? `Retrying ${only.join(', ')}…` : 'Starting analysis…'], error: null, legacy: undefined, updatedAt: now() }
    if (!only) await saveItem(reset).catch(() => {})
    setItem(reset)
    try {
      await runSprint(reset, (msg) => { setProgress(msg); refresh() }, ctrl.signal, only ? { only } : undefined)
      showToast({ severity: 'success', title: only ? 'Stage retried' : 'Analysis finished', durationMs: 4000 })
    } catch (err) {
      if (err?.name !== 'AbortError') showToast({ severity: 'error', title: only ? 'The retry did not produce output' : 'The analysis stopped', body: `${err?.message ?? err}` })
    } finally {
      setRunning(false); setRunningStage(null); setProgress(''); setRunStartedAt(null)
      runAbort.current = null
      await refresh()
    }
  }, [running, refresh, setItem])

  const cancelRun = useCallback(() => runAbort.current?.abort(), [])

  // ── Generated text ──
  const generate = useCallback(async (field, payload) => {
    const base = latest.current
    if (!base) return
    genAbort.current?.abort()
    const ctrl = new AbortController()
    genAbort.current = ctrl
    setGenerating(field)
    setGenerateError(null)
    setItem({ ...base, [field]: '' })
    let text = ''
    const meta = {}
    const messages = [
      { role: 'system', content: payload.systemOverride },
      { role: 'user', content: payload.message },
    ]
    // FR-18: say so before sending a prompt that leaves little room to answer.
    const pressure = contextPressure(messages, OLLAMA_CONFIG.numCtx)
    if (pressure.tight) showToast({ severity: 'warning', title: 'Long prompt', body: `This uses about ${pressure.estimatedTokens} of the model's ${pressure.numCtx} tokens, so the answer may be cut short. Shorter source text leaves more room.`, durationMs: 9000 })
    try {
      for await (const chunk of streamChat(messages, { signal: ctrl.signal, meta })) {
        if (ctrl.signal.aborted) break
        text += chunk
        setItem({ ...latest.current, [field]: text })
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
      const written = text ? markAI(latest.current, field, { model: OLLAMA_CONFIG.model, via: 'generate' }) : latest.current
      await save({ ...written, [field]: text || base[field] || '', updatedAt: now() })
    }
    return { text, stopped: ctrl.signal.aborted, thinking: !!meta.thinking }
  }, [save, setItem])

  const stopGenerating = useCallback(() => genAbort.current?.abort(), [])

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

  /** Intent-driven discovery: one call per exercise, each reading the previous ones. */
  const generateIntentDiscovery = useCallback(async () => {
    const base = latest.current
    if (!base) return
    genAbort.current?.abort()
    const ctrl = new AbortController()
    genAbort.current = ctrl
    setGenerating('intentDiscovery')
    setGenerateError(null)
    const head = `# Intent-Driven Discovery: ${base.conceptTitle || base.title || 'Request'}\n\n`
    let doc = head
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
        doc += `${part.trim()}\n\n`
      }
    } catch (err) {
      if (!ctrl.signal.aborted) setGenerateError({ field: 'intentDiscovery', message: String(err?.message ?? err) })
    } finally {
      setGenerating(null)
      setDiscoveryStep(null)
      genAbort.current = null
      // A stopped run keeps the exercises it finished.
      const done = doc.trim() !== head.trim()
      const written = done ? markAI(latest.current, 'intentDiscovery', { model: OLLAMA_CONFIG.model, via: 'generate' }) : latest.current
      await save({ ...written, intentDiscovery: done ? doc.trim() : (base.intentDiscovery ?? ''), updatedAt: now() })
    }
  }, [save, setItem])

  return {
    item, missing, latest,
    save, editField, apply, refresh,
    run, cancelRun, running, runningStage, progress, runStartedAt,
    generate, generateCompetitors, generateIntentDiscovery, stopGenerating,
    generating, discoveryStep, generateError, clearGenerateError: () => setGenerateError(null),
    reportError: (field, message) => setGenerateError({ field, message }),
  }
}

// src/pointzero/views/client/useIntentFix.js — runs "Do it for me" for one
// intent of the intent map (core/intentFix.js): the model on this computer,
// Stop, the suggestions and which are ticked. Nothing changes until Apply.
import { useEffect, useRef, useState } from 'react'
import { streamChat } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { clientFacts } from '../../core/clientDiscovery.js'
import { intentNeeds, intentFixMessages, parseIntentFix, applyIntentFix } from '../../core/intentFix.js'
import { showToast } from '../../ui/toastStore.js'
import { emptyAnswer } from './draftSection.js'
import { agentRun, undoFor } from '../sprint/agentUndoStore.js'

/** State for one intent: run, stop, the suggestions and which are ticked. */
export function useIntentFix(s, intent) {
  const id = intent?.id
  const [cur, put] = useState({ for: id, busy: false, suggestions: null, ticked: [], problem: null })
  const abort = useRef(null)
  // Another intent opened: its own, empty state (and any run for the last one stops).
  const state = cur.for === id ? cur : { busy: false, suggestions: null, ticked: [], problem: null }
  useEffect(() => () => abort.current?.abort(), [id])
  const need = intent ? intentNeeds(s.item, intent) : null
  const canRun = !!need && (need.up || need.down || need.test)

  async function run() {
    const ctrl = new AbortController()
    abort.current = ctrl
    put({ for: id, busy: true, suggestions: null, ticked: [], problem: null })
    const item = s.latest.current
    let raw = ''
    const meta = {}
    try {
      for await (const chunk of streamChat(intentFixMessages(item, intent, { facts: clientFacts(item) }), { signal: ctrl.signal, meta, format: 'json', temperature: 0.2 })) raw += chunk
    } catch (e) {
      if (!ctrl.signal.aborted) return put({ for: id, busy: false, suggestions: null, ticked: [], problem: `The model did not answer: ${e?.message ?? e}` })
    }
    if (ctrl.signal.aborted) return put({ for: id, busy: false, suggestions: null, ticked: [], problem: null })
    if (!raw) return put({ for: id, busy: false, suggestions: null, ticked: [], problem: emptyAnswer(meta) })
    const { suggestions, problem } = parseIntentFix(item, intent, raw)
    put({ for: id, busy: false, suggestions, ticked: suggestions.map((x) => x.id), problem })
  }

  async function apply() {
    const chosen = state.suggestions.filter((x) => state.ticked.includes(x.id))
    const { entry } = await agentRun(s, "Intent changes from .0", () => s.save(applyIntentFix(s.latest.current, intent.id, chosen, { model: OLLAMA_CONFIG.model })))
    const drafts = chosen.filter((x) => x.type === 'add').length
    showToast({ severity: 'success', title: `${chosen.length} ${chosen.length === 1 ? 'change' : 'changes'} applied`, body: drafts ? 'New intents are drafts: accept them to put them on the map.' : undefined, durationMs: 8000, actions: undoFor(s, entry) })
    put({ for: id, busy: false, suggestions: null, ticked: [], problem: null })
  }

  const toggle = (sid) => put((st) => ({ ...st, for: id, ticked: st.ticked.includes(sid) ? st.ticked.filter((x) => x !== sid) : [...st.ticked, sid] }))
  const dismiss = () => put({ for: id, busy: false, suggestions: null, ticked: [], problem: null })
  return { ...state, canRun, run, stop: () => abort.current?.abort(), apply, toggle, dismiss }
}

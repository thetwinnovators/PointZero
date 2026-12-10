// src/pointzero/views/client/useSourceResearch.js — .0's two jobs on
// Research sources (user, 2026-12-10): search the web with the page's
// searches, and redraft those searches. Lives in Hypotheses & validation so the
// header's Add research and the page's .0 button share one run.
//
// The web search only starts from the dialog that shows the searches and the
// privacy notice (confirming). Nothing found is put into a fact or a
// hypothesis: the pages are listed as leads.

import { useCallback, useEffect, useRef, useState } from 'react'
import { researchSearch } from '../../core/api.js'
import { streamChat } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { clientFacts, isClientProject } from '../../core/clientDiscovery.js'
import { currentSearches, searchMessages, parseSearches, withSearches, searchRecord } from '../../core/sourceSearch.js'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import { ideaFacts } from './draftHypotheses.js'
import { agentRun, undoFor } from '../sprint/agentUndoStore.js'
import { NOTHING_BACK, ALL_THINKING } from '../../core/intakeGuess.js'

export function useSourceResearch(s) {
  const [confirming, setConfirming] = useState(false)
  const [searching, setSearching] = useState(false)
  const [step, setStep] = useState('')
  const [redrafting, setRedrafting] = useState(false)
  const abort = useRef(null)
  const again = useRef(null)
  useEffect(() => () => abort.current?.abort(), [])
  const stop = useCallback(() => abort.current?.abort(), [])

  const search = useCallback(async () => {
    setConfirming(false)
    const item = s.latest.current
    const queries = currentSearches(item).list.map((x) => x.query)
    if (!queries.length) return
    const ctrl = new AbortController()
    abort.current = ctrl
    setSearching(true)
    try {
      const searches = []
      for (const q of queries) {
        if (ctrl.signal.aborted) break
        setStep(`Searching: ${q}`)
        try {
          const r = await researchSearch(q, { timeRange: 'any' })
          searches.push({ query: q, results: r?.results ?? [], error: null })
        } catch (e) {
          searches.push({ query: q, results: [], error: String(e?.message ?? e) })
        }
      }
      if (ctrl.signal.aborted) {
        showToast({ severity: 'info', title: 'Web search stopped', body: 'Nothing was saved.', durationMs: 4000 })
        return
      }
      const rec = searchRecord(searches)
      const { entry } = await agentRun(s, 'Web search by .0', () => s.save({ ...s.latest.current, sourceSearch: rec, updatedAt: rec.ranAt }), { keys: ['sourceSearch'] })
      const failed = searches.filter((x) => x.error)
      if (rec.results.length) {
        showToast({ severity: 'success', title: `${rec.results.length} ${rec.results.length === 1 ? 'page' : 'pages'} found`,
          body: `Listed under Everything else the searches returned. Each is a lead until you check it.${failed.length ? ` ${failed.length} of the searches failed.` : ''}`, durationMs: 8000, actions: undoFor(s, entry) })
      } else {
        showToast({ severity: 'error', title: 'Nothing found', body: failed.length ? `The search did not work: ${failed[0].error}` : 'The searches returned no pages. Redraft them, or try them yourself.', durationMs: 9000 })
      }
    } finally {
      setSearching(false)
      setStep('')
      abort.current = null
    }
  }, [s])

  const redraft = useCallback(async () => {
    const base = s.latest.current
    const ctrl = new AbortController()
    abort.current = ctrl
    setRedrafting(true)
    let raw = ''
    let error = null
    const meta = {}
    try {
      const facts = isClientProject(base) ? clientFacts(base) : ideaFacts(base)
      for await (const chunk of streamChat(searchMessages(base, facts), { signal: ctrl.signal, meta, format: 'json', temperature: 0.3 })) raw += chunk
    } catch (e) {
      if (!ctrl.signal.aborted) error = String(e?.message ?? e)
    } finally {
      setRedrafting(false)
      abort.current = null
    }
    if (ctrl.signal.aborted) {
      showToast({ severity: 'info', title: 'Redraft stopped', body: 'The searches are as they were.', durationMs: 4000 })
      return
    }
    const parsed = raw ? parseSearches(raw, base) : { list: [], problem: null }
    const problem = error ?? parsed.problem ?? (meta.thinking
      ? ALL_THINKING
      : NOTHING_BACK)
    if (!parsed.list.length) {
      showToast({ severity: 'error', title: 'Searches not redrafted', body: `${problem} The searches are as they were.`, durationMs: 9000,
        actions: [{ label: 'Try again', onClick: (id) => { dismissToast(id); again.current?.() } }] })
      return
    }
    const { entry } = await agentRun(s, 'Searches redrafted by .0', () => s.save(withSearches(s.latest.current, parsed.list, { model: OLLAMA_CONFIG.model })), { keys: ['sourceSearches'] })
    showToast({ severity: 'success', title: `${parsed.list.length} searches redrafted`,
      body: parsed.dropped ? `${parsed.dropped} that named the client ${parsed.dropped === 1 ? 'was' : 'were'} left out.` : 'Copy one, or let .0 search the web with them.', durationMs: 8000, actions: undoFor(s, entry) })
  }, [s])

  useEffect(() => { again.current = redraft }, [redraft])
  return { confirming, setConfirming, searching, step, stop, search, redrafting, redraft }
}

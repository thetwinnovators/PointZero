// src/pointzero/views/client/researchClient.js — runs "Research the client"
// (core/clientResearch.js): the searches through the server's research
// service, then the model on this computer reads the results and suggests
// facts with their sources. Nothing is filled in; the suggestions are saved
// for the person to Use or Dismiss.

import { researchSearch } from '../../core/api.js'
import { streamChat } from '../../lib/llm/ollama.js'
import { canResearchClient, pickResults, researchMessages, parseResearch, researchRecord } from '../../core/clientResearch.js'

/** Search, read, save. Returns { suggestions, results, problem, stopped }. */
export async function researchClient(s, queries, { signal, onStep } = {}) {
  const item = s.latest.current
  const gate = canResearchClient(item)
  if (!gate.ok) return { suggestions: 0, results: 0, problem: gate.reason, stopped: false }

  const searches = []
  for (const q of queries) {
    if (signal?.aborted) return { suggestions: 0, results: 0, problem: null, stopped: true }
    onStep?.(`Searching: ${q}`)
    try {
      const r = await researchSearch(q, { timeRange: 'any' })
      searches.push({ query: q, results: r?.results ?? [], error: null })
    } catch (e) {
      searches.push({ query: q, results: [], error: String(e?.message ?? e) })
    }
  }
  const results = pickResults(searches)
  const save = async (found, problem) => {
    // A suggestion you used or dismissed before keeps your decision when the research runs again (user, 2026-12-09).
    const key = (x) => `${x.field}|${String(x.value ?? '').trim().toLowerCase()}`
    const decided = new Map((s.latest.current.clientResearch?.suggestions ?? []).filter((x) => x.status === 'used' || x.status === 'dismissed').map((x) => [key(x), x]))
    const suggestions = found.map((x) => { const d = decided.get(key(x)); return d ? { ...x, status: d.status, ...(d.usedAt ? { usedAt: d.usedAt } : {}) } : x })
    const rec = researchRecord({ queries, searches, results, suggestions, problem })
    await s.save({ ...s.latest.current, clientResearch: rec, updatedAt: rec.ranAt })
    return { suggestions: suggestions.length, results: results.length, problem, stopped: false }
  }
  if (!results.length) {
    const failed = searches.find((x) => x.error)?.error
    return save([], failed ? `The search did not work: ${failed}` : 'The searches found nothing about this client.')
  }

  onStep?.('Reading what the search found…')
  let raw = ''
  const meta = {}
  try {
    for await (const chunk of streamChat(researchMessages(item, results), { signal, meta, format: 'json', temperature: 0.2 })) raw += chunk
  } catch (e) {
    if (signal?.aborted) return { suggestions: 0, results: results.length, problem: null, stopped: true }
    return save([], `The model did not answer: ${e?.message ?? e}. The search results are kept below.`)
  }
  if (signal?.aborted) return { suggestions: 0, results: results.length, problem: null, stopped: true }
  if (!raw) return save([], meta.thinking ? 'The model spent its whole answer thinking. Pick a non-thinking model in Settings. The search results are kept below.' : 'The model sent back nothing. The search results are kept below.')
  const { suggestions, problem } = parseResearch(raw, results)
  return save(suggestions, problem)
}

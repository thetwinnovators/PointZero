// src/pointzero/core/sourceSearch.js — research on Research sources
// (user, 2026-12-10: "a button here for users to upload their research,
// enter it manually or point zero can do a web research", and "a button for
// .0 to regenerate search queries").
//
//  - The searches: PointZero builds them (whereToLook.searchesToRun); .0 can
//    redraft them with the model on this computer. Either way the client's
//    name is never in one: a .0 search that names the client is dropped.
//  - .0's web search runs those searches through the server's search service
//    and keeps the pages it returned (sourceSearch). Nothing is read into a
//    fact or a hypothesis: a page is a lead until you check it.
//  - Research you add yourself (researchAdded) is kept as you wrote it, with
//    the hypothesis it backs. It never changes a hypothesis's own fields.
// Pure: no network, no model.

import { isClientProject, maskClient } from './clientDiscovery.js'
import { register, isPending, OPEN_STATUSES, hypothesisRefs } from './hypotheses.js'
import { searchesToRun } from './whereToLook.js'
import { sourceKey } from './researchSources.js'

const iso = (now) => (now instanceof Date ? now : new Date(now ?? Date.now())).toISOString()
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }

export const MAX_SEARCHES = 5
const PER_QUERY = 6
const MAX_RESULTS = 30

/** True when a search names the client (or its Anonymize alias): it must not leave this computer. */
export function namesClient(item, text) {
  const t = String(text ?? '')
  return [item?.clientProfile?.clientName, item?.anonymize?.alias]
    .map((x) => String(x ?? '').trim()).filter((x) => x.length >= 2)
    .some((n) => new RegExp(`(?<![\\w])${escapeRe(n)}(?![\\w])`, 'i').test(t))
}

/** The searches shown and run: .0's when it drafted some, otherwise PointZero's. */
export function currentSearches(item, opts) {
  const mine = item?.sourceSearches
  const list = Array.isArray(mine?.list) ? mine.list.filter((x) => x?.query && !namesClient(item, x.query)) : []
  if (list.length) return { by: 'model', at: mine.at ?? null, model: mine.model ?? null, list }
  return { by: 'pointzero', at: null, model: null, list: searchesToRun(item, opts) }
}

/** The open hypotheses, highest priority first, as the model sees them (masked). */
function openHypotheses(item) {
  const refs = hypothesisRefs(item)
  return register(item).filter((h) => !isPending(h) && OPEN_STATUSES.includes(h.status))
    .map((h) => `${refs.get(h.id) ?? ''}: ${clip(maskClient(h.statement, item), 300)}`)
    .slice(0, 8)
}

/** What .0 is asked when it redrafts the searches. */
export function searchMessages(item, facts) {
  const client = isClientProject(item)
  const system = [
    'You write web searches a consultant can paste into a search engine to find public evidence.',
    `Write 3 to ${MAX_SEARCHES} searches. Each one checks one open hypothesis when it can, and names it by its label (H-01).`,
    'Use search operators where they help: quotes for exact phrases, OR between alternatives, site: for official sources, filetype:pdf for reports.',
    'Look for studies, surveys, official statistics, industry reports and case studies. Not blogs, forums or vendor marketing.',
    client ? 'Never put the client\'s name, or any person\'s name, in a search. Search for the industry and the problem, not the company.' : 'Never put a person\'s name in a search.',
    'Answer only with JSON: {"searches":[{"query":"...","checks":"H-01","about":"what it looks for, in one short sentence"}]}. Use null for checks when a search checks no single hypothesis.',
  ].join('\n')
  const open = openHypotheses(item)
  const user = [
    facts,
    open.length ? `Open hypotheses:\n${open.join('\n')}` : 'There are no open hypotheses yet: search for evidence on the problem itself.',
  ].filter(Boolean).join('\n\n')
  return [{ role: 'system', content: system }, { role: 'user', content: user }]
}

/** The model's searches, checked. Returns { list, dropped, problem }. */
export function parseSearches(raw, item) {
  let data = null
  try { data = JSON.parse(String(raw ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { /* below */ }
  const rows = Array.isArray(data?.searches) ? data.searches : Array.isArray(data) ? data : null
  if (!rows) return { list: [], dropped: 0, problem: 'The model did not answer with searches.' }
  const refs = new Set(hypothesisRefs(item).values())
  const seen = new Set()
  const list = []
  let dropped = 0
  for (const r of rows) {
    const query = clip(typeof r === 'string' ? r : r?.query, 240)
    if (query.length < 4) continue
    if (namesClient(item, query)) { dropped++; continue }
    const k = query.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    const ref = clip(r?.checks, 8).toUpperCase().replace(/^H-?(\d)$/, 'H-0$1').replace(/^H(\d\d)$/, 'H-$1')
    list.push({ query, checks: refs.has(ref) ? ref : null, about: clip(maskClient(r?.about, item), 160) || 'Drafted by .0.' })
    if (list.length >= MAX_SEARCHES) break
  }
  const problem = list.length ? null : dropped ? 'Every search the model wrote named the client, so none was kept.' : 'The model wrote no usable searches.'
  return { list, dropped, problem }
}

/** Keep .0's searches on the project. */
export const withSearches = (item, list, { model = null, now = new Date() } = {}) =>
  ({ ...item, sourceSearches: { by: 'model', model, at: iso(now), list }, updatedAt: iso(now) })

/** Back to PointZero's own searches. */
export function withoutSearches(item, now = new Date()) {
  const next = { ...item, updatedAt: iso(now) }
  delete next.sourceSearches
  return next
}

/** The record of one web search: each query with its error, and the pages, de-duplicated. */
export function searchRecord(searches, now = new Date()) {
  const seen = new Set()
  const results = []
  for (const s of searches) {
    for (const r of (s.results ?? []).slice(0, PER_QUERY)) {
      const k = sourceKey(r?.url)
      if (!k || seen.has(k) || results.length >= MAX_RESULTS) continue
      seen.add(k)
      results.push({ url: String(r.url).trim(), title: clip(r.title, 160), domain: String(r.domain ?? '') || hostOf(r.url), snippet: clip(r.snippet, 300), query: s.query })
    }
  }
  return {
    ranAt: iso(now),
    queries: searches.map((s) => ({ query: s.query, count: (s.results ?? []).length, error: s.error ?? null })),
    results,
  }
}

/** What went wrong in .0's last web search from here, or null. */
export function searchProblem(item) {
  const r = item?.sourceSearch
  if (!r || (Array.isArray(r.results) && r.results.length)) return null
  const qs = Array.isArray(r.queries) ? r.queries : []
  if (qs.length && qs.every((q) => q?.error)) return String(qs[0].error)
  return null
}

// ── Research you add yourself ──

export const researchAdded = (item) => (Array.isArray(item?.researchAdded) ? item.researchAdded : [])

/** Record what you found. Throws when there is nothing to record or the link is not a web address. */
export function addResearch(item, { claim, backs = null, direction = 'supports', file = null, url = null, date = null }, now = new Date(), by = null) {
  const c = String(claim ?? '').trim()
  if (!c) throw new Error('Describe what you found.')
  const u = String(url ?? '').trim()
  let link = null
  if (u) {
    try { const p = new URL(u); if (p.protocol === 'http:' || p.protocol === 'https:') link = p.href } catch { /* below */ }
    if (!link) throw new Error('The link must start with http:// or https://')
  }
  const h = backs ? register(item).find((x) => x.id === backs) : null
  const entry = {
    id: `rs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    claim: c.slice(0, 1200),
    backs: h ? h.id : null,
    direction: h ? (direction === 'weakens' ? 'weakens' : 'supports') : null,
    file: String(file ?? '').trim() || null,
    url: link,
    date: date || null,
    addedAt: iso(now),
    by: by?.name ? { name: by.name } : null,
  }
  return { ...item, researchAdded: [...researchAdded(item), entry], updatedAt: iso(now) }
}

/** Remove an entry you added. */
export const removeResearch = (item, id, now = new Date()) =>
  ({ ...item, researchAdded: researchAdded(item).filter((x) => x.id !== id), updatedAt: iso(now) })

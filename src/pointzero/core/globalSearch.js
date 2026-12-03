// src/pointzero/core/globalSearch.js — the search in the top bar (user,
// 2026-12-03). Pure: finds your projects by their name, summary, problem
// statement and client, all on this computer. Help is searched by the Help
// page itself (searchManifest); the bar only links to it.

import { ideaRow } from './ideaRows.js'
import { isClientProject, maskClient } from './clientDiscovery.js'

const words = (q) => String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean)

/** The text a project is found by. With Anonymize on, the client's name is masked here too. */
function haystack(item) {
  const parts = [item.title, item.conceptTitle, item.shortSummary, item.problemStatement, item.clientProfile?.problem, item.clientProfile?.industry]
  if (isClientProject(item) && !item.anonymize?.enabled) parts.push(item.clientProfile?.clientName)
  return maskClient(parts.filter(Boolean).join(' \n '), item).toLowerCase()
}

/**
 * Projects matching every word of the query, best first: a word in the name
 * counts more than one in the text, then the most recently changed.
 * Proposals from Scout are left out (they are not your projects yet).
 * Returns [{ id, title, status, client, updatedAt }].
 */
export function searchProjects(items, query, k = 6) {
  const ws = words(query)
  if (!ws.length) return []
  const hits = []
  for (const item of items ?? []) {
    if (!item?.id || item.status === 'proposed') continue
    const row = ideaRow(item)
    const name = row.title.toLowerCase()
    const text = haystack(item)
    if (!ws.every((w) => name.includes(w) || text.includes(w))) continue
    const score = ws.reduce((s, w) => s + (name.includes(w) ? 3 : 1), 0)
    hits.push({ hit: { id: row.id, title: row.title, status: row.status, client: !!row.client, updatedAt: row.updatedAt }, score })
  }
  return hits
    .sort((a, b) => b.score - a.score || new Date(b.hit.updatedAt ?? 0) - new Date(a.hit.updatedAt ?? 0))
    .slice(0, k)
    .map((x) => x.hit)
}

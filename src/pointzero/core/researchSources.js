// src/pointzero/core/researchSources.js — every web address the project's
// research touched, in one list (user, 2026-12-04: "when the user wants to see
// the source or public source they want to see all of the URLs from the AI's
// research").
//
// Two kinds:
//  - cited: a source behind at least one claim on a pillar (stage5 evidence
//    with a url), merged by address. Its status is the best of its claims:
//    confirmed > to review > rejected.
//  - searched: every other result the searches returned (researchRaw), which
//    the model never cited. Shown so nothing the research saw is hidden.
// Pure; only http(s) addresses are listed (the rest come from places PointZero
// does not control and are dropped).

import { canonicalPillar } from './pillars.js'
import { INTAKE_FIELDS } from './clientDiscovery.js'

const RANK = { confirmed: 3, 'to-review': 2, rejected: 1 }
export const SOURCE_STATUS_LABEL = { confirmed: 'Confirmed', 'to-review': 'To review', rejected: 'Rejected' }

/** The address normalised for comparison, or null when it is not http(s). */
export function sourceKey(url) {
  if (typeof url !== 'string' || !url.trim()) return null
  try {
    const u = new URL(url.trim())
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    u.hash = ''
    return u.href.replace(/\/$/, '')
  } catch { return null }
}

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }

function statusOf(e) {
  if (e.rejectedAt) return 'rejected'
  if (e.confirmedAt || e.source === 'web') return 'confirmed'
  return 'to-review'
}

/**
 * @returns {{ cited: Array<{ url, title, domain, publishedDate, dateStatus, pillars: string[], claims: number, status }>,
 *             searched: Array<{ url, title, domain, pillars: string[], queries: string[] }>,
 *             runs: number }}
 */
export function researchSources(item) {
  const cited = new Map()
  const pillars = item?.stage5?.pillars ?? {}
  for (const [name, p] of Object.entries(pillars)) {
    const pillar = canonicalPillar(name) ?? name
    for (const e of Array.isArray(p?.evidence) ? p.evidence : []) {
      if (!e || e.source === 'user_discovery') continue
      const key = sourceKey(e.url)
      if (!key) continue
      const st = statusOf(e)
      const cur = cited.get(key)
      if (!cur) {
        cited.set(key, {
          url: String(e.url).trim(), title: String(e.title ?? '').trim(), domain: e.domain || hostOf(e.url),
          publishedDate: e.publishedDate ?? null, dateStatus: e.dateStatus ?? null,
          pillars: [pillar], claims: 1, status: st,
        })
      } else {
        cur.claims++
        if (!cur.pillars.includes(pillar)) cur.pillars.push(pillar)
        if (RANK[st] > RANK[cur.status]) cur.status = st
        if (!cur.title && e.title) cur.title = String(e.title).trim()
        if (!cur.publishedDate && e.publishedDate) { cur.publishedDate = e.publishedDate; cur.dateStatus = e.dateStatus ?? null }
      }
    }
  }

  const searched = new Map()
  const raw = item?.researchRaw && typeof item.researchRaw === 'object' ? item.researchRaw : {}
  for (const run of Object.values(raw)) {
    for (const q of Array.isArray(run?.queries) ? run.queries : []) {
      const pillar = canonicalPillar(q?.pillar) ?? q?.pillar ?? null
      for (const r of Array.isArray(q?.response?.results) ? q.response.results : []) {
        const key = sourceKey(r?.url)
        if (!key || cited.has(key)) continue
        const cur = searched.get(key)
        if (!cur) {
          searched.set(key, { url: String(r.url).trim(), title: String(r.title ?? '').trim(), domain: hostOf(r.url), pillars: pillar ? [pillar] : [], queries: q?.query ? [String(q.query)] : [] })
        } else {
          if (pillar && !cur.pillars.includes(pillar)) cur.pillars.push(pillar)
          if (q?.query && !cur.queries.includes(String(q.query))) cur.queries.push(String(q.query))
        }
      }
    }
  }

  const order = (a, b) => RANK[b.status] - RANK[a.status] || a.domain.localeCompare(b.domain)
  return {
    cited: [...cited.values()].sort(order),
    searched: [...searched.values()].sort((a, b) => a.domain.localeCompare(b.domain)),
    runs: Array.isArray(item?.researchRuns) ? item.researchRuns.length : 0,
  }
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/gi

/**
 * A client project's public sources: every fact marked "public source" (its
 * source name, a link when the name is a web address) and every address in
 * the intake's Links field. In the order they appear.
 * @returns {Array<{ url: string|null, title: string, date: string|null, fact: string }>}
 */
export function clientSources(item) {
  const out = []
  const seen = new Set()
  const add = (s) => {
    const k = s.url ? sourceKey(s.url) : `name:${s.title.toLowerCase()}|${s.fact}`
    if (seen.has(k)) return
    seen.add(k); out.push(s)
  }
  for (const m of String(item?.clientProfile?.links ?? '').matchAll(URL_RE)) {
    if (sourceKey(m[0])) add({ url: m[0], title: hostOf(m[0]) || m[0], date: null, fact: 'Links, in Frame' })
  }
  for (const list of Object.values(item ?? {})) {
    if (!Array.isArray(list)) continue
    for (const f of list) {
      const b = f?.basis
      if (b?.kind !== 'public' || !b.source?.name) continue
      const name = String(b.source.name).trim()
      const url = name.match(URL_RE)?.[0] ?? null
      add({ url: url && sourceKey(url) ? url : null, title: url ? (name.replace(url, '').trim() || hostOf(url)) : name, date: b.source.date ?? null, fact: String(f.text ?? f.statement ?? '').slice(0, 120) })
    }
  }
  // Intake fields marked Public source, with the source you (or Research the client) wrote.
  for (const f of INTAKE_FIELDS) {
    const k = item?.knownUnknown?.[f.key]
    const value = String(item?.clientProfile?.[f.key] ?? '').trim()
    if (k?.state !== 'known-public' || !value || !String(k.source ?? '').trim()) continue
    const text = String(k.source).trim()
    const date = text.match(/\(read (\d{4}-\d{2}-\d{2})\)/)?.[1] ?? null
    const parts = text.replace(/\(read [^)]*\)\s*$/, '').split(';').map((p) => p.trim()).filter(Boolean)
    for (const p of parts) {
      const url = p.match(URL_RE)?.[0] ?? null
      add({ url: url && sourceKey(url) ? url : null, title: (url ? p.replace(url, '').trim() : p) || hostOf(url), date, fact: `${f.label}: ${value.slice(0, 100)}` })
    }
  }
  // Every other page Research the client read.
  for (const r of Array.isArray(item?.clientResearch?.results) ? item.clientResearch.results : []) {
    if (sourceKey(r?.url)) add({ url: r.url, title: r.title || hostOf(r.url), date: r.publishedDate ? String(r.publishedDate).slice(0, 10) : null, fact: 'Found by Research the client' })
  }
  return out
}

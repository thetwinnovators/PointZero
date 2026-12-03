// src/pointzero/core/globalSearch.js — the header search, the pure part.
//
// One query, three kinds of answer: your projects (by title, problem
// statement and the other text you wrote on them), the pages of the app, and
// the app guide (controls, terms and rules from the manifest, the same source
// Help and Copilot read). Everything runs here, in the browser, over data the
// app already holds: the query and the project text never leave the machine.
//
// A result says where it goes: `to` is an address to open; `anchor` is a
// control for Show me, which walks there and points at it.

import { PAGE_TARGETS } from './copilot/guide.js'

/** The text on a project that search reads, where each lives, and how much a hit there counts. */
export const PROJECT_FIELDS = [
  { key: 'title', label: 'Title', phase: null, weight: 6 },
  { key: 'problemStatement', label: 'Problem statement', phase: 'define', weight: 3 },
  { key: 'followUpQuestions', label: 'Follow-up questions', phase: 'define', weight: 1 },
  { key: 'problemDiscovery', label: 'Problem discovery', phase: 'define', weight: 1 },
  { key: 'intentDiscovery', label: 'Intent discovery', phase: 'define', weight: 1 },
  { key: 'competitiveResearch', label: 'Competitive research', phase: 'analyse', weight: 1 },
  { key: 'aiConcept', label: 'AI concept', phase: 'build', weight: 1 },
  { key: 'userTestingNotes', label: 'User testing notes', phase: 'build', weight: 1 },
  { key: 'prdNotes', label: 'PRD notes', phase: 'build', weight: 1 },
  { key: 'techSpecNotes', label: 'Tech spec notes', phase: 'build', weight: 1 },
]

export const GROUP_LABELS = { projects: 'Projects', pages: 'Pages', guide: 'Help' }
export const LIMITS = { projects: 6, pages: 4, guide: 6 }
const MAX_FIELD = 20000

/** Any stored value as plain text: strings, and the strings inside lists and objects. */
export function textOf(value, depth = 0) {
  if (value == null || depth > 4) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map((v) => textOf(v, depth + 1)).filter(Boolean).join(' ')
  if (typeof value === 'object') return Object.values(value).map((v) => textOf(v, depth + 1)).filter(Boolean).join(' ')
  return ''
}

const fold = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')

/** The words of a query, lower case and without accents; empty below two characters in all. */
export function queryWords(query) {
  const words = fold(query).match(/[\p{L}\p{N}]+/gu) ?? []
  return words.join('').length >= 2 ? [...new Set(words)] : []
}

/** How well one word matches a text: 2 at the start of a word, 1 inside one, 0 not at all. */
function hit(text, word) {
  const i = text.indexOf(word)
  if (i < 0) return 0
  if (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1])) return 2
  return new RegExp(`(^|[^\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(text) ? 2 : 1
}

/** A short excerpt of a text around the first word found, on one line. */
export function snippet(text, words, width = 110) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (flat.length <= width) return flat
  const folded = fold(flat)
  const at = Math.min(...words.map((w) => folded.indexOf(w)).filter((i) => i >= 0), Infinity)
  if (!Number.isFinite(at) || at < width / 2) return `${flat.slice(0, width).replace(/\s\S*$/, '')}…`
  const start = flat.lastIndexOf(' ', at - Math.floor(width / 3)) + 1
  const piece = flat.slice(start, start + width).replace(/\s\S*$/, '')
  return `…${piece}${start + width < flat.length ? '…' : ''}`
}

/**
 * Score one record: every word must be found in one of its fields (AND).
 * @param {Array<{ text: string, weight: number }>} fields  already folded
 * @returns {{ score: number, best: number }} best: the index of the field that scored most, -1 when there is no match
 */
function scoreFields(fields, words) {
  let score = 0
  const perField = fields.map(() => 0)
  for (const w of words) {
    let top = 0
    fields.forEach((f, i) => {
      const h = hit(f.text, w) * f.weight
      perField[i] += h
      if (h > top) top = h
    })
    if (!top) return { score: 0, best: -1 }
    score += top
  }
  const best = perField.reduce((b, s, i) => (s > perField[b] ? i : b), 0)
  return { score, best }
}

const isClient = (item) => item?.projectMode === 'client_discovery'

/** Where a project result goes: the phase that holds the text found (an Understand-a-client project opens as it is). */
export function projectTarget(item, field = null) {
  const base = `/sprints/${encodeURIComponent(item.id)}`
  return field?.phase && !isClient(item) ? `${base}?phase=${field.phase}` : base
}

/** Your projects that match, best first. */
export function searchProjects(items, query, limit = LIMITS.projects) {
  const words = queryWords(query)
  if (!words.length) return []
  const out = []
  for (const item of items ?? []) {
    if (!item?.id) continue
    const raw = PROJECT_FIELDS.map((f) => textOf(item[f.key]).slice(0, MAX_FIELD))
    const fields = PROJECT_FIELDS.map((f, i) => ({ text: fold(raw[i]), weight: f.weight }))
    const { score, best } = scoreFields(fields, words)
    if (!score) continue
    const field = PROJECT_FIELDS[best]
    const title = String(item.title ?? '').trim() || 'Untitled project'
    // A title hit shows the problem statement for context; anything else shows where it was found.
    const detail = field.key === 'title'
      ? snippet(raw[1], words, 90)
      : `${field.label}: ${snippet(raw[best], words, 90)}`
    out.push({
      key: `project:${item.id}`, group: 'projects', kind: 'project', title, detail,
      field: field.key, to: projectTarget(item, field.key === 'title' ? null : field),
      score: score + (fold(title).startsWith(words[0]) ? 4 : 0), updatedAt: item.updatedAt ?? '',
    })
  }
  return out.sort((a, b) => b.score - a.score || String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, limit)
}

/** The most recently changed projects: what the search offers before you type. */
export function recentProjects(items, limit = 5) {
  return [...(items ?? [])].filter((it) => it?.id)
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
    .slice(0, limit)
    .map((item) => ({
      key: `project:${item.id}`, group: 'projects', kind: 'project',
      title: String(item.title ?? '').trim() || 'Untitled project',
      detail: snippet(textOf(item.problemStatement), [], 90), to: projectTarget(item),
    }))
}

/**
 * The app guide as search records: pages you can open from here, controls
 * (Show me), and terms and rules (opened in Help). A page inside a project is
 * offered only while a project is open.
 */
export function guideRecords(manifest, { projectId = null } = {}) {
  const out = []
  for (const p of manifest?.pages ?? []) {
    const t = PAGE_TARGETS[p.id]
    let to = null
    if (t?.route) to = t.route
    else if (t?.phase && projectId) to = `/sprints/${encodeURIComponent(projectId)}?phase=${t.phase}`
    if (!to) continue
    out.push({ key: `page:${p.id}`, group: 'pages', kind: 'page', title: p.title, detail: p.purpose, to, body: p.purpose })
  }
  for (const c of manifest?.components ?? []) {
    out.push({ key: `control:${c.id}`, group: 'guide', kind: 'control', title: c.label, detail: c.does, anchor: c.id, body: `${c.description} ${c.does} ${c.help} ${(c.terms ?? []).join(' ')}` })
  }
  for (const c of manifest?.concepts ?? []) {
    out.push({ key: `term:${c.id}`, group: 'guide', kind: 'term', title: c.term, detail: c.definition, to: `/help?q=${encodeURIComponent(c.term)}`, body: c.definition })
  }
  for (const r of manifest?.rules ?? []) {
    out.push({ key: `rule:${r.id}`, group: 'guide', kind: 'rule', title: r.title, detail: r.explanation, to: `/help?q=${encodeURIComponent(r.title)}`, body: r.explanation })
  }
  return out
}

/** Guide records that match, best first, per group. */
export function searchGuide(records, query, limits = LIMITS) {
  const words = queryWords(query)
  if (!words.length) return { pages: [], guide: [] }
  const scored = []
  const seen = new Set()
  for (const r of records) {
    const { score } = scoreFields([{ text: fold(r.title), weight: 3 }, { text: fold(r.body), weight: 1 }], words)
    if (!score) continue
    // Two controls with the same name (a button on several pages) show once.
    const dedupe = `${r.kind}:${fold(r.title)}`
    if (r.kind === 'control' && seen.has(dedupe)) continue
    seen.add(dedupe)
    scored.push({ ...r, score: score + (fold(r.title) === words.join(' ') ? 6 : 0), detail: snippet(r.detail, words, 90) })
  }
  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
  return {
    pages: scored.filter((r) => r.group === 'pages').slice(0, limits.pages),
    guide: scored.filter((r) => r.group === 'guide').slice(0, limits.guide),
  }
}

/**
 * Everything the header search shows for a query, in groups, and the same
 * results as one list for the arrow keys. With no query: recent projects.
 * @returns {{ groups: Array<{ id, label, results }>, flat: object[], words: string[] }}
 */
export function searchEverything({ query = '', items = [], manifest = null, projectId = null, limits = LIMITS } = {}) {
  const words = queryWords(query)
  let groups
  if (!words.length) {
    const recent = recentProjects(items)
    groups = recent.length ? [{ id: 'recent', label: 'Recent projects', results: recent }] : []
  } else {
    const guide = searchGuide(guideRecords(manifest, { projectId }), query, limits)
    groups = [
      { id: 'projects', label: GROUP_LABELS.projects, results: searchProjects(items, query, limits.projects) },
      { id: 'pages', label: GROUP_LABELS.pages, results: guide.pages },
      { id: 'guide', label: GROUP_LABELS.guide, results: guide.guide },
    ].filter((g) => g.results.length)
  }
  return { groups, flat: groups.flatMap((g) => g.results), words }
}

/** The project open at an address, or null. */
export function projectIdAt(pathname) {
  const m = /^\/sprints\/([^/]+)/.exec(String(pathname ?? ''))
  return m ? decodeURIComponent(m[1]) : null
}


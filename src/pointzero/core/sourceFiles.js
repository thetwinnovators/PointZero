// src/pointzero/core/sourceFiles.js — which uploaded file an item came from,
// and every item that came from a file (user, 2026-12-10: "link any artifacts
// to any of the documents attached to the project ... then add a link to the
// documents card that opens a modal that shows which information is connected
// to the document").
//
// A link is only what was recorded when the item was drafted: the model names
// the file numbers it drew on ([F1], [F2]) and only numbers of files that were
// sent are kept. Nothing is matched or guessed afterwards, so an item drafted
// before this, or written by a person, has no link.

import { SECTIONS, entries, entryTitle } from './discovery.js'
import { register, isPending } from './hypotheses.js'
import { PILLAR_NAMES } from './pillars.js'
import { fileNotes } from './fileKnowledge.js'

/**
 * The files whose notes go into a prompt, in the order fileKnowledgeFacts
 * numbers them: [{ id, attachmentId, name, n: null }] (attachmentId too, the
 * shape the client drafts' passages have).
 */
export function noteRefs(projectId) {
  return fileNotes(projectId).map((f) => ({ id: f.id ?? null, attachmentId: f.id ?? null, name: f.name, n: null }))
}

/**
 * The files an answer names, as file records: "F2", 2 and "2" all name the
 * second file sent. Numbers that were not sent are dropped; at most 6.
 */
export function pickFiles(list, files = []) {
  const nums = (Array.isArray(list) ? list : [list]).map((v) => Number(String(v ?? '').trim().replace(/^\[?F/i, '').replace(/\]$/, '')))
  const out = []
  const seen = new Set()
  for (const n of nums) {
    if (!Number.isInteger(n) || n < 1 || n > files.length) continue
    const f = files[n - 1]
    const id = f.id ?? f.attachmentId ?? null
    const key = `${id ?? f.name}:${f.n ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ id, name: f.name, n: Number.isInteger(f.n) ? f.n : null })
  }
  return out.slice(0, 6)
}

/** One item with its `files` read: the model's numbers become file records, or the field goes. */
function withFiles(x, files) {
  if (!x || typeof x !== 'object') return x
  const picked = pickFiles(x.files, files)
  const rest = { ...x }
  delete rest.files
  return picked.length ? { ...rest, files: picked } : rest
}

/** An analysis stage's output with the files each part names, for stages 1 to 3. */
export function withSourceFiles(key, data, files = []) {
  if (data == null) return data
  if (key === 'stage1') return withFiles(data, files)
  if (key === 'stage2' || key === 'stage3') return Array.isArray(data) ? data.map((x) => withFiles(x, files)) : data
  return data
}

/** The file records on an item, if any. */
export const filesOf = (x) => (Array.isArray(x?.files) ? x.files : Array.isArray(x?.basis?.files) ? x.basis.files : [])

const sameFile = (f, a) => (f?.id && a?.id ? f.id === a.id : String(f?.name ?? '').toLowerCase() === String(a?.name ?? '').toLowerCase())
const cut = (t, n = 140) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s }

/** Where each kind lives: [tab, sub-tab], and the anchor that "Show me" finds it by. */
const SECTION_PART = {
  canvas: ['business', 'canvas'], operations: ['business', 'operations'], stakeholders: ['business', 'stakeholders'],
  valueProp: ['ideate', 'value'], personas: ['research', 'personas'], intents: ['research', 'intents'],
  journeys: ['define', 'journeys'], heuristics: ['research', 'review'], questions: ['validate', 'plan'],
}

/** The order groups are listed in: by stage, then the decision. */
const ORDER = ['stage1', 'canvas', 'operations', 'stakeholders', 'journeys', 'stage2', 'personas', 'intents', 'heuristics', 'stage3', 'valueProp', 'hypotheses', 'questions', 'evidence']

/**
 * Everything in a project that came from one file, grouped by kind in stage
 * order: [{ key, title, items: [{ id, text, pending, phase, part, anchor, entity }] }].
 * Evidence counts when its source file has the file's name.
 */
export function connectedTo(item, attachment) {
  if (!item || !attachment) return []
  const groups = {}
  const add = (key, title, entry) => { (groups[key] ??= { key, title, items: [] }).items.push(entry) }
  const s1 = item.stage1
  if (s1 && typeof s1 === 'object' && filesOf(s1).some((f) => sameFile(f, attachment))) {
    add('stage1', 'Problem framing', { id: 'stage1', text: cut(s1.what ?? s1.who?.primary ?? 'Problem framing'), pending: false, phase: 'define', part: 'problem', anchor: 'define.framing', entity: null })
  }
  for (const p of Array.isArray(item.stage2) ? item.stage2 : []) {
    if (filesOf(p).some((f) => sameFile(f, attachment))) add('stage2', 'Pain points', { id: p.id, text: cut(p.title), pending: false, phase: 'define', part: 'pains', anchor: 'analyse.ideation.note', entity: p.id })
  }
  for (const c of Array.isArray(item.stage3) ? item.stage3 : []) {
    if (filesOf(c).some((f) => sameFile(f, attachment))) add('stage3', 'Solution concepts', { id: c.id, text: cut(c.title), pending: false, phase: 'ideate', part: 'concepts', anchor: 'analyse.ideation.solution', entity: c.id })
  }
  for (const [key, sec] of Object.entries(SECTIONS)) {
    const [phase, part] = SECTION_PART[key] ?? [sec.phase, null]
    for (const e of entries(item, key)) {
      if (e.review === 'rejected' || !filesOf(e).some((f) => sameFile(f, attachment))) continue
      add(key, sec.title, { id: e.id, text: cut(entryTitle(item, e)), pending: isPending(e), phase, part, anchor: 'discovery.entry', entity: e.id })
    }
  }
  for (const h of register(item)) {
    if (h.review === 'rejected' || !filesOf(h).some((f) => sameFile(f, attachment))) continue
    add('hypotheses', 'Hypotheses', { id: h.id, text: cut(h.statement), pending: isPending(h), phase: 'validate', part: 'register', anchor: 'validate.hypothesis', entity: h.id })
  }
  const pillars = item.stage5?.pillars ?? {}
  for (const p of PILLAR_NAMES) {
    for (const e of Array.isArray(pillars[p]?.evidence) ? pillars[p].evidence : []) {
      if (!e?.sourceFile || e.rejectedAt || e.excludedAt || !sameFile({ name: e.sourceFile }, { name: attachment.name })) continue
      add('evidence', 'Evidence', { id: e.id, text: cut(`${p}: ${e.claim ?? e.detail ?? ''}`), pending: false, phase: 'decide', part: 'decision', anchor: 'decide.evidence.row', entity: e.id })
    }
  }
  return ORDER.filter((k) => groups[k]).map((k) => groups[k])
}

/** How many items came from the file. */
export const connectedCount = (item, attachment) => connectedTo(item, attachment).reduce((n, g) => n + g.items.length, 0)

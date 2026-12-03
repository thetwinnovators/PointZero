// src/pointzero/core/pathTemplates.js — your own path templates (One Start,
// Curated Path update CP-18; phase P5).
//
// Save a path as a template ("My client prep path") and use it as a preset
// next time. Templates are kept in this browser, like your other settings,
// and are shared as a small JSON file: Export writes it, Import reads one.
// Only output keys from the catalog, depths and orders are kept: a template
// holds no project text.

import { outputOf, DEPTHS } from './outputs.js'

export const TEMPLATES_KEY = 'pz_path_templates'
export const MAX_TEMPLATES = 30
const FILE_MARK = 'pointzero-path-templates'
const DEPTH_KEYS = new Set(DEPTHS.map((d) => d.key))

const str = (v) => (typeof v === 'string' ? v : '')

/** A selection entry kept as { key, depth?, skip? }, or null when it is not a catalog output. */
function cleanEntry(s) {
  const key = typeof s === 'string' ? s : s?.key
  if (!outputOf(key)) return null
  const out = { key }
  if (DEPTH_KEYS.has(s?.depth)) out.depth = s.depth
  if (s?.skip === true) out.skip = true
  return out
}

/** A template made safe to store: a name, catalog outputs only. Returns { template } or { error }. */
export function cleanTemplate(t, { at = new Date().toISOString() } = {}) {
  const name = str(t?.name).trim().replace(/\s+/g, ' ').slice(0, 60)
  if (!name) return { error: 'Give the template a name.' }
  const selection = (Array.isArray(t?.selection) ? t.selection : []).map(cleanEntry).filter(Boolean)
  if (!selection.length) return { error: 'A template needs at least one output.' }
  const order = (Array.isArray(t?.order) ? t.order : []).filter((k) => outputOf(k))
  const settings = Object.fromEntries(Object.entries(t?.settings && typeof t.settings === 'object' ? t.settings : {})
    .filter(([k]) => outputOf(k))
    .map(([k, v]) => [k, { ...(DEPTH_KEYS.has(v?.depth) ? { depth: v.depth } : {}), ...(v?.skip === true ? { skip: true } : {}) }]))
  const id = str(t?.id) || `tpl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  return { template: { id, name, selection, order, settings, createdAt: str(t?.createdAt) || at } }
}

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(TEMPLATES_KEY) ?? '[]')
    return Array.isArray(v) ? v.map((t) => cleanTemplate(t).template).filter(Boolean) : []
  } catch { return [] }
}
function write(list) {
  try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list)); return true } catch { return false }
}

/** Your templates, newest first. */
export const loadTemplates = () => read().sort((a, b) => str(b.createdAt).localeCompare(str(a.createdAt)))

/**
 * Save a template. A template with the same name (ignoring case) is replaced.
 * Returns { template, replaced } or { error }.
 */
export function saveTemplate(t) {
  const r = cleanTemplate(t)
  if (r.error) return r
  const list = read()
  const same = list.find((x) => x.name.toLowerCase() === r.template.name.toLowerCase())
  if (!same && list.length >= MAX_TEMPLATES) return { error: `You can keep up to ${MAX_TEMPLATES} templates. Delete one first.` }
  const template = same ? { ...r.template, id: same.id } : r.template
  const next = [...list.filter((x) => x.id !== template.id), template]
  if (!write(next)) return { error: 'This browser would not store the template (storage is blocked or full).' }
  return { template, replaced: !!same }
}

export function deleteTemplate(id) {
  write(read().filter((x) => x.id !== id))
}

/** The templates as a file to share. */
export function exportTemplates(list = loadTemplates()) {
  return JSON.stringify({ [FILE_MARK]: 1, templates: list.map(({ name, selection, order, settings }) => ({ name, selection, order, settings })) }, null, 2)
}

/**
 * Read a shared file. Templates whose name you already use are skipped, not
 * overwritten. Returns { added, skipped, error }.
 */
export function importTemplates(text) {
  let data
  try { data = JSON.parse(str(text)) } catch { return { added: 0, skipped: 0, error: 'This is not a PointZero templates file.' } }
  if (!data || data[FILE_MARK] !== 1 || !Array.isArray(data.templates)) return { added: 0, skipped: 0, error: 'This is not a PointZero templates file.' }
  const list = read()
  const names = new Set(list.map((x) => x.name.toLowerCase()))
  let added = 0, skipped = 0
  for (const raw of data.templates) {
    const r = cleanTemplate({ ...raw, id: undefined, createdAt: undefined })
    if (r.error || names.has(r.template.name.toLowerCase()) || list.length >= MAX_TEMPLATES) { skipped++; continue }
    list.push(r.template); names.add(r.template.name.toLowerCase()); added++
  }
  if (added && !write(list)) return { added: 0, skipped: data.templates.length, error: 'This browser would not store the templates.' }
  return { added, skipped, error: null }
}

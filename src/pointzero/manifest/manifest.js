// src/pointzero/manifest/manifest.js — the app manifest (Copilot update §2).
//
// Every page, component, concept and rule is described once, in a *.pz.json
// file next to the code it describes (AW-2). This module merges those files
// and checks them. It is pure, so the app (manifest/index.js, at build time
// through import.meta.glob) and the CI gate (scripts/pointzero/
// check-manifest.mjs, in Node) run the same code.
//
// Component ids are the anchors in the UI: an element with
// data-pz-id="home.composer.start" is described by the component entry with
// that id. Ids never change meaning; a rename keeps the old id as an alias
// (AW-1).
//
// File shape (every key optional):
//   { "pages":      [{ id, title, route, purpose, phase, prerequisites? }],
//     "components": [{ id, label, description, does, affects?, appearsOn, terms?, help, explain, aliases?, reveal?, demoRoute? }],
//     "concepts":   [{ id, term, definition, examples? }],
//     "rules":      [{ id, title, explanation }],
//     "actions":    [{ id, name, risk, gates, tests, ... }],     (Phase 5)
//     "tasks":      [{ id, title, intro, inputs, steps }] }       (Do it for me, 5c)
//
// A task's inputs are the clarify-first checklist (CF-1): { id, label,
// required, question, why, options?, assume? }. Its steps are the plan:
// { id, label, does, why, anchor?, entity?, action?, gate?: { id, class:
// 'hard'|'soft'|'human' }, dependsOn?, optional?, when?, seconds? }.

export const KINDS = ['pages', 'components', 'concepts', 'rules', 'actions', 'shortcuts', 'tours', 'tasks']
export const GATE_CLASSES = ['hard', 'soft', 'human']
export const PHASES = ['Home', 'Define', 'Ideate', 'Analyse', 'Decide', 'Build', 'Settings', 'Review', 'Frame']
const ID = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/

const REQUIRED = {
  pages: ['title', 'route', 'purpose', 'phase'],
  components: ['label', 'description', 'does', 'help', 'explain'],
  concepts: ['term', 'definition'],
  rules: ['title', 'explanation'],
  actions: ['name'],
  shortcuts: ['keys', 'label', 'does'],
  tours: ['title', 'page', 'intro'],
  tasks: ['title', 'intro'],
}

const text = (v) => typeof v === 'string' && v.trim().length > 0

/**
 * Merge manifest files into one manifest.
 * @param {Record<string, object>} files  path → parsed *.pz.json
 * @returns {{ manifest: object, errors: string[] }}
 */
export function mergeManifest(files) {
  const manifest = Object.fromEntries(KINDS.map((k) => [k, []]))
  const errors = []
  const seen = new Map()

  for (const [path, data] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) { errors.push(`${path}: not a manifest object`); continue }
    for (const key of Object.keys(data)) if (!KINDS.includes(key)) errors.push(`${path}: unknown section "${key}"`)
    for (const kind of KINDS) {
      for (const entry of data[kind] ?? []) {
        const where = `${path}: ${kind} ${entry?.id ?? '(no id)'}`
        if (!text(entry?.id) || !ID.test(entry.id)) { errors.push(`${where}: id must look like "area.element"`); continue }
        if (seen.has(entry.id)) { errors.push(`${where}: id already used in ${seen.get(entry.id)}`); continue }
        seen.set(entry.id, path)
        for (const field of REQUIRED[kind]) if (!text(entry[field])) errors.push(`${where}: missing ${field}`)
        manifest[kind].push({ ...entry, source: path })
      }
    }
  }

  const pageIds = new Set(manifest.pages.map((p) => p.id))
  for (const p of manifest.pages) if (!PHASES.includes(p.phase)) errors.push(`${p.source}: pages ${p.id}: phase must be one of ${PHASES.join(', ')}`)
  for (const c of manifest.components) {
    if (!Array.isArray(c.appearsOn) || c.appearsOn.length === 0) errors.push(`${c.source}: components ${c.id}: appearsOn needs at least one page`)
    for (const p of c.appearsOn ?? []) if (!pageIds.has(p)) errors.push(`${c.source}: components ${c.id}: appearsOn names unknown page ${p}`)
  }
  const componentIds = new Set(manifest.components.flatMap((c) => [c.id, ...(c.aliases ?? [])]))
  for (const c of manifest.components) {
    // reveal: one click, or a list of clicks in order, that brings the control on screen.
    if (c.reveal && [].concat(c.reveal).some((r) => typeof r !== 'object' || !componentIds.has(r?.click))) errors.push(`${c.source}: components ${c.id}: reveal.click must name a described control`)
    // instead: where a passing or data-dependent control appears ({ anchor, when }).
    if (c.instead != null && (typeof c.instead !== 'object' || !componentIds.has(c.instead.anchor) || typeof c.instead.when !== 'string' || !c.instead.when.trim())) errors.push(`${c.source}: components ${c.id}: instead needs a described anchor and when`)
    // demoRoute: a sample that shows the control (Show me opens it when it is not on screen).
    if (c.demoRoute != null && (typeof c.demoRoute !== 'string' || !c.demoRoute.startsWith('/'))) errors.push(`${c.source}: components ${c.id}: demoRoute must be an app path such as /?sample=path`)
  }
  for (const t of manifest.tours) {
    if (!pageIds.has(t.page)) errors.push(`${t.source}: tours ${t.id}: unknown page ${t.page}`)
    if (!Array.isArray(t.steps) || t.steps.length < 2) errors.push(`${t.source}: tours ${t.id}: a tour needs at least two steps`)
    for (const [i, st] of (t.steps ?? []).entries()) {
      if (!componentIds.has(st?.anchor)) errors.push(`${t.source}: tours ${t.id}: step ${i + 1} points at ${st?.anchor}, which no control describes`)
      if (!text(st?.text)) errors.push(`${t.source}: tours ${t.id}: step ${i + 1} has no text`)
    }
  }
  const actionIds = new Set(manifest.actions.map((a) => a.id))
  for (const t of manifest.tasks) {
    const where = `${t.source}: tasks ${t.id}`
    if (!Array.isArray(t.inputs) || !t.inputs.length) errors.push(`${where}: needs its inputs (the clarify-first checklist)`)
    for (const i of t.inputs ?? []) {
      for (const f of ['id', 'label', 'question', 'why']) if (!text(i?.[f])) errors.push(`${where}: input ${i?.id ?? '?'} is missing ${f}`)
    }
    if (!Array.isArray(t.steps) || t.steps.length < 2) errors.push(`${where}: a task needs at least two steps`)
    const before = new Set()
    for (const st of t.steps ?? []) {
      for (const f of ['id', 'label', 'does', 'why']) if (!text(st?.[f])) errors.push(`${where}: step ${st?.id ?? '?'} is missing ${f}`)
      if (st?.anchor && !componentIds.has(st.anchor)) errors.push(`${where}: step ${st.id} points at ${st.anchor}, which no control describes`)
      if (st?.action && !actionIds.has(st.action)) errors.push(`${where}: step ${st.id} names unknown action ${st.action}`)
      if (st?.gate && (!text(st.gate.id) || !GATE_CLASSES.includes(st.gate.class))) errors.push(`${where}: step ${st.id}: a gate needs an id and a class (${GATE_CLASSES.join(', ')})`)
      for (const d of st?.dependsOn ?? []) if (!before.has(d)) errors.push(`${where}: step ${st.id} depends on ${d}, which is not an earlier step`)
      before.add(st?.id)
    }
  }
  for (const a of manifest.actions) {
    if (!['low', 'medium', 'high'].includes(a.risk)) errors.push(`${a.source}: actions ${a.id}: risk must be low, medium or high`)
    if (!Array.isArray(a.gates)) errors.push(`${a.source}: actions ${a.id}: gates must be declared (an empty list is allowed)`)
    if (!Array.isArray(a.tests) || a.tests.length === 0) errors.push(`${a.source}: actions ${a.id}: needs at least one test`)
  }
  return { manifest, errors }
}

/**
 * Compare the manifest with the anchors found in the code (AW-3 b and c).
 * @param {object} manifest
 * @param {Map<string, string[]>} anchors  anchor id → files it appears in
 * @returns {string[]}
 */
export function checkAnchors(manifest, anchors) {
  const errors = []
  const described = new Map()
  for (const c of manifest.components) {
    described.set(c.id, c)
    for (const alias of c.aliases ?? []) described.set(alias, c)
  }
  for (const [id, files] of anchors) {
    if (!described.has(id)) errors.push(`anchor "${id}" (${files.join(', ')}) has no manifest entry`)
  }
  for (const c of manifest.components) {
    if (![c.id, ...(c.aliases ?? [])].some((id) => anchors.has(id))) errors.push(`${c.source}: components ${c.id}: no element in the code carries this anchor`)
  }
  return errors
}

/** Anchor ids written as string literals in a source file. */
export function anchorsIn(source) {
  // data-pz-id="…" and pzId="…" on elements; pzId: '…' on library menu items
  // and backdropPzId="…" on context menus (rollout, 2026-12-09).
  return [...source.matchAll(/(?:data-pz-id|\bpzId|PzId)\s*[=:]\s*["']([^"']+)["']/g)].map((m) => m[1])
}

/** Lookups for the running app. */
export function indexManifest(manifest) {
  const byId = new Map()
  for (const kind of KINDS) for (const e of manifest[kind]) byId.set(e.id, e)
  for (const c of manifest.components) for (const a of c.aliases ?? []) byId.set(a, c)
  return (id) => byId.get(id) ?? null
}

// ── Versions and change logs (AW-4) ─────────────────────────────────────────

const strip = ({ source, ...rest }) => rest  // eslint-disable-line no-unused-vars

/** The manifest without file paths, in a stable order: what a release ships. */
export function snapshotManifest(manifest) {
  return Object.fromEntries(KINDS.map((k) => [k, [...(manifest[k] ?? [])].map(strip).sort((a, b) => a.id.localeCompare(b.id))]))
}

/** A short version id: a hash of the snapshot. Same manifest, same version. */
export function manifestVersion(manifest) {
  const text = JSON.stringify(snapshotManifest(manifest))
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(16).padStart(8, '0')
}

/**
 * What changed between two manifests: added, removed, changed, and renamed
 * (an entry whose aliases name an id the old manifest had).
 * @returns {{ added: object[], removed: object[], changed: Array<{ id, fields: string[] }>, renamed: Array<{ from, to }> }}
 */
export function diffManifests(before, after) {
  const all = (m) => new Map(KINDS.flatMap((k) => (m?.[k] ?? []).map((e) => [e.id, { ...strip(e), kind: k }])))
  const a = all(before), b = all(after)
  const renamed = []
  for (const [id, e] of b) for (const alias of e.aliases ?? []) if (a.has(alias) && !b.has(alias)) renamed.push({ from: alias, to: id })
  const renamedFrom = new Set(renamed.map((r) => r.from)), renamedTo = new Set(renamed.map((r) => r.to))
  const added = [...b.values()].filter((e) => !a.has(e.id) && !renamedTo.has(e.id))
  const removed = [...a.values()].filter((e) => !b.has(e.id) && !renamedFrom.has(e.id))
  const changed = []
  for (const [id, e] of b) {
    const old = a.get(id)
    if (!old) continue
    const fields = [...new Set([...Object.keys(old), ...Object.keys(e)])].filter((f) => JSON.stringify(old[f]) !== JSON.stringify(e[f]))
    if (fields.length) changed.push({ id, fields })
  }
  return { added, removed, changed, renamed }
}

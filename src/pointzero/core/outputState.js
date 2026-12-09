// src/pointzero/core/outputState.js — where each output on a path stands
// (One Start, Curated Path update §3.6–3.7, CP-13 and CP-14; phase P4). Pure.
//
// An output's status is derived from the project as it is now, never kept as
// state of its own: not started, in progress, done, needs review, or stale.
// Stale needs one stored thing, `outputStatus`: for each output that has
// content, a fingerprint of that content and of each output it was made from,
// taken when it was made. When an input's fingerprint no longer matches, the
// output was built on something that has since changed: "Stale: regenerate?".
// Making the output again (or editing it) takes a new fingerprint; "Keep as
// it is" takes one of the inputs without changing the output.
//
// A project made before paths gets a derived path (§7 test 12): the preset
// for its type plus every output that already has content. Nothing is
// written until you change the path.

import { CATALOG, outputOf, presetOf } from './outputs.js'
import { buildPath, pathPlanOf } from './pathBuilder.js'
import { SECTIONS, entries } from './discovery.js'
import { register, isPending } from './hypotheses.js'
import { openItems } from './review.js'
import { projectTypeOf } from './questionnaire.js'
import { isClientProject } from './clientDiscovery.js'
import { stageStates } from './sprintFlow.js'

// ── Content and fingerprints ────────────────────────────────────────────────

/** Bookkeeping on an entry that is not its content: changing it changes nothing downstream. */
const META = new Set(['createdAt', 'updatedAt', 'history', 'review', 'origin', 'model', 'editedByYou', 'at', 'by', 'sources', 'statusHistory'])
const project = (list) => (Array.isArray(list) ? list : []).map((e) => (e && typeof e === 'object'
  ? Object.fromEntries(Object.entries(e).filter(([k]) => !META.has(k)))
  : e))

const sectionList = (item, ref) => {
  if (ref === 'hypotheses') return register(item)
  if (SECTIONS[ref]) return entries(item, ref)
  return []
}

/** The content an output consists of, or null. */
export function contentOf(item, key) {
  const o = outputOf(key)
  if (!o || !item) return null
  const { kind, ref } = o.makes
  if (kind === 'stage') {
    const v = item[ref]
    if (v == null) return null
    // The scorecard without its evidence: evidence is its own output.
    if (ref === 'stage5' && v.pillars) {
      return { ...v, pillars: Object.fromEntries(Object.entries(v.pillars).map(([n, p]) => [n, p && typeof p === 'object' ? { ...p, evidence: undefined } : p])) }
    }
    return v
  }
  if (kind === 'research') {
    const pillars = item.stage5?.pillars ?? {}
    const ev = Object.entries(pillars).flatMap(([n, p]) => (Array.isArray(p?.evidence) ? p.evidence.map((e) => ({ pillar: n, ...e })) : []))
    return ev.length ? ev : null
  }
  if (kind === 'generator') return typeof item[ref] === 'string' && item[ref].trim() ? item[ref].trim() : null
  if (kind === 'section') {
    if (ref === 'clientProfile') {
      const profile = item.clientProfile && typeof item.clientProfile === 'object' ? item.clientProfile : {}
      return { profile, known: item.knownUnknown ?? null }
    }
    return project(sectionList(item, ref))
  }
  if (kind === 'view' && ref === 'personas.empathy') return project(entries(item, 'personas'))
  return null
}

/** True when there is something in it. */
export function filled(v) {
  if (v == null) return false
  if (typeof v === 'string') return v.trim().length > 0
  if (typeof v === 'number' || typeof v === 'boolean') return true
  if (Array.isArray(v)) return v.some(filled)
  if (typeof v === 'object') return Object.values(v).some(filled)
  return false
}

/** JSON with sorted keys, so the same content always reads the same. */
function stable(v) {
  if (v === undefined) return 'null'
  if (v == null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
}

/** A short fingerprint (FNV-1a, 32 bits): equal content, equal fingerprint. */
export function fingerprint(v) {
  const s = stable(v)
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** The fingerprint of an output's content now, or null when it has none. */
export function fingerprintOf(item, key) {
  const c = contentOf(item, key)
  return filled(c) ? fingerprint(c) : null
}

// ── outputStatus: what each output was made from ───────────────────────────

/**
 * The `outputStatus` to store: a record for every output with content. A
 * record is kept while the output's own content is unchanged, so a changed
 * input stays visible; a changed output (made again, or edited) gets a new
 * record of what it was made from now.
 */
export function recordOutputs(item, { at = new Date().toISOString() } = {}) {
  const prev = item?.outputStatus && typeof item.outputStatus === 'object' ? item.outputStatus : {}
  const next = {}
  for (const o of CATALOG) {
    const hash = fingerprintOf(item, o.key)
    if (!hash) continue
    const old = prev[o.key]
    next[o.key] = old && old.hash === hash
      ? old
      : { hash, inputs: Object.fromEntries(o.needs.map((n) => [n, fingerprintOf(item, n)])), at }
  }
  return next
}

/** The item with its `outputStatus` brought up to date (the same object when nothing changed). */
export function withOutputStatus(item, opts) {
  if (!item || typeof item !== 'object') return item
  const next = recordOutputs(item, opts)
  return stable(next) === stable(item.outputStatus ?? {}) ? item : { ...item, outputStatus: next }
}

/** "Keep as it is": the output stays, and its inputs as they are now count as what it was made from. */
export function keepAsIs(item, key, { at = new Date().toISOString() } = {}) {
  const o = outputOf(key)
  const rec = item?.outputStatus?.[key]
  if (!o || !rec) return item
  const inputs = Object.fromEntries(o.needs.map((n) => [n, fingerprintOf(item, n)]))
  return { ...item, outputStatus: { ...item.outputStatus, [key]: { ...rec, inputs, keptAt: at } } }
}

/**
 * Why an output is stale, or null: an input changed since it was made, or an
 * input is itself stale. `{ key, by, upstream }`, where `by` is the input.
 */
export function staleBecause(item, key, seen = new Set()) {
  const o = outputOf(key)
  const rec = item?.outputStatus?.[key]
  if (!o || !rec || seen.has(key)) return null
  seen.add(key)
  for (const n of o.needs) {
    if (!(n in (rec.inputs ?? {}))) continue
    if (rec.inputs[n] !== fingerprintOf(item, n)) return { key, by: n, upstream: false }
  }
  for (const n of o.needs) {
    if (fingerprintOf(item, n) && staleBecause(item, n, seen)) return { key, by: n, upstream: true }
  }
  return null
}

// ── The path a project has ─────────────────────────────────────────────────

const PRESET_FOR = { client: 'clientMeeting', idea: 'shouldIBuild', mixed: 'understandUsers' }

/** For a project made before paths: its type's preset plus every output it already holds. */
export function derivedSelection(item) {
  const type = projectTypeOf(item)
  const preset = presetOf(PRESET_FOR[type] ?? 'shouldIBuild')?.outputs ?? []
  const held = CATALOG.filter((o) => fingerprintOf(item, o.key)).map((o) => o.key)
  return [...new Set([...preset, ...held])]
}

/** The path this project follows: the saved one, or one derived from what it holds (§7 test 12). */
export function planOf(item) {
  if (Array.isArray(item?.pathPlan?.steps)) return item.pathPlan
  return { ...pathPlanOf(buildPath(derivedSelection(item)), { by: 'pointzero', change: 'derived from what the project already holds', at: item?.createdAt ?? item?.updatedAt ?? null }), derived: true }
}

/** The selection a path was built from: chosen outputs with their settings (auto-added ones come back on their own). */
export function selectionOf(item) {
  const plan = planOf(item)
  if (Array.isArray(item?.desiredOutputs) && item.desiredOutputs.length && !plan.derived) return item.desiredOutputs
  return plan.steps.filter((s) => !s.autoAdded).map((s) => ({ key: s.key, depth: s.depth, skip: s.skip }))
}

// ── Status ─────────────────────────────────────────────────────────────────

export const STATUS = {
  'not-started': { label: 'Not started' },
  'in-progress': { label: 'In progress' },
  done: { label: 'Done' },
  'needs-review': { label: 'Needs review' },
  stale: { label: 'Stale' },
}

/** Where an output is shown in this kind of project: a phase, or null (not shown here yet). */
export function homeOf(item, key) {
  const o = outputOf(key)
  if (!o) return null
  const { kind, ref } = o.makes
  if (isClientProject(item)) {
    if (kind === 'section') return ref === 'clientProfile' ? 'frame' : ref === 'hypotheses' ? 'validate' : SECTIONS[ref]?.phase ?? null
    // The empathy map is on each persona, in Business & users (user, 2026-12-08).
    if (kind === 'view') return 'business'
    // The idea phases are tabs on a client project whose path needs them (user,
    // 2026-12-07): the framing and the discovery questions in Problem definition the
    // problem, the analysis outputs in Analyse, Decide and Build.
    if (kind === 'stage' && ref === 'stage1') return 'define'
    // The user interview is in CX & UX research (user, 2026-12-08).
    if (kind === 'generator' && ref === 'followUpQuestions') return 'research'
  }
  // An idea project has no CX & UX research: the interview, with the personas
  // and their empathy maps, is in Research (user, 2026-12-08).
  if (!isClientProject(item) && (kind === 'view' || (kind === 'section' && ref === 'personas'))) return 'research'
  if (kind === 'stage') return ref === 'stage5' ? 'decide' : 'analyse'
  if (kind === 'research') return 'decide'
  if (kind === 'generator') return { followUpQuestions: 'research', competitiveResearch: 'analyse', prdNotes: 'build', buildKit: 'build' }[ref] ?? null
  return null
}

/**
 * The outputs this project uses: every step on its path that is not skipped,
 * plus anything it already holds, so curating never hides work (user,
 * 2026-12-07: "curate the tabs and customize the sub tabs to the user's
 * intentions"). Edit path under Outputs adds or removes them.
 */
export function outputsInUse(item) {
  const plan = planOf(item)
  // A project with no path of its own keeps everything (user, 2026-12-06).
  if (plan.derived) return new Set(CATALOG.map((o) => o.key))
  return new Set([
    ...plan.steps.filter((s) => !s.skip).map((s) => s.key),
    ...CATALOG.filter((o) => fingerprintOf(item, o.key)).map((o) => o.key),
  ])
}

/** The phases the outputs in use are shown in. */
export const phasesInUse = (item) => new Set([...outputsInUse(item)].map((k) => homeOf(item, k)).filter(Boolean))

/**
 * A client's CX & UX research phase holds only the user interview: none of
 * its CX & UX outputs is on the path, so the tab is called Research (user,
 * 2026-12-08).
 */
export function researchOnlyInterview(item) {
  const here = [...outputsInUse(item)].filter((k) => homeOf(item, k) === 'research')
  return here.length > 0 && here.every((k) => k === 'interviewGuide')
}
export const RESEARCH_ONLY = { label: 'Research', purpose: 'The user interview: the questions, and the answers from the people who have the problem.' }

/**
 * A phase's sub-tabs, curated: the ones whose outputs are in use, in their
 * order. `outputs` maps a tab's value to its output keys; a tab with none is
 * always kept. All of them when none is in use, so a phase is never empty.
 */
export function curatedTabs(item, tabs, outputs) {
  const used = outputsInUse(item)
  const kept = tabs.filter((t) => !outputs[t.value]?.length || outputs[t.value].some((k) => used.has(k)))
  return kept.length ? kept : tabs
}

const pendingIn = (item, o) => {
  const { kind, ref } = o.makes
  if (kind === 'section') return sectionList(item, ref).filter(isPending).length
  if (kind === 'view') return entries(item, 'personas').filter(isPending).length
  return openItems(item).filter((x) => x.target === ref).length
}

/**
 * One output's status, with a plain note. `env` says what is happening now:
 * { running, generating } (the analysis, a document being written).
 */
export function statusOf(item, key, env = {}) {
  const o = outputOf(key)
  if (!o) return null
  const { kind, ref } = o.makes
  if (o.ready === false) return { status: 'not-started', note: 'Not built yet in PointZero. It is listed so the path is complete.' }
  const running = env.running || item?.status === 'running'
  if (kind === 'stage' && running && stageStates(item, { running }).find((s) => s.key === ref)?.state === 'running') return { status: 'in-progress', note: 'Being made now.' }
  if (kind === 'generator' && env.generating === ref) return { status: 'in-progress', note: 'Being written now.' }
  if (!fingerprintOf(item, key)) return { status: 'not-started', note: null }
  const why = staleBecause(item, key)
  if (why) {
    const by = outputOf(why.by).name
    return { status: 'stale', by: why.by, note: why.upstream ? `${by} is out of date, and this was made from it. Regenerate?` : `${by} changed after this was made. Regenerate?` }
  }
  const pending = pendingIn(item, o)
  if (pending) return { status: 'needs-review', note: `${pending} ${pending === 1 ? 'draft waits' : 'drafts wait'} for your review.` }
  return { status: 'done', note: null }
}

/**
 * The Outputs panel's rows (CP-13): every step on the path, in order,
 * with its status, where it is shown, and whether you chose it or it was
 * added because another output needs it.
 */
export function outputRows(item, env = {}) {
  const plan = planOf(item)
  return plan.steps.map((s) => ({
    key: s.key, name: s.name, skip: !!s.skip, autoAdded: !!s.autoAdded, reason: s.reason ?? null,
    home: homeOf(item, s.key), kind: outputOf(s.key)?.makes.kind, ref: outputOf(s.key)?.makes.ref,
    ...statusOf(item, s.key, env),
  }))
}

/** Counts per status, for the panel's button ("Outputs: 3/5 done", read as "3 of 5 done"). */
export function outputCounts(item, env = {}) {
  const rows = outputRows(item, env).filter((r) => !r.skip)
  const by = (st) => rows.filter((r) => r.status === st).length
  return { total: rows.length, done: by('done'), stale: by('stale'), review: by('needs-review'), notStarted: by('not-started') }
}

/**
 * A changed path, mid-project (CP-14): the new plan as a new version, with
 * what changed. Outputs already made stay as they are (nothing is deleted,
 * also for a removed output); only steps that are new are "not started".
 */
export function changePath(item, selection, { order = [], settings = {}, at = new Date().toISOString(), by = 'you' } = {}) {
  const before = planOf(item)
  const path = buildPath(selection, { order, settings })
  const was = new Set(before.steps.map((s) => s.key))
  const now = new Set(path.steps.map((s) => s.key))
  const added = path.steps.map((s) => s.key).filter((k) => !was.has(k))
  const removed = before.steps.map((s) => s.key).filter((k) => !now.has(k))
  const what = [added.length && `added ${added.map((k) => outputOf(k).name).join(', ')}`, removed.length && `removed ${removed.map((k) => outputOf(k).name).join(', ')}`].filter(Boolean).join('; ')
  const pathPlan = pathPlanOf(path, { order, settings, previous: before.derived ? null : before, by, change: what || 'changed the steps', at })
  const keep = added.filter((k) => fingerprintOf(item, k))     // added back: it still has its content
  return {
    item: { ...item, desiredOutputs: selection, pathPlan, updatedAt: at },
    added, removed, kept: keep,
    newSteps: added.filter((k) => !fingerprintOf(item, k)),
  }
}

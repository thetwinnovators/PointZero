// src/pointzero/core/pathBuilder.js — "Your path" (One Start, Curated Path
// update §3.4, CP-5, CP-7; phase P1): from the outputs a person chose, code
// adds what they need, orders the steps, and estimates time and model runs.
// Deterministic: the same choices give the same path, whatever order they
// were given in (§7 test 3). The model may propose a selection and wording;
// it never decides dependencies, order or estimates (invariant 1). Pure.
//
// A selection is a list of output keys, or of { key, depth, skip }. `order`
// is the person's preferred order of keys (from reordering); it is honoured
// wherever the dependencies allow, and the catalog order breaks the rest.

import { CATALOG, DEPTHS, DEFAULT_DEPTH, outputOf } from './outputs.js'

const INDEX = Object.fromEntries(CATALOG.map((o, i) => [o.key, i]))
const FACTOR = Object.fromEntries(DEPTHS.map((d) => [d.key, d.factor]))
const byCatalog = (a, b) => INDEX[a] - INDEX[b]
const list = (keys) => keys.map((k) => outputOf(k).name)
const and = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** { key → { depth, skip } } from a selection (undefined where it says nothing), unknown keys set aside. */
export function normalize(selection) {
  const chosen = new Map()
  const ignored = []
  for (const s of Array.isArray(selection) ? selection : []) {
    const key = typeof s === 'string' ? s : s?.key
    if (!outputOf(key)) { ignored.push(String(key)); continue }
    // Only what the selection says; the rest comes from `settings` or the defaults.
    chosen.set(key, { depth: FACTOR[s?.depth] ? s.depth : undefined, skip: s?.skip === undefined ? undefined : !!s.skip })
  }
  return { chosen, ignored }
}

/** Everything `key` needs, directly or through others, in catalog order. */
export function prerequisitesOf(key) {
  const out = new Set()
  const walk = (k) => { for (const n of outputOf(k)?.needs ?? []) if (!out.has(n)) { out.add(n); walk(n) } }
  walk(key)
  return [...out].sort(byCatalog)
}

/** Every output in `keys` that needs `key`, directly or through others. */
export function dependentsOf(key, keys) {
  return [...keys].filter((k) => k !== key && prerequisitesOf(k).includes(key)).sort(byCatalog)
}

/**
 * The path for a selection.
 *   steps          ordered: n, key, name, why, depth, minutes, runs, skip,
 *                  autoAdded (+ reason), blockedBy (skipped prerequisites),
 *                  warning (an input the output reads is missing), ready
 *   totals         { minutes, runs, steps } for the steps that will run
 *   alsoAvailable  every catalog output not in the path ("Nothing is hidden")
 *   stages         the analysis stages the path needs, stage1…stage6 (CP-8)
 *   verdict        whether the path gives an idea verdict (CP-11)
 *   ignored        keys that are not in the catalog
 */
export function buildPath(selection, { order = [], item = null, settings = {} } = {}) {
  const { chosen, ignored } = normalize(selection)

  // Prerequisites: added once, with who asked for them.
  const requested = new Map()
  for (const key of [...chosen.keys()].sort(byCatalog)) {
    for (const p of prerequisitesOf(key)) {
      if (chosen.has(p)) continue
      if (!requested.has(p)) requested.set(p, [])
      requested.get(p).push(key)
    }
  }
  const keys = new Set([...chosen.keys(), ...requested.keys()])

  // Order: a step comes after everything it needs; among the steps that are
  // ready, the person's order first, then the catalog's. A prerequisite
  // ranks as early as the earliest step that needs it, so moving a step up
  // brings what it needs up with it.
  const own = (k) => { const i = order.indexOf(k); return i === -1 ? order.length + INDEX[k] : i }
  const rank = (k) => Math.min(own(k), ...dependentsOf(k, keys).map(own))
  const placed = []
  const done = new Set()
  while (placed.length < keys.size) {
    const ready = [...keys].filter((k) => !done.has(k) && outputOf(k).needs.every((n) => done.has(n) || !keys.has(n)))
    ready.sort((a, b) => rank(a) - rank(b) || byCatalog(a, b))
    placed.push(ready[0])
    done.add(ready[0])
  }

  // Depth and "skip for now" for a step that was added for another one come
  // from `settings` ({ key: { depth, skip } }), so it stays marked as added.
  const setting = (k) => {
    const c = chosen.get(k) ?? {}
    return { depth: c.depth ?? settings[k]?.depth, skip: c.skip ?? settings[k]?.skip ?? false }
  }
  const skipped = new Set(placed.filter((k) => setting(k).skip))
  const steps = placed.map((key, i) => {
    const o = outputOf(key)
    const c = chosen.get(key)
    const depth = FACTOR[setting(key).depth] ? setting(key).depth : DEFAULT_DEPTH
    const askers = requested.get(key)
    const blockedBy = prerequisitesOf(key).filter((p) => skipped.has(p))
    const missing = o.input && item && !hasValue(item[o.input.key])
    return {
      n: i + 1, key, name: o.name, group: o.group, makes: o.makes,
      why: o.why, depth, skip: skipped.has(key),
      minutes: Math.max(1, Math.round(o.minutes * FACTOR[depth])), runs: o.runs,
      autoAdded: !c,
      reason: askers ? `${and(list(askers.sort(byCatalog)))} ${askers.length === 1 ? 'needs' : 'need'} ${o.name}, so it was added.` : null,
      blockedBy: blockedBy.length ? list(blockedBy) : [],
      warning: missing ? o.input.ask : null,
      ready: o.ready !== false,
      labels: o.labels,
    }
  })

  const running = steps.filter((s) => !s.skip)
  const stages = [...new Set(running.filter((s) => s.makes.kind === 'stage').map((s) => s.makes.ref))].sort()
  return {
    steps,
    totals: { steps: running.length, minutes: running.reduce((n, s) => n + s.minutes, 0), runs: running.reduce((n, s) => n + s.runs, 0) },
    alsoAvailable: CATALOG.filter((o) => !keys.has(o.key)).map((o) => o.key),
    stages,
    verdict: running.some((s) => outputOf(s.key).verdict),
    ignored,
  }
}

const hasValue = (v) => (typeof v === 'string' ? v.trim().length > 0 : Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? Object.values(v).some(hasValue) : v != null)

/** "about 25 minutes, 4 model runs" (§3.4). */
export function estimateText(totals) {
  return `about ${totals.minutes} ${totals.minutes === 1 ? 'minute' : 'minutes'}, ${totals.runs} model ${totals.runs === 1 ? 'run' : 'runs'}`
}

/**
 * What removing `key` from the path would do (CP-7, §7 test 5): the outputs
 * that need it and would go too, and prerequisites that nothing else would
 * need any more. `confirm` is true when anything besides `key` is affected,
 * so the screen asks first.
 */
export function removalEffect(selection, key) {
  const { chosen } = normalize(selection)
  const path = buildPath(selection)
  const inPath = path.steps.map((s) => s.key)
  const dependents = dependentsOf(key, inPath)
  const gone = new Set([key, ...dependents])
  const remaining = [...chosen.keys()].filter((k) => !gone.has(k))
  const stillNeeded = new Set(remaining.flatMap((k) => [k, ...prerequisitesOf(k)]))
  const orphans = inPath.filter((k) => !chosen.has(k) && !gone.has(k) && !stillNeeded.has(k))
  const names = list(dependents)
  return {
    dependents, orphans,
    confirm: dependents.length > 0,
    text: dependents.length
      ? `Removing ${outputOf(key).name} also removes ${and(names)}, which ${names.length === 1 ? 'needs' : 'need'} it.`
      : `Removes ${outputOf(key).name}.`,
  }
}

/** The selection without `key` and what needs it. Throws unless confirmed when others are affected. */
export function removeOutput(selection, key, { confirmed = false } = {}) {
  const effect = removalEffect(selection, key)
  if (effect.confirm && !confirmed) throw new Error(effect.text)
  const gone = new Set([key, ...effect.dependents])
  return (Array.isArray(selection) ? selection : []).filter((s) => !gone.has(typeof s === 'string' ? s : s?.key))
}

/**
 * Move a step one place up (-1) or down (+1) (CP-7). Allowed only when the
 * two steps do not depend on each other; returns the new `order` for
 * buildPath, or { error } saying why not.
 */
export function moveStep(path, key, by) {
  const keys = path.steps.map((s) => s.key)
  const i = keys.indexOf(key)
  const j = i + (by < 0 ? -1 : 1)
  if (i === -1 || j < 0 || j >= keys.length) return { error: 'It is already at that end of the path.' }
  const [first, second] = i < j ? [keys[i], keys[j]] : [keys[j], keys[i]]
  if (prerequisitesOf(second).includes(first)) {
    return { error: `${outputOf(second).name} needs ${outputOf(first).name}, so it has to come after it.` }
  }
  const next = [...keys]
  next[i] = keys[j]
  next[j] = keys[i]
  return { order: next }
}

/** The selection with `key` added (once). */
export function addOutput(selection, key) {
  const list = Array.isArray(selection) ? selection : []
  if (!outputOf(key) || list.some((s) => (typeof s === 'string' ? s : s?.key) === key)) return list
  return [...list, key]
}

/**
 * The path as it is stored on the project (`pathPlan`, §6): the ordered
 * steps with their estimates, why-this lines and added-for reasons, the
 * totals, and a history of who changed it. A new version is added to the
 * history only when the steps differ from the last one.
 */
export function pathPlanOf(path, { order = [], settings = {}, previous = null, by = 'you', change = 'approved', at = new Date().toISOString() } = {}) {
  const steps = path.steps.map((s) => ({
    key: s.key, name: s.name, depth: s.depth, skip: s.skip, minutes: s.minutes, runs: s.runs,
    autoAdded: s.autoAdded, reason: s.reason, why: s.why, ready: s.ready,
  }))
  const history = Array.isArray(previous?.history) ? [...previous.history] : []
  const same = previous && JSON.stringify(previous.steps) === JSON.stringify(steps)
  const version = same ? previous.version : (previous?.version ?? 0) + 1
  if (!same) history.push({ version, at, by, change, steps: steps.map((s) => s.key) })
  return { version, steps, order, settings, totals: path.totals, stages: path.stages, verdict: path.verdict, approvedAt: at, approvedBy: by, history }
}

// ── Time-box mode (CP-20) ─────────────────────────────────────────────────────

/** The time boxes on offer, in minutes; null is no limit. */
export const TIME_BOXES = [
  { value: null, label: 'No limit', text: 'Every step you chose, at the depth you set.' },
  { value: 15, label: '15 minutes', text: 'The shortest useful path.' },
  { value: 30, label: '30 minutes', text: 'A short path.' },
  { value: 60, label: 'An hour', text: 'Most paths fit.' },
]

/**
 * The shortest useful path that fits in `minutes` (CP-20), by rule: a path
 * that already fits stays as it is; otherwise every step goes to Quick; if that is still too long, the outputs you chose
 * leave from the end of the path (with what only they needed), until it fits
 * or one is left. Returns the new { selection, settings }, what was made
 * Quick, what was left out, whether it fits, the totals and a sentence that
 * says so. Nothing is decided by the model.
 */
export function timeBox(selection, minutes, { order = [], settings = {} } = {}) {
  const before = buildPath(selection, { order, settings })
  if (before.totals.minutes <= minutes) {
    return { selection, settings, madeQuick: [], leftOut: [], fits: true, totals: before.totals, minutes,
      text: `Already fits in ${minutes} minutes: ${estimateText(before.totals)}. Nothing was changed.` }
  }
  const quickSettings = Object.fromEntries(before.steps.map((s) => [s.key, { ...settings[s.key], depth: 'quick' }]))
  const quick = (sel) => sel.map((s) => ({ ...(typeof s === 'string' ? { key: s } : s), depth: 'quick' }))
  let sel = quick(Array.isArray(selection) ? selection : [])
  let path = buildPath(sel, { order, settings: quickSettings })
  while (path.totals.minutes > minutes && sel.length > 1) {
    const chosenInOrder = path.steps.filter((s) => !s.autoAdded).map((s) => s.key)
    const last = chosenInOrder.at(-1)
    sel = removeOutput(sel, last, { confirmed: true })
    path = buildPath(sel, { order, settings: quickSettings })
  }
  const kept = new Set(path.steps.map((s) => s.key))
  const leftOut = before.steps.map((s) => s.key).filter((k) => !kept.has(k))
  const madeQuick = before.steps.filter((s) => kept.has(s.key) && s.depth !== 'quick' && !s.skip).map((s) => s.key)
  const fits = path.totals.minutes <= minutes
  const parts = [
    fits ? `Fits in ${minutes} minutes: ${estimateText(path.totals)}.` : `The shortest path here takes ${estimateText(path.totals)}, more than ${minutes} minutes.`,
    madeQuick.length ? `Set to Quick: ${and(list(madeQuick))}.` : null,
    leftOut.length ? `Left out to fit: ${and(list(leftOut))}. Add them back any time.` : 'Nothing was left out.',
  ]
  return {
    selection: sel,
    settings: Object.fromEntries(Object.entries(quickSettings).filter(([k]) => kept.has(k))),
    madeQuick, leftOut, fits, totals: path.totals,
    text: parts.filter(Boolean).join(' '),
    minutes,
  }
}

/** The time box an answer to "How much time do you have now?" asks for (questionnaire.js), or null. */
export const timeBoxFor = (timeAnswer) => ({ '15m': 15, '1h': 60 }[timeAnswer] ?? null)

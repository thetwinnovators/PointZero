// src/pointzero/core/agentUndo.js — undo what .0 did (user, 2026-12-10:
// "Allow users to undo anything that .0 does").
//
// A .0 action is recorded as what it changed: the project before and after,
// limited to the fields the action writes. Undo puts back only what is still
// exactly as .0 left it:
//  - a list of items with ids (hypotheses, pain points, concepts…): an item
//    .0 added is removed, an item it changed goes back, an item it removed
//    comes back;
//  - an object (a stage, the provenance marks): each of its fields;
//  - anything else: the whole value.
// Whatever you changed after .0 is kept and counted, never overwritten
// ("NEVER overrides … human inputted … information").
// Pure.

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v)
const isIdList = (v) => Array.isArray(v) && v.every((x) => isObj(x) && x.id != null)
const listy = (a, b) => (a == null || isIdList(a)) && (b == null || isIdList(b)) && (a != null || b != null)

// Bookkeeping a run writes that is not content: never undone.
const SKIP = new Set(['id', 'updatedAt', 'createdAt', 'runLogs', 'status', 'error', 'legacy', 'outputStatus'])

/**
 * What changed between two copies of the project. `keys` limits it to the
 * fields the action writes (so your own edits during a long run are not
 * counted as .0's); `except` are fields you edited meanwhile, left out with
 * their provenance mark. Returns null when nothing changed.
 */
export function agentChange(before, after, { keys = null, except = [] } = {}) {
  const mine = new Set(except)
  const b = before ?? {}
  const a = after ?? {}
  const names = keys ?? [...new Set([...Object.keys(b), ...Object.keys(a)])]
  const parts = []
  for (const key of names) {
    if (SKIP.has(key) || mine.has(key) || same(b[key], a[key])) continue
    if (listy(b[key], a[key])) {
      const was = new Map((b[key] ?? []).map((x, i) => [String(x.id), { x, i }]))
      const now = new Map((a[key] ?? []).map((x) => [String(x.id), x]))
      const added = [...now].filter(([k]) => !was.has(k)).map(([, x]) => x)
      const removed = [...was].filter(([k]) => !now.has(k)).map(([, v]) => ({ item: v.x, index: v.i }))
      const changed = [...now].filter(([k, x]) => was.has(k) && !same(was.get(k).x, x)).map(([k, x]) => ({ before: was.get(k).x, after: x }))
      // Same items in a new order only: put the order back as one value.
      if (!added.length && !removed.length && !changed.length) parts.push({ key, kind: 'value', before: b[key], after: a[key] })
      else parts.push({ key, kind: 'list', had: b[key] != null, added, removed, changed })
    } else if (isObj(b[key]) && isObj(a[key])) {
      const fields = {}
      for (const k of new Set([...Object.keys(b[key]), ...Object.keys(a[key])])) {
        // The provenance mark of a field you edited meanwhile is yours too.
        if (key === 'provenance' && mine.has(k)) continue
        if (!same(b[key][k], a[key][k])) fields[k] = { before: b[key][k], after: a[key][k] }
      }
      if (Object.keys(fields).length) parts.push({ key, kind: 'object', fields })
    } else {
      parts.push({ key, kind: 'value', before: b[key], after: a[key] })
    }
  }
  return parts.length ? { parts } : null
}

/** How many things the change touched, for the words beside Undo. */
export function changeSize(change) {
  return (change?.parts ?? []).reduce((n, p) => n + (p.kind === 'list' ? p.added.length + p.removed.length + p.changed.length
    : p.kind === 'object' ? Object.keys(p.fields).length : 1), 0)
}

const setOrDrop = (obj, key, value) => {
  const next = { ...obj }
  if (value === undefined) delete next[key]
  else next[key] = value
  return next
}

/**
 * Undo `change` on the current project. Returns { item, restored, kept }:
 * kept counts what you changed after .0, which stays as it is.
 */
export function undoChange(current, change) {
  let item = { ...(current ?? {}) }
  let restored = 0
  let kept = 0
  for (const p of change?.parts ?? []) {
    if (p.kind === 'value') {
      if (same(item[p.key], p.after)) { item = setOrDrop(item, p.key, p.before); restored++ } else kept++
    } else if (p.kind === 'object') {
      let obj = isObj(item[p.key]) ? { ...item[p.key] } : {}
      for (const [k, v] of Object.entries(p.fields)) {
        if (same(obj[k], v.after)) { obj = setOrDrop(obj, k, v.before); restored++ } else kept++
      }
      item = setOrDrop(item, p.key, Object.keys(obj).length || isObj(current?.[p.key]) ? obj : undefined)
    } else {
      let list = Array.isArray(item[p.key]) ? [...item[p.key]] : []
      for (const x of p.added) {
        const i = list.findIndex((y) => String(y?.id) === String(x.id))
        if (i < 0) continue
        if (same(list[i], x)) { list.splice(i, 1); restored++ } else kept++
      }
      for (const c of p.changed) {
        const i = list.findIndex((y) => String(y?.id) === String(c.after.id))
        if (i >= 0 && same(list[i], c.after)) { list[i] = c.before; restored++ } else kept++
      }
      for (const r of p.removed) {
        if (list.some((y) => String(y?.id) === String(r.item.id))) continue
        list.splice(Math.min(r.index, list.length), 0, r.item)
        restored++
      }
      item = setOrDrop(item, p.key, list.length || p.had ? list : undefined)
    }
  }
  return { item: { ...item, updatedAt: new Date().toISOString() }, restored, kept }
}

/** The words after an undo. */
export function undoMessage({ restored, kept }) {
  if (!restored && kept) return { title: 'Nothing to undo', body: `You changed ${kept === 1 ? 'it' : 'all of it'} after .0, so it was kept as it is.` }
  if (!restored) return { title: 'Nothing to undo', body: 'It is already as it was before .0.' }
  return { title: 'Undone', body: kept ? `Put back as it was before .0. ${kept} ${kept === 1 ? 'thing' : 'things'} you changed afterwards ${kept === 1 ? 'was' : 'were'} kept.` : 'Put back as it was before .0.' }
}

// src/pointzero/core/keepMine.js — regenerating a list stage keeps what a
// person added or edited (user, 2026-12-10: "I don't see a regenerate
// solutions button here"; 2026-12-09: PointZero NEVER overrides what a person
// entered). Pain points and solution concepts carry `by` on each item:
// 'you' for one a person added, 'ai-edited' for one .0 drafted and a person
// changed. A regenerate replaces only the items with neither.

/** The analysis stages whose items are kept one by one. */
export const ITEM_STAGES = ['stage2', 'stage3']

const ID_PREFIX = { stage2: 'pp', stage3: 'sc' }

const isMine = (x) => x?.by === 'you' || x?.by === 'ai-edited'

/** An item a person added (`prev` null) or edited, marked so a regenerate keeps it. */
export function markMine(entry, prev = null) {
  return { ...entry, by: prev && prev.by !== 'you' ? 'ai-edited' : 'you' }
}

/**
 * The items a regenerate keeps. Marked items are yours. A stage marked as
 * edited before items carried marks cannot say which ones you changed, so
 * every item is kept, and nothing is replaced.
 */
export function keptItems(list, stageIsYours = false) {
  const items = Array.isArray(list) ? list.filter(Boolean) : []
  if (stageIsYours && !items.some((x) => 'by' in x)) return items
  return items.filter(isMine)
}

const norm = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * Your items first, then the fresh ones: a fresh item with the title of one of
 * yours is dropped, and fresh ids that clash with yours are renumbered.
 */
export function mergeKept(key, kept, fresh) {
  const mine = Array.isArray(kept) ? kept : []
  const titles = new Set(mine.map((x) => norm(x.title)).filter(Boolean))
  const ids = new Set(mine.map((x) => x.id))
  const prefix = ID_PREFIX[key] ?? 'it'
  let n = 1
  const nextId = () => { while (ids.has(`${prefix}_${n}`)) n += 1; const id = `${prefix}_${n}`; ids.add(id); return id }
  const added = []
  for (const x of Array.isArray(fresh) ? fresh : []) {
    if (!x || typeof x !== 'object' || titles.has(norm(x.title))) continue
    titles.add(norm(x.title))
    const rest = { ...x }
    delete rest.by
    const id = !rest.id || ids.has(rest.id) ? nextId() : rest.id
    ids.add(id)
    added.push({ ...rest, id })
  }
  return [...mine, ...added]
}

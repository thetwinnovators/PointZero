// src/pointzero/views/design-system/catalog/index.js — every library entry, by group.
//
// One file per group, each an array of entries:
//   { id, name, relevance: 'R' | 'C', status: 'Reuse' | 'Merge' | 'New' | 'Page only',
//     source?, purpose, why?, use: [], avoid: [], do?: { text, Demo? }, dont?: { text, Demo? },
//     keyboard, screenReader, responsive, variants?, tokens: [], builtFrom: [], usedBy: [],
//     notFor, phase: 4 | 5, Demo? }
// "Recommended for PointZero" (R) or "Included for completeness" (C), as the
// phase 3 plan labels them. Entry.jsx lays each one out.

import { actions } from './actions.js'
import { input } from './input.js'
import { selection } from './selection.js'
import { navigation } from './navigation.js'
import { overlays } from './overlays.js'
import { feedback } from './feedback.js'
import { content } from './content.js'
import { utility } from './utility.js'
import { pointzero } from './pointzero.js'

export const RELEVANCE = { R: 'Recommended for PointZero', C: 'Included for completeness' }

export const GROUPS = [
  { id: 'actions', title: 'Actions', entries: actions },
  { id: 'input', title: 'Text input', entries: input },
  { id: 'selection', title: 'Selection', entries: selection },
  { id: 'navigation', title: 'Navigation', entries: navigation },
  { id: 'overlays', title: 'Overlays', entries: overlays },
  { id: 'feedback', title: 'Feedback', entries: feedback },
  { id: 'content', title: 'Content and data', entries: content },
  { id: 'utility', title: 'Utility', entries: utility },
  { id: 'pointzero', title: 'PointZero components', entries: pointzero },
]

export const ALL_ENTRIES = GROUPS.flatMap((g) => g.entries.map((e) => ({ ...e, group: g.id, groupTitle: g.title })))

/** Does an entry match a search? Name, purpose, group, tokens and what it is built from. */
export function matches(entry, query) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [entry.name, entry.purpose, entry.groupTitle, entry.status, ...(entry.tokens ?? []), ...(entry.builtFrom ?? []), ...(entry.usedBy ?? [])]
    .some((s) => String(s ?? '').toLowerCase().includes(q))
}

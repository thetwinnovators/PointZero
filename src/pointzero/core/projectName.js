// src/pointzero/core/projectName.js — the name a project is shown by. Pure.
//
// Usability test, 2026-12-03: after the analysis a project called "Gym members
// quit after a month" was shown everywhere as "Real-Time Attendance
// Monitoring System", the concept name the model writes in stage 6. "Who
// renamed my project? That's a solution, not my problem."
//
// The title you gave (or the one proposed from your own words) is the name,
// always. The model's concept name is a suggestion: shown beside the title
// until you use it or keep yours. Only a project with no real name of its own
// ("Untitled…" or empty) is shown by the concept name, and then it is marked
// as suggested (fix plan, open question 3).

import { markYou } from './provenance.js'

const UNNAMED = /^untitled\b/i
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** True when the project has no name of its own. */
export const isUnnamed = (item) => { const t = clean(item?.title); return !t || UNNAMED.test(t) }

/** The name to show: yours, or the concept name only when you gave none. */
export function projectName(item, fallback = 'Untitled project') {
  const t = clean(item?.title)
  if (t && !UNNAMED.test(t)) return t
  return clean(item?.conceptTitle) || t || fallback
}

/** True when the shown name is the model's suggestion, not yours. */
export const nameIsSuggested = (item) => item?.titleSource === 'suggested' || (isUnnamed(item) && !!clean(item?.conceptTitle))

/** The concept name to offer beside your title, or null when there is nothing to offer. */
export function nameSuggestion(item) {
  const c = clean(item?.conceptTitle)
  if (!c || isUnnamed(item)) return null
  if (c.toLowerCase() === clean(item?.title).toLowerCase()) return null
  if (clean(item?.nameSuggestionDismissed).toLowerCase() === c.toLowerCase()) return null
  return c
}

/** Use the suggested name: it becomes the title, marked as suggested. */
export function applySuggestedName(item, at = new Date().toISOString()) {
  const c = nameSuggestion(item)
  if (!c) return item
  return { ...item, title: c, titleSource: 'suggested', updatedAt: at }
}

/** Keep your own name: this suggestion is not offered again (a new one from a later run is). */
export function keepOwnName(item, at = new Date().toISOString()) {
  const c = nameSuggestion(item)
  if (!c) return item
  return { ...item, titleSource: item.titleSource ?? 'user', nameSuggestionDismissed: c, updatedAt: at }
}

/** Rename the project (double-click the title, user 2026-12-04): your name, marked as yours. Unchanged when empty or the same. */
export function renameProject(item, text, at = new Date().toISOString()) {
  const t = clean(text).slice(0, 200)
  if (!t || t === clean(item?.title)) return item
  return markYou({ ...item, title: t, titleSource: 'user', updatedAt: at }, 'title', at)
}

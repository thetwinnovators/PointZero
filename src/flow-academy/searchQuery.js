// src/flow-academy/searchQuery.js
//
// What to type into a search box on a lesson's behalf.
//
// ── Why the topic is the wrong thing to search for ───────────────────────────
//
// A course's `topic` is whatever somebody typed into "What would you like to
// learn?", and people paste. One real course carried an entire workshop plan:
// markdown tables, `**bold**`, `<br>` tags, two thousand characters. Both the
// YouTube link and the reading list were built as `lesson.title + course.topic`,
// so both were searching for a document. Nothing on the web matches a document,
// so the reading list came back empty and looked like a subject with no
// coverage — when it was really a query no engine could answer.
//
// ── The title is the summary somebody already wrote ──────────────────────────
//
// `course.title` is the short name generated from the topic — "Interactive
// Workshop Planning for PDA Quality Audit Platform". That is the searchable
// version of the same thing, and it is already there. Preferring it over the
// raw topic is the whole fix; the trimming below is for the case where a title
// is missing and the topic is all there is.

const NOISE = [
  [/<[^>]{0,200}>/g, ' '],
  [/`+/g, ' '],
  [/\*\*?|__?/g, ' '],
  [/\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?/g, ' '],
  [/\s*\|\s*/g, ' '],
  [/^\s*#{1,6}\s*/gm, ''],
  [/\[([^\]]*)\]\([^)]*\)/g, '$1'],
]

/** Text reduced to something a search box can use. */
export function searchable(value, max = 90) {
  let text = typeof value === 'string' ? value : ''
  if (!text.trim()) return ''
  for (const [pattern, replacement] of NOISE) text = text.replace(pattern, replacement)
  text = text.replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  const clipped = text.slice(0, max)
  const lastSpace = clipped.lastIndexOf(' ')
  return (lastSpace > max * 0.5 ? clipped.slice(0, lastSpace) : clipped).trim()
}

/**
 * The query for a lesson: what it is called, and what it is part of.
 *
 * The course title rather than the topic, for the reason above. The lesson
 * title carries the specifics, so a query is rarely more than a dozen words —
 * which is what search engines answer well anyway.
 */
export function lessonSearchQuery(lesson, course) {
  const lessonPart = searchable(lesson?.title, 80)
  // Falls back to the topic only when there is no title to use, and trims it
  // hard when it does.
  const coursePart = searchable(course?.title || course?.topic, 60)

  // A course title that already contains the lesson title adds nothing but
  // repetition, which narrows a search for no gain.
  if (!coursePart) return lessonPart
  if (!lessonPart) return coursePart
  if (coursePart.toLowerCase().includes(lessonPart.toLowerCase())) return coursePart
  if (lessonPart.toLowerCase().includes(coursePart.toLowerCase())) return lessonPart
  return `${lessonPart} ${coursePart}`
}

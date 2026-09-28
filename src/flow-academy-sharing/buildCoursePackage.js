/**
 * Build a Flow Academy sharing package (JSON).
 * Returns a structured object ready to JSON.stringify and save as .json.
 */

import { PACKAGE_VERSION, PACKAGE_TYPE } from './exportTypes.js'

/** A list, or null when there is nothing — so an absent section stays absent
 *  rather than arriving as an empty array that reads as "asked and answered". */
const listOrNull = (v) => (Array.isArray(v) && v.length > 0 ? v : null)

/**
 * Strip or preserve progress fields from a lesson based on includeProgress.
 *
 * ── Everything the reader sees travels ───────────────────────────────────────
 *
 * This function lists the fields by hand, which means a field added to a lesson
 * is silently dropped from every share until somebody remembers this file. That
 * happened: the term deep dives and the questions to consider were added to the
 * lesson view and the PDFs, and a shared course arrived without them — the same
 * drift that hit the two PDF exporters, a third time. `__tests__` now holds the
 * list against what a lesson actually carries.
 */
function shapeLessonForExport(lesson, includeProgress) {
  const base = {
    id:          lesson.id,
    title:       lesson.title,
    order:       lesson.order,
    summary:     lesson.summary || '',
    objectives:  lesson.objectives || [],
    // Content — may be null if not yet generated
    explanation: lesson.explanation || null,
    examples:    lesson.examples    || null,
    recap:       lesson.recap       || null,
    glossary:    lesson.glossary    || null,
    quiz:        lesson.quiz        || null,
    // The study material. The first two are what the lesson view shows; the
    // rest are what the PDF exports use, and a recipient who imports this course
    // will export those PDFs from their own copy.
    termDetails: listOrNull(lesson.termDetails),
    questions:   listOrNull(lesson.questions),
    steps:       listOrNull(lesson.steps),
    pitfalls:    listOrNull(lesson.pitfalls),
    checklist:   listOrNull(lesson.checklist),
    takeaways:   listOrNull(lesson.takeaways),
  }

  if (includeProgress) {
    // The score travels; the gate does not.
    //
    // `status` used to be copied verbatim, so a course still carrying `locked`
    // from an older version of this app shipped that lock to whoever it was
    // sent to. Nothing in the app writes `locked` any more — see
    // `flow-academy/__tests__/lessonsAlwaysAvailable.test.js` — but a course
    // saved before that change still has it on disk, and a share is exactly
    // where an old value gets a second life.
    base.status          = lesson.status === 'passed' ? 'passed' : 'unlocked'
    base.bestScore       = lesson.bestScore       ?? null
    base.lastAttemptAt   = lesson.lastAttemptAt   ?? null
  } else {
    // Reset progress. Every lesson still ships open — a guided viewer works out
    // its own sequence from the scores it records, so there is nothing to lock.
    base.status        = 'unlocked'
    base.bestScore     = null
    base.lastAttemptAt = null
  }

  return base
}

/**
 * Build the package object for a course.
 *
 * @param {object} course          - Full course object from the store
 * @param {object} [opts]
 * @param {boolean} [opts.includeProgress=false]
 * @returns {object} SharedCoursePackage
 */
export function buildCoursePackage(course, opts = {}) {
  const { includeProgress = false } = opts

  const lessons = (course.lessons || [])
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((l) => shapeLessonForExport(l, includeProgress))

  const exportCourse = {
    id:                       course.id,
    topic:                    course.topic              || '',
    goal:                     course.goal               || '',
    title:                    course.title              || 'Untitled Course',
    summary:                  course.summary            || '',
    estimatedDurationMinutes: course.estimatedDurationMinutes || 45,
    objectives:               course.objectives         || [],
    keyVocabulary:            course.keyVocabulary      || [],
    status:                   includeProgress ? (course.status || 'in_progress') : 'in_progress',
    lessons,
  }

  const pkg = {
    version:         PACKAGE_VERSION,
    exportedAt:      new Date().toISOString(),
    exportType:      PACKAGE_TYPE,
    includeProgress,
    course:          exportCourse,
  }

  if (includeProgress) {
    const lessonScores = {}
    for (const l of lessons) {
      if (l.bestScore != null) lessonScores[l.id] = l.bestScore
    }
    pkg.progress = { lessonScores }
  }

  return pkg
}

/**
 * Trigger a browser download of the JSON package.
 */
export function downloadCoursePackage(course, opts = {}) {
  const pkg      = buildCoursePackage(course, opts)
  const json     = JSON.stringify(pkg, null, 2)
  const slug     = course.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40)
  const filename = `flow-academy-${slug}.json`

  const blob = new Blob([json], { type: 'application/json' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href     = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

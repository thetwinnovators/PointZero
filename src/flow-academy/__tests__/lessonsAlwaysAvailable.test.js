// Every lesson in a Flow Academy course can be opened at any time.
//
// A syllabus is a plan, and a plan you cannot read past the first page is not
// much of a plan. Skimming lesson 5 before committing an evening to the course,
// or going back to lesson 2 because the quiz on 3 showed what was missing, are
// both ordinary things to want.
//
// Courses reach the store through three doors — the generator, an imported
// share package, and a package built for someone else — and each one used to
// stamp `status: 'locked'` on everything after the first lesson. The tests here
// hold all three open. The fourth door, courses already saved to disk under the
// old rule, is covered by the store migration in
// `src/store/__tests__/academyLessonUnlock.test.js`.

import { describe, it, expect, vi, beforeEach } from 'vitest'

const chatJson = vi.hoisted(() => vi.fn())
vi.mock('../../lib/llm/ollama.js', () => ({ chatJson }))

import { generateCourseSyllabus } from '../courseGenerator.js'
import { parseImportedPackage } from '../../flow-academy-sharing/importSharedCourse.js'
import { buildCoursePackage } from '../../flow-academy-sharing/buildCoursePackage.js'
import { PACKAGE_VERSION, PACKAGE_TYPE } from '../../flow-academy-sharing/exportTypes.js'

const LESSON_TITLES = ['Introduction', 'Designing Loops', 'Verifiers', 'Stop Rules', 'Practice']

// ── Generated courses ─────────────────────────────────────────────────────────

describe('a freshly generated syllabus', () => {
  beforeEach(() => {
    chatJson.mockReset()
    chatJson.mockResolvedValue({
      title: 'Loop Engineering',
      summary: 'How agent loops are built.',
      estimatedDurationMinutes: 45,
      objectives: ['Understand loops'],
      keyVocabulary: ['trigger'],
      lessons: LESSON_TITLES.map((title) => ({ title, summary: `${title} summary`, objectives: [] })),
    })
  })

  it('opens every lesson, not just the first', async () => {
    const course = await generateCourseSyllabus('loop engineering')
    expect(course.lessons).toHaveLength(LESSON_TITLES.length)
    expect(course.lessons.map((l) => l.status)).toEqual(Array(LESSON_TITLES.length).fill('unlocked'))
  })

  it('still records no progress on any of them', async () => {
    const course = await generateCourseSyllabus('loop engineering')
    for (const lesson of course.lessons) {
      expect(lesson.bestScore).toBeNull()
      expect(lesson.lastAttemptAt).toBeNull()
    }
  })
})

// ── Imported courses ──────────────────────────────────────────────────────────

const sharedPackage = (over = {}) => ({
  exportType: PACKAGE_TYPE,
  version:    PACKAGE_VERSION,
  course: {
    title: 'Loop Engineering',
    lessons: LESSON_TITLES.map((title, i) => ({
      id: `l${i + 1}`,
      title,
      order: i,
      // A package written by an older FlowAgent, carrying the old gate.
      status: i === 0 ? 'unlocked' : 'locked',
    })),
  },
  ...over,
})

describe('a course imported from a share package', () => {
  it('lands with every lesson open, even when the package locked them', () => {
    const res = parseImportedPackage(JSON.stringify(sharedPackage()))
    expect(res.ok).toBe(true)
    expect(res.course.lessons.map((l) => l.status)).toEqual(Array(5).fill('unlocked'))
  })

  it('keeps the sender scores, and marks only those lessons passed', () => {
    const res = parseImportedPackage(
      JSON.stringify(sharedPackage({
        includeProgress: true,
        progress: { lessonScores: { l1: 100, l3: 80 } },
      })),
      { startFresh: false },
    )
    expect(res.ok).toBe(true)
    expect(res.course.lessons.map((l) => l.status))
      .toEqual(['passed', 'unlocked', 'passed', 'unlocked', 'unlocked'])
    expect(res.course.lessons.map((l) => l.bestScore)).toEqual([100, null, 80, null, null])
  })

  // The old import made an exception of lesson 1 so there would always be
  // somewhere to start, which meant a lesson the sender had passed came back
  // showing no progress. With nothing to unlock, the exception goes too.
  it('no longer demotes a passed first lesson to make it the entry point', () => {
    const res = parseImportedPackage(
      JSON.stringify(sharedPackage({ includeProgress: true, progress: { lessonScores: { l1: 95 } } })),
      { startFresh: false },
    )
    expect(res.course.lessons[0].status).toBe('passed')
    expect(res.course.lessons[0].bestScore).toBe(95)
  })

  it('drops the sender progress entirely when starting fresh', () => {
    const res = parseImportedPackage(
      JSON.stringify(sharedPackage({ includeProgress: true, progress: { lessonScores: { l1: 95 } } })),
      { startFresh: true },
    )
    expect(res.course.lessons.map((l) => l.status)).toEqual(Array(5).fill('unlocked'))
    expect(res.course.lessons.every((l) => l.bestScore === null)).toBe(true)
  })
})

// ── Courses packaged for someone else ─────────────────────────────────────────

const storedCourse = () => ({
  id: 'c1',
  title: 'Loop Engineering',
  lessons: LESSON_TITLES.map((title, i) => ({
    id: `l${i + 1}`,
    title,
    order: i,
    summary: '',
    objectives: [],
    status: i < 2 ? 'passed' : 'unlocked',
    bestScore: i < 2 ? 90 : null,
    lastAttemptAt: i < 2 ? '2026-09-01T00:00:00.000Z' : null,
  })),
})

describe('a package built for sharing', () => {
  it('carries no locked lesson when progress is reset', () => {
    const pkg = buildCoursePackage(storedCourse(), { includeProgress: false })
    expect(pkg.course.lessons.map((l) => l.status)).toEqual(Array(5).fill('unlocked'))
    expect(pkg.course.lessons.every((l) => l.bestScore === null)).toBe(true)
  })

  it('carries no locked lesson when progress is included', () => {
    const pkg = buildCoursePackage(storedCourse(), { includeProgress: true })
    expect(pkg.course.lessons.map((l) => l.status))
      .toEqual(['passed', 'passed', 'unlocked', 'unlocked', 'unlocked'])
  })

  // Export then import is the round trip a shared course actually makes.
  it('round-trips back into an app where everything is still open', () => {
    const pkg = buildCoursePackage(storedCourse(), { includeProgress: true })
    const res = parseImportedPackage(JSON.stringify({
      exportType: PACKAGE_TYPE,
      version:    PACKAGE_VERSION,
      includeProgress: true,
      progress:   { lessonScores: { l1: 90, l2: 90 } },
      course:     pkg.course,
    }), { startFresh: false })
    expect(res.ok).toBe(true)
    expect(res.course.lessons.some((l) => l.status === 'locked')).toBe(false)
  })
})

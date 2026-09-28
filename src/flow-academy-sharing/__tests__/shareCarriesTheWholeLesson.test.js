// What a shared course carries, and what it must never carry.
//
// Two failures this pins, both found the same way — by someone opening a file
// they had been sent and finding it different from the app.
//
// 1. The package lists lesson fields by hand, so a field added to a lesson is
//    dropped from every share until somebody remembers this file. The term deep
//    dives and the questions to consider were added to the lesson view and to
//    both PDF exports, and shared courses arrived without them.
//
// 2. Guided mode locked the recipient out of every lesson but the first until
//    they passed a quiz. The app itself stopped locking; a file you send
//    somebody else is the last place to keep it, because they cannot ask you to
//    unlock it.

import { describe, it, expect } from 'vitest'
import { buildCoursePackage } from '../buildCoursePackage.js'
import { parseImportedPackage } from '../importSharedCourse.js'
import { renderFlowAcademyExportHTML } from '../renderFlowAcademyExportHTML.js'

/** A lesson in the shape the generator produces today. */
const lesson = {
  id: 'l1', title: 'Understanding the Business Context', order: 0,
  summary: 'Who is in the room and why.',
  status: 'locked', bestScore: 80, lastAttemptAt: '2026-09-27T00:00:00.000Z',
  objectives: ['Identify the teams involved'],
  explanation: 'The workshop needs the right people.\n\nEach team sees a different part.',
  examples: [{ description: 'A plan brings its roster owner.', code: null, language: null }],
  recap: 'Get the right people in the room.',
  glossary: { stakeholders: 'The people affected by the outcome.' },
  termDetails: [{ term: 'stakeholders', detail: 'A wider group than the people who asked.' }],
  questions: [{ question: 'Why engage every team?', answer: 'Each holds a piece nobody else can describe.' }],
  steps: [{ title: 'List the teams', detail: 'Write down every team the process touches.' }],
  pitfalls: [{ mistake: 'Inviting only the sponsors', instead: 'Invite whoever does the work' }],
  checklist: ['Every team named'],
  takeaways: ['A workshop without the right people produces agreement, not information.'],
  quiz: {
    passingScore: 70,
    questions: [{ id: 'q1', question: 'Who?', options: ['A', 'B'], correctIndex: 1, explanation: 'B, because.' }],
  },
}

const course = {
  id: 'c1', title: 'Workshop Strategy', topic: 'workshops', goal: '', summary: 'A course.',
  estimatedDurationMinutes: 45, objectives: ['Plan a workshop'], keyVocabulary: ['stakeholders'],
  status: 'in_progress',
  lessons: [lesson, { ...lesson, id: 'l2', title: 'Second', order: 1, status: 'locked', bestScore: null }],
}

describe('the package carries the whole lesson', () => {
  // Named one by one rather than as a snapshot: a snapshot updates itself when
  // somebody drops a field, which is exactly the failure this is here to catch.
  it.each([
    'termDetails', 'questions', 'steps', 'pitfalls', 'checklist', 'takeaways',
  ])('carries %s', (field) => {
    const pkg = buildCoursePackage(course, { includeProgress: true })
    expect(pkg.course.lessons[0][field]).toBeTruthy()
  })

  it('leaves a section absent rather than sending an empty one', () => {
    const bare = { ...lesson, questions: [], termDetails: undefined }
    const pkg = buildCoursePackage({ ...course, lessons: [bare] }, {})
    expect(pkg.course.lessons[0].questions).toBeNull()
    expect(pkg.course.lessons[0].termDetails).toBeNull()
  })

  it('survives the round trip a shared course actually makes', () => {
    const pkg = buildCoursePackage(course, { includeProgress: true })
    const res = parseImportedPackage(JSON.stringify(pkg), { startFresh: true })
    expect(res.ok).toBe(true)
    const l = res.course.lessons[0]
    expect(l.questions[0].answer).toMatch(/nobody else can describe/)
    expect(l.termDetails[0].term).toBe('stakeholders')
    expect(l.steps[0].title).toBe('List the teams')
    expect(l.takeaways[0]).toMatch(/agreement, not information/)
  })
})

describe('nothing shipped is locked', () => {
  it('never writes a locked status, whatever the sender had', () => {
    for (const includeProgress of [true, false]) {
      const pkg = buildCoursePackage(course, { includeProgress })
      expect(pkg.course.lessons.map((l) => l.status)).not.toContain('locked')
    }
  })

  it('keeps the score while dropping the lock', () => {
    const pkg = buildCoursePackage(course, { includeProgress: true })
    expect(pkg.course.lessons[0].bestScore).toBe(80)
  })

  it.each(['guided', 'read_only'])('has no gate in the %s webpage', (viewerMode) => {
    const html = renderFlowAcademyExportHTML(course, { viewerMode, includeProgress: true })
    expect(html).not.toContain('isLocked')
    expect(html).not.toContain('🔒')
    expect(html).not.toContain('"status":"locked"')
    // The styles that drew a shut lesson are gone too, so nothing can quietly
    // start using them again.
    expect(html).not.toMatch(/\.l-row\.lk|\.sb-item\.lk/)
  })
})

describe('the webpage says what the lesson view says', () => {
  const html = renderFlowAcademyExportHTML(course, { viewerMode: 'read_only' })

  it.each([
    ['the term deep dives', 'Each of these, in more detail'],
    ['their text', 'A wider group than the people who asked.'],
    ['the questions', 'Questions to consider'],
    ['their answers', 'Each holds a piece nobody else can describe.'],
    ['the recap under the same heading', 'Quick recap'],
  ])('shows %s', (_label, needle) => {
    expect(html).toContain(needle)
  })

  it('shows them in the lesson view order: examples, detail, questions, recap', () => {
    const at = (needle) => html.indexOf(needle)
    expect(at('Examples')).toBeLessThan(at('Each of these, in more detail'))
    expect(at('Each of these, in more detail')).toBeLessThan(at('Questions to consider'))
    expect(at('Questions to consider')).toBeLessThan(at('Quick recap'))
  })
})

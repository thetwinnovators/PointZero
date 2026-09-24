// A lesson, as a document somebody studies from.
//
// The layout will change. Two things must not.
//
// The first is that the export carries the lesson and nothing else: a lesson
// with no body exports as a lesson with no body, and a section with nothing in
// it is left out rather than padded.
//
// The second is the figures. Each one is derived from the lesson, and each
// caption states what from. That is the whole reason they are trustworthy — a
// concept map that quietly started implying dependency, or a coverage grid whose
// empty cells started reading as "untested", would be a picture a learner
// believes and cannot check. The captions are asserted here for that reason;
// they are load-bearing, not decoration.

import { describe, it, expect } from 'vitest'
import {
  renderLessonHtml, termsOf, courseTrack, conceptMap, quizCoverage,
  type Course, type Lesson,
} from '../lessonPdf.js'

const course: Course = {
  id: 'course_1',
  title: 'Mastering Loop Engineering',
  topic: 'loop engineering',
  goal: 'Run an agent loop that stops on its own.',
  keyVocabulary: ['trigger', 'verifier', 'stop rule', 'telemetry'],
  createdAt: '2026-09-01T00:00:00.000Z',
  lessons: [
    { id: 'l1', title: 'Introduction to Loop Engineering', order: 0, status: 'passed' },
    { id: 'l2', title: 'Designing Loops with Triggers', order: 1, status: 'unlocked' },
    { id: 'l3', title: 'Implementing Verifiers', order: 2, status: 'unlocked' },
  ],
}

// Paragraph 1 names two terms; paragraph 2 names the third on its own; the
// last block is code. That shape is what the co-occurrence figure is read on.
const lesson: Lesson = {
  id: 'l2',
  title: 'Designing Loops with Triggers',
  order: 1,
  summary: 'How a loop decides to start.',
  objectives: ['Set a trigger', 'Tell a trigger from a verifier'],
  explanation:
    'A trigger starts the loop and a verifier checks what it produced. '
    + 'The trigger fires again only when the condition holds.\n\n'
    + 'A stop rule ends the run. Call `loop.halt()` to end it early.\n\n'
    + 'def run(loop):\n    loop.start()\n    return loop.result',
  examples: [
    { description: 'A sensor crosses 100 degrees and the loop starts.', code: 'if temp > 100:\n    start()', language: 'python' },
    { description: 'A run with no verifier never settles.' },
  ],
  recap: 'Triggers start, verifiers check, stop rules end.',
  glossary: {
    trigger: 'A condition that starts the loop.',
    verifier: 'A check on what the loop produced.',
    'stop rule': 'A condition that ends the run.',
  },
  quiz: {
    passingScore: 70,
    questions: [
      { id: 'q1', question: 'What starts a loop?', options: ['A trigger', 'A report'], correctIndex: 0, explanation: "The correct answer is 'A trigger'." },
      { id: 'q2', question: 'What ends a run?', options: ['Nothing', 'A stop rule'], correctIndex: 1, explanation: "The correct answer is 'A stop rule'." },
    ],
  },
  status: 'unlocked',
  bestScore: 83,
  lastAttemptAt: '2026-09-20T00:00:00.000Z',
}

const html = renderLessonHtml({ course, lesson }, '2026-09-24')

// ── The document ─────────────────────────────────────────────────────────────

describe('the document carries the lesson', () => {
  it('opens on a cover naming the course, the lesson and where it sits', () => {
    expect(html).toContain('Mastering Loop Engineering')
    expect(html).toContain('Lesson 2 of 3')
    expect(html).toContain('Designing Loops with Triggers')
  })

  it('prints every section the lesson has content for, in order', () => {
    const order = [
      'What this lesson teaches', 'The lesson', 'How the ideas connect',
      'Worked examples', 'Recap, and check yourself', 'Answer key',
    ]
    let at = -1
    for (const title of order) {
      const found = html.indexOf(title)
      expect(found, `"${title}" is missing`).toBeGreaterThan(-1)
      expect(found, `"${title}" is out of order`).toBeGreaterThan(at)
      at = found
    }
  })

  // Attempting the questions before reading the answers is the only reason to
  // print a quiz on paper at all.
  it('puts the answer key after the questions', () => {
    expect(html.indexOf('check yourself')).toBeLessThan(html.indexOf('Answer key'))
  })

  it('carries every question, its options and its answer', () => {
    expect(html).toContain('What starts a loop?')
    expect(html).toContain('What ends a run?')
    expect(html).toContain('A stop rule')
    expect(html).toContain("The correct answer is 'A trigger'.")
  })

  it('carries the examples, with their code and language', () => {
    expect(html).toContain('A sensor crosses 100 degrees')
    expect(html).toContain('if temp &gt; 100:')
    expect(html).toContain('python')
  })

  it('sets code as code and prose as prose', () => {
    expect(html).toContain('<pre>def run(loop):')
    // The paragraph opens with its first key term already marked.
    expect(html).toMatch(/<p>A <span class="term">trigger<\/span> starts the loop/)
  })

  it('renders the backticks the lesson writer was told to use', () => {
    expect(html).toContain('<code>loop.halt()</code>')
  })

  it('escapes a lesson that contains markup', () => {
    const nasty = renderLessonHtml({
      course,
      lesson: { ...lesson, title: '<script>alert(1)</script>' },
    }, '2026-09-24')
    expect(nasty).not.toContain('<script>alert(1)</script>')
    expect(nasty).toContain('&lt;script&gt;')
  })
})

// ── Absence ──────────────────────────────────────────────────────────────────

describe('a lesson that has not been written yet', () => {
  const bare: Lesson = { id: 'l3', title: 'Implementing Verifiers', order: 2 }
  const out = renderLessonHtml({ course, lesson: bare }, '2026-09-24')

  it('says the body is missing rather than printing an empty page', () => {
    expect(out).toContain('The lesson')
    expect(out).toMatch(/no explanation yet/)
  })

  it('leaves out the sections it has nothing for', () => {
    for (const title of ['How the ideas connect', 'Worked examples', 'Answer key']) {
      expect(out, `"${title}" should not be printed for an empty lesson`).not.toContain(title)
    }
  })

  // A gap in the numbering would read as a missing page rather than a section
  // that was never applicable.
  it('numbers what remains without a gap', () => {
    expect(out).toContain('>01<')
    expect(out).toContain('>02<')
    expect(out).not.toContain('>03<')
  })

  it('still shows where the lesson sits in the course', () => {
    expect(out).toContain('The syllabus in the order it was written')
  })
})

// ── The vocabulary ───────────────────────────────────────────────────────────

describe('the key terms', () => {
  it('are the ones the lesson defined', () => {
    expect(termsOf(course, lesson).map((t) => t.term)).toEqual(['trigger', 'verifier', 'stop rule'])
  })

  // A lesson written before the glossary field existed still has vocabulary —
  // but only the words it actually used. Crediting it with the whole course
  // glossary would put terms on the page the reader never met.
  it('fall back to course vocabulary the lesson actually used, and no further', () => {
    const legacy = { ...lesson, glossary: null }
    const found = termsOf(course, legacy).map((t) => t.term)
    expect(found).toContain('trigger')
    expect(found).toContain('verifier')
    expect(found, 'telemetry is never mentioned in this lesson').not.toContain('telemetry')
  })

  it('marks a term the first time it appears, and only then', () => {
    // "trigger" occurs twice in the first paragraph.
    expect(html.match(/<span class="term">trigger<\/span>/gi) ?? []).toHaveLength(1)
  })

  it('does not mark a term inside a code span', () => {
    expect(html).not.toMatch(/<code>[^<]*<span class="term"/)
  })
})

// ── The figures ──────────────────────────────────────────────────────────────

describe('where this lesson sits', () => {
  const fig = courseTrack(course, lesson)

  it('marks the lesson being read and counts what has been passed', () => {
    expect(fig).toContain('Lesson 2 of 3')
    expect(fig).toContain('1 of 3')
  })

  // The figure is a locator. The moment it starts drawing lessons as closed it
  // is telling the reader something the app stopped doing.
  it('says the track is not a sequence to be earned', () => {
    expect(fig).toMatch(/Nothing on this track is\s+closed/)
  })

  it('is left out of a course with a single lesson', () => {
    expect(courseTrack({ ...course, lessons: [course.lessons![0]!] }, lesson)).toBe('')
  })
})

describe('the concept map', () => {
  const fig = conceptMap(course, lesson)

  it('draws one line for the one pair of terms that share a paragraph', () => {
    // trigger + verifier are in paragraph one; "stop rule" is alone in two.
    expect(fig.match(/stroke-opacity="0\.45"/g) ?? []).toHaveLength(1)
  })

  // The single most dangerous thing this figure could do is imply an ordering
  // the lesson never claimed.
  it('states that a line is co-occurrence and not causation', () => {
    expect(fig).toMatch(/appear in the same\s+paragraph/)
    expect(fig).toMatch(/does not mean one\s+causes, contains or comes before the other/)
  })

  it('says so plainly when no two terms share a paragraph', () => {
    const apart = {
      ...lesson,
      explanation: 'A trigger starts it.\n\nA verifier checks it.\n\nA stop rule ends it.',
    }
    const out = conceptMap(course, apart)
    expect(out).toMatch(/no lines because no two of them\s+share a paragraph/)
    expect(out).not.toMatch(/stroke-opacity/)
  })

  it('is left out when there is not enough vocabulary to map', () => {
    expect(conceptMap(course, { ...lesson, glossary: { trigger: 'x' }, explanation: 'A trigger.' })).toBe('')
  })
})

describe('the quiz coverage grid', () => {
  const fig = quizCoverage(course, lesson)

  it('fills a dot only where the question names the term', () => {
    const filled = (fig.match(/fill="#863bff"/g) ?? []).length
    // q1 names "trigger"; q2 names "stop rule". Nothing else matches.
    expect(filled).toBe(2)
  })

  // An empty cell is the easiest thing in the document to misread, and the
  // misreading — "this term is not on the quiz, skip it" — costs the reader.
  it('says an empty dot is not the same as an untested idea', () => {
    expect(fig).toMatch(/not the same as the idea going untested/)
  })

  it('is left out when there is no quiz', () => {
    expect(quizCoverage(course, { ...lesson, quiz: null })).toBe('')
  })
})

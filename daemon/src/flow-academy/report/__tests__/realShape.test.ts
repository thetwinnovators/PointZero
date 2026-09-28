// Does a lesson carrying the fields the generator now produces actually show
// them? Written after a real PDF appeared to be missing the section — the
// question was whether the renderer was wrong or the lesson predated it.
import { describe, it, expect } from 'vitest'
import { renderLessonHtml } from '../lessonPdf.js'
import { renderCourseHtml } from '../coursePdf.js'

const course = {
  id: 'c', title: 'PDA Quality Audit Platform Workshop Planning',
  topic: 'Workshop Planning for PDA Quality Audit Platform',
  summary: 'Planning the workshop.', keyVocabulary: ['stakeholders', 'workflows'],
  lessons: [
    { id: 'l1', title: 'Understanding the Business Context', order: 0, summary: 'x' },
    { id: 'l2', title: 'Technical Deep Dive', order: 1, summary: 'y' },
  ],
}

// The exact field shape `shapeStudy` and `shapeDepth` emit.
const lesson = {
  id: 'l1', title: 'Understanding the Business Context', order: 0,
  objectives: ['Identify the teams involved'],
  explanation: 'The workshop needs the right people.\n\nEach team sees a different part.',
  examples: [{ description: 'A plan brings its roster owner.' }],
  recap: 'Get the right people in the room.',
  glossary: { stakeholders: 'The people affected by the outcome.' },
  termDetails: [
    { term: 'stakeholders', detail: 'The people who will live with the result, which is a '
      + 'wider group than the people who asked for it.' },
  ],
  questions: [
    { question: 'Why is it important to engage all relevant teams during the workshop?',
      answer: 'Because each team holds a piece of the process nobody else can describe.' },
  ],
  steps: [
    { title: 'List the teams', detail: 'Write down every team the process touches.' },
    { title: 'Find each owner', detail: 'Name one person per team.' },
  ],
  checklist: ['Every team named', 'Every owner confirmed'],
  takeaways: ['A workshop without the right people produces agreement, not information.'],
  quiz: { passingScore: 70, questions: [] },
}

describe('a lesson in the shape the generator now produces', () => {
  const html = renderLessonHtml({ course, lesson } as never, '2026-09-27')

  it('prints the questions and their answers', () => {
    expect(html).toContain('Questions to consider')
    expect(html).toContain('Why is it important to engage all relevant teams')
    expect(html).toContain('each team holds a piece of the process')
  })

  it('prints the term detail beside its definition', () => {
    expect(html).toContain('Each of these, in more detail')
    expect(html).toContain('wider group than the people who asked for it')
    expect(html).toContain('The people affected by the outcome.')
  })

  it('prints the practical half', () => {
    expect(html).toContain('Putting it to work')
    expect(html).toContain('List the teams')
    expect(html).toContain('Every team named')
  })
})


describe('the course export says the same things as the lesson export', () => {
  // These are two documents describing the same lesson, and they drifted: four
  // blocks were added to the single-lesson export and not to the course one, so
  // "Download the lesson plan" quietly omitted sections that were supposed to be
  // there. Nothing failed — both rendered, both looked fine. This is the check
  // that would have caught it.
  const courseHtml = renderCourseHtml(
    { ...course, lessons: [lesson, course.lessons[1]] } as never, '2026-09-27')

  it.each([
    ['the questions', 'Questions to consider'],
    ['their answers', 'each team holds a piece of the process'],
    ['the term deep dives', 'wider group than the people who asked for it'],
    ['the procedure', 'List the teams'],
    ['the checklist', 'Every team named'],
    ['the takeaways', 'agreement, not information'],
  ])('carries %s', (_label, needle) => {
    expect(courseHtml).toContain(needle)
  })

  it('still carries everything it carried before', () => {
    expect(courseHtml).toContain('Worked examples')
    expect(courseHtml).toContain('How the ideas connect')
    expect(courseHtml).toContain('Quick recap')
  })

  // The second thing that drifted, found the same way: somebody downloaded the
  // lesson plan and the artwork under the section headings was not in it.
  //
  // Counted rather than merely present, because the failure that matters here is
  // the artwork appearing on the first lesson and then running out — which is
  // what happens if this document reuses the single-lesson export's "each file at
  // most once" rule. One per lesson, plus the overview.
  it('opens each of its own sections with artwork, however long the course is', () => {
    const openers = (html: string) => (html.match(/class="illo"/g) ?? []).length
    expect(openers(renderLessonHtml({ course, lesson } as never, '2026-09-27')))
      .toBeGreaterThan(0)

    const two = renderCourseHtml({ ...course, lessons: [lesson, course.lessons[1]] } as never, '2026-09-27')
    expect(openers(two)).toBe(3)

    const six = renderCourseHtml({
      ...course,
      lessons: Array.from({ length: 6 }, (_, i) => ({ ...lesson, id: `l${i}`, order: i })),
    } as never, '2026-09-27')
    expect(openers(six)).toBe(7)
  })

  // A lesson without the new fields must print exactly as it always did.
  it('omits the new sections for a lesson that has none', () => {
    const bare = {
      ...lesson,
      termDetails: [], questions: [], steps: [], checklist: [], takeaways: [],
    }
    const html = renderCourseHtml({ ...course, lessons: [bare] } as never, '2026-09-27')
    expect(html).not.toContain('Questions to consider')
    expect(html).not.toContain('Putting it to work')
    expect(html).toContain('Understanding the Business Context')
  })
})

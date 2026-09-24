// A lesson, as a document somebody studies from.
//
// The layout will change. Two things must not.
//
// The first is that the export carries the lesson and nothing else: a lesson
// with no body exports as a lesson with no body, and a section with nothing in
// it is left out rather than padded.
//
// The second is the figures. They are about the subject now rather than about
// the document, but they are still built only from what the lesson wrote — its
// terms, its order, its definitions — and each caption states what from. That is
// the whole reason they can be trusted. A flow that quietly started implying one
// idea causes the next would be a picture a learner believes and cannot check,
// so those captions are asserted here: they are load-bearing, not decoration.

import { describe, it, expect } from 'vitest'
import {
  renderLessonHtml, termsOf, courseTrack, conceptFlow, iconFor, iconSvg,
  type Course, type Lesson,
} from '../lessonPdf.js'
import { inLessonOrder } from '../topicFigures.js'
import { LUCIDE } from '../icons.js'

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

// Three terms introduced in a definite order, and a block of code at the end.
// The order is what the concept flow is read on.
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

// ── The definitions, where the reader meets the word ─────────────────────────
//
// The first version underlined a term and said nothing more. On screen the
// underline gives up its definition on hover; on paper it raised a question the
// page did not answer, and the answer was two sections away.

describe('the definitions in the margin', () => {
  it('sets each term beside the paragraph that introduces it', () => {
    // Paragraph one introduces trigger and verifier; paragraph two, stop rule.
    const paras = html.split('<div class="para"')
    const first = paras.find((p) => p.includes('A <span class="term">trigger</span> starts'))!
    expect(first).toContain('A condition that starts the loop.')
    expect(first).toContain('A check on what the loop produced.')
    expect(first, 'stop rule belongs to the paragraph that introduces it')
      .not.toContain('A condition that ends the run.')

    const second = paras.find((p) => p.includes('ends the run'))!
    expect(second).toContain('A condition that ends the run.')
  })

  it('runs them down the margin in the order the sentence uses them', () => {
    const first = html.split('<div class="para"')
      .find((p) => p.includes('A <span class="term">trigger</span> starts'))!
    expect(first.indexOf('>trigger<')).toBeLessThan(first.indexOf('>verifier<'))
  })

  it('defines a term once, not everywhere it is repeated', () => {
    expect(html.match(/A condition that starts the loop\./g) ?? []).toHaveLength(2) // note + flow
    expect(html.match(/class="sidenote-d"/g) ?? []).toHaveLength(3)
  })

  // An underline this document cannot explain puts the reader back where they
  // started, so a term with no definition gets no mark.
  it('does not underline a word it has no definition for', () => {
    const legacy = renderLessonHtml({ course, lesson: { ...lesson, glossary: null } }, '2026-09-24')
    expect(legacy).toContain('trigger')            // the course vocabulary is still listed
    expect(legacy).not.toContain('class="term"')   // but nothing in the prose is marked
    expect(legacy).not.toContain('class="sidenote"')
  })
})

// ── The figures ──────────────────────────────────────────────────────────────

describe('choosing an icon for an idea', () => {
  it('picks one that matches what the words mean', () => {
    expect(iconFor('cession', 'Risk transferred from the cedent to the reinsurer'))
      .toBe('arrow-right-left')
    expect(iconFor('settlement', 'The payout once a claim is agreed')).toBe('banknote')
    expect(iconFor('stop rule', 'A condition that ends the run')).toBe('circle-stop')
    expect(iconFor('verifier', 'A check on what the loop produced')).toBe('circle-check')
  })

  // Longest keyword wins, so a term is not captured by a short word that
  // happens to sit inside it.
  it('prefers the more specific match', () => {
    expect(iconFor('settlement procedure')).toBe('banknote')
  })

  // A plain substring test put a document icon on "key performance indicators",
  // because per-FORM-ance contains `form`. A keyword has to begin a word.
  it('does not match a keyword buried inside a longer word', () => {
    expect(iconFor('key performance indicators (KPIs)',
      'Measurable variables used to evaluate a process')).toBe('chart-column')
    expect(iconFor('performance')).toBeNull()
  })

  // The stems still have to work, which is the whole reason only the start is
  // anchored: `regulat` has to reach regulatory, `verif` has to reach verifier.
  it('still matches a keyword that only starts the word', () => {
    expect(iconFor('regulatory')).toBe('scale')
    expect(iconFor('verifier')).toBe('circle-check')
    expect(iconFor('calculations')).toBe('calculator')
  })

  // The words a subject is actually taught in.
  it('reads the vocabulary of a real course', () => {
    expect(iconFor('cession', 'A formal transfer of risk to another entity'))
      .toBe('arrow-right-left')
    expect(iconFor('premium', 'The fee paid by the ceding company')).toBe('coins')
    expect(iconFor('contract', 'A legal agreement between the parties')).toBe('handshake')
    expect(iconFor('reinsurance', 'Insurance an insurer buys against its own risk')).toBe('shield')
  })

  // A decorative icon on a term it does not describe is worse than a blank: a
  // reader assumes the icons carry meaning and reads one in.
  it('returns nothing rather than a default when nothing fits', () => {
    expect(iconFor('zzzqux', 'wibble frobnitz')).toBeNull()
    expect(iconFor('')).toBeNull()
  })

  it('draws with the real Lucide artwork', () => {
    // The first path of Lucide's own circle-check, verbatim.
    expect(LUCIDE['circle-check']).toContain('<circle cx="12" cy="12" r="10"/>')
    expect(iconSvg('circle-check', 4, '#000')).toContain('stroke="#000"')
    expect(iconSvg(null, 4, '#000')).toBe('')
    expect(iconSvg('not-an-icon', 4, '#000')).toBe('')
  })
})

describe('the concept flow', () => {
  const terms = termsOf(course, lesson)
  const fig = conceptFlow(terms, lesson.explanation ?? '')

  // The order a reader will meet them, which is the lesson's order and not the
  // glossary's.
  it('runs the ideas in the order the lesson introduces them', () => {
    expect(inLessonOrder(terms, lesson.explanation ?? '').map((t) => t.term))
      .toEqual(['trigger', 'verifier', 'stop rule'])
  })

  it('carries each idea with the definition the lesson gave it', () => {
    expect(fig).toContain('A condition that starts the loop.')
    expect(fig).toContain('A check on what the loop produced.')
  })

  it('illustrates them rather than numbering them', () => {
    // trigger → zap, verifier → circle-check, stop rule → circle-stop.
    expect(fig).toContain(LUCIDE['zap'])
    expect(fig).toContain(LUCIDE['circle-check'])
    expect(fig).toContain(LUCIDE['circle-stop'])
  })

  // The one claim this figure could make and must not.
  it('says the arrows are reading order, not cause', () => {
    expect(fig).toMatch(/in the order it introduces them/)
    expect(fig).toMatch(/does not claim one causes the next/)
  })

  it('says so when it could not illustrate everything', () => {
    const odd = [{ term: 'wibble', definition: 'zzz' }, { term: 'frobnitz', definition: 'qqq' }]
    expect(conceptFlow(odd, 'wibble then frobnitz')).toMatch(/carry no icon/)
  })

  it('is left out when there is not enough to lay out', () => {
    expect(conceptFlow([{ term: 'trigger', definition: 'x' }], 'a trigger')).toBe('')
  })
})

describe('where this lesson sits', () => {
  const fig = courseTrack(course, lesson)

  // Which icon a title earns is a judgement the keyword table makes, and
  // arguing with it in a test pins an opinion rather than a property. What
  // matters is that the node is a picture of the lesson at all.
  it('marks each lesson with what it is about, not a bare number', () => {
    expect(fig).toMatch(/<g transform="translate\(/)
    expect(fig).toContain(LUCIDE['zap'])          // "Designing Loops with Triggers"
    expect(fig).toContain(LUCIDE['circle-check']) // "Implementing Verifiers"
  })

  it('counts what has been passed and marks the lesson being read', () => {
    expect(fig).toMatch(/1 of 3/)
    expect(fig).toMatch(/heavier ring is this lesson/)
  })

  // The figure is a locator. The moment it draws a lesson as closed it is
  // telling the reader something the app stopped doing.
  it('says the track is not a sequence to be earned', () => {
    expect(fig).toMatch(/Nothing here is closed/)
  })

  it('drops the "this lesson" note when there is no current lesson', () => {
    expect(courseTrack(course, null)).not.toMatch(/heavier ring/)
  })

  it('is left out of a course with a single lesson', () => {
    expect(courseTrack({ ...course, lessons: [course.lessons![0]!] }, lesson)).toBe('')
  })
})

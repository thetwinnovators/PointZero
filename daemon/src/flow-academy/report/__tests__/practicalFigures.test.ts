// daemon/src/flow-academy/report/__tests__/practicalFigures.test.ts
//
// The figures drawn from a lesson's practical half.
//
// The rule they all share: nothing is invented and nothing is padded. The order
// is the order the lesson gave, both halves of a pitfall are its words, and a
// section the lesson does not have draws nothing rather than an empty frame
// under a heading.

import { describe, it, expect } from 'vitest'
import {
  procedureFigure, pitfallFigure, checklistFigure, iconSvg, courseTrack,
} from '../topicFigures.js'
import { renderLessonHtml } from '../lessonPdf.js'

const STEPS = [
  { title: 'Collect the roster', detail: 'Pull the current provider roster from each plan.' },
  { title: 'Validate against source', detail: 'Compare every field to the authoritative record.' },
  { title: 'Score the gaps', detail: 'Count what disagreed and weight it by field importance.' },
]

const PITFALLS = [
  { mistake: 'Auditing every field equally', instead: 'Weight by what affects member access first.' },
  { mistake: 'Running the audit once', instead: 'Put it on a recurring cycle so drift is caught.' },
]

describe('the procedure figure', () => {
  const html = procedureFigure(STEPS)

  it('draws a card per step, numbered in the order given', () => {
    expect(html).toContain('Collect the roster')
    expect(html).toContain('Validate against source')
    // The numbering is the lesson's sequence, so it must not be re-sorted.
    expect(html.indexOf('Collect the roster')).toBeLessThan(html.indexOf('Score the gaps'))
    expect(html).toMatch(/step-n">1</)
    expect(html).toMatch(/step-n">3</)
  })

  it('says the numbering is order and not ranking', () => {
    expect(html).toMatch(/what to do first, not a ranking/)
  })

  // A single step is a sentence, not a procedure.
  it('draws nothing for fewer than two steps', () => {
    expect(procedureFigure([STEPS[0]])).toBe('')
    expect(procedureFigure([])).toBe('')
    expect(procedureFigure(undefined)).toBe('')
    expect(procedureFigure('not a list')).toBe('')
  })

  it('caps a runaway list rather than printing pages of it', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ title: `Step ${i}`, detail: 'x' }))
    expect((procedureFigure(many).match(/step-card/g) ?? []).length).toBe(6)
  })

  it('escapes text that came from the model', () => {
    const html = procedureFigure([
      { title: '<script>alert(1)</script>', detail: 'a & b' },
      { title: 'Second', detail: 'ok' },
    ])
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('a &amp; b')
  })
})

describe('the pitfall figure', () => {
  const html = pitfallFigure(PITFALLS)

  it('keeps each mistake beside its correction', () => {
    expect(html).toContain('Auditing every field equally')
    expect(html).toContain('Weight by what affects member access first.')
    expect(html).toMatch(/Commonly/)
    expect(html).toMatch(/Instead/)
  })

  // A mistake with no correction tells somebody to worry and nothing else, so
  // the gap is shown rather than filled in.
  it('leaves an unpaired mistake blank, and says how many', () => {
    const html = pitfallFigure([{ mistake: 'Something goes wrong' }])
    expect(html).toContain('Something goes wrong')
    expect(html).toContain('—')
    expect(html).toMatch(/1 of them came without a correction/)
  })

  it('does not mention unpaired mistakes when every one is paired', () => {
    expect(html).not.toMatch(/came without a correction/)
  })

  it('draws nothing when there are none', () => {
    expect(pitfallFigure([])).toBe('')
    expect(pitfallFigure(null)).toBe('')
  })

  it('drops an entry with no mistake at all', () => {
    expect(pitfallFigure([{ instead: 'do this' }])).toBe('')
  })
})

describe('the checklist figure', () => {
  const items = ['Roster pulled from every plan', 'Gaps scored', 'Owner assigned for each gap']
  const html = checklistFigure(items)

  it('draws a box per item', () => {
    expect((html.match(/chk-box/g) ?? []).length).toBe(3)
    for (const t of items) expect(html).toContain(t)
  })

  // This is a page people take into a meeting: a pre-ticked box would be a
  // claim about work nobody did.
  it('leaves every box empty, and says why', () => {
    expect(html).not.toMatch(/checked|✓|&check;/)
    expect(html).toMatch(/nothing here has been ticked for you/)
  })

  it('draws nothing for a single check', () => {
    expect(checklistFigure(['only one'])).toBe('')
  })

  it('ignores blank entries rather than drawing empty rows', () => {
    expect((checklistFigure(['real', '', '   ', 'also real']).match(/chk-row/g) ?? []).length)
      .toBe(2)
  })
})

describe('a lesson with none of it', () => {
  // Lessons written before these sections existed must print exactly what they
  // printed before, not three empty frames.
  it('draws no figure at all', () => {
    expect(procedureFigure(undefined)).toBe('')
    expect(pitfallFigure(undefined)).toBe('')
    expect(checklistFigure(undefined)).toBe('')
  })
})

describe('the practical half reaches the page', () => {
  const lesson = {
    id: 'l1',
    title: 'Data Validation and Audit Cycles',
    order: 0,
    objectives: ['Run a recurring audit cycle'],
    explanation: 'An audit cycle is a repeating pass over the provider roster.\n\n'
      + 'Each pass compares every field against an authoritative source.',
    examples: [{ description: 'A plan submits a roster with 12% of addresses wrong.' }],
    recap: 'Audits repeat and disagreements are scored.',
    glossary: { 'audit cycle': 'A repeating pass over the roster.' },
    steps: STEPS,
    pitfalls: PITFALLS,
    checklist: ['Roster pulled from every plan', 'Gaps scored by member impact'],
    takeaways: ['An audit that does not repeat measures one day, not data quality.'],
    quiz: { passingScore: 70, questions: [] },
  }
  const course = {
    id: 'c1',
    title: 'PDA Quality Audit Platform',
    topic: 'provider-data quality audits',
    summary: 'Designing a provider-data quality and audit platform.',
    keyVocabulary: ['audit cycle'],
    lessons: [lesson, { id: 'l2', title: 'Infrastructure', order: 1, summary: 'x' }],
  }

  const html = renderLessonHtml({ course, lesson } as never, '2026-09-27')

  it('prints the section and its three parts', () => {
    expect(html).toContain('Putting it to work')
    expect(html).toContain('How to do it')
    expect(html).toContain('What usually goes wrong')
    expect(html).toContain('Before you call it done')
  })

  it('prints the lesson’s own steps, corrections and checks', () => {
    expect(html).toContain('Collect the roster')
    expect(html).toContain('Weight by what affects member access first.')
    expect(html).toContain('Roster pulled from every plan')
  })

  it('prints the takeaways', () => {
    expect(html).toContain('Worth remembering')
    expect(html).toContain('measures one day, not data quality')
  })

  it('carries the styles the figures need', () => {
    for (const cls of ['.step-card', '.pit-row', '.chk-box']) expect(html).toContain(cls)
  })

  // A lesson written before these sections existed must print what it always
  // printed — not three empty frames under a new heading.
  it('omits the whole section for a lesson without any of it', () => {
    const bare = { ...lesson, steps: [], pitfalls: [], checklist: [], takeaways: [] }
    const out = renderLessonHtml({ course, lesson: bare } as never, '2026-09-27')
    expect(out).not.toContain('Putting it to work')
    // and still renders the rest
    expect(out).toContain('Data Validation and Audit Cycles')
  })
})

describe('icon line weight', () => {
  // stroke-width is in viewBox units and therefore scaled by the icon's size,
  // which is why tuning the number never held: the same value was a different
  // amount of ink at 6mm than at 12mm. non-scaling-stroke takes it out of the
  // scaling, so 1 means one pixel everywhere.
  it('draws a one-pixel line that does not scale with the icon', () => {
    const small = iconSvg('coins', 6, '#000')
    const large = iconSvg('coins', 14, '#000')
    for (const svg of [small, large]) {
      expect(svg).toContain('stroke-width="1"')
      expect(svg).toContain('vector-effect="non-scaling-stroke"')
    }
  })

  it('uses the same weight inside a placed figure', () => {
    // courseTrack places icons through iconAt, under a scale transform.
    const html = courseTrack({
      id: 'c', title: 'A course', lessons: [
        { id: 'a', title: 'Money and premiums', order: 0, summary: 'x', status: 'passed' },
        { id: 'b', title: 'Settlement', order: 1, summary: 'y', status: 'unlocked' },
      ],
    } as never, null)
    expect(html).toContain('vector-effect="non-scaling-stroke"')
    // Only the icon groups: the thin rules on the track's circles and its
    // baseline are deliberate 0.6 hairlines and are not icon strokes.
    const iconGroups = html.match(/<g transform="translate[^>]*>/g) ?? []
    expect(iconGroups.length).toBeGreaterThan(0)
    for (const g of iconGroups) {
      expect(g).toContain('stroke-width="1"')
      // The old code divided the width by the scale; a non-scaling stroke must
      // not, or the correction would be applied twice.
      expect(g).not.toMatch(/stroke-width="(?!1")/)
    }
  })

  it('carries no weight at all when there is no icon', () => {
    expect(iconSvg(null, 6, '#000')).toBe('')
    expect(iconSvg('not-a-real-icon', 6, '#000')).toBe('')
  })
})

describe('the deep dives and the questions', () => {
  const base = {
    id: 'l1', title: 'Data Validation and Audit Cycles', order: 0,
    objectives: ['Run a recurring audit cycle'],
    explanation: 'An audit cycle is a repeating pass.\n\nEach pass compares fields.',
    examples: [{ description: 'A plan submits a roster.' }],
    recap: 'Audits repeat.',
    glossary: {
      'audit cycle': 'A repeating pass over the roster.',
      drift: 'The staleness that accumulates between confirmations.',
    },
    quiz: { passingScore: 70, questions: [] },
  }
  const course = {
    id: 'c1', title: 'PDA Quality Audit Platform', topic: 'provider-data quality',
    summary: 'Designing the platform.', keyVocabulary: ['audit cycle', 'drift'],
    lessons: [base, { id: 'l2', title: 'Infrastructure', order: 1, summary: 'x' }],
  }
  const lesson = {
    ...base,
    termDetails: [
      { term: 'drift', detail: 'Provider data is correct on the day it is confirmed and '
        + 'wrong some time after. Nobody changes it; the world changes around it. Without a '
        + 'name for that gap there is no way to argue for auditing again.' },
      { term: 'audit cycle', detail: 'A single audit measures one day. Repeating it is what '
        + 'turns a snapshot into a measurement of how fast the directory decays.' },
    ],
    questions: [
      { question: 'Why does auditing once fail to improve directory quality?',
        answer: 'Because it measures a single day. Drift accumulates continuously, so a '
          + 'directory that was clean in March is not clean in June.' },
      { question: 'What happens if every field is weighted equally?',
        answer: 'The fix list gets ordered by how many mismatches there are rather than by '
          + 'how much harm they do, so suite-number corrections outrank wrong counties.' },
    ],
  }

  const html = renderLessonHtml({ course, lesson } as never, '2026-09-27')

  it('explains each term beyond its one-line definition', () => {
    expect(html).toContain('Each of these, in more detail')
    expect(html).toContain('the world changes around it')
    expect(html).toContain('turns a snapshot into a measurement')
  })

  // The glossary line is the quick pin-down and stays; the paragraph is what
  // teaches. Losing either would be losing a different reader.
  it('keeps the short definition alongside the deep dive', () => {
    expect(html).toContain('The staleness that accumulates between confirmations.')
    expect(html).toContain('deep-def')
  })

  it('prints the questions with their answers', () => {
    expect(html).toContain('Questions to consider')
    expect(html).toContain('Why does auditing once fail')
    expect(html).toContain('a directory that was clean in March is not clean in June')
  })

  // Older lessons have neither field. They must print exactly as before.
  it('omits both for a lesson that has neither', () => {
    const out = renderLessonHtml({ course, lesson: base } as never, '2026-09-27')
    expect(out).not.toContain('Each of these, in more detail')
    expect(out).not.toContain('Questions to consider')
    expect(out).toContain('Data Validation and Audit Cycles')
  })

  // A deep dive on a term the lesson never defined would be this document
  // teaching something the lesson did not.
  it('still renders a detail whose term is not in the glossary, without inventing a definition', () => {
    const odd = { ...lesson, termDetails: [{ term: 'unlisted', detail: 'Some context.' }] }
    const out = renderLessonHtml({ course, lesson: odd } as never, '2026-09-27')
    expect(out).toContain('Some context.')
    expect(out).toContain('unlisted')
  })
})

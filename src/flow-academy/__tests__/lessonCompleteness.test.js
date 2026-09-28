// src/flow-academy/__tests__/lessonCompleteness.test.js
//
// Holding a lesson to the size its own prompt asked for.
//
// The prompt has always said "minimum 3 paragraphs", "exactly 2" examples and
// "5 to 10" glossary terms. Nothing checked, so a local model could agree and
// then return one paragraph with no examples — and real courses did: four of
// eight lessons came back at one paragraph, two with no examples and no
// glossary at all. `typeof explanation === 'string'` passes a hundred-word
// lesson as readily as a thousand-word one.
//
// These cover the check that decides whether to ask again.

import { describe, it, expect } from 'vitest'
import { __testing } from '../courseGenerator.js'

const { whatIsMissing, paragraphsIn, LESSON_MINIMUMS } = __testing

const para = (n) => Array.from({ length: n }, (_, i) => `Paragraph ${i + 1} text.`).join('\n\n')
const examples = (n) => Array.from({ length: n }, (_, i) => ({ description: `Example ${i}` }))
const glossary = (n) => Object.fromEntries(
  Array.from({ length: n }, (_, i) => [`term${i}`, `Definition ${i}.`]))

describe('counting paragraphs', () => {
  it('counts blocks separated by a blank line', () => {
    expect(paragraphsIn('one\n\ntwo\n\nthree')).toBe(3)
  })

  it('tolerates the whitespace a model leaves between them', () => {
    expect(paragraphsIn('one\n   \ntwo')).toBe(2)
  })

  it('does not count a single wrapped paragraph as several', () => {
    expect(paragraphsIn('one line\nstill the same paragraph')).toBe(1)
  })

  it('counts nothing as nothing', () => {
    expect(paragraphsIn('')).toBe(0)
    expect(paragraphsIn(null)).toBe(0)
  })
})

describe('what a short lesson is missing', () => {
  it('says nothing about a lesson that met the promise', () => {
    expect(whatIsMissing(para(3), examples(2), glossary(5))).toEqual([])
  })

  // The exact case seen in real courses.
  it('names all three when a lesson came back as one paragraph and nothing else', () => {
    const missing = whatIsMissing(para(1), [], {})
    expect(missing).toHaveLength(3)
    expect(missing.join(' ')).toMatch(/only 1 paragraph/)
    expect(missing.join(' ')).toMatch(/only 0 worked examples/)
    expect(missing.join(' ')).toMatch(/glossary has 0 terms/)
  })

  it('names only what is actually short', () => {
    const missing = whatIsMissing(para(4), examples(2), glossary(1))
    expect(missing).toHaveLength(1)
    expect(missing[0]).toMatch(/glossary/)
  })

  // The message goes into the follow-up prompt, so it has to say the number —
  // "the explanation is short" gives the model nothing to aim at.
  it('states the count and the target, so the follow-up can aim at it', () => {
    const [first] = whatIsMissing(para(1), examples(2), glossary(5))
    expect(first).toMatch(/1 paragraph/)
    expect(first).toMatch(new RegExp(`at least ${LESSON_MINIMUMS.paragraphs}`))
  })

  it('gets the singular and plural right', () => {
    expect(whatIsMissing(para(1), examples(1), glossary(1)).join(' '))
      .toMatch(/is only 1 worked example —/)
    expect(whatIsMissing(para(1), examples(0), glossary(1)).join(' '))
      .toMatch(/are only 0 worked examples/)
  })

  // An example object with neither a description nor code is a shape the model
  // returned, not an example anybody can read.
  it('does not count an empty example as an example', () => {
    const missing = whatIsMissing(para(3), [{ description: '' }, { description: '' }], glossary(5))
    expect(missing.join(' ')).toMatch(/0 worked examples/)
  })

  it('counts an example that is only code', () => {
    const missing = whatIsMissing(para(3), [{ code: 'x = 1' }, { code: 'y = 2' }], glossary(5))
    expect(missing).toEqual([])
  })
})

// FlowAgent has a 15-step agent loop that almost never ran. The only ways in
// were naming an integration or naming a tool, and a message over 60 words was
// barred outright — so the more carefully the user described a multi-step task,
// the more certain it was to get a one-shot answer.
//
// These tests hold both directions: real multi-step work reaches the loop, and
// ordinary questions do not (a 15-step loop over a simple question is worse
// than answering it — every step is a model call).

import { describe, it, expect } from 'vitest'
import { looksMultiStep } from '../retrieve.js'

describe('looksMultiStep — reaches the agent loop', () => {
  it('recognises sequenced work', () => {
    for (const q of [
      'find my lowest scoring venture idea and then research the weak pillar',
      'read the top three research documents, after that update the topic tags',
      'check the scorecard and then re-score the momentum strategy',
    ]) {
      expect(looksMultiStep(q), q).toBe(true)
    }
  })

  it('recognises work repeated across a set', () => {
    expect(looksMultiStep('for each venture idea below 85, find the weakest pillar')).toBe(true)
    expect(looksMultiStep('review all of my saved documents and list the off-topic ones')).toBe(true)
  })

  it('recognises a result that depends on first finding something out', () => {
    expect(looksMultiStep('figure out why the research job saved nothing and check the logs')).toBe(true)
    expect(looksMultiStep('investigate which strategy lost the most and rank them')).toBe(true)
  })

  it('recognises iteration to a standard', () => {
    expect(looksMultiStep('keep trying until the idea scores above 85, then re-score it')).toBe(true)
  })

  // The specific failure that motivated this: a rich description of real work,
  // long enough that the old 60-word guard forced it out of the loop.
  it('lets a long, well-specified task through — length is not a disqualifier', () => {
    const long = 'I want you to look at every venture idea currently sitting below the '
      + 'eighty-five percent bar, work out which of the five pillars is dragging each one '
      + 'down the most, search for evidence that would raise that specific pillar, and then '
      + 're-score them so I can see which ones actually moved and which are still stuck '
      + 'where they were before you started looking into any of this for me today.'
    expect(long.split(/\s+/).length).toBeGreaterThan(60)   // the old guard would have barred it
    expect(looksMultiStep(long)).toBe(true)
  })
})

describe('looksMultiStep — stays out of the way', () => {
  it('leaves ordinary questions alone', () => {
    for (const q of [
      'what do my documents say about loop engineering',
      'how much did I spend on food last month',
      'summarise this article',
      'add "The Autonomous Financial Advisor" in venture flow',
      'search the web for product design ideas',
      'hey',
    ]) {
      expect(looksMultiStep(q), q).toBe(false)
    }
  })

  // "Then" is common in ordinary prose. One marker with no action verb is not
  // a multi-step task, or every casual message would open a 15-step loop.
  it('is not fooled by a rhetorical "then"', () => {
    expect(looksMultiStep('so what happens then')).toBe(false)
    expect(looksMultiStep('if that is true then I am confused')).toBe(false)
  })

  it('handles empty input', () => {
    expect(looksMultiStep('')).toBe(false)
    expect(looksMultiStep(null)).toBe(false)
  })
})

// The request that exposed the gap: no sequencing word at all, just two
// imperatives joined by a plain "and", plus a bar the result must clear.
// It was classified single-step, grabbed by the single-action detector, and
// answered with the raw string "an idea needs a title".
describe('looksMultiStep — two imperatives joined by "and"', () => {
  it('catches the venture request verbatim', () => {
    expect(looksMultiStep(
      "Find a product idea that doesn't involve AI but would be useful for the masses "
      + 'and add it to venture flow. The idea has to score above 80%',
    )).toBe(true)
  })

  it('catches two distinct pieces of work with no sequencing word', () => {
    expect(looksMultiStep('find a good article and save it to my documents')).toBe(true)
    expect(looksMultiStep('list my topics and rank them by signal count')).toBe(true)
  })

  it('catches a bar the result has to clear', () => {
    expect(looksMultiStep('write me an idea that must score above 80%')).toBe(true)
    expect(looksMultiStep('it has to score at least 85')).toBe(true)
  })

  // Counted distinct, so repetition of one verb is still one piece of work.
  it('is not fooled by the same verb twice', () => {
    expect(looksMultiStep('search and search again')).toBe(false)
  })

  // Single-verb requests must stay on their existing paths.
  it('leaves single-action requests where they were', () => {
    expect(looksMultiStep('add "The Autonomous Financial Advisor" in venture flow')).toBe(false)
    expect(looksMultiStep('search the web for product design ideas')).toBe(false)
    expect(looksMultiStep('what do my documents say about loop engineering')).toBe(false)
  })
})

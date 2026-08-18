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

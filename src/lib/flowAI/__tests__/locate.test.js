// src/lib/flowAI/__tests__/locate.test.js
//
// "Where is X" is answered by going there. The risk in that is navigating
// somebody away from what they were doing because a sentence happened to
// contain a feature's name, so most of these tests are about when NOT to move.

import { describe, it, expect } from 'vitest'
import { isLocationQuestion, locateFromQuery, locationReply, routeMapFromFeatures } from '../locate.js'
import { FEATURES } from '../flowAgentKnowledgeBase.js'

describe('recognising a question about where something is', () => {
  it.each([
    'where is Token Flow',
    "where's Flow Reports",
    'where are the Venture Flow projects',
    'how do I find Flow Academy',
    'take me to Flow Trade',
    'show me the page for Agent Watch',
    'open Flow Code',
  ])('treats "%s" as a location question', (q) => {
    expect(isLocationQuestion(q)).toBe(true)
  })

  // A question about the thing deserves prose, not a page. Navigating away
  // while somebody is reading an answer is worse than answering slowly.
  it.each([
    'what is Token Flow',
    "what's Flow Reports",
    'what is Flow Academy and where does it live',
    'what are the Venture Flow stages',
  ])('leaves "%s" to be answered in words', (q) => {
    expect(isLocationQuestion(q)).toBe(false)
  })

  it('is not a location question with no question in it', () => {
    expect(isLocationQuestion('')).toBe(false)
    expect(isLocationQuestion('Token Flow')).toBe(false)
  })
})

describe('resolving one to a place', () => {
  it('finds the route and the rail entry it hangs under', () => {
    const got = locateFromQuery('where is Token Flow')
    expect(got.route).toBe('/token-flow')
    expect(got.railLabel).toBe('Token Flow')
    expect(got.feature.name).toBe('Token Flow')
  })

  it.each([
    ['where is Flow Reports', '/flow-reports'],
    ['take me to Venture Flow', '/venture-flow'],
    ['how do I find Flow Academy', '/education'],
    ['where is Agent Watch', '/agent-watch'],
  ])('%s → %s', (q, route) => {
    expect(locateFromQuery(q)?.route).toBe(route)
  })

  // The important negative. A location question naming nothing must not pick a
  // feature at random and move somebody's screen.
  it('stays put when the question names no feature', () => {
    expect(locateFromQuery('where did I put that pricing note')).toBeNull()
    expect(locateFromQuery('where are my keys')).toBeNull()
  })

  it('says where it is going in one line', () => {
    expect(locationReply(locateFromQuery('where is Flow Reports')))
      .toBe('Flow Reports is under Flow Reports in the left rail — opening it now.')
  })
})

describe('the route map the navigate action uses', () => {
  const map = routeMapFromFeatures()

  // The drift this replaces: four features had shipped and none could be opened
  // by asking, because the map was a second hand-kept copy of the same facts.
  it.each(['token flow', 'flow reports', 'agent watch', 'poschi reports'])(
    'knows how to open %s', (name) => {
      expect(map[name]).toBeTruthy()
    })

  it('covers every feature that has a route', () => {
    const missing = FEATURES
      .filter((f) => f.location?.route)
      .filter((f) => !map[f.name.toLowerCase()])
      .map((f) => f.name)
    expect(missing).toEqual([])
  })
})

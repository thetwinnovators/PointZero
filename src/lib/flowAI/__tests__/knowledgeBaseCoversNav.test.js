// src/lib/flowAI/__tests__/knowledgeBaseCoversNav.test.js
//
// Flow AI knows what FlowAgent is only because this knowledge base says so. The
// app grew four features — Token Flow, Flow Reports, POSCHI Reports and Agent
// Watch — and nothing here changed, so Flow AI described Flow Reports as a view
// of financial metrics and transactions and said Flow Academy did not exist.
//
// Nothing in the build could have caught that: a missing entry is not a type
// error and not a failing render. This test is the thing that catches it. It
// reads the left rail, which is the list of what the product actually offers,
// and fails if a destination there has no entry here.

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FEATURES, featureFromQuery, buildProductKnowledgeBlock } from '../flowAgentKnowledgeBase.js'

/** Every route and label in the left rail, read from the source rather than
 *  copied, so the two cannot drift apart quietly. */
function navEntries() {
  const src = readFileSync(
    join(process.cwd(), 'src/components/layout/LeftRail.jsx'), 'utf8')
  const out = []
  const re = /\{\s*to:\s*'([^']+)'\s*,\s*label:\s*'([^']+)'/g
  let m
  while ((m = re.exec(src)) !== null) out.push({ route: m[1], label: m[2] })
  return out
}

describe('the knowledge base covers what the app offers', () => {
  const nav = navEntries()

  it('reads the left rail at all', () => {
    expect(nav.length).toBeGreaterThan(10)
  })

  it.each(navEntries())('knows about $label ($route)', ({ route, label }) => {
    const byRoute = FEATURES.find((f) => f.location.route === route)
    const byName = FEATURES.find((f) => f.name.toLowerCase() === label.toLowerCase())
    expect(
      byRoute ?? byName,
      `The left rail offers "${label}" at ${route} and the knowledge base has no entry `
      + `for it. Flow AI will invent an answer when somebody asks what it is. Add a `
      + `record to FEATURES in flowAgentKnowledgeBase.js.`,
    ).toBeTruthy()
  })

  // The two that were answered from the user's research documents rather than
  // from the product, because the block that should have described them was
  // being dropped whole.
  it.each([
    ['What is Flow Reports?', 'Flow Reports'],
    ['What is Token Flow?', 'Token Flow'],
    ['What is Flow Academy?', 'Flow Academy'],
    ['What is Venture Flow?', 'Venture Flow'],
    ['where is agent watch', 'Agent Watch'],
  ])('reads %s as a question about %s', (query, expected) => {
    expect(featureFromQuery(query)?.name).toBe(expected)
  })

  it('does not find a feature in a question that names none', () => {
    expect(featureFromQuery('what did I save about pricing last week')).toBeNull()
    expect(featureFromQuery('')).toBeNull()
  })
})

describe('the block that goes to the model', () => {
  // The bug this exists to prevent. The old builder, when over its cap, rebuilt
  // itself without the list of features — leaving a model that had no idea most
  // of the product existed and answered from whatever documents it was handed.
  it('keeps the list of every feature even at an impossible budget', () => {
    const block = buildProductKnowledgeBlock({ pathname: '/flow-reports' },
      { query: 'What is Flow Academy?', maxLen: 200 })
    expect(block).toContain('EVERY FEATURE IN FLOWAGENT')
    expect(block).toContain('Flow Academy')
  })

  it('carries the named feature in full, whatever page the question came from', () => {
    const block = buildProductKnowledgeBlock({ pathname: '/flow-reports' },
      { query: 'What is Token Flow?' })
    expect(block).toContain('THE FEATURE THIS QUESTION IS ABOUT')
    expect(block).toContain('Counts the tokens')
  })

  it('works with no route at all, because the product is the same either way', () => {
    const block = buildProductKnowledgeBlock(null, { query: 'What is Flow Reports?' })
    expect(block).toContain('Flow Reports')
    expect(block).toContain('EVERY FEATURE IN FLOWAGENT')
  })

  // The specific wrong answers that started this.
  it('says what Flow Reports and Token Flow actually are', () => {
    const reports = FEATURES.find((f) => f.key === 'flow-reports')
    expect(reports.purpose).toMatch(/repositor/i)
    expect(reports.purpose).toMatch(/nothing to do with money/i)

    const token = FEATURES.find((f) => f.key === 'token-flow')
    expect(token.purpose).toMatch(/context window/i)
    expect(token.purpose).toMatch(/not a cryptocurrency/i)
  })
})

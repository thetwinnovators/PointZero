// src/lib/chat/__tests__/productQuestionsBeatDocuments.test.js
//
// Flow AI is part of FlowAgent, not a chatbot given notes about it. Asked what
// Token Flow is, it answered: "there is no specific document covering Token
// Flow. The documents cover UX design, position sizing in trading, drawdown in
// trading…" — the user's own research, offered as evidence about the product it
// lives inside.
//
// Three things caused that, and each is pinned here.
//
//  1. The priority order the prompt gives the model listed identity, then
//     documents, then general knowledge. A question about a feature fell
//     through to general knowledge and the model invented from the name.
//  2. Every path through the prompt then told it to say a document was missing
//     and offer to have one added.
//  3. The knowledge block itself was headed "PRODUCT KNOWLEDGE", which reads as
//     one more retrieved source rather than as self-knowledge.

import { describe, it, expect } from 'vitest'
import { buildSystemMessage } from '../retrieve.js'
import { buildProductKnowledgeBlock } from '../../flowAI/flowAgentKnowledgeBase.js'

const routeContext = { pathname: '/flow-reports' }

/** The three shapes buildSystemMessage can return: nothing retrieved, excerpts
 *  retrieved, and a context block the pipeline already built. A question about
 *  the product has to be answered the same way in all three. */
const prompts = (query) => {
  const knowledge = buildProductKnowledgeBlock(routeContext, { query })
  // Positional, matching buildSystemMessage(retrieved, userQuery, allMemory,
  // _topics, _notes, intent, folders, overrideContextText, allDocuments,
  // recentMessages, routeContext, productKnowledge).
  const call = (retrieved, override) => buildSystemMessage(
    retrieved, query, [], [], [], 'retrieval_request', {}, override, [], [],
    routeContext, knowledge)

  return {
    'no documents matched': call([], null),
    // A retrieved item as the formatter expects one: it reads `meta._kind`.
    'documents matched': call(
      [{
        title: 'Position sizing in trading',
        content: 'Risk 1% per trade.',
        meta: { _kind: 'document', type: 'document' },
      }], null),
    'pipeline context': call([], 'CONTEXT: something the pipeline built'),
  }
}

describe('a question about FlowAgent itself', () => {
  const built = prompts('What is Token Flow?')

  it.each(Object.keys(built))('is answered from self-knowledge on the %s path', (path) => {
    expect(built[path]).toContain('FLOWAGENT PRODUCT KNOWLEDGE')
    expect(built[path]).toMatch(/self-knowledge, not a document/i)
  })

  it.each(Object.keys(built))('carries what Token Flow actually is on the %s path', (path) => {
    expect(built[path]).toContain('Token Flow')
    expect(built[path]).toMatch(/context window/i)
  })

  it.each(Object.keys(built))('tells the model not to call it a missing document on the %s path',
    (path) => {
      expect(built[path]).toMatch(/not a document/i)
    })

  // The exact failure. The prompt used to rank documents above self-knowledge,
  // so a feature question reached "answer from general knowledge" and the model
  // described what the name sounded like.
  it('ranks questions about FlowAgent above questions about saved documents', () => {
    const p = built['documents matched']
    const productRule = p.indexOf('Questions about FlowAgent itself')
    const documentRule = p.indexOf('Questions that match a saved document')
    expect(productRule).toBeGreaterThan(-1)
    expect(documentRule).toBeGreaterThan(-1)
    expect(productRule).toBeLessThan(documentRule)
  })

  it('says the saved documents are not about this app', () => {
    expect(built['documents matched']).toMatch(/their research; they are not about you/i)
  })
})

describe('every feature the app offers reaches the model', () => {
  it.each([
    ['Flow Reports', /repositor/i],
    ['Token Flow', /context window/i],
    ['Flow Academy', /course/i],
    ['Venture Flow', /venture|validation/i],
    ['Agent Watch', /agent/i],
  ])('%s is described, not left to be guessed from its name', (name, shape) => {
    const prompt = prompts(`What is ${name}?`)['no documents matched']
    expect(prompt).toContain(name)
    expect(prompt).toMatch(shape)
  })
})

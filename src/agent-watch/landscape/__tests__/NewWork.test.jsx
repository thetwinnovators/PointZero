// Which agent a request gets handed to, decided from the words in it.
//
// This is where the higgsfield loop started. "how many emails did I receive
// from X" matched the `how many` rule, was routed to a venture-opportunity
// evaluation, and sent a web-research agent to look on the public internet for
// the contents of a private inbox. It ran seven times and correctly found
// nothing each time — every component behaving properly, on a question that had
// been sent to the wrong place before any of them saw it.
//
// The rules are ordered and the shapes are positional, so both an ordering
// mistake and an off-by-one in the array produce a plausible-looking routing to
// the wrong agent. Hence tests that name the TYPE rather than the index.

import { describe, it, expect } from 'vitest'
import { suggestShape } from '../NewWork.jsx'

const typeOf = (text) => suggestShape(text).type

describe('routing a request to a shape', () => {
  // The regression. Subject beats phrasing: a question about the user's own
  // mail is answered from the mailbox or not at all, however it is worded.
  it('sends mail questions to the mailbox, whatever rule the wording would hit', () => {
    expect(typeOf('see if I got any emails from hello@deeperlearning.producthunt.com')).toBe('mailbox_lookup')
    expect(typeOf('how many emails did I receive from higgsfield?')).toBe('mailbox_lookup')
    expect(typeOf('why did I not get any emails about the invoice')).toBe('mailbox_lookup')
    expect(typeOf('check my inbox for the contract')).toBe('mailbox_lookup')
  })

  // "how many" and "why" would both route to a venture evaluation on their own.
  // The point of the mail rule running first is that they no longer get to.
  it('still routes those same words to research when the subject is not mail', () => {
    expect(typeOf('how many providers stop before their first booking')).toBe('venture_opportunity_evaluation')
    expect(typeOf('why do new providers churn')).toBe('venture_opportunity_evaluation')
  })

  // Flow Inbox has no writable scope. Routing a send here would produce a task
  // that looks handled and then blocks, which is worse than not matching.
  it('does not claim sending, drafting or replying', () => {
    expect(typeOf('send an email to greg@example.com about the contract')).not.toBe('mailbox_lookup')
    expect(typeOf('draft a reply to the accountant')).not.toBe('mailbox_lookup')
  })

  it('keeps the shapes it already had', () => {
    expect(typeOf('is it worth building a scheduling tool for stylists')).toBe('venture_opportunity_evaluation')
    expect(typeOf('what do scheduling platforms charge providers in 2026')).toBe('research_question')
  })

  // The form lists three examples and labels each with a shape. Suggesting a
  // different one for the example's own text is the form disagreeing with
  // itself in front of the user — and it did, for the lookup example, because
  // "check whether ... has failed" contains both "whether" and "fail".
  it('agrees with the examples it offers', () => {
    expect(typeOf('Find out why new providers stop before their first booking'))
      .toBe('venture_opportunity_evaluation')
    expect(typeOf('What do scheduling platforms charge providers for payments in 2026'))
      .toBe('research_question')
    expect(typeOf('Check whether any scheduled job has failed this week')).toBe('lookup')
  })

  it('suggests research for an empty box rather than guessing', () => {
    expect(typeOf('')).toBe('research_question')
    expect(typeOf('   ')).toBe('research_question')
  })
})

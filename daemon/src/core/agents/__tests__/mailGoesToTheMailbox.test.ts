// A question about the owner's mailbox reaches the agent that has a mailbox.
//
// ── The run this is written from ─────────────────────────────────────────────
//
// Four tasks sat blocked on Flow Research for twelve days:
//
//   7 attempts · "how many emails did I receive from higgsfield?"
//   2 attempts · "hello@deeperlearning.producthunt.com"
//   1 attempt  · "see if I got any emails from hello@deeperlearning.producthunt.com"
//
// Flow Research did nothing wrong. It searched the open web, fetched sixteen
// pages, rejected all of them as off-subject and said so — which is the correct
// answer to "what has been published about the contents of your private
// inbox". Flow Inbox, which has the mailbox tool, sat available the whole time.
//
// Two things put it there. The task type is a machine name — `research_question`
// — and every matcher tests it as free text, so the word "research" inside the
// type made Flow Research match anything filed that way. And when several
// agents matched, the list was ordered by maturity alone, so a tie fell to
// whichever was registered first.

import { describe, it, expect } from 'vitest'
import { createFlowResearchAgent } from '../flowResearchAgent.js'
import { createVentureFlowAgent } from '../ventureFlowAgent.js'
import { createFlowInboxAgent, isAboutOwnMailbox } from '../flowInboxAgent.js'
import type { AgentTask } from '../../contracts/index.js'

const task = (type: string, objective: string): AgentTask => ({
  id: 't1', title: objective.slice(0, 60), type, objective,
  status: 'queued', createdAt: '2026-09-28T00:00:00.000Z',
  relatedEntityIds: [], goalIds: [],
} as unknown as AgentTask)

const research = createFlowResearchAgent({} as never)
const venture = createVentureFlowAgent({} as never)
const inbox = createFlowInboxAgent({})

// The four real objectives, with the types they were actually filed under.
const REAL = [
  ['research_question', 'see if I got any emails from hello@deeperlearning.producthunt.com'],
  ['venture_opportunity_evaluation', 'how many emails did I receive from higgsfield?'],
  ['mailbox_lookup', 'Summarise the mail from my accountant this week'],
] as const

describe('a mail question, however it was filed', () => {
  it.each(REAL)('is declined by Flow Research when filed as %s', (type, objective) => {
    expect(research.canHandle(task(type, objective))).toBe(false)
  })

  it.each(REAL)('is declined by Venture Flow when filed as %s', (type, objective) => {
    expect(venture.canHandle(task(type, objective))).toBe(false)
  })

  it.each(REAL)('is claimed by Flow Inbox when filed as %s', (type, objective) => {
    expect(inbox.canHandle(task(type, objective))).toBe(true)
  })
})

describe('what the exclusion must not swallow', () => {
  // The exclusion is about the owner's own mail. Research about email as a
  // subject is still research, and this agent should still take it — but the
  // words are the same words, so this is where the rule is easiest to get
  // wrong. It is stated here as the deliberate trade rather than left implicit:
  // a question worded as though it were about your inbox goes to the mailbox.
  it('is a keyword test, and says so', () => {
    expect(isAboutOwnMailbox('compare email marketing platforms')).toBe(true)
  })

  // Sending is nobody's work here: Flow Inbox has no writable scope for it and
  // a research agent cannot do it either. Neither side may claim it.
  it.each(['send an email to the accountant', 'draft a reply to that email'])(
    'leaves "%s" to neither', (objective) => {
      const t = task('lookup', objective)
      expect(inbox.canHandle(t)).toBe(false)
      expect(isAboutOwnMailbox(objective)).toBe(false)
    },
  )

  it('still takes an ordinary research question', () => {
    const t = task('research_question', 'What do scheduling platforms charge providers in 2026')
    expect(research.canHandle(t)).toBe(true)
  })

  it('still takes a research question that only its type identifies', () => {
    // No keyword of its own in the objective. The type is what makes this its
    // work, and removing that would send it to whichever agent's keywords
    // happened to collide — Operations matches this one on "schedul".
    const t = task('research_question', 'What do scheduling platforms charge providers')
    expect(research.canHandle(t)).toBe(true)
  })
})

// The prewritten flows have to reach the agent they are filed under.
//
// That is the only thing making the list worth having. A suggestion sitting
// under Flow Watch that gets handed to Venture Flow is worse than no
// suggestion, because it teaches you the board is wrong about itself.
//
// It broke on the first row. The tab originally inferred each task type from
// the wording, the way the New Work form does, and "Monitor WHETHER anything
// has gone quiet this week" matched the `whether` rule — so a Flow Watch line
// ran as a venture evaluation, whose plan template hands every step to
// Research, Venture, Critic and Lab. The phrase satisfied Flow Watch's routing
// rule and the plan sent the work somewhere else entirely.
//
// The regexes below are copied from the daemon's agents. They are duplicated on
// purpose: if one changes there and not here, these fail, which is the alarm.

import { describe, it, expect } from 'vitest'
import { USE_CASES, useCasesFor, WORKSPACES } from '../layout.js'

/** `canHandle` from each agent in daemon/src/core/agents/. */
const ROUTES = {
  'flow-watch': /watch|monitor|check.*health|what needs attention/i,
  'flow-research': /research|evidence|source|gather|compare|look up|find out|investigate/,
  'venture-flow': /venture|opportunit|hypothes|problem|frame|idea|market/,
  'flow-critic': /review|critic|challenge|assumption|risk|verify|assess quality/,
  'flow-lab': /experiment|validat|test|measure|trial/,
  'poschi-intelligence': /poschi/,
  'flow-trade': /trade|trading|strategy performance|scorecard|expectancy|drawdown/,
  operations: /schedul|job|checklist|operation|task health|workflow|overdue|reminder/,
  // Flow Inbox's rule is three lines, not one, and the first is a shortcut on
  // the task type. Encoding only the last line let a phrase through that the
  // real agent accepts — which would have been a test agreeing with the code
  // for the wrong reason. Matching on the WORDING as well is deliberate: these
  // lines are examples to copy, and one that works only because of a type the
  // reader cannot see teaches the wrong thing.
  'flow-inbox': /\b(email|emails|e-mail|inbox|mailbox|mail)\b/,
}

/** Types whose plan template routes steps to named agents rather than letting
 *  `canHandle` choose. Safe only where those agents are the intended ones. */
const PLANNED_TYPES = {
  research_question: ['flow-research'],
  venture_opportunity_evaluation: ['flow-research', 'venture-flow', 'flow-critic', 'flow-lab'],
  mailbox_lookup: ['flow-inbox'],
}

describe('prewritten flows', () => {
  const entries = Object.entries(USE_CASES).filter(([, list]) => list.length > 0)

  it('covers every built agent that takes work', () => {
    // Not a completeness fetish: an agent with no examples is one you cannot
    // find your way to, which is the problem the tab exists to solve.
    for (const id of Object.keys(ROUTES)) {
      expect(useCasesFor(id).length, id).toBeGreaterThan(0)
    }
  })

  // The guarantee.
  it('each phrase satisfies the routing rule of the agent it is listed under', () => {
    for (const [agentId, list] of entries) {
      const rule = ROUTES[agentId]
      if (!rule) continue
      for (const c of list) {
        // The daemon matches on `${task.type} ${task.objective}`, lowercased.
        const text = `${c.type} ${c.text}`.toLowerCase()
        expect(rule.test(text), `${agentId}: "${c.text}"`).toBe(true)
      }
    }
  })

  // The regression. A type with a plan template overrides `canHandle`, so
  // naming one that routes elsewhere silently moves the work.
  it('never uses a planned type whose steps go to a different agent', () => {
    for (const [agentId, list] of entries) {
      for (const c of list) {
        const owners = PLANNED_TYPES[c.type]
        if (!owners) continue
        expect(owners, `${agentId}: "${c.text}" runs as ${c.type}`).toContain(agentId)
      }
    }
  })

  it('gives every flow an explicit type rather than leaving it to be guessed', () => {
    for (const [agentId, list] of entries) {
      for (const c of list) {
        expect(typeof c.text, agentId).toBe('string')
        expect(c.type, `${agentId}: "${c.text}"`).toBeTruthy()
      }
    }
  })

  // An agent that cannot take a task must not advertise phrases that reach it.
  it('offers nothing for the orchestrator, which takes no task', () => {
    expect(useCasesFor('flow-orchestrator')).toEqual([])
  })

  it('offers nothing for an agent that is not built', () => {
    expect(useCasesFor('flow-money')).toEqual([])
  })

  it('only lists agents the board actually places', () => {
    const placed = new Set(WORKSPACES.map((w) => w.id))
    for (const id of Object.keys(USE_CASES)) expect(placed.has(id), id).toBe(true)
  })
})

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

// ── Flow Research is cross-domain, not the Poschi research agent ─────────────
//
// The first version of this list made every Flow Research example about salons,
// providers and booking software — one product's customers. That is a quiet but
// complete redefinition: the examples are where a person learns what an agent is
// FOR, so a cross-domain agent advertised with one domain's questions becomes a
// domain agent in practice, whatever its description says.
//
// Poschi Intelligence stays the only Poschi-specific agent.
describe('Flow Research covers the whole system', () => {
  const research = useCasesFor('flow-research')
  const goals = new Set(research.map((c) => c.goal).filter(Boolean))

  it('serves income, the product, trading research, knowledge and the agents', () => {
    for (const g of ['Income', 'Product', 'Flow Trade', 'Knowledge', 'Agents']) {
      expect(goals.has(g), g).toBe(true)
    }
  })

  it('leads with income rather than burying it', () => {
    expect(research[0].goal).toBe('Income')
  })

  // The regression, stated as the thing it is: no Flow Research example may be
  // about one product's customers.
  it('has no Poschi-domain examples', () => {
    const domain = /salon|stylist|provider|booking|no.?show|rota|poschi/i
    for (const c of research) {
      expect(domain.test(c.text), `"${c.text}"`).toBe(false)
    }
  })

  // The other half: the domain agent keeps its domain.
  it('leaves Poschi to Poschi Intelligence', () => {
    for (const c of useCasesFor('poschi-intelligence')) {
      expect(/poschi/i.test(c.text), `"${c.text}"`).toBe(true)
    }
  })

  // Venture, Critic and Lab are general-purpose too — they evaluate whatever
  // Research brings, which is not always a booking product.
  it('does not tie the downstream chain to one product either', () => {
    const domain = /salon|stylist|provider onboarding|booking software|no.?show|rota/i
    for (const id of ['venture-flow', 'flow-critic', 'flow-lab']) {
      for (const c of useCasesFor(id)) {
        expect(domain.test(c.text), `${id}: "${c.text}"`).toBe(false)
      }
    }
  })

  it('names a goal on every Flow Research example', () => {
    for (const c of research) expect(c.goal, `"${c.text}"`).toBeTruthy()
  })
})

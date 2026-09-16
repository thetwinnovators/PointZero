// src/agent-watch/agents/index.js
//
// The face of each agent.
//
// One portrait per agent id, and the id is the filename — so reassigning a face
// is renaming two files and nothing else, and a portrait can never quietly end
// up on the wrong agent through an index drifting out of step with the roster.
//
// `portraitFor` returns null rather than a stand-in for an agent that has none.
// Handing an unknown agent somebody else's face would be a picture that claims
// something the system never said, and this page does not do that anywhere
// else; the caller draws a plain mark instead, which is visibly "no portrait"
// rather than a wrong one.

import flowWatch from './flow-watch.png'
import flowOrchestrator from './flow-orchestrator.png'
import flowResearch from './flow-research.png'
import ventureFlow from './venture-flow.png'
import flowCritic from './flow-critic.png'
import flowLab from './flow-lab.png'
import poschiIntelligence from './poschi-intelligence.png'
import flowMoney from './flow-money.png'
import flowTrade from './flow-trade.png'
import operations from './operations.png'
import flowInbox from './flow-inbox.png'

export const AGENT_PORTRAITS = {
  'flow-watch': flowWatch,
  'flow-orchestrator': flowOrchestrator,
  'flow-research': flowResearch,
  'venture-flow': ventureFlow,
  'flow-critic': flowCritic,
  'flow-lab': flowLab,
  'poschi-intelligence': poschiIntelligence,
  'flow-money': flowMoney,
  'flow-trade': flowTrade,
  operations,
  'flow-inbox': flowInbox,
}

export function portraitFor(agentId) {
  return AGENT_PORTRAITS[agentId] ?? null
}

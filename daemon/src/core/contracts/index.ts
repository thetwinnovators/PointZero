// daemon/src/core/contracts/index.ts
//
// The shared vocabulary of the FlowAgent runtime.
//
// Every module that participates in the agent loop imports its types from here
// rather than from a sibling domain. That is the whole point of Phase 1: when
// Venture Flow and Flow Trade both mean the same thing by "task", "approval" and
// "outcome", they can be coordinated by one orchestrator instead of wired to
// each other.

export * from './ids.js'
export * from './goals.js'
export * from './tasks.js'
export * from './agents.js'
export * from './events.js'
export * from './approvals.js'
export * from './learning.js'
export * from './tools.js'

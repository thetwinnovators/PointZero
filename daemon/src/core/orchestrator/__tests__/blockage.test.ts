// What a blockage report has to get right.
//
// The whole value of this module is that it names an agent OTHER than the one
// that stopped. So the central test is not "does it produce a report" — it is
// "given a chain where the last agent is blameless, does it point upstream".
// The real chain from the machine is used as the fixture, because a synthetic
// one would have let me choose a shape that flatters the implementation.

import { describe, it, expect } from 'vitest'
import { chainOf, explainBlockage, renderBlockage } from '../blockage.js'
import type { AgentRun } from '../../contracts/index.js'

const run = (over: Partial<AgentRun> & Pick<AgentRun, 'agentId' | 'startedAt'>): AgentRun => ({
  id: `run_${over.agentId}_${over.startedAt}`,
  taskId: 'task_1',
  status: 'completed',
  toolsUsed: [],
  permissionChecks: [],
  ...over,
})

const TASK = {
  id: 'task_1',
  title: 'Find out why new providers stop before their first booking',
  status: 'blocked',
  statusMessage: 'The hypothesis is not testable, so there is nothing to design an experiment around.',
}

/** The chain as it actually happened, including the two Flow Lab retries. */
const REAL_CHAIN: AgentRun[] = [
  run({
    agentId: 'flow-research', startedAt: '2026-09-12T01:58:54.664Z', status: 'completed',
    outputSummary: '1 evidence record(s) from 13 source(s) · 24 rejected.',
    shortfall: {
      kind: 'evidence',
      needed: 'At least 3 sources on the subject. The query was "providers first booking".',
      had: 'kept 1 of 13 fetched source(s), 24 rejected',
      selfClearing: true,
    },
  }),
  run({
    agentId: 'venture-flow', startedAt: '2026-09-12T01:59:09.673Z', status: 'completed',
    outputSummary: 'No testable hypothesis — The evidence never names a group who has this problem.',
    shortfall: {
      kind: 'subject',
      needed: 'Evidence that names who has the problem.',
      had: '1 evidence record(s), none naming a group with the problem',
      selfClearing: false,
    },
  }),
  run({
    agentId: 'flow-critic', startedAt: '2026-09-12T01:59:24.675Z', status: 'completed',
    outputSummary: 'Review: research more — 2 of 6 checks failed.',
  }),
  run({
    agentId: 'flow-lab', startedAt: '2026-09-12T01:59:39.688Z', status: 'blocked',
    outputSummary: 'The hypothesis is not testable, so there is nothing to design an experiment around.',
    shortfall: {
      kind: 'subject',
      needed: 'Form a hypothesis that names who has the problem.',
      had: 'a hypothesis with 1 unfilled gap(s)',
      selfClearing: false,
    },
  }),
  // The retries. Same agent, later, identical outcome.
  run({
    agentId: 'flow-lab', startedAt: '2026-09-12T02:00:39.720Z', status: 'blocked',
    outputSummary: 'The hypothesis is not testable, so there is nothing to design an experiment around.',
  }),
  run({
    agentId: 'flow-lab', startedAt: '2026-09-12T02:02:39.792Z', status: 'blocked',
    outputSummary: 'The hypothesis is not testable, so there is nothing to design an experiment around.',
  }),
]

const NAMES: Record<string, string> = {
  'flow-research': 'Flow Research',
  'venture-flow': 'Venture Flow',
  'flow-critic': 'Flow Critic',
  'flow-lab': 'Flow Lab',
}
const nameOf = (id: string) => NAMES[id] ?? id

describe('the chain', () => {
  it('collapses retries to the latest run per agent', () => {
    const chain = chainOf(REAL_CHAIN, nameOf)
    expect(chain.map((l) => l.agentId)).toEqual(['flow-research', 'venture-flow', 'flow-critic', 'flow-lab'])
  })

  it('keeps the most recent run when an agent ran several times', () => {
    const chain = chainOf(REAL_CHAIN, nameOf)
    expect(chain.find((l) => l.agentId === 'flow-lab')!.at).toBe('2026-09-12T02:02:39.792Z')
  })

  it('orders by when each agent last ran, not by the order they were stored', () => {
    const shuffled = [REAL_CHAIN[2]!, REAL_CHAIN[0]!, REAL_CHAIN[3]!, REAL_CHAIN[1]!]
    expect(chainOf(shuffled, nameOf).map((l) => l.agentId))
      .toEqual(['flow-research', 'venture-flow', 'flow-critic', 'flow-lab'])
  })

  it('survives a task with no runs at all', () => {
    expect(chainOf([], nameOf)).toEqual([])
  })
})

describe('where it broke', () => {
  it('names the agent that stopped', () => {
    const report = explainBlockage(TASK, REAL_CHAIN, nameOf)
    expect(report.stoppedAt?.agentId).toBe('flow-lab')
  })

  // The reason this module exists.
  it('points at the earliest shortfall, not the agent that gave up', () => {
    const report = explainBlockage(TASK, REAL_CHAIN, nameOf)
    expect(report.origin?.agentId).toBe('flow-research')
    expect(report.origin?.agentId).not.toBe(report.stoppedAt?.agentId)
  })

  it('puts both in the headline, origin last and in its own words', () => {
    const { headline } = explainBlockage(TASK, REAL_CHAIN, nameOf)
    expect(headline).toContain('Flow Lab stopped')
    expect(headline).toContain('the chain broke earlier, at Flow Research')
    // The counts are the actionable part — "thin evidence" would not tell you
    // whether to widen the search or fix the filter.
    expect(headline).toMatch(/kept 1 of 13/)
  })

  it('recommends what the origin needed, not what the last agent wanted', () => {
    const report = explainBlockage(TASK, REAL_CHAIN, nameOf)
    expect(report.nextAction).toMatch(/At least 3 sources/)
  })

  it('falls back to the stopping agent when nothing upstream recorded a shortfall', () => {
    const bare = REAL_CHAIN.map((r) => ({ ...r, shortfall: undefined }))
    const report = explainBlockage(TASK, bare, nameOf)
    expect(report.origin?.agentId).toBe('flow-lab')
    expect(report.headline).toContain('Flow Lab stopped')
    expect(report.headline).not.toContain('broke earlier')
  })

  it('uses the task message when no run recorded anything', () => {
    const report = explainBlockage(TASK, [], nameOf)
    expect(report.stoppedAt).toBeNull()
    expect(report.headline).toContain('The hypothesis is not testable')
  })

  it('says so plainly when a blocked task has no runs and no message', () => {
    const report = explainBlockage({ id: 't', title: 'Something', status: 'blocked' }, [], nameOf)
    expect(report.headline).toMatch(/no agent run recorded why/)
  })
})

describe('whether waiting would help', () => {
  it('reports the origin\'s own answer', () => {
    // Flow Research's shortfall is self-clearing (the web may answer later),
    // and it is the origin — so the report says the wait is worth something,
    // even though Flow Lab's own block never clears by itself.
    expect(explainBlockage(TASK, REAL_CHAIN, nameOf).selfClearing).toBe(true)
  })

  it('reports false when the origin says nothing can change on its own', () => {
    const noResearch = REAL_CHAIN.filter((r) => r.agentId !== 'flow-research')
    expect(explainBlockage(TASK, noResearch, nameOf).selfClearing).toBe(false)
  })

  // Null is not false. A task nobody annotated may well recover, and saying
  // "this will never clear" on missing information is the fabrication this
  // whole module exists to remove.
  it('reports null when nothing said either way', () => {
    const bare = REAL_CHAIN.map((r) => ({ ...r, shortfall: undefined }))
    expect(explainBlockage(TASK, bare, nameOf).selfClearing).toBeNull()
  })
})

describe('rendering', () => {
  it('marks the origin row so the eye does not land on the last one', () => {
    const text = renderBlockage(explainBlockage(TASK, REAL_CHAIN, nameOf))
    // Chain rows only — the headline names Flow Research too, which is the
    // point of it, and matching on the name alone would find that instead.
    const rows = text.split('\n').filter((l) => /^[ ▸] \S/.test(l))
    expect(rows.find((l) => l.includes('Flow Research'))!.startsWith('▸')).toBe(true)
    expect(rows.find((l) => l.includes('Flow Lab'))!.startsWith('▸')).toBe(false)
  })

  it('lists every agent that touched the task, once each', () => {
    const text = renderBlockage(explainBlockage(TASK, REAL_CHAIN, nameOf))
    for (const name of Object.values(NAMES)) {
      expect(text.split(name).length - 1, name).toBeGreaterThanOrEqual(1)
    }
    // Flow Lab ran three times and appears as one row.
    expect(text.split('\n').filter((l) => /^[ ▸] Flow Lab/.test(l))).toHaveLength(1)
  })

  it('warns when retrying would change nothing', () => {
    const noResearch = REAL_CHAIN.filter((r) => r.agentId !== 'flow-research')
    expect(renderBlockage(explainBlockage(TASK, noResearch, nameOf)))
      .toMatch(/will not clear on its own/)
  })

  it('stays quiet about self-clearing when nothing said', () => {
    const bare = REAL_CHAIN.map((r) => ({ ...r, shortfall: undefined }))
    expect(renderBlockage(explainBlockage(TASK, bare, nameOf)))
      .not.toMatch(/will not clear on its own/)
  })
})

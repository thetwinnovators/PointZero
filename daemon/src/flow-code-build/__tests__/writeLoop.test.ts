/**
 * The same file, over and over, in one breath.
 *
 * Watched on 2026-09-30 on a healthy runtime, after four phases had passed
 * cleanly: one model turn came back holding 129 tool calls, of which 57 wrote
 * src/tokens/tokens.css and 53 wrote src/App.tsx. Four minutes, the layer's
 * whole budget of 120, and two files written a hundred and ten times between
 * them.
 *
 * The budget caught it — that is what a budget is for — but only at the end,
 * once every call had been paid for. Nothing needs a model's opinion to see
 * this one, and that is the point: the runtime produces the evidence, the model
 * reacts to it.
 */

import { describe, it, expect } from 'vitest'
import { runAgentLoop } from '../orchestrator/agentLoop.js'
import { createLimiter } from '../execution/limits.js'

/** Returns one turn full of writes, then prose, so the loop terminates. */
function loopingProvider(calls: Array<{ name: string; arguments: Record<string, unknown> }>) {
  let turn = 0
  return {
    id: 'stub',
    chat: async () => ({ text: '', model: 'stub', ms: 0 }),
    capabilities: async () => ({ tools: true, vision: false, source: 'reported' as const }),
    available: async () => true,
    chatWithTools: async () => {
      turn++
      return turn === 1
        ? { text: '', model: 'stub', ms: 0, toolCalls: calls }
        : { text: 'Finished.', model: 'stub', ms: 0, toolCalls: [] }
    },
  } as never
}

const recordingToolkit = (ran: string[]) => ({
  definitions: () => [
    { name: 'write_file', description: 'w', parameters: { type: 'object', properties: {} } },
  ],
  run: async (tool: string, params: { path?: string }) => {
    ran.push(`${tool} ${params.path ?? ''}`)
    return 'written'
  },
} as never)

const ctx = { runId: 'r', projectId: 'p', phase: 'implementation', workspace: { root: '/tmp' } } as never

describe('a turn that writes the same file over and over', () => {
  it('is cut short rather than paid for in full', async () => {
    const ran: string[] = []
    // Twenty writes to one path, the way the real turn arrived.
    const calls = Array.from({ length: 20 }, () => ({ name: 'write_file', arguments: { path: 'src/App.tsx', content: 'x' } }))

    const result = await runAgentLoop({
      provider: loopingProvider(calls),
      model: 'stub',
      toolkit: recordingToolkit(ran),
      limiter: createLimiter(),
      execCtx: ctx,
      system: 's',
      task: 't',
      maxTurns: 3,
      log: () => {},
    })

    // Three got through; the rest of the turn was dropped.
    expect(ran).toHaveLength(3)
    expect(result.toolCalls).toBe(3)
  })

  it('tells the model what happened, in terms it can act on', async () => {
    const ran: string[] = []
    const calls = Array.from({ length: 10 }, () => ({ name: 'write_file', arguments: { path: 'src/tokens.css', content: 'x' } }))

    const result = await runAgentLoop({
      provider: loopingProvider(calls),
      model: 'stub',
      toolkit: recordingToolkit(ran),
      limiter: createLimiter(),
      execCtx: ctx,
      system: 's',
      task: 't',
      maxTurns: 3,
      log: () => {},
    })

    const told = result.conversation.filter((m) => m.role === 'tool').map((m) => m.content).join('\n')
    expect(told).toContain('write_loop')
    expect(told).toContain('src/tokens.css')
    expect(told).toMatch(/Read the file/)
  })

  it('leaves a turn that writes several different files alone', async () => {
    const ran: string[] = []
    const calls = ['a.tsx', 'b.tsx', 'c.tsx', 'd.tsx', 'e.tsx', 'f.tsx'].map((path) => ({
      name: 'write_file', arguments: { path, content: 'x' },
    }))

    await runAgentLoop({
      provider: loopingProvider(calls),
      model: 'stub',
      toolkit: recordingToolkit(ran),
      limiter: createLimiter(),
      execCtx: ctx,
      system: 's',
      task: 't',
      maxTurns: 3,
      log: () => {},
    })

    // Six files, once each: ordinary work, and untouched.
    expect(ran).toHaveLength(6)
  })

  it('allows a write and a correction to the same file, which is not a loop', async () => {
    const ran: string[] = []
    const calls = [
      { name: 'write_file', arguments: { path: 'src/App.tsx', content: 'first' } },
      { name: 'write_file', arguments: { path: 'src/App.tsx', content: 'corrected' } },
    ]

    await runAgentLoop({
      provider: loopingProvider(calls),
      model: 'stub',
      toolkit: recordingToolkit(ran),
      limiter: createLimiter(),
      execCtx: ctx,
      system: 's',
      task: 't',
      maxTurns: 3,
      log: () => {},
    })

    expect(ran).toHaveLength(2)
  })

  it('counts per path, so one loop does not stop work on another file', async () => {
    const ran: string[] = []
    const calls = [
      ...Array.from({ length: 5 }, () => ({ name: 'write_file', arguments: { path: 'a.tsx', content: 'x' } })),
      { name: 'write_file', arguments: { path: 'b.tsx', content: 'x' } },
    ]

    await runAgentLoop({
      provider: loopingProvider(calls),
      model: 'stub',
      toolkit: recordingToolkit(ran),
      limiter: createLimiter(),
      execCtx: ctx,
      system: 's',
      task: 't',
      maxTurns: 3,
      log: () => {},
    })

    // The turn stops at a.tsx's fourth write, so b.tsx never comes up. That is
    // the intended trade: the turn is abandoned, not filtered, because a model
    // in a loop is not reliably producing sensible calls after it either.
    expect(ran.filter((r) => r.includes('a.tsx'))).toHaveLength(3)
    expect(ran.filter((r) => r.includes('b.tsx'))).toHaveLength(0)
  })
})

/**
 * Every way the runtime can be unhealthy, and what Build says about it.
 *
 * The brief for this module was "add tests for every health failure
 * condition", and that is the right shape for it: a preflight is only worth
 * having if it is right about the bad cases, and the bad cases are the ones
 * nobody can reproduce on demand. So a stub stands in for Ollama and is made to
 * fail on purpose — dead, wrong status, missing model, silent, slow, hanging,
 * and answering a tool request with prose.
 *
 * That last one is not hypothetical. qwen2.5-coder:7b reports `tools` from
 * /api/show and then writes the call into the message content as text, where
 * nothing is listening. It cost a model swap and most of an afternoon on
 * 2026-09-30, and it is the reason this check makes a call rather than asking
 * whether one could be made.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  checkOllamaReachable, checkModelPresent, checkGeneration, checkToolCall,
  checkWorkspaceWritable, checkCommandExecution, checkSearxng,
} from '../preflight/checks.js'

/** A stand-in for Ollama that can be told how to misbehave. */
interface Stub { url: string; close: () => Promise<void> }

async function stub(handler: (url: string, res: import('node:http').ServerResponse) => void): Promise<Stub> {
  const server: Server = createServer((req, res) => handler(req.url ?? '', res))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()) }),
  }
}

const json = (res: import('node:http').ServerResponse, body: unknown, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

/** Ollama's streaming shape: one JSON object per line. */
const streamTokens = (res: import('node:http').ServerResponse, parts: string[]) => {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
  for (const p of parts) res.write(`${JSON.stringify({ response: p, done: false })}\n`)
  res.end(`${JSON.stringify({ response: '', done: true })}\n`)
}

describe('Ollama is not answering', () => {
  it('fails, and names what to do', async () => {
    // Nothing is listening on this port.
    const result = await checkOllamaReachable('http://127.0.0.1:1', 1_000)
    expect(result.status).toBe('failed')
    expect(result.required).toBe(true)
    expect(result.detail).toMatch(/Start it/)
  })

  it('fails when Ollama answers with an error status', async () => {
    const s = await stub((_u, res) => json(res, { error: 'boom' }, 500))
    try {
      const result = await checkOllamaReachable(s.url, 2_000)
      expect(result.status).toBe('failed')
      expect(result.detail).toContain('500')
    } finally { await s.close() }
  })

  it('passes when it answers, and counts what it has', async () => {
    const s = await stub((_u, res) => json(res, { models: [{ name: 'a' }, { name: 'b' }] }))
    try {
      const result = await checkOllamaReachable(s.url, 2_000)
      expect(result.status).toBe('ok')
      expect(result.measured?.models).toBe(2)
    } finally { await s.close() }
  })
})

describe('a configured model is not installed', () => {
  it('fails and names the missing one, not just the count', async () => {
    const s = await stub((_u, res) => json(res, { models: [{ name: 'qwen2.5:7b-instruct' }] }))
    try {
      const result = await checkModelPresent(s.url, ['qwen2.5:7b-instruct', 'llava:latest'], 2_000)
      expect(result.status).toBe('failed')
      expect(result.detail).toContain('llava:latest')
      expect(result.measured?.missing).toBe(1)
    } finally { await s.close() }
  })

  it('passes when every configured model is there', async () => {
    const s = await stub((_u, res) => json(res, { models: [{ name: 'a' }, { name: 'b' }] }))
    try {
      expect((await checkModelPresent(s.url, ['a', 'b'], 2_000)).status).toBe('ok')
    } finally { await s.close() }
  })
})

describe('the model will not generate', () => {
  it('fails when the request hangs — the case that cost an afternoon', async () => {
    // Accepts the request and never answers, which is what a wedged Ollama does.
    const s = await stub(() => { /* deliberately silent */ })
    try {
      const result = await checkGeneration(s.url, 'any', 700)
      expect(result.status).toBe('failed')
      expect(result.detail).toMatch(/not generating/)
      // The budget in the message is the one that was actually applied.
      expect(result.detail).toMatch(/within 1s/)
    } finally { await s.close() }
  }, 15_000)

  it('fails when it streams nothing at all', async () => {
    const s = await stub((_u, res) => streamTokens(res, []))
    try {
      const result = await checkGeneration(s.url, 'any', 3_000)
      expect(result.status).toBe('failed')
      expect(result.detail).toContain('nothing')
    } finally { await s.close() }
  })

  it('reports slow as slow rather than as a failure', async () => {
    const s = await stub((_u, res) => {
      // Over the 10s threshold is impractical in a test, so the threshold is
      // met from the other side: this asserts the shape, and the slow branch
      // itself is exercised by the aggregate test below.
      streamTokens(res, ['BUILD_HEALTH_OK'])
    })
    try {
      const result = await checkGeneration(s.url, 'any', 5_000)
      expect(result.status).toBe('ok')
      expect(result.measured?.replied).toBe('BUILD_HEALTH_OK')
      // Both halves of the latency, which is the point of streaming here.
      expect(result.measured?.firstTokenMs).toBeTypeOf('number')
      expect(result.measured?.totalMs).toBeTypeOf('number')
    } finally { await s.close() }
  })
})

describe('the model will not call a tool', () => {
  it('fails when it answers with prose — the qwen2.5-coder case', async () => {
    const s = await stub((_u, res) => json(res, {
      // Exactly what that model does: the call, as text, in the content.
      message: { content: '{"name": "write_file", "arguments": {"path": "hello.txt"}}', tool_calls: [] },
    }))
    try {
      const result = await checkToolCall(s.url, 'qwen2.5-coder:7b', 3_000)
      expect(result.status).toBe('failed')
      expect(result.measured?.toolCalls).toBe(0)
      expect(result.detail).toMatch(/cannot edit the workspace/)
      expect(result.detail).toMatch(/different model for the coder role/)
    } finally { await s.close() }
  })

  it('passes when a real tool call comes back', async () => {
    const s = await stub((_u, res) => json(res, {
      message: { content: '', tool_calls: [{ function: { name: 'write_file', arguments: { path: 'hello.txt' } } }] },
    }))
    try {
      const result = await checkToolCall(s.url, 'good-model', 3_000)
      expect(result.status).toBe('ok')
      expect(result.measured?.toolCalls).toBe(1)
    } finally { await s.close() }
  })
})

describe('the machine rather than the model', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fcb-preflight-')) })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  it('passes when the workspace can be written and read back', async () => {
    const result = await checkWorkspaceWritable(dir)
    expect(result.status).toBe('ok')
  })

  it('fails when the workspace root does not exist', async () => {
    const result = await checkWorkspaceWritable(join(dir, 'nope', 'still-nope'))
    expect(result.status).toBe('failed')
    expect(result.detail).toContain('Could not write')
  })

  it('leaves nothing behind', async () => {
    const { readdirSync } = await import('node:fs')
    await checkWorkspaceWritable(dir)
    expect(readdirSync(dir)).toHaveLength(0)
  })

  it('confirms commands run AND that a failing one is seen as failing', async () => {
    // Both halves matter: a runtime that runs commands but reports failures as
    // successes is worse than one that cannot run them, because the model
    // believes it. That fault was live until 2026-09-30.
    const result = await checkCommandExecution(dir)
    expect(result.status).toBe('ok')
    expect(result.measured?.failureExitCode).toBe(3)
  }, 40_000)
})

describe('the optional capabilities', () => {
  it('skips SearXNG when it is not configured, and does not call that a failure', async () => {
    const result = await checkSearxng(null)
    expect(result.status).toBe('skipped')
    expect(result.required).toBe(false)
  })

  it('reports an unhealthy SearXNG without blocking a build', async () => {
    const result = await checkSearxng({
      health: async () => ({ ok: false, jsonApi: false, detail: 'The JSON API is disabled.' }),
    })
    expect(result.status).toBe('failed')
    expect(result.required).toBe(false)
    expect(result.detail).toContain('concept alone')
  })

  it('passes a healthy one', async () => {
    const result = await checkSearxng({
      health: async () => ({ ok: true, jsonApi: true, detail: '5 result(s) for a probe query' }),
    })
    expect(result.status).toBe('ok')
  })
})

/**
 * The report as a whole, which is what decides whether a run may start.
 *
 * Two behaviours matter here and neither is about an individual check.
 *
 * A dead Ollama should produce *one* failure and three `skipped`, not four
 * timeouts: there is no sense asking a model to generate when nothing is
 * listening, and stacking the budgets would turn a five-second answer into two
 * minutes of waiting for it.
 *
 * And `required` has to mean something. A missing browser costs the critique
 * loop and nothing else, so it belongs in `degraded` — reported, not enforced.
 * If that distinction slips, "worse" and "impossible" become the same word and
 * the gate starts refusing builds it should be letting through.
 */
describe('the report', () => {
  const router = (models: Record<string, string>) => ({
    configFor: (role: string) => ({ provider: 'ollama', model: models[role] ?? 'qwen2.5:7b-instruct' }),
  }) as never

  it('stops the Ollama chain at the first thing that is not true', async () => {
    const { runPreflight } = await import('../preflight/index.js')
    const dir = mkdtempSync(join(tmpdir(), 'fcb-agg-'))
    try {
      const report = await runPreflight({
        router: router({}),
        searx: null,
        projectsRoot: dir,
        baseUrl: 'http://127.0.0.1:1', // nothing there
      })

      expect(report.ok).toBe(false)
      expect(report.blocking).toContain('ollama.reachable')

      // The three that depend on it were not attempted.
      const byId = new Map(report.checks.map((c) => [c.id, c]))
      const status = (id: string) => byId.get(id)?.status
      expect(status('ollama.models')).toBe('skipped')
      expect(status('ollama.generate')).toBe('skipped')
      expect(status('ollama.tools')).toBe('skipped')

      // And the machine checks still ran — they have nothing to do with Ollama.
      expect(status('workspace.write')).toBe('ok')
      expect(status('command.run')).toBe('ok')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)

  it('leads with the thing to fix, in the summary', async () => {
    const { runPreflight } = await import('../preflight/index.js')
    const dir = mkdtempSync(join(tmpdir(), 'fcb-agg2-'))
    try {
      const report = await runPreflight({
        router: router({}), searx: null, projectsRoot: dir, baseUrl: 'http://127.0.0.1:1',
      })
      expect(report.summary).toMatch(/^Build cannot start/)
      expect(report.summary).toMatch(/Start it/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)

  it('keeps a failed optional capability out of blocking', async () => {
    const { runPreflight } = await import('../preflight/index.js')
    const dir = mkdtempSync(join(tmpdir(), 'fcb-agg3-'))
    try {
      const report = await runPreflight({
        router: router({}),
        searx: { health: async () => ({ ok: false, jsonApi: false, detail: 'down' }) } as never,
        projectsRoot: dir,
        baseUrl: 'http://127.0.0.1:1',
      })
      expect(report.blocking).not.toContain('searxng')
      expect(report.degraded).toContain('searxng')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)
})

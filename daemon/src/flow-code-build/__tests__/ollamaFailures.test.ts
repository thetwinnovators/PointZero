/**
 * What a failed call to Ollama says afterwards.
 *
 * These exist because a run was recorded as `primitives: fetch failed` and the
 * cause could not be recovered: Node puts every transport failure behind the
 * same four-word message and hides the reason on `error.cause`, and nothing was
 * reading it. By the time anyone looked, the process that knew had gone.
 *
 * So the thing under test is not that a call fails — it is what is *left over*
 * when one does.
 */

import { describe, it, expect } from 'vitest'
import { describeOllamaFailure } from '../models/ollamaProvider.js'

const URL = 'http://127.0.0.1:11434/api/chat'

/** The shape Node's fetch actually throws — verified against the runtime. */
function fetchFailure(code: string, message: string): TypeError {
  const err = new TypeError('fetch failed')
  err.cause = Object.assign(new Error(message), { code })
  return err
}

describe('describeOllamaFailure', () => {
  it('replaces "fetch failed" with the cause, which is the whole point', () => {
    const out = describeOllamaFailure(
      fetchFailure('ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:11434'), URL, 420_000,
    )
    expect(out.message).not.toBe('fetch failed')
    expect(out.message).toContain('ECONNREFUSED')
    expect(out.message).toContain(URL)
  })

  it('says what to do when nothing is listening', () => {
    const out = describeOllamaFailure(fetchFailure('ECONNREFUSED', 'connect ECONNREFUSED'), URL, 420_000)
    expect(out.message).toContain('ollama serve')
  })

  it('names eviction when the server drops the connection', () => {
    const out = describeOllamaFailure(fetchFailure('ECONNRESET', 'socket hang up'), URL, 420_000)
    expect(out.message).toContain('evicts a model')
  })

  it('keeps the original on cause, so nothing is lost by rewriting the message', () => {
    const original = fetchFailure('ECONNRESET', 'socket hang up')
    expect(describeOllamaFailure(original, URL, 420_000).cause).toBe(original)
  })

  it('reports a timeout as a timeout, with the limit that was hit', () => {
    const abort = Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })
    const out = describeOllamaFailure(abort, URL, 420_000)
    expect(out.message).toContain('timed out after 420s')
  })

  it('keeps a timeout matchable by the agent loop, which retries those with less context', () => {
    const abort = Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })
    const out = describeOllamaFailure(abort, URL, 420_000)
    // The loop tests /abort|timeout|timed out/i against the message. Rewriting
    // it must not quietly disable that retry.
    expect(/abort|timeout|timed out/i.test(out.message)).toBe(true)
  })

  it('leaves an error it does not recognise alone', () => {
    const plain = new Error('ollama 500: model not found')
    expect(describeOllamaFailure(plain, URL, 420_000)).toBe(plain)
  })

  it('handles a TypeError with no cause without inventing one', () => {
    const bare = new TypeError('fetch failed')
    expect(describeOllamaFailure(bare, URL, 420_000).message).toBe('fetch failed')
  })

  it('survives being handed something that is not an Error', () => {
    expect(describeOllamaFailure('exploded', URL, 420_000).message).toBe('exploded')
  })
})

/**
 * And the half that matters: does a dropped socket actually recover?
 *
 * Describing the failure better is worth nothing if the phase still dies. These
 * stand up a server that hangs up the way Ollama does when it evicts a runner.
 *
 * The counting is per-endpoint on purpose. The first version of this counted
 * every request, so the capability probe to /api/show absorbed the one drop,
 * /api/chat succeeded first time, and the test passed green while proving
 * nothing about the retry it was named after.
 */
describe('a dropped connection', () => {
  /** A stub Ollama that drops the first `drops` requests to /api/chat. */
  async function stubOllama(drops: number) {
    const { createServer } = await import('node:http')
    let chats = 0
    const server = createServer((req, res) => {
      if (req.url?.includes('/api/show')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion', 'tools'] }))
        return
      }
      chats++
      if (chats <= drops) { req.socket.destroy(); return }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ message: { content: 'second time lucky', tool_calls: [] } }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    return {
      port,
      chats: () => chats,
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    }
  }

  it('is retried, and the call succeeds', async () => {
    const { createOllamaProvider } = await import('../models/ollamaProvider.js')
    const stub = await stubOllama(1)
    try {
      const provider = createOllamaProvider({ baseUrl: `http://127.0.0.1:${stub.port}`, defaultModel: 'test' })
      const turn = await provider.chatWithTools([{ role: 'user', content: 'hi' }], [], { timeoutMs: 5_000 })
      expect(turn.text).toBe('second time lucky')
      // Exactly two: the one that died and the one that worked. Any fewer and
      // the drop never happened; any more and it is retrying too eagerly.
      expect(stub.chats()).toBe(2)
    } finally {
      await stub.close()
    }
  })

  it('gives up after one retry, naming the cause rather than "fetch failed"', async () => {
    const { createOllamaProvider } = await import('../models/ollamaProvider.js')
    const stub = await stubOllama(Infinity)
    try {
      const provider = createOllamaProvider({ baseUrl: `http://127.0.0.1:${stub.port}`, defaultModel: 'test' })
      await expect(
        provider.chatWithTools([{ role: 'user', content: 'hi' }], [], { timeoutMs: 5_000 }),
      ).rejects.toThrow(/ECONNRESET|UND_ERR_SOCKET|unreachable/)
      expect(stub.chats()).toBe(2)
    } finally {
      await stub.close()
    }
  })

  it('does not retry a timeout — the agent loop handles those, with less context', async () => {
    const { createServer } = await import('node:http')
    const { createOllamaProvider } = await import('../models/ollamaProvider.js')
    let chats = 0
    const server = createServer((req, res) => {
      if (req.url?.includes('/api/show')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion', 'tools'] }))
        return
      }
      chats++ // Accept the request and never answer it.
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    try {
      const provider = createOllamaProvider({ baseUrl: `http://127.0.0.1:${port}`, defaultModel: 'test' })
      await expect(
        provider.chatWithTools([{ role: 'user', content: 'hi' }], [], { timeoutMs: 400 }),
      ).rejects.toThrow(/timed out/)
      expect(chats).toBe(1)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      server.closeAllConnections?.()
    }
  })
})

/**
 * A wrapped transport failure is still a transport failure.
 *
 * The shared Ollama client catches a fetch failure and throws an Error of its
 * own. That put the TypeError carrying the code one link down the cause chain,
 * where a one-level check could not see it — so the text phases (Gate 0,
 * Research, Architecture, Design) got no retry while the tool path did, and a
 * dropped connection killed the run outright. Observed on a machine where
 * Ollama runs in WSL behind a port relay.
 */
describe('a transport failure wrapped by the shared client', () => {
  it('is still recognised, and retried', async () => {
    const { createOllamaProvider } = await import('../models/ollamaProvider.js')
    const { createServer } = await import('node:http')

    let chats = 0
    const server = createServer((req, res) => {
      if (req.url?.includes('/api/show')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion', 'tools'] }))
        return
      }
      chats++
      if (chats === 1) { req.socket.destroy(); return }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ message: { content: 'recovered', tool_calls: [] } }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }

    try {
      const provider = createOllamaProvider({ baseUrl: `http://127.0.0.1:${port}`, defaultModel: 'test' })
      // chat() is the shared-client path — the one that had no retry.
      const out = await provider.chat([{ role: 'user', content: 'hello' }], { model: 'test', timeoutMs: 8_000 })
      expect(out.text).toBe('recovered')
      expect(chats).toBe(2)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }, 30_000)
})

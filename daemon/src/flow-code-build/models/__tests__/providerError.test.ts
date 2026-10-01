/**
 * Failures with a type on them.
 *
 * The message was always for a person. What was missing was something for the
 * code that has to decide what happens next — retry, retry smaller, or stop —
 * and that code was deciding by matching regexes against prose. Two things
 * went wrong because of it, and both are measured here rather than argued:
 *
 *  · a cancelled request says "aborted", the agent loop tested
 *    `/abort|timeout/i`, and so pressing cancel made it try again;
 *  · the shared client's timeout is a plain Error with no `code`, so the retry
 *    policy — a set of errno strings — could not see it at all.
 */

import { describe, it, expect } from 'vitest'
import {
  ProviderError, classOf, isRetryable, transportClassOf, transportDetail,
} from '../providerError.js'
import { createOllamaProvider, describeOllamaFailure } from '../ollamaProvider.js'
import { stubModelServer, REFUSED_URL } from '../../reliability/__tests__/fixtures.js'

const fetchFailure = (code: string, message: string) =>
  Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error(message), { code }),
  })

describe('the classification', () => {
  it('separates the failures whose remedies differ', () => {
    const cases: Array<[string, string]> = [
      ['ENOTFOUND', 'dns_failure'],
      ['EAI_AGAIN', 'dns_failure'],
      ['ECONNREFUSED', 'connection_refused'],
      ['ECONNRESET', 'connection_reset'],
      ['UND_ERR_SOCKET', 'connection_reset'],
      ['UND_ERR_HEADERS_TIMEOUT', 'timeout'],
      ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'tls_failure'],
    ]
    for (const [code, expected] of cases) {
      expect(transportClassOf(fetchFailure(code, code)), code).toBe(expected)
    }
  })

  it('finds a code wrapped one layer down, which is where the shared client puts it', () => {
    // Checking only the top level is why the text phases — Gate 0, Research,
    // Architecture, Design — got no retry while the tool path did.
    const wrapped = Object.assign(new Error('Ollama unreachable — is the container running?'), {
      cause: fetchFailure('ECONNRESET', 'socket hang up'),
    })
    expect(transportClassOf(wrapped)).toBe('connection_reset')
    expect(transportDetail(wrapped)).toBe('socket hang up')
  })

  it('says nothing rather than guessing at an error with no code', () => {
    expect(transportClassOf(new Error('something else entirely'))).toBe(null)
  })

  it('does not follow a cause chain forever', () => {
    const loop: { cause?: unknown } = {}
    loop.cause = loop
    expect(transportClassOf(loop)).toBe(null)
  })
})

describe('what may be tried again', () => {
  it('retries the two that a second attempt can fix', () => {
    expect(new ProviderError('x', 'connection_reset').retryable).toBe(true)
    expect(new ProviderError('x', 'connection_refused').retryable).toBe(true)
  })

  it('never retries a cancellation, a timeout, or a host that does not exist', () => {
    // Each for its own reason: the person already said stop; an identical
    // retry takes just as long and fails the same way; and a second lookup
    // will not create a host.
    expect(new ProviderError('x', 'aborted').retryable).toBe(false)
    expect(new ProviderError('x', 'timeout').retryable).toBe(false)
    expect(new ProviderError('x', 'dns_failure').retryable).toBe(false)
  })

  it('treats anything that is not one of ours as unknown, not as retryable', () => {
    expect(classOf(new Error('a bug somewhere else'))).toBe('unknown')
    expect(isRetryable(new Error('a bug somewhere else'))).toBe(false)
    expect(isRetryable(undefined)).toBe(false)
  })
})

describe('a cancelled request, through the provider', () => {
  it('is refused before it is sent when the signal is already aborted', async () => {
    const provider = createOllamaProvider({ baseUrl: REFUSED_URL, defaultModel: 'stub-model' })
    const ctrl = new AbortController()
    ctrl.abort()

    const err = await provider
      .chat([{ role: 'user', content: 'hi' }], { timeoutMs: 4_000, signal: ctrl.signal })
      .then(() => null, (e) => e)

    expect(classOf(err)).toBe('aborted')
    expect(isRetryable(err)).toBe(false)
  })

  it('is reported as aborted, not as the timeout it is not', async () => {
    // The server accepts and never answers. The budget is long, so the only
    // thing that can end this is the cancellation — and if the two were still
    // conflated it would come back as a timeout.
    const stub = await stubModelServer('silent')
    try {
      const provider = createOllamaProvider({ baseUrl: stub.url, defaultModel: 'stub-model' })
      const ctrl = new AbortController()
      setTimeout(() => ctrl.abort(), 150)

      const started = Date.now()
      const err = await provider
        .chat([{ role: 'user', content: 'hi' }], { timeoutMs: 60_000, signal: ctrl.signal })
        .then(() => null, (e) => e)

      expect(classOf(err)).toBe('aborted')
      expect(Date.now() - started, 'it must stop when asked, not at the budget').toBeLessThan(10_000)
    } finally { await stub.close() }
  }, 30_000)

  it('still reports its own deadline as a timeout', async () => {
    const stub = await stubModelServer('silent')
    try {
      const provider = createOllamaProvider({ baseUrl: stub.url, defaultModel: 'stub-model' })
      const err = await provider
        .chat([{ role: 'user', content: 'hi' }], { timeoutMs: 700 })
        .then(() => null, (e) => e)

      expect(classOf(err)).toBe('timeout')
      expect((err as ProviderError).message).toMatch(/timed out/i)
    } finally { await stub.close() }
  }, 30_000)

  it('does not spend its retry on a connection that was cancelled', async () => {
    /*
     * A reset is retryable, so this would ordinarily be sent twice. Cancelled
     * during the wait between attempts, the second must not happen: the stub
     * counts the calls, so this is measured rather than reasoned about.
     */
    const stub = await stubModelServer('reset')
    try {
      const provider = createOllamaProvider({ baseUrl: stub.url, defaultModel: 'stub-model' })
      const ctrl = new AbortController()
      setTimeout(() => ctrl.abort(), 60)

      await provider
        .chat([{ role: 'user', content: 'hi' }], { timeoutMs: 10_000, signal: ctrl.signal })
        .then(() => null, (e) => e)

      expect(stub.calls(), 'the retry must not outlive the cancellation').toBe(1)
    } finally { await stub.close() }
  }, 30_000)
})

describe('the message a person reads', () => {
  it('still names the cause and the address', () => {
    const out = describeOllamaFailure(
      fetchFailure('ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:11434'),
      'http://127.0.0.1:11434/api/chat', 420_000,
    )
    expect(out.message).toContain('connection_refused')
    expect(out.message).toContain('127.0.0.1:11434')
    expect(out.message).toContain('ollama serve')
  })

  it('says what a DNS failure means, which is not what a refused connection means', () => {
    const out = describeOllamaFailure(fetchFailure('ENOTFOUND', 'getaddrinfo ENOTFOUND nope'), 'http://nope', 1_000)
    expect(out.message).toContain('does not resolve')
    expect(out.message).not.toContain('ollama serve')
  })

  it('names the antivirus for a TLS failure, and does not suggest turning verification off', () => {
    const out = describeOllamaFailure(
      fetchFailure('UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'unable to verify the first certificate'),
      'https://x', 1_000,
    )
    expect(out.message).toContain('system CA store')
    expect(out.message).toMatch(/never disabling verification/)
  })
})

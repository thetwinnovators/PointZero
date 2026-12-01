// Regression: chatJson leaked a concurrency slot when a response had no
// readable body. The pool holds two slots, so after two such responses every
// later Ollama call in the tab (streamChat included, which runs every sprint
// stage) waited forever, with no error.

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { chatJson, streamChat } from '../ollama.js'
import { OLLAMA_CONFIG } from '../ollamaConfig.js'

const ndjson = (lines) => {
  const bytes = new TextEncoder().encode(lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
  let sent = false
  return { getReader: () => ({ read: async () => (sent ? { done: true } : ((sent = true), { done: false, value: bytes })) }) }
}

describe('Ollama concurrency slots are always released', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    OLLAMA_CONFIG.enabled = true
  })

  it('chatJson on a response with no body returns null and frees its slot', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, body: null })))
    // More bodiless responses than there are slots.
    for (let i = 0; i < 3; i++) expect(await chatJson([{ role: 'user', content: 'x' }])).toBeNull()

    // A normal streamed call must still get a slot.
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, body: ndjson([{ message: { content: 'hello' }, done: true }]) })))
    let text = ''
    for await (const chunk of streamChat([{ role: 'user', content: 'hi' }])) text += chunk
    expect(text).toBe('hello')
  }, 3000)
})

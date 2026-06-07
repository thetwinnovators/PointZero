// Regression test for the Ollama context-window cap.
//
// Bug: callers requested num_ctx 8192 (chat/Venture Flow) and 16384 (TA agent).
// On a GPU that only fits qwen2.5:7b at ~4096, those forced a model reload that
// overflowed VRAM and hung the request forever — so every AI feature returned
// null / "no output". The bridge now clamps every request to OLLAMA_CONFIG.numCtx.

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { chatJson, streamChat } from '../ollama.js'
import { OLLAMA_CONFIG } from '../ollamaConfig.js'

describe('ollama context-window cap', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    OLLAMA_CONFIG.enabled = true
  })

  it('defaults the context window to 4096', () => {
    expect(OLLAMA_CONFIG.numCtx).toBe(4096)
  })

  it('chatJson sends the config cap as num_ctx when none is requested', async () => {
    const captured = {}
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      captured.body = JSON.parse(init.body)
      return { ok: true, json: async () => ({ message: { content: '{"ok":1}' } }) }
    }))
    await chatJson([{ role: 'user', content: 'hi' }])
    expect(captured.body.options.num_ctx).toBe(OLLAMA_CONFIG.numCtx)
  })

  it('chatJson clamps an oversized num_ctx down to the cap', async () => {
    const captured = {}
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      captured.body = JSON.parse(init.body)
      return { ok: true, json: async () => ({ message: { content: '{"ok":1}' } }) }
    }))
    await chatJson([{ role: 'user', content: 'hi' }], { num_ctx: 16384 })
    expect(captured.body.options.num_ctx).toBe(OLLAMA_CONFIG.numCtx)
  })

  it('streamChat clamps an oversized num_ctx down to the cap', async () => {
    const captured = {}
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      captured.body = JSON.parse(init.body)
      return { ok: true, body: { getReader: () => ({ read: async () => ({ done: true, value: undefined }) }) } }
    }))
    // eslint-disable-next-line no-unused-vars
    for await (const _chunk of streamChat([{ role: 'user', content: 'hi' }], { num_ctx: 8192 })) { /* drain */ }
    expect(captured.body.options.num_ctx).toBe(OLLAMA_CONFIG.numCtx)
  })
})

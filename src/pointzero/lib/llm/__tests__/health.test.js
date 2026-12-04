// FR-16: the start-up check names what is wrong: Ollama unreachable, the
// model not installed, a thinking model answering with nothing, or no text.
import { describe, it, expect } from 'vitest'
import { checkModelHealth, isThinkingModel } from '../health.js'
import { thinkOption, thinksUnlessTold } from '../thinking.js'
import { OLLAMA_CONFIG } from '../ollamaConfig.js'

const tags = (names) => async () => ({ ok: true, json: async () => ({ models: names.map((name) => ({ name, size: 4.7e9 })) }) })
const reply = (text, thinking = false) => async function* (_m, opts) { if (thinking && opts?.meta) opts.meta.thinking = true; if (text) yield text }

describe('checkModelHealth', () => {
  it('ok when the model is installed and answers', async () => {
    OLLAMA_CONFIG.model = 'qwen2.5:7b'
    const r = await checkModelHealth({ fetchImpl: tags(['qwen2.5:7b']), chat: reply('READY') })
    expect(r).toMatchObject({ state: 'ok', installed: ['qwen2.5:7b'] })
  })
  it('no-instance when Ollama cannot be reached', async () => {
    const r = await checkModelHealth({ fetchImpl: async () => { throw new Error('ECONNREFUSED') }, chat: reply('x') })
    expect(r.state).toBe('no-instance')
    expect(r.message).toMatch(/Start Ollama/)
  })
  it('no-model names the missing tag and how to install it', async () => {
    OLLAMA_CONFIG.model = 'qwen2.5:7b-instruct'
    const r = await checkModelHealth({ fetchImpl: tags(['qwen2.5:7b']), chat: reply('x') })
    expect(r.state).toBe('no-model')
    expect(r.message).toMatch(/ollama pull qwen2.5:7b-instruct/)
  })
  it('a ":latest" tag matches its bare name', async () => {
    OLLAMA_CONFIG.model = 'llama3.1'
    expect((await checkModelHealth({ fetchImpl: tags(['llama3.1:latest']), chat: reply('READY') })).state).toBe('ok')
  })
  it('thinking when a thinking model answers with nothing (FR-17), empty otherwise', async () => {
    OLLAMA_CONFIG.model = 'qwen3:8b'
    expect((await checkModelHealth({ fetchImpl: tags(['qwen3:8b']), chat: reply('', true) })).state).toBe('thinking')
    OLLAMA_CONFIG.model = 'qwen2.5:7b'
    expect((await checkModelHealth({ fetchImpl: tags(['qwen2.5:7b']), chat: reply('') })).state).toBe('empty')
  })
  it('flags thinking families that cannot be told not to think', () => {
    expect(['gpt-oss:20b', 'qwq:32b', 'phi4-reasoning:14b'].every(isThinkingModel)).toBe(true)
    // qwen3 and deepseek-r1 have their thinking turned off on every request (user, 2026-12-04).
    expect(['qwen3:8b', 'qwen3:14b', 'deepseek-r1:7b'].some(isThinkingModel)).toBe(false)
    expect(isThinkingModel('qwen2.5:7b')).toBe(false)
    expect(isThinkingModel('qwen3-coder:30b')).toBe(false)
  })
  it('asks qwen3 and deepseek-r1 not to think, and leaves other models alone', () => {
    expect(thinkOption('qwen3:8b')).toEqual({ think: false })
    expect(thinkOption('registry.ollama.ai/library/deepseek-r1:7b')).toEqual({ think: false })
    expect(thinkOption('qwen3-coder:30b')).toEqual({})
    expect(thinkOption('qwen2.5:7b')).toEqual({})
    expect(thinkOption('gpt-oss:20b')).toEqual({})
    expect(thinksUnlessTold('qwen3:8b')).toBe(true)
  })
})

// FR-16: the start-up check names what is wrong: Ollama unreachable, the
// model not installed, a thinking model answering with nothing, or no text.
import { describe, it, expect } from 'vitest'
import { checkModelHealth, isThinkingModel } from '../health.js'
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
  it('flags thinking families by name', () => {
    expect(['qwen3:14b', 'deepseek-r1:7b', 'gpt-oss:20b'].every(isThinkingModel)).toBe(true)
    expect(isThinkingModel('qwen2.5:7b')).toBe(false)
    expect(isThinkingModel('qwen3-coder:30b')).toBe(false)
  })
})

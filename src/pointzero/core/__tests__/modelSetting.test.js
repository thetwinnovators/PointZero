import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../api.js', () => ({ getServerModel: vi.fn(), saveServerModel: vi.fn(async (model) => ({ model, saved: model })) }))
const { getServerModel, saveServerModel } = await import('../api.js')
const { OLLAMA_CONFIG, setOllamaModel } = await import('../../lib/llm/ollamaConfig.js')
const { syncModelSetting, shareModelChoice } = await import('../modelSetting.js')

beforeEach(() => {
  localStorage.clear()
  getServerModel.mockReset()
  saveServerModel.mockClear()
})

describe('one model setting for browser and server (F-2)', () => {
  it('a model picked in Settings goes to the server', async () => {
    setOllamaModel('qwen3:8b', { explicit: true })
    await shareModelChoice('qwen3:8b')
    expect(saveServerModel).toHaveBeenCalledWith('qwen3:8b')
  })

  it('at start, a server with no choice gets this browser\'s model', async () => {
    setOllamaModel('llama3.1:8b')
    getServerModel.mockResolvedValue({ model: 'qwen2.5:7b', saved: null, fallback: 'qwen2.5:7b' })
    expect(await syncModelSetting()).toBe('llama3.1:8b')
    expect(saveServerModel).toHaveBeenCalledWith('llama3.1:8b')
  })

  it('at start, a model picked in this browser wins over the server\'s', async () => {
    setOllamaModel('qwen3:8b', { explicit: true })
    getServerModel.mockResolvedValue({ model: 'llama3.1:8b', saved: 'llama3.1:8b' })
    await syncModelSetting()
    expect(saveServerModel).toHaveBeenCalledWith('qwen3:8b')
    expect(OLLAMA_CONFIG.model).toBe('qwen3:8b')
  })

  it('at start, a browser that never picked one takes the server\'s choice', async () => {
    setOllamaModel('qwen2.5:7b')
    getServerModel.mockResolvedValue({ model: 'qwen3:8b', saved: 'qwen3:8b' })
    expect(await syncModelSetting()).toBe('qwen3:8b')
    expect(OLLAMA_CONFIG.model).toBe('qwen3:8b')
    expect(saveServerModel).not.toHaveBeenCalled()
  })

  it('nothing is sent when the two already agree, and an unreachable server changes nothing', async () => {
    setOllamaModel('qwen3:8b', { explicit: true })
    getServerModel.mockResolvedValue({ model: 'qwen3:8b', saved: 'qwen3:8b' })
    await syncModelSetting()
    expect(saveServerModel).not.toHaveBeenCalled()
    getServerModel.mockRejectedValue(new Error('unreachable'))
    expect(await syncModelSetting()).toBe('qwen3:8b')
    saveServerModel.mockRejectedValueOnce(new Error('unreachable'))
    expect(await shareModelChoice('x:1b')).toBeNull()
  })
})

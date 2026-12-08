// @vitest-environment node
//
// Agent .0 quality fixes (agent-quality/DIAGNOSIS.md, F1 to F6). Made-up
// projects only. The numbers in the cut-prompt cases are the ones measured on
// qwen2.5:7b at a 4096-token window (agent-quality/probe/results.json).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { callHealth, fitText, estimateTokens, PromptCutError } from '../../lib/llm/context.js'
import { buildProblemDiscoveryBatches, buildProblemDiscoveryPayload } from '../sprintDocs.js'
import { buildCopilotMessages } from '../copilot/context.js'

const para = (topic, i) => `Note ${i}: ${topic} members described the waiting list, the inspections, the rotas and the spreadsheet the committee keeps by hand each spring.`
const LONG = ['Kestrel Isle Ferry Council runs three small ferries; islanders buy paper tickets at a kiosk open two hours a day.',
  ...Array.from({ length: 160 }, (_, i) => para('Allotment society', i + 1))].join('\n\n')

describe('F1: a prompt Ollama cut is detected', () => {
  const sent = (tokens) => [{ role: 'user', content: 'x'.repeat(tokens * 4) }]

  it('flags the measured cut: 12,751 tokens sent, 2,050 read', () => {
    const h = callHealth(sent(12751), { promptEval: 2050, doneReason: 'stop' }, 4096)
    expect(h.promptCut).toBe(true)
    expect(h.answerCut).toBe(false)
    expect(new PromptCutError(h).message).toMatch(/read only about 2050 of the 12751 tokens/)
  })

  it('passes whole prompts, as measured (515 sent, 477 read; 1,302 sent, 1,382 read)', () => {
    expect(callHealth(sent(515), { promptEval: 477 }, 4096).promptCut).toBe(false)
    expect(callHealth(sent(1302), { promptEval: 1382 }, 4096).promptCut).toBe(false)
  })

  it('does not mistake a cached prompt (few tokens read) for a cut one', () => {
    expect(callHealth(sent(3000), { promptEval: 12 }, 4096).promptCut).toBe(false)
  })

  it('reports an answer that ran out of room', () => {
    expect(callHealth(sent(100), { promptEval: 90, doneReason: 'length' }).answerCut).toBe(true)
  })
})

describe('F1: streamChat refuses an answer to a cut prompt', () => {
  beforeEach(() => { vi.restoreAllMocks() })

  it('throws PromptCutError after the stream, and records what Ollama read', async () => {
    const { streamChat } = await import('../../lib/llm/ollama.js')
    const { OLLAMA_CONFIG } = await import('../../lib/llm/ollamaConfig.js')
    OLLAMA_CONFIG.enabled = true
    const lines = [
      { message: { content: 'Appendix note 121' } },
      { done: true, prompt_eval_count: 2050, eval_count: 40, done_reason: 'stop' },
    ].map((l) => JSON.stringify(l) + '\n').join('')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(lines, { status: 200 }))
    const meta = {}
    let text = ''
    const run = async () => { for await (const c of streamChat([{ role: 'user', content: LONG }], { meta })) text += c }
    await expect(run()).rejects.toBeInstanceOf(PromptCutError)
    expect(meta).toMatchObject({ promptEval: 2050, promptCut: true, doneReason: 'stop' })
    expect(text).toBe('Appendix note 121')   // streamed, but the caller is told it is unusable
  })

  it('passes a whole prompt through, with what Ollama read', async () => {
    const { streamChat } = await import('../../lib/llm/ollama.js')
    const lines = [{ message: { content: 'Fine.' } }, { done: true, prompt_eval_count: 9, done_reason: 'stop' }].map((l) => JSON.stringify(l) + '\n').join('')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(lines, { status: 200 }))
    const meta = {}
    let text = ''
    for await (const c of streamChat([{ role: 'user', content: 'Short question' }], { meta })) text += c
    expect(text).toBe('Fine.')
    expect(meta).toMatchObject({ promptEval: 9, promptCut: false, answerCut: false })
  })
})

describe('F2: the simulated interview fits the window', () => {
  const questions = Array.from({ length: 45 }, (_, i) => `${i + 1}. How often does case ${i + 1} happen to you, and what do you do then?`).join('\n')

  it('shortens an oversized statement so every call and its answers fit 4,096 tokens', () => {
    const calls = buildProblemDiscoveryBatches({ problemStatement: LONG, followUpQuestions: questions }, { context: 'FACTS '.repeat(2000) })
    expect(calls.length).toBeGreaterThan(1)
    for (const c of calls) {
      const asked = (c.message.match(/^Q\d+:/gm) ?? []).length
      const used = estimateTokens([{ content: c.systemOverride }, { content: c.message }]) + asked * 110
      expect(used).toBeLessThanOrEqual(4096)
      expect(c.shortened).toMatchObject({ totalWords: expect.any(Number), keptWords: expect.any(Number) })
      expect(c.message).toMatch(/shortened to its first \d+ of \d+ words/)
      // The project is at the start of the statement, so it survives the cut.
      expect(c.message).toMatch(/Kestrel Isle Ferry Council/)
      // The instructions come last too: a cut drops the start, not the end.
      expect(c.message.trim().split('\n').at(-1)).toMatch(/Write nothing before the first answer/)
      expect(c.promptVersion).toBe(2)
    }
  })

  it('keeps 20 questions a call when they fit (user, 2026-12-07)', () => {
    const calls = buildProblemDiscoveryBatches({ problemStatement: 'Ferry tickets sell out at the kiosk.', followUpQuestions: questions })
    expect(calls.map((c) => (c.message.match(/^Q\d+:/gm) ?? []).length)).toEqual([20, 20, 5])
    expect(calls.every((c) => c.shortened === null)).toBe(true)
  })

  it('fitText cuts at a paragraph end and counts the words kept', () => {
    const r = fitText('One two three.\n\nFour five six.\n\nSeven eight nine.', 8)
    expect(r).toEqual({ text: 'One two three.\n\nFour five six.', cut: true, keptWords: 6, totalWords: 9 })
    expect(fitText('Short.', 100)).toMatchObject({ cut: false, text: 'Short.' })
  })
})

describe('F4: the interview no longer asks the model to make up numbers', () => {
  it('asks for "(guess)" instead of a realistic range', () => {
    const { systemOverride } = buildProblemDiscoveryPayload({ problemStatement: 'x' })
    expect(systemOverride).not.toMatch(/realistic range/)
    expect(systemOverride).toMatch(/Never make up a figure/)
    expect(systemOverride).toMatch(/\(guess\)/)
  })
})

describe('F6: Agent .0 sends the question once', () => {
  it('drops the copy of the question at the end of the history', () => {
    const history = [
      { role: 'user', text: 'What is the wedge?' }, { role: 'assistant', text: 'The kiosk queue.' },
      { role: 'user', text: 'Who is the user?' },
    ]
    const { messages } = buildCopilotMessages({ question: 'Who is the user?', item: null, manifest: [], history })
    const users = messages.filter((m) => m.role === 'user').map((m) => m.content)
    expect(users).toEqual(['What is the wedge?', 'Who is the user?'])
  })
})

// Asking a model to shorten a prompt, and checking it did not shorten the ask.
//
// ── What these tests are actually guarding ───────────────────────────────────
//
// The four regex modes can be trusted by reading them. This one cannot: a
// rewrite that quietly dropped a filename, a threshold or a "must" still reads
// like a good prompt, and the reader finds out after they send it.
//
// So the guard is the literal check. It is narrow — it knows nothing about
// meaning, only about whether the exact things in the original survived — and
// narrow is why it is worth having: it cannot be argued out of a verdict the
// way a second model call could. These tests pin what it catches AND what it
// deliberately does not flag, because a check that cries wolf gets ignored, and
// an ignored check is worse than none.

import { describe, it, expect, vi, beforeEach } from 'vitest'

const chatJson = vi.hoisted(() => vi.fn())
const config = vi.hoisted(() => ({ enabled: true, numCtx: 4096 }))
vi.mock('../../../lib/llm/ollama.js', () => ({ chatJson }))
vi.mock('../../../lib/llm/ollamaConfig.js', () => ({ OLLAMA_CONFIG: config }))

import { literalsIn, missingFrom, rewritePrompt, charBudget } from '../rewrite.js'

beforeEach(() => {
  chatJson.mockReset()
  config.enabled = true
  config.numCtx = 4096
})

// ── The size limit, and why it is not optional ───────────────────────────────
//
// Ollama does not refuse a conversation that overflows the context window — it
// evicts the oldest tokens to make it fit, and the instruction is what sits at
// the front. Past that point the model is handed bare text with `format: 'json'`
// still set, and it stops rewriting and starts extracting fields.
//
// Observed against a running qwen2.5:7b-instruct at num_ctx 4096: 12,000
// characters came back as a rewrite; 40,000 came back as
// `{"section": 1, "file": "src/features/mod1.ts", "retryCount": 1}` — valid
// JSON with no `prompt` in it. The only thing the reader saw was "the model
// returned nothing usable", which told them nothing about what to do next.
//
// So the length is checked before the call, not diagnosed after it.

describe('how much it will take', () => {
  it('leaves room for the answer, not just the question', () => {
    // Half the window at most, because the instruction permits an unchanged
    // prompt to come back — so the reply can be as long as the original.
    expect(charBudget(4096)).toBeLessThan(4096 * 3.7 / 2)
    expect(charBudget(4096)).toBeGreaterThan(0)
  })

  it('grows with the window, since the window is what constrains it', () => {
    expect(charBudget(8192)).toBeGreaterThan(charBudget(4096))
  })

  it('falls back to the same default the adapter does', () => {
    expect(charBudget(0)).toBe(charBudget(4096))
    expect(charBudget(undefined)).toBe(charBudget(4096))
  })

  it('refuses an oversized paste instead of sending it and guessing after', async () => {
    const huge = 'x'.repeat(Math.ceil(charBudget(4096)) + 1)
    const res = await rewritePrompt(huge)
    expect(res.ok).toBe(false)
    expect(chatJson, 'nothing should have been sent').not.toHaveBeenCalled()
  })

  // A refusal that does not say what to do is a dead end. The four modes exist
  // precisely to make a paste small enough for this, so it points at them.
  it('says how long it is, how long it can take, and what to do next', async () => {
    const huge = 'x'.repeat(40_000)
    const { reason } = await rewritePrompt(huge)
    expect(reason).toMatch(/40,000/)
    expect(reason).toMatch(/\d,\d{3}/)          // the budget, as a number
    expect(reason).toMatch(/modes/)
  })

  it('lets through what fits', async () => {
    chatJson.mockResolvedValue({ prompt: 'ok' })
    const res = await rewritePrompt('x'.repeat(Math.floor(charBudget(4096)) - 10))
    expect(res.ok).toBe(true)
    expect(chatJson).toHaveBeenCalled()
  })

  // The adapter clamps every request to OLLAMA_CONFIG.numCtx, so naming a
  // larger number here only made the code read as though it got one.
  it('does not ask for a context window it cannot be given', async () => {
    chatJson.mockResolvedValue({ prompt: 'ok' })
    await rewritePrompt('short enough')
    const [, opts] = chatJson.mock.calls[0]
    expect(opts.num_ctx).toBeUndefined()
  })
})

// ── What counts as something that must survive ───────────────────────────────

describe('the things a rewrite is not allowed to lose', () => {
  it('finds the parts where a change is a change of meaning', () => {
    const found = literalsIn(
      'Update `parseDiscovery()` in src/report/sprintPdf.ts so it handles 3 levels. '
      + 'The heading must read "Answer key" and MAX_RETRIES stays at 5.')
    expect(found).toContain('parseDiscovery()')
    expect(found).toContain('src/report/sprintPdf.ts')
    expect(found).toContain('Answer key')
    expect(found).toContain('MAX_RETRIES')
    expect(found).toContain('3')
    expect(found).toContain('5')
  })

  it('reads them in the order they appear, so the list follows the prompt', () => {
    const found = literalsIn('First `alpha`, then `beta`, then `gamma`.')
    expect(found.slice(0, 3)).toEqual(['alpha', 'beta', 'gamma'])
  })

  it('says each thing once, however often the prompt repeats it', () => {
    const found = literalsIn('Use `config.json`. Read `config.json`. Then write `config.json`.')
    expect(found.filter((l) => l === 'config.json')).toHaveLength(1)
  })

  // A list full of HTTP and JSON is a list nobody reads, and a check nobody
  // reads is a check that is not running.
  it('leaves out words too common to be a requirement', () => {
    const found = literalsIn('Return JSON over HTTPS using the API and the URL.')
    for (const noise of ['JSON', 'HTTPS', 'API', 'URL']) expect(found).not.toContain(noise)
  })

  it('has nothing to say about empty text', () => {
    expect(literalsIn('')).toEqual([])
    expect(literalsIn(null)).toEqual([])
    expect(literalsIn('   ')).toEqual([])
  })
})

// ── The check ────────────────────────────────────────────────────────────────

describe('checking a rewrite against the original', () => {
  it('names the specific that went missing', () => {
    const missing = missingFrom(
      'Fix the timeout in src/server.ts — it must be 30 seconds, not 5.',
      'Fix the timeout in the server so it is longer.')
    expect(missing).toContain('src/server.ts')
    expect(missing).toContain('30')
    expect(missing).toContain('5')
  })

  it('stays quiet when everything survived the rewrite', () => {
    expect(missingFrom(
      'Hello! Could you please update `retry()` in src/net.ts to try 3 times? Thank you!',
      'Update `retry()` in src/net.ts to try 3 times.')).toEqual([])
  })

  // Rephrasing is the entire point of the exercise. Flagging it would bury the
  // losses that matter under the ones that do not.
  it('does not flag prose that was reworded', () => {
    expect(missingFrom(
      'I was hoping you might be able to take a careful look at the login screen.',
      'Review the login screen.')).toEqual([])
  })

  it('does not flag a specific that only changed case', () => {
    expect(missingFrom('Set MaxRetries to 4.', 'set maxretries to 4')).toEqual([])
  })

  it('reports everything when the rewrite came back empty', () => {
    const original = 'Update `a.ts` and `b.ts` to 9 columns.'
    expect(missingFrom(original, '')).toEqual(literalsIn(original))
  })
})

// ── The call ─────────────────────────────────────────────────────────────────

describe('asking the model', () => {
  const PROMPT = 'Hi Claude! Could you please update `parse()` in src/a.ts to handle 4 cases? Thanks!'

  it('returns the rewrite, checked, when the model answers', async () => {
    chatJson.mockResolvedValue({ prompt: 'Update `parse()` in src/a.ts to handle 4 cases.' })
    const res = await rewritePrompt(PROMPT)
    expect(res.ok).toBe(true)
    expect(res.text).toBe('Update `parse()` in src/a.ts to handle 4 cases.')
    expect(res.missing).toEqual([])
    expect(res.grew).toBe(false)
  })

  it('hands back what the check found rather than deciding on it', async () => {
    chatJson.mockResolvedValue({ prompt: 'Update the parser.' })
    const res = await rewritePrompt(PROMPT)
    expect(res.ok, 'a lossy rewrite is still offered — the reader judges it').toBe(true)
    expect(res.missing).toContain('src/a.ts')
    expect(res.missing).toContain('4')
  })

  // The one job it had.
  it('says so when the rewrite came back longer than the original', async () => {
    chatJson.mockResolvedValue({ prompt: `${PROMPT} And please be thorough about it as well.` })
    expect((await rewritePrompt(PROMPT)).grew).toBe(true)
  })

  it('asks one question, and asks it not to answer the prompt', async () => {
    chatJson.mockResolvedValue({ prompt: 'x' })
    await rewritePrompt(PROMPT)
    const [messages, opts] = chatJson.mock.calls[0]
    expect(messages).toHaveLength(2)
    expect(messages[1].content).toMatch(/Do not answer the prompt/)
    expect(messages[1].content).toContain(PROMPT)
    expect(opts.temperature, 'a rewrite is not a place for invention').toBe(0)
  })

  it('never returns text to send when it has none', async () => {
    for (const reply of [null, {}, { prompt: '' }, { prompt: '   ' }]) {
      chatJson.mockResolvedValue(reply)
      const res = await rewritePrompt(PROMPT)
      expect(res.ok).toBe(false)
      expect(res.text).toBeNull()
      expect(res.reason).toBeTruthy()
    }
  })

  it('says where to turn it on rather than failing silently', async () => {
    config.enabled = false
    const res = await rewritePrompt(PROMPT)
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/gear menu/)
    expect(chatJson).not.toHaveBeenCalled()
  })

  it('survives Ollama being unreachable', async () => {
    chatJson.mockRejectedValue(new Error('ECONNREFUSED'))
    const res = await rewritePrompt(PROMPT)
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/Ollama/)
  })

  it('has nothing to do with an empty box', async () => {
    expect((await rewritePrompt('  ')).ok).toBe(false)
    expect(chatJson).not.toHaveBeenCalled()
  })
})

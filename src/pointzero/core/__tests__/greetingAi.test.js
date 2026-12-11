// Greetings written by the local model, only when it is available (user, 2026-12-08).
import { describe, it, expect, vi } from 'vitest'
vi.mock('../../lib/llm/health.js', () => ({ getHealth: () => null, refreshHealth: async () => ({ state: 'no-instance' }) }))
import { greetingPrompt, cleanGreeting, draftNextGreeting, takeAiGreeting, partOfDay } from '../greetingAi.js'

const memory = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) } }
const answering = (text) => { const calls = []; return { calls, chat: async function* (messages, opts) { calls.push({ messages, opts }); yield text } } }
const OK = { state: 'ok' }
const friday9pm = new Date(2026, 11, 11, 21)

describe('the prompt', () => {
  it('gives the moment as facts and nothing from any project', () => {
    const [system, user] = greetingPrompt({ name: 'Chech Aqua', now: friday9pm, visitsToday: 2 })
    expect(user.content).toMatch(/First name: Chech\n/)
    expect(user.content).toMatch(/Friday 11 December, around 9pm \(evening\)/)
    expect(user.content).toMatch(/Season: winter/)
    expect(user.content).toMatch(/opened this page 2 times today/)
    expect(user.content).not.toMatch(/Aqua/)                                 // the first name only
    expect(system.content).toMatch(/at most 12 words/)
    expect(system.content).toMatch(/never invent weather/)
    expect(greetingPrompt({ name: '', now: new Date(2026, 11, 25, 10) })[1].content).toMatch(/not known[\s\S]*Today is Christmas Day/)
  })
})

describe('the checks', () => {
  it('keeps a short, plain line', () => {
    expect(cleanGreeting('"Friday night and still building, Chech? Respect."', 'Chech')).toBe('Friday night and still building, Chech? Respect.')
    expect(cleanGreeting('Greeting: Late one tonight. Let\'s make it count.', 'Chech')).toBe("Late one tonight. Let's make it count.")
  })

  it('throws away anything that breaks a rule', () => {
    for (const bad of [
      '', 'Hi',                                                            // empty, no full stop
      'Hello Chech.\nReady to start?',                                     // two lines
      'Evening, Chech — ready to build?',                             // em dash
      'Evening, Chech! \u{1F680}',                                         // emoji
      'As an AI, I hope your evening is great.',                           // about itself
      'Lovely sunny evening for ideas, Chech.',                            // invented weather
      'Evening, Sarah. Ready for some ideas?',                             // a stranger's name
      'This is a greeting that goes on for far too many words to fit at the top of the page.',
    ]) expect(cleanGreeting(bad, 'Chech')).toBeNull()
  })
})

describe('drafting and using the next greeting', () => {
  it('only when the model is available', async () => {
    const store = memory()
    const { chat, calls } = answering('Still going, Chech? Love the energy.')
    expect(await draftNextGreeting({ name: 'Chech', now: friday9pm, store, chat, health: { state: 'no-instance' } })).toBeNull()
    expect(await draftNextGreeting({ name: 'Chech', now: friday9pm, store, chat })).toBeNull()     // the health check says no
    expect(calls).toHaveLength(0)
    expect(store.m.size).toBe(0)
  })

  it('keeps a good line for the next visit in the same part of the day, once', async () => {
    const store = memory()
    const { chat } = answering('Still going, Chech? Love the energy.')
    expect(await draftNextGreeting({ name: 'Chech', now: friday9pm, store, chat, health: OK })).toBe('Still going, Chech? Love the energy.')
    expect(takeAiGreeting(store, new Date(2026, 11, 11, 21, 40))).toBe('Still going, Chech? Love the energy.')
    expect(takeAiGreeting(store, new Date(2026, 11, 11, 21, 50))).toBeNull()                         // used once
  })

  it('drops a line from another part of the day, and a line that fails the checks', async () => {
    const store = memory()
    await draftNextGreeting({ name: 'Chech', now: friday9pm, store, chat: answering('Evening, Chech. Big ideas tonight?').chat, health: OK })
    expect(partOfDay(new Date(2026, 11, 12, 9))).toBe('morning')
    expect(takeAiGreeting(store, new Date(2026, 11, 12, 9))).toBeNull()
    expect(store.m.size).toBe(0)
    expect(await draftNextGreeting({ name: 'Chech', now: friday9pm, store, chat: answering('As an AI model I say hello!').chat, health: OK })).toBeNull()
    expect(store.m.size).toBe(0)
  })

  it('never throws when the model fails', async () => {
    const chat = async function* () { yield* []; throw new Error('ollama_busy') }
    expect(await draftNextGreeting({ name: 'Chech', now: friday9pm, store: memory(), chat, health: OK })).toBeNull()
  })
})

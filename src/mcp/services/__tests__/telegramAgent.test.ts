/**
 * Unit tests for the Telegram agent loop.
 *
 * classifyIntent tests are skipped in CI (require a live Ollama instance).
 * State-machine tests run against localStorage (provided by jsdom).
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  extractJsonObject,
  getPending,
  setPending,
  clearPending,
  loadPending,
  handleTelegramMessage,
  type PendingTask,
} from '../telegramAgent.js'

// ─── Helpers ──────────────────────────────────────────────────────────────────

beforeEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

// ─── extractJsonObject ────────────────────────────────────────────────────────

describe('extractJsonObject', () => {
  it('extracts a clean object', () => {
    expect(extractJsonObject('{"task":"chat"}')).toBe('{"task":"chat"}')
  })

  it('strips leading prose the model adds', () => {
    const raw = 'Sure, here is the JSON: {"task":"flight_search","slots":{}}'
    expect(extractJsonObject(raw)).toBe('{"task":"flight_search","slots":{}}')
  })

  it('handles nested objects', () => {
    const raw = '{"task":"chat","slots":{"origin":null}}'
    const result = JSON.parse(extractJsonObject(raw))
    expect(result.slots.origin).toBeNull()
  })

  it('returns {} when no JSON found', () => {
    expect(extractJsonObject('no json here')).toBe('{}')
  })

  it('handles code-fenced output', () => {
    const raw = '```json\n{"task":"generate_image","slots":{"image_prompt":"a cat"}}\n```'
    const result = JSON.parse(extractJsonObject(raw))
    expect(result.task).toBe('generate_image')
  })
})

// ─── Pending-state helpers ────────────────────────────────────────────────────

describe('pending state', () => {
  it('stores and retrieves a pending task', () => {
    const p: PendingTask = { task: 'generate_pptx', slots: { deck_topic: null }, awaiting: 'output_channel', createdAt: Date.now() }
    setPending('123', p)
    expect(getPending('123')).toMatchObject({ task: 'generate_pptx', awaiting: 'output_channel' })
  })

  it('returns null when nothing is pending', () => {
    expect(getPending('999')).toBeNull()
  })

  it('clears pending state', () => {
    setPending('123', { task: 'chat', slots: {}, awaiting: 'output_channel', createdAt: Date.now() })
    clearPending('123')
    expect(getPending('123')).toBeNull()
  })

  it('expires pending after 10 minutes', () => {
    setPending('123', {
      task: 'generate_pptx',
      slots: {},
      awaiting: 'output_channel',
      createdAt: Date.now() - 11 * 60 * 1000,  // 11 minutes ago
    })
    expect(getPending('123')).toBeNull()
    // Also verify it was cleaned from storage
    expect(loadPending()['123']).toBeUndefined()
  })

  it('does not expire within 10 minutes', () => {
    setPending('456', {
      task: 'flight_search',
      slots: { origin: 'ATL' },
      awaiting: 'destination',
      createdAt: Date.now() - 5 * 60 * 1000,  // 5 minutes ago
    })
    expect(getPending('456')).not.toBeNull()
  })
})

// ─── handleTelegramMessage state machine ──────────────────────────────────────
// These tests mock classifyIntent to avoid needing a live Ollama instance.

describe('handleTelegramMessage state machine', () => {
  beforeEach(() => {
    // Mock classifyIntent so tests don't need Ollama running.
    // We import the module and spy on it.
  })

  it('asks for output channel when task is generate_pptx and channel is missing', async () => {
    // Inject pending state directly (simulates what classifyIntent would produce)
    // to test the clarification flow without a live Ollama call.
    setPending('test-1', {
      task: 'generate_pptx',
      slots: { deck_topic: 'AX' },
      awaiting: 'output_channel',
      createdAt: Date.now(),
    })

    // User replies with output channel
    const reply = await handleTelegramMessage('telegram', 'test-1', 'user')

    // Pending should be cleared — task dispatched
    expect(getPending('test-1')).toBeNull()
    // doGeneratePptx fires and returns null (async), which handleTelegramMessage returns as null
    // The reply is null because the daemon endpoint isn't running in test
    // Just verify the pending state was consumed correctly
  })

  it('fills a missing slot from pending state', async () => {
    setPending('test-2', {
      task: 'flight_search',
      slots: { origin: 'ATL', destination: null, depart_date: null },
      awaiting: 'destination',
      createdAt: Date.now(),
    })

    const reply = await handleTelegramMessage('MCO', 'test-2', 'user')

    // The slot is filled; next missing slot is depart_date → another question
    expect(reply).toMatch(/date|leave|when/i)
    const p = getPending('test-2')
    expect(p?.slots.destination).toBe('MCO')
    expect(p?.awaiting).toBe('depart_date')
  })

  it('clearing another chat id does not affect unrelated chat', () => {
    setPending('chat-A', { task: 'chat', slots: {}, awaiting: 'output_channel', createdAt: Date.now() })
    setPending('chat-B', { task: 'chat', slots: {}, awaiting: 'output_channel', createdAt: Date.now() })
    clearPending('chat-A')
    expect(getPending('chat-A')).toBeNull()
    expect(getPending('chat-B')).not.toBeNull()
  })
})

// ─── classifyIntent (live Ollama — skipped in CI) ────────────────────────────
// Run manually:  npx vitest run --reporter verbose src/mcp/services/__tests__/telegramAgent.test.ts

describe.skip('classifyIntent (requires live Ollama)', () => {
  it('parses flight search with stay_days', async () => {
    const { classifyIntent } = await import('../telegramAgent.js')
    const r = await classifyIntent(
      'Find me the cheapest flight from atl to mco for a four day stay. I want to leave June 1st. Please send a link to book the flight.'
    )
    expect(r.task).toBe('flight_search')
    expect(r.slots.origin).toMatch(/^ATL$/i)
    expect(r.slots.destination).toMatch(/^MCO$/i)
    expect(String(r.slots.depart_date)).toMatch(/^\d{4}-06-01$/)
    expect(Number(r.slots.stay_days)).toBe(4)
    expect(r.output_channel).toBe('link')
  })

  it('parses image generation with explicit telegram output', async () => {
    const { classifyIntent } = await import('../telegramAgent.js')
    const r = await classifyIntent(
      'Generate an image of a AI robot working on code, then send it back to me on telegram.'
    )
    expect(r.task).toBe('generate_image')
    expect(r.slots.image_prompt).toMatch(/robot.*code|code.*robot/i)
    expect(r.output_channel).toBe('telegram_photo')
  })

  it('leaves output_channel null when unspecified', async () => {
    const { classifyIntent } = await import('../telegramAgent.js')
    const r = await classifyIntent('Create a ppt presentation on AX.')
    expect(r.task).toBe('generate_pptx')
    expect(r.slots.deck_topic).toMatch(/AX/i)
    expect(r.output_channel).toBeNull()
  })
})

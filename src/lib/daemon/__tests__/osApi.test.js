// The buttons on a blocked task's card actually reach the daemon.
//
// ── The failure this is written from ─────────────────────────────────────────
//
// `call()` set `Content-Type: application/json` on every request and only
// attached a body when there was one. Fastify rejects that pairing before the
// route runs — FST_ERR_CTP_EMPTY_JSON_BODY, HTTP 400 — so every POST here that
// takes no body was dead: advance, retry, refresh tools, pause, resume.
//
// It was invisible from the daemon's side, because the daemon never saw them.
// Those routes are written with care about refusing well: retry explains that a
// task has had its attempts, advance explains what it did. None of it ran. On
// the board, an agent sat blocked and the two buttons offered to clear it both
// answered "Bad Request" — the one way out of a blockage was the way that did
// not work.

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { advanceOsTask, retryOsTask, cancelOsTask, getOsTask } from '../osApi.js'

let calls

beforeEach(() => {
  calls = []
  global.fetch = vi.fn(async (url, opts = {}) => {
    if (String(url) === '/api/daemon/info') {
      return { ok: true, json: async () => ({ token: 'tkn' }) }
    }
    calls.push({ url: String(url), ...opts })
    return { ok: true, json: async () => ({ ok: true }) }
  })
})

afterEach(() => { vi.restoreAllMocks() })

const headerOf = (c, name) =>
  Object.entries(c.headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1]

describe('a POST that carries no body', () => {
  it.each([
    ['advance', () => advanceOsTask('task_1')],
    ['retry', () => retryOsTask('task_1')],
  ])('sends no content-type for %s', async (_label, run) => {
    await run()
    const c = calls.at(-1)
    expect(c.method).toBe('POST')
    expect(c.body).toBeUndefined()
    // The header is the whole bug. With it, Fastify answers 400 and the route
    // never runs.
    expect(headerOf(c, 'content-type')).toBeUndefined()
  })

  it('still sends the token', async () => {
    await advanceOsTask('task_1')
    expect(headerOf(calls.at(-1), 'authorization')).toBe('Bearer tkn')
  })
})

describe('a POST that carries a body', () => {
  it('still declares json', async () => {
    await cancelOsTask('task_1', 'set aside')
    const c = calls.at(-1)
    expect(headerOf(c, 'content-type')).toBe('application/json')
    expect(JSON.parse(c.body)).toEqual({ reason: 'set aside' })
  })

  // `{ reason: undefined }` is still a body worth sending — the route reads the
  // field and decides. Keying on the argument rather than on its truthiness is
  // what keeps an intentional empty object from being dropped.
  it('sends a body whose fields are all empty', async () => {
    await cancelOsTask('task_1', undefined)
    expect(headerOf(calls.at(-1), 'content-type')).toBe('application/json')
  })
})

describe('a GET', () => {
  it('declares nothing and sends nothing', async () => {
    await getOsTask('task_1')
    const c = calls.at(-1)
    expect(c.method ?? 'GET').toBe('GET')
    expect(headerOf(c, 'content-type')).toBeUndefined()
  })
})

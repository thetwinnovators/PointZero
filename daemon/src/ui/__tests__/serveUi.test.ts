// daemon/src/ui/__tests__/serveUi.test.ts
//
// Two behaviours matter and they pull against each other: a browser
// navigating to a client-side route must get the app, and a fetch() hitting
// a missing or mistyped endpoint must NOT — a 404 that returns the app shell
// turns a missing endpoint into a blank screen with no error, and a fetch()
// parses the HTML as JSON and fails somewhere far from the cause.
//
// serveUi.ts decides this from the Accept header, not from the path. See its
// file header for why: this daemon and its own SPA share top-level words
// (/venture-flow, /poschi, /system, /globe, /flowtask, /flow-trade all name
// both a daemon namespace and a client page), so no reading of the path —
// hand-written or derived from the daemon's own routes — can reliably tell
// "the API doesn't have this" apart from "this was always the SPA's." The
// tests below use two of those real, confirmed collisions as the case that
// matters, not a hypothetical one.

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify, { type FastifyInstance } from 'fastify'
import { registerUi } from '../serveUi.js'

/** What a real browser sends for a top-level navigation (Chrome's string,
 *  shortened) — never what this codebase's own fetch() calls send. */
const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

let app: FastifyInstance
let dist: string

beforeAll(async () => {
  dist = mkdtempSync(join(tmpdir(), 'flowagent-dist-'))
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>FlowAgent</title>')
  writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)')
  app = Fastify()
  app.get('/health', async () => ({ ok: true }))
  await registerUi(app, { dist })
  await app.ready()
})

afterAll(async () => {
  await app.close()
  // Matching the pattern in core/guardrails/__tests__: a mkdtempSync without a
  // matching rmSync leaves a directory behind on every run, and a test suite
  // that litters the temp folder is one nobody wants to run often.
  rmSync(dist, { recursive: true, force: true })
})

describe('serving the built app', () => {
  it('serves index.html at the root', async () => {
    const r = await app.inject({ method: 'GET', url: '/' })
    expect(r.statusCode).toBe(200)
    expect(r.body).toContain('FlowAgent')
  })

  it('serves a built asset', async () => {
    const r = await app.inject({ method: 'GET', url: '/assets/app.js' })
    expect(r.statusCode).toBe(200)
  })

  it('falls back to index.html for a browser navigating a client-side route', async () => {
    const r = await app.inject({ method: 'GET', url: '/poschi/reports', headers: { accept: BROWSER_ACCEPT } })
    expect(r.statusCode).toBe(200)
    expect(r.body).toContain('FlowAgent')
  })

  // The regression a path-based guard (hand-written OR derived from the
  // daemon's registered routes) got wrong: /poschi/reports/:filename is a
  // real daemon route (core/routes.ts) that downloads a report file, and
  // bare /poschi/reports is, independently, a real SPA page (src/App.jsx).
  // Both are real. A guard that reasons from the path alone has to pick one;
  // Accept doesn't have to, because it's answering a different, correct
  // question — what does the caller want back.
  it('serves the app for a browser hitting the exact path a real daemon namespace also uses', async () => {
    const r = await app.inject({ method: 'GET', url: '/venture-flow/some-real-id', headers: { accept: BROWSER_ACCEPT } })
    expect(r.statusCode).toBe(200)
    expect(r.body).toContain('FlowAgent')
  })

  // The important one, and the one this file was originally written for. A
  // missing API route that returns the app shell is a silent failure: the
  // caller gets 200 and HTML where it expected JSON. fetch() in this
  // codebase never sets Accept (checked: osApi.js and its siblings), so no
  // header here is the realistic case, not a contrived one.
  it('does not serve the app shell for an unmatched request with no HTML preference', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/does-not-exist' })
    expect(r.statusCode).toBe(404)
    expect(r.body).not.toContain('FlowAgent')
  })

  // Same failure mode, under the specific path the original hand-written
  // list missed (/jobs was never in it, despite being a real, long-standing
  // daemon route) — kept as its own case because it's the example the bug
  // report was filed against.
  it('does not serve the app shell for an unmatched path under a real daemon namespace, when the caller does not want HTML', async () => {
    const r = await app.inject({ method: 'GET', url: '/jobs/xyz/bogus', headers: { accept: 'application/json' } })
    expect(r.statusCode).toBe(404)
    expect(r.body).not.toContain('FlowAgent')
  })

  it('leaves existing daemon routes alone', async () => {
    const r = await app.inject({ method: 'GET', url: '/health' })
    expect(r.statusCode).toBe(200)
    expect(JSON.parse(r.body)).toEqual({ ok: true })
  })
})

// The property neither a hand-written list nor a derived one could have: this
// needs no update, ever, when the daemon or the SPA gains a new namespace,
// because it was never reading the path to begin with.
describe('a namespace that did not exist when this file was written', () => {
  it('still resolves correctly for both a browser and a fetch(), with zero changes here', async () => {
    const r1 = await app.inject({ method: 'GET', url: '/totally-new-namespace/missing', headers: { accept: BROWSER_ACCEPT } })
    expect(r1.statusCode).toBe(200)
    expect(r1.body).toContain('FlowAgent')

    const r2 = await app.inject({ method: 'GET', url: '/totally-new-namespace/missing' })
    expect(r2.statusCode).toBe(404)
    expect(r2.body).not.toContain('FlowAgent')
  })
})

describe('when the app has not been built', () => {
  it('explains rather than 404ing into a blank window', async () => {
    const empty = Fastify()
    await registerUi(empty, { dist: join(tmpdir(), 'flowagent-nonexistent-dist') })
    await empty.ready()
    const r = await empty.inject({ method: 'GET', url: '/' })
    expect(r.statusCode).toBe(503)
    expect(r.body).toMatch(/npm run build/)
    await empty.close()
  })
})

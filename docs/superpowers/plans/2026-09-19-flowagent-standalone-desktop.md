# FlowAgent Standalone Desktop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run FlowAgent without Claude Code, without a terminal, and without moving a byte of the user's data.

**Architecture:** The daemon gains an opt-in "serve UI" mode. When `FLOWAGENT_SERVE_UI=1` it binds the pinned port **5273** — the origin the user's 1.7 MB of `localStorage` already lives at — serves the built SPA from `dist/`, and answers the twenty-one server-side routes Vite provides today. Without that variable the daemon behaves exactly as it does now, so development is untouched and every task below is reversible by unsetting one variable.

**Tech Stack:** Fastify 5 (daemon), `@fastify/static` (new), Vite 7 + React (app), vitest (tests), Windows Task Scheduler (lifecycle), Edge/Chrome `--app` (window).

---

## Why 5273 is not negotiable

`localStorage` is keyed by origin. The user's data is at `http://localhost:5273` because `.claude/launch.json` carries `"port": 5273, "autoPort": true` and Claude Code allocated it. Any other port shows an empty application over intact data. Every task below protects that number.

---

## File structure

| File | Responsibility | Action |
| --- | --- | --- |
| `daemon/src/ui/uiConfig.ts` | The pinned port, the opt-in flag, and the reason both exist | Create |
| `daemon/src/ui/serveUi.ts` | Static serving of `dist/` plus SPA fallback | Create |
| `daemon/src/ui/localRoutes.ts` | The eight ported endpoints | Create |
| `daemon/src/ui/proxyRoutes.ts` | The nine CORS proxies, table-driven | Create |
| `daemon/src/ui/__tests__/*.test.ts` | Tests for each of the above | Create |
| `daemon/src/server.ts:1155` | Bind the pinned port when serving UI | Modify |
| `daemon/src/config.ts` | Leave alone — `daemon.json` keeps recording the live port | Unchanged |
| `scripts/backup-localstorage.mjs` | One-shot export of the 11 keys | Create |
| `scripts/install-desktop-shortcut.ps1` | Start Menu shortcut | Create |
| `src/poschi/PoschiReportsPage.tsx`, `src/mcp/**`, `src/lib/connectionsSync.js` | Drop `/api/daemon-proxy` indirection | Modify (Task 8) |

Files that change together live together: everything new is under `daemon/src/ui/`, so the production surface can be read in one place and deleted in one place.

**Where the twelve endpoints go**, so the count cannot drift: **eight** are ported into `localRoutes.ts` (Tasks 4–6), **three** lifecycle routes are deliberately not ported (Task 9), and **one** — `/api/daemon-proxy` — disappears entirely, because a same-origin proxy to yourself is just a call (Task 8).

---

## Task 1: Back up localStorage before anything changes

**Files:**
- Create: `scripts/backup-localstorage.mjs`

This runs in the browser console, not Node — it cannot reach `localStorage` from the daemon. The script file exists so the snippet is version-controlled and repeatable.

- [ ] **Step 1: Write the export script**

```javascript
// scripts/backup-localstorage.mjs
//
// FlowAgent's entire dataset lives in localStorage under http://localhost:5273.
// It cannot be read from Node, so this is a snippet to paste into the browser
// console at that origin. Run it before any change that could affect the port.
//
//   node scripts/backup-localstorage.mjs   → prints the snippet
//
// The snippet downloads a timestamped JSON file containing every key.

const SNIPPET = `(() => {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    out[k] = localStorage.getItem(k);
  }
  const meta = { origin: location.origin, savedAt: new Date().toISOString(), keys: Object.keys(out).length };
  const blob = new Blob([JSON.stringify({ meta, data: out }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'flowagent-localstorage-' + meta.savedAt.replace(/[:.]/g, '-') + '.json';
  a.click();
  return meta;
})()`

console.log('Open FlowAgent, press F12, paste this into the Console tab:\\n')
console.log(SNIPPET)
console.log('\\nTo restore later, paste this with the file contents in RESTORE:\\n')
console.log(`(() => { const RESTORE = /* paste the file's "data" object here */ null;
  if (!RESTORE) throw new Error('paste the data object first');
  for (const [k, v] of Object.entries(RESTORE)) localStorage.setItem(k, v);
  return Object.keys(RESTORE).length + ' keys restored';
})()`)
```

- [ ] **Step 2: Run it and take the backup**

Run: `node scripts/backup-localstorage.mjs`
Expected: prints two snippets.

Paste the first into the FlowAgent console at `http://localhost:5273`. A file downloads. Confirm it contains `"keys": 11` and that `flowagent.v1` is present and roughly 1.7 MB.

- [ ] **Step 3: Commit**

```bash
git add scripts/backup-localstorage.mjs
git commit -m "chore: a repeatable localStorage export, before the port work"
```

---

## Task 2: Pin the UI port, and fail loudly rather than move it

**Files:**
- Create: `daemon/src/ui/uiConfig.ts`
- Create: `daemon/src/ui/__tests__/uiConfig.test.ts`
- Modify: `daemon/src/server.ts:1155`

- [ ] **Step 1: Write the failing test**

```typescript
// daemon/src/ui/__tests__/uiConfig.test.ts
//
// The port is a data address, not a preference. These tests exist so that a
// future reader who sees a hardcoded 5273 and wants to tidy it finds out why
// it is there before they succeed.

import { describe, it, expect } from 'vitest'
import { uiMode, UI_PORT, portConflictMessage } from '../uiConfig.js'

describe('the pinned UI port', () => {
  it('is 5273, because that is where the data is', () => {
    expect(UI_PORT).toBe(5273)
  })

  it('is off unless explicitly turned on, so development is untouched', () => {
    expect(uiMode({}).serveUi).toBe(false)
    expect(uiMode({ FLOWAGENT_SERVE_UI: '1' }).serveUi).toBe(true)
  })

  it('binds the pinned port when serving the UI', () => {
    expect(uiMode({ FLOWAGENT_SERVE_UI: '1' }).port).toBe(5273)
  })

  it('leaves the port to the caller when not serving the UI', () => {
    expect(uiMode({}).port).toBeNull()
  })

  it('allows an override, for a second machine or a port clash', () => {
    expect(uiMode({ FLOWAGENT_SERVE_UI: '1', FLOWAGENT_UI_PORT: '6000' }).port).toBe(6000)
  })

  // The message is the whole mitigation for the worst failure mode, so it is
  // tested like a feature.
  it('explains what a port conflict would cost, not just that it happened', () => {
    const m = portConflictMessage(5273)
    expect(m).toMatch(/5273/)
    expect(m).toMatch(/documents|data/i)
    expect(m).toMatch(/FlowAgentDaemon/)
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `cd daemon && npx vitest run src/ui/__tests__/uiConfig.test.ts`
Expected: FAIL — `Failed to resolve import "../uiConfig.js"`

- [ ] **Step 3: Write the implementation**

```typescript
// daemon/src/ui/uiConfig.ts
//
// Where FlowAgent lives, and why it may not move.
//
// ── 5273 is a data address ───────────────────────────────────────────────────
//
// The entire application state — documents, topics, settings, about 1.7 MB —
// is in localStorage, and localStorage is keyed by ORIGIN. The origin is
// http://localhost:5273 because .claude/launch.json carried `autoPort: true`
// and Claude Code happened to allocate 5273.
//
// Serve the app on any other port and it opens completely empty, with every
// document still on disk and unreachable. So this constant is not a preference
// and not a default: it is the address of the user's data. Changing it is a
// data migration, not a config change.
//
// ── Opt-in, so nothing breaks until it is switched on ────────────────────────
//
// Without FLOWAGENT_SERVE_UI the daemon behaves exactly as it always has: its
// own sticky port from daemon.json, no static serving. Vite keeps 5273 during
// development. The two modes want the same port and are therefore mutually
// exclusive by construction, which is correct — nobody runs both at once.

export const UI_PORT = 5273

export interface UiMode {
  serveUi: boolean
  /** The port to bind, or null to leave the existing behaviour alone. */
  port: number | null
}

export function uiMode(env: Record<string, string | undefined>): UiMode {
  const serveUi = env.FLOWAGENT_SERVE_UI === '1'
  if (!serveUi) return { serveUi: false, port: null }
  const override = Number(env.FLOWAGENT_UI_PORT)
  return { serveUi: true, port: Number.isFinite(override) && override > 0 ? override : UI_PORT }
}

/**
 * What to say when the port is taken.
 *
 * Falling back to another port would automate the exact data loss this module
 * exists to prevent, so the daemon refuses. The message has to carry the
 * consequence, because "EADDRINUSE" reads as a triviality and somebody will
 * "fix" it by picking a free port.
 */
export function portConflictMessage(port: number): string {
  return [
    `FlowAgent cannot start: port ${port} is already in use.`,
    '',
    `${port} is where your documents live. localStorage is keyed by origin, so`,
    'serving the app anywhere else would open an empty FlowAgent over data that',
    'is still on disk. The daemon refuses to pick another port for that reason.',
    '',
    'If you are developing, Vite wants this port too — stop the daemon first:',
    '  Stop-ScheduledTask -TaskName FlowAgentDaemon',
    '',
    'Otherwise find what is holding it:',
    `  Get-NetTCPConnection -LocalPort ${port} | Select-Object OwningProcess`,
  ].join('\n')
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd daemon && npx vitest run src/ui/__tests__/uiConfig.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Wire it into the listen call**

In `daemon/src/server.ts`, replace line 1155:

```typescript
  const address = await app.listen({ port: cfg.port || 0, host: '127.0.0.1' })
```

with:

```typescript
  // In UI mode the port is the address of the user's data and must not move;
  // see daemon/src/ui/uiConfig.ts. Otherwise the daemon keeps its sticky port
  // from daemon.json exactly as before.
  const mode = uiMode(process.env)
  let address: string
  try {
    address = await app.listen({ port: mode.port ?? cfg.port ?? 0, host: '127.0.0.1' })
  } catch (err: any) {
    if (mode.serveUi && err?.code === 'EADDRINUSE') {
      console.error(portConflictMessage(mode.port ?? UI_PORT))
      process.exit(1)
    }
    throw err
  }
```

And add the import at the top of `daemon/src/server.ts`, beside the other local imports:

```typescript
import { uiMode, portConflictMessage, UI_PORT } from './ui/uiConfig.js'
```

- [ ] **Step 6: Verify the daemon still starts unchanged**

Run: `cd daemon && npx tsc --noEmit`
Expected: no new errors.

Restart the daemon and confirm it is on its usual port:

```bash
powershell -c "Stop-ScheduledTask -TaskName FlowAgentDaemon; Start-Sleep 2; Start-ScheduledTask -TaskName FlowAgentDaemon"
```

Expected: `~/.flowagent/daemon.json` still shows the previous port. **Nothing has changed yet** — that is the point of this task.

- [ ] **Step 7: Commit**

```bash
git add daemon/src/ui/uiConfig.ts daemon/src/ui/__tests__/uiConfig.test.ts daemon/src/server.ts
git commit -m "feat(daemon): pin the UI port to 5273, and refuse to move it"
```

---

## Task 3: Serve the built app

> **Amended during implementation. The path-based guard below cannot work, and
> the reason matters for Tasks 4–6.**
>
> This task originally specified a `NOT_THE_APP` regex listing the daemon's
> route prefixes, so the SPA fallback would skip them. Two discoveries killed
> it:
>
> 1. The real list is ~24 namespaces, not the four I wrote — and one of mine
>    (`/mcp`) is not a route at all.
> 2. More fundamentally, **the daemon and the SPA deliberately share top-level
>    words.** `/venture-flow/items/:id` is a daemon route while `/venture-flow/:id`
>    is an SPA page. `/poschi/reports/:filename` is a download route while
>    `/poschi/reports` is a page. A path-only guard — hand-written or derived
>    from Fastify's route table — has to guess between two simultaneously true
>    readings. The first derived attempt guessed wrong and 404'd a hard refresh
>    on `/poschi/reports`, which is a worse regression than the bug it replaced.
>
> **The implemented approach is the `Accept` header**, which is what production
> SPA hosts use for exactly this disambiguation. A browser navigation asks for
> `text/html`; this codebase's daemon clients never set `Accept`, so their
> `fetch()` calls arrive as `*/*`. The fallback serves the app shell only to a
> request that asked for HTML.
>
> It reads what the caller wants rather than what the daemon happens to have
> registered, so nothing goes stale when a namespace is added — and `server.ts`
> needed no change at all. Implemented in `5ad714a`; see `daemon/src/ui/serveUi.ts`
> for the current code, which supersedes the listing below.
>
> **Carry into Tasks 4–6:** shared namespaces are why `/api/daemon-proxy` cannot
> simply become a path prefix on the daemon. Check each ported endpoint against
> the SPA's route table before assuming a path is free.



**Files:**
- Create: `daemon/src/ui/serveUi.ts`
- Create: `daemon/src/ui/__tests__/serveUi.test.ts`
- Modify: `daemon/package.json` (add `@fastify/static`)
- Modify: `daemon/src/server.ts` (register when in UI mode)

- [ ] **Step 1: Install the dependency**

Run: `cd daemon && npm install @fastify/static`
Expected: added to `dependencies`.

- [ ] **Step 2: Write the failing test**

```typescript
// daemon/src/ui/__tests__/serveUi.test.ts
//
// Two behaviours matter and they pull against each other: a client-side route
// must fall back to index.html, and an API path must NOT — a 404 that returns
// the app shell turns a missing endpoint into a blank screen with no error.

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify, { type FastifyInstance } from 'fastify'
import { registerUi } from '../serveUi.js'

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

afterAll(async () => { await app.close() })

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

  it('falls back to index.html for a client-side route', async () => {
    const r = await app.inject({ method: 'GET', url: '/poschi/reports' })
    expect(r.statusCode).toBe(200)
    expect(r.body).toContain('FlowAgent')
  })

  // The important one. A missing API route that returns the app shell is a
  // silent failure: the caller gets 200 and HTML where it expected JSON.
  it('does not serve the app shell for an unknown API path', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/does-not-exist' })
    expect(r.statusCode).toBe(404)
    expect(r.body).not.toContain('FlowAgent')
  })

  it('leaves existing daemon routes alone', async () => {
    const r = await app.inject({ method: 'GET', url: '/health' })
    expect(r.statusCode).toBe(200)
    expect(JSON.parse(r.body)).toEqual({ ok: true })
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
```

- [ ] **Step 3: Run it to verify it fails**

Run: `cd daemon && npx vitest run src/ui/__tests__/serveUi.test.ts`
Expected: FAIL — cannot resolve `../serveUi.js`

- [ ] **Step 4: Write the implementation**

```typescript
// daemon/src/ui/serveUi.ts
//
// The built application, served by the daemon.
//
// ── The fallback has to be selective ─────────────────────────────────────────
//
// A single-page app needs unknown paths to return index.html, or a refresh on
// /poschi/reports 404s. But applying that to /api/* turns every missing
// endpoint into a 200 with an HTML body, which a fetch() parses as JSON and
// fails on somewhere far away from the cause. So the fallback explicitly
// excludes the API surface, and an unknown /api path stays a 404.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import fastifyStatic from '@fastify/static'
import type { FastifyInstance } from 'fastify'

export interface UiOptions {
  /** Absolute path to the Vite build output. */
  dist: string
}

/** Paths the SPA fallback must never claim. */
const NOT_THE_APP = /^\/(api|os|health|mcp)(\/|$)/

export async function registerUi(app: FastifyInstance, o: UiOptions): Promise<void> {
  const built = existsSync(join(o.dist, 'index.html'))

  if (!built) {
    // A blank window with a 404 in the console is the least useful thing this
    // could do. Say what is missing and how to fix it.
    app.get('/', async (_req, reply) => {
      reply.code(503).type('text/html')
      return '<!doctype html><meta charset="utf-8">'
        + '<title>FlowAgent is not built</title>'
        + '<body style="font-family:system-ui;max-width:40rem;margin:4rem auto;line-height:1.6">'
        + '<h1>FlowAgent is not built yet</h1>'
        + '<p>The daemon is running, but there is no <code>dist/</code> to serve.</p>'
        + '<p>From the project root, run:</p>'
        + '<pre style="background:#f4f4f4;padding:1rem">npm run build</pre>'
        + '<p>Then reload this page.</p>'
    })
    return
  }

  await app.register(fastifyStatic, { root: o.dist, wildcard: false })

  app.setNotFoundHandler(async (req, reply) => {
    if (NOT_THE_APP.test(req.url.split('?')[0] ?? '')) {
      reply.code(404)
      return { error: 'not found' }
    }
    return reply.sendFile('index.html')
  })
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `cd daemon && npx vitest run src/ui/__tests__/serveUi.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 6: Register it in the server, in UI mode only**

In `daemon/src/server.ts`, immediately before the `app.listen` block added in Task 2:

```typescript
  // Only in UI mode. In development Vite serves the app and this must not
  // register, or the two disagree about what /` means.
  if (mode.serveUi) {
    const { registerUi } = await import('./ui/serveUi.js')
    await registerUi(app, { dist: join(REPO_ROOT, 'dist') })
  }
```

If `REPO_ROOT` is not already defined in `server.ts`, add beside the other path constants:

```typescript
// The daemon lives at <repo>/daemon/src/server.ts, so the built app is two
// directories up.
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
```

- [ ] **Step 7: Verify end to end**

```bash
npm run build
```

Then start the daemon in UI mode in a terminal (not the scheduled task, so you can see the output):

```bash
cd daemon && FLOWAGENT_SERVE_UI=1 npx tsx src/server.ts
```

Open `http://localhost:5273`. Expected: FlowAgent loads, **and your documents are present** — this is the moment the origin claim is proved. The app will still fail on daemon calls, because the endpoints are not ported until Task 4. That is expected.

Stop it with Ctrl-C.

- [ ] **Step 8: Commit**

```bash
git add daemon/src/ui/serveUi.ts daemon/src/ui/__tests__/serveUi.test.ts daemon/src/server.ts daemon/package.json daemon/package-lock.json
git commit -m "feat(daemon): serve the built app, with a fallback that spares /api"
```

---

## Task 4: Port `/api/daemon/info` and `/api/connections`

**Files:**
- Create: `daemon/src/ui/localRoutes.ts`
- Create: `daemon/src/ui/__tests__/localRoutes.test.ts`
- Modify: `daemon/src/server.ts`

These two first because everything else depends on them: `/api/daemon/info` is how the browser finds the daemon, and `/api/connections` is the credential store the MCP page and the POSCHI kill switch both write.

- [ ] **Step 1: Write the failing test**

```typescript
// daemon/src/ui/__tests__/localRoutes.test.ts
//
// The ported endpoints must match the Vite plugin's behaviour exactly. The
// merge-and-scrub semantics of /api/connections in particular are relied on by
// the POSCHI feed kill switch, which sends a partial patch and expects the key
// it did not mention to survive.

import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify, { type FastifyInstance } from 'fastify'
import { registerLocalRoutes } from '../localRoutes.js'

let dir: string
const build = async (): Promise<FastifyInstance> => {
  const app = Fastify()
  await registerLocalRoutes(app, { configDir: dir, daemonPort: 5273, daemonToken: 'tok' })
  await app.ready()
  return app
}

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'flowagent-cfg-')) })
afterAll(() => { try { rmSync(dir, { recursive: true, force: true }) } catch {} })

describe('/api/daemon/info', () => {
  it('reports the port and token the daemon is actually using', async () => {
    const app = await build()
    const r = await app.inject({ method: 'GET', url: '/api/daemon/info' })
    expect(r.statusCode).toBe(200)
    expect(JSON.parse(r.body)).toEqual({ port: 5273, token: 'tok' })
    await app.close()
  })
})

describe('/api/connections', () => {
  it('returns an empty object when nothing is stored', async () => {
    const app = await build()
    const r = await app.inject({ method: 'GET', url: '/api/connections' })
    expect(JSON.parse(r.body)).toEqual({})
    await app.close()
  })

  // The kill-switch case: a partial patch must not drop the key it omitted.
  it('merges a patch into an existing provider rather than replacing it', async () => {
    writeFileSync(join(dir, 'connections.json'),
      JSON.stringify({ poschi_agent_feed: { key: 'secret', agent: 'a', scheduledPull: true } }))
    const app = await build()
    await app.inject({
      method: 'POST', url: '/api/connections',
      payload: { poschi_agent_feed: { scheduledPull: false } },
    })
    const stored = JSON.parse(readFileSync(join(dir, 'connections.json'), 'utf8'))
    expect(stored.poschi_agent_feed.key).toBe('secret')
    expect(stored.poschi_agent_feed.agent).toBe('a')
    expect(stored.poschi_agent_feed.scheduledPull).toBe(false)
    await app.close()
  })

  // The disconnect case: an empty string deletes, which is how the UI clears a
  // credential without inventing a DELETE verb.
  it('scrubs empty values so a cleared credential leaves no half-entry', async () => {
    writeFileSync(join(dir, 'connections.json'),
      JSON.stringify({ github: { token: 't', repos: 'a/b' } }))
    const app = await build()
    await app.inject({
      method: 'POST', url: '/api/connections',
      payload: { github: { token: '', repos: '' } },
    })
    const stored = JSON.parse(readFileSync(join(dir, 'connections.json'), 'utf8'))
    expect(stored.github).toBeUndefined()
    await app.close()
  })

  it('never returns a 500 for an unreadable store', async () => {
    writeFileSync(join(dir, 'connections.json'), 'not json')
    const app = await build()
    const r = await app.inject({ method: 'GET', url: '/api/connections' })
    expect(r.statusCode).toBe(200)
    expect(JSON.parse(r.body)).toEqual({})
    await app.close()
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `cd daemon && npx vitest run src/ui/__tests__/localRoutes.test.ts`
Expected: FAIL — cannot resolve `../localRoutes.js`

- [ ] **Step 3: Write the implementation**

```typescript
// daemon/src/ui/localRoutes.ts
//
// The endpoints the Vite dev server used to provide.
//
// ── Why these moved ──────────────────────────────────────────────────────────
//
// They were middleware on the dev server, which means they vanish the moment
// FlowAgent runs without Vite. The application calls them constantly, so
// serving the built app without them produces something that loads and then
// fails everywhere — a worse outcome than not starting at all.
//
// Behaviour is copied deliberately, including the parts that look odd. The
// merge-and-scrub in /api/connections is relied on by callers that send a
// partial patch and expect the rest to survive, and by callers that clear a
// credential by sending an empty string.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'

export interface LocalRouteOptions {
  configDir: string
  daemonPort: number
  daemonToken: string
}

export async function registerLocalRoutes(
  app: FastifyInstance,
  o: LocalRouteOptions,
): Promise<void> {
  const connectionsFile = join(o.configDir, 'connections.json')

  // Unreadable is treated as empty, matching the Vite plugin. A corrupt store
  // must not take the whole app down — the user can still re-enter a key.
  const readConnections = (): Record<string, Record<string, unknown>> => {
    try {
      if (!existsSync(connectionsFile)) return {}
      return JSON.parse(readFileSync(connectionsFile, 'utf8'))
    } catch { return {} }
  }

  // ── /api/daemon/info ──
  //
  // Same-origin now, so there is no health check and no launcher state to
  // consult: if this handler is answering, the daemon is up by definition.
  app.get('/api/daemon/info', async () => ({ port: o.daemonPort, token: o.daemonToken }))

  // ── /api/connections ──
  app.get('/api/connections', async () => readConnections())

  app.post('/api/connections', async (req, reply) => {
    const incoming = (req.body ?? {}) as Record<string, Record<string, unknown>>
    const current = readConnections()

    // Deep-merge one level: top-level keys are providers, values are objects.
    for (const [provider, creds] of Object.entries(incoming)) {
      current[provider] = { ...(current[provider] ?? {}), ...creds }
    }

    // Scrub empties. This is how the UI deletes: it sends '' rather than a
    // DELETE, and a provider left with no keys is removed entirely so a
    // cleared credential does not read as a half-configured one.
    for (const [provider, creds] of Object.entries(current)) {
      for (const [k, v] of Object.entries(creds)) {
        if (v === '' || v == null) delete creds[k]
      }
      if (Object.keys(creds).length === 0) delete current[provider]
    }

    mkdirSync(o.configDir, { recursive: true })
    writeFileSync(connectionsFile, JSON.stringify(current, null, 2), 'utf8')
    reply.type('application/json')
    return { saved: true }
  })
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd daemon && npx vitest run src/ui/__tests__/localRoutes.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Register it, in UI mode only**

In `daemon/src/server.ts`, beside the `registerUi` call from Task 3 and **before** it (so the API routes are matched before the SPA fallback):

```typescript
  if (mode.serveUi) {
    const { registerLocalRoutes } = await import('./ui/localRoutes.js')
    await registerLocalRoutes(app, {
      configDir: CONFIG_DIR,
      daemonPort: mode.port ?? UI_PORT,
      daemonToken: cfg.token,
    })
    const { registerUi } = await import('./ui/serveUi.js')
    await registerUi(app, { dist: join(REPO_ROOT, 'dist') })
  }
```

Remove the standalone `registerUi` block added in Task 3 Step 6, so there is exactly one.

- [ ] **Step 6: Verify**

```bash
cd daemon && FLOWAGENT_SERVE_UI=1 npx tsx src/server.ts
```

In another terminal:

```bash
curl -s http://localhost:5273/api/daemon/info
```

Expected: `{"port":5273,"token":"..."}`

- [ ] **Step 7: Commit**

```bash
git add daemon/src/ui/localRoutes.ts daemon/src/ui/__tests__/localRoutes.test.ts daemon/src/server.ts
git commit -m "feat(daemon): port /api/daemon/info and /api/connections off Vite"
```

---

## Task 5: Port `/api/env-keys`, `/api/save-alpaca-creds`, `/api/launcher/status` and `/api/launcher/logs`

**Files:**
- Modify: `daemon/src/ui/localRoutes.ts`
- Modify: `daemon/src/ui/__tests__/localRoutes.test.ts`

The three lifecycle routes (`start-daemon`, `stop-daemon`, `restart-daemon`) are **deliberately not ported** — see Task 9.

- [ ] **Step 1: Note the exact response shapes**

These were read out of `vite-plugin-daemon-info.js` and are **not** guessable.
Each one is parsed by the frontend, so a renamed field is a silent break — the
call succeeds, returns 200, and the feature quietly shows nothing.

| Endpoint | Request | Response |
| --- | --- | --- |
| `/api/env-keys` | — | `{ elevenlabs, buffer, virustotal, higgsfield, alpaca, gmail_imap }`, all booleans |
| `/api/save-alpaca-creds` | `{ key, secret }` — **not** `keyId`/`secretKey` | `{ saved: true }` or `{ error }` |
| `/api/launcher/status` | — | `{ state, pid, port, uptimeSec, startedAt, lastError }` |
| `/api/launcher/logs` | — | `{ logs: string[] }` — **`logs`, not `lines`** |

- [ ] **Step 2: Write the failing tests**

Append to `daemon/src/ui/__tests__/localRoutes.test.ts`:

```typescript
describe('the remaining ported endpoints', () => {
  // The exact key names matter: the System panel reads them by name, so a
  // plausible-looking map keyed on env var names would render every credential
  // as missing while returning a perfectly valid 200.
  it('reports credential presence under the names the System panel reads', async () => {
    const app = await build()
    const r = await app.inject({ method: 'GET', url: '/api/env-keys' })
    expect(r.statusCode).toBe(200)
    const body = JSON.parse(r.body)
    expect(Object.keys(body).sort()).toEqual(
      ['alpaca', 'buffer', 'elevenlabs', 'gmail_imap', 'higgsfield', 'virustotal'])
    for (const v of Object.values(body)) expect(typeof v).toBe('boolean')
    await app.close()
  })

  it('never puts a credential value in the env-keys response', async () => {
    process.env.ELEVENLABS_API_KEY = 'sk-should-never-appear'
    const app = await build()
    const r = await app.inject({ method: 'GET', url: '/api/env-keys' })
    expect(r.body).not.toContain('sk-should-never-appear')
    expect(JSON.parse(r.body).elevenlabs).toBe(true)
    delete process.env.ELEVENLABS_API_KEY
    await app.close()
  })

  it('reports launcher status in the shape the panel expects', async () => {
    const app = await build()
    const r = await app.inject({ method: 'GET', url: '/api/launcher/status' })
    const body = JSON.parse(r.body)
    expect(body.state).toBe('online')
    expect(body).toHaveProperty('pid')
    expect(body).toHaveProperty('uptimeSec')
    // managed:false is what tells the UI it cannot restart from here.
    expect(body.managed).toBe(false)
    await app.close()
  })

  it('returns log lines under `logs`, which is what the viewer reads', async () => {
    const app = await build()
    const r = await app.inject({ method: 'GET', url: '/api/launcher/logs' })
    expect(Array.isArray(JSON.parse(r.body).logs)).toBe(true)
    await app.close()
  })

  it('accepts alpaca credentials as {key, secret} and does not echo them', async () => {
    const app = await build()
    const r = await app.inject({
      method: 'POST', url: '/api/save-alpaca-creds',
      payload: { key: 'K123456789', secret: 'S987654321' },
    })
    expect(r.statusCode).toBe(200)
    expect(r.body).not.toContain('S987654321')
    expect(JSON.parse(readFileSync(join(dir, 'alpaca-paper.json'), 'utf8')).key).toBe('K123456789')
    await app.close()
  })

  it('refuses an alpaca save with a blank field rather than storing it', async () => {
    const app = await build()
    const r = await app.inject({
      method: 'POST', url: '/api/save-alpaca-creds',
      payload: { key: '  ', secret: 'S1' },
    })
    expect(r.statusCode).toBe(400)
    await app.close()
  })
})
```

- [ ] **Step 3: Run to verify they fail**

Run: `cd daemon && npx vitest run src/ui/__tests__/localRoutes.test.ts`
Expected: 6 FAIL (404s), 5 PASS.

- [ ] **Step 4: Implement, appending inside `registerLocalRoutes`**

```typescript
  // ── /api/env-keys ──
  //
  // Presence, never value. The System panel reads these six names directly, so
  // they are fixed: a map keyed on env var names instead would return a valid
  // 200 and render every credential as missing.
  //
  // Vite read these through loadEnv(), which merges .env files into a map. The
  // daemon is started by a shell that has already loaded them, so process.env
  // is the equivalent source.
  app.get('/api/env-keys', async () => {
    const has = (k: string): boolean => {
      const v = process.env[k]
      return typeof v === 'string' && v.trim().length > 0
    }
    return {
      elevenlabs: has('ELEVENLABS_API_KEY'),
      buffer: has('BUFFER_ACCESS_TOKEN'),
      virustotal: has('VIRUSTOTAL_API_KEY'),
      higgsfield: has('HIGGSFIELD_KEY_ID') && has('HIGGSFIELD_KEY_SECRET'),
      alpaca: has('ALPACA_API_KEY') && has('ALPACA_API_SECRET'),
      gmail_imap: has('GMAIL_IMAP_USER') && has('GMAIL_IMAP_APP_PASSWORD'),
    }
  })

  // ── /api/launcher/status ──
  //
  // In UI mode the daemon serves this route, so answering it IS the status —
  // there is no separate process to poll. `managed: false` tells the panel it
  // cannot restart from here; see daemon/src/ui/README.md for why.
  app.get('/api/launcher/status', async () => ({
    state: 'online',
    pid: process.pid,
    port: o.daemonPort,
    uptimeSec: Math.floor(process.uptime()),
    startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    lastError: null,
    managed: false,
  }))

  // ── /api/launcher/logs ──
  //
  // `logs`, not `lines`. The viewer reads that field by name.
  app.get('/api/launcher/logs', async () => {
    try {
      const text = readFileSync(join(o.configDir, 'daemon.log'), 'utf8')
      return { logs: text.split(/\r?\n/).slice(-100) }
    } catch {
      return { logs: [] }
    }
  })

  // ── /api/save-alpaca-creds ──
  //
  // Field names are `key` and `secret`. This bypassed the daemon in Vite so the
  // card could save while the daemon was offline; in UI mode that reason is
  // gone, but the shape stays because the caller is unchanged.
  app.post('/api/save-alpaca-creds', async (req, reply) => {
    const { key, secret } = (req.body ?? {}) as { key?: string; secret?: string }
    if (!key?.trim() || !secret?.trim()) {
      reply.code(400)
      return { error: 'key and secret required' }
    }
    mkdirSync(o.configDir, { recursive: true })
    writeFileSync(
      join(o.configDir, 'alpaca-paper.json'),
      JSON.stringify({ key, secret }, null, 2),
      'utf8',
    )
    // Deliberately does not echo the credential back.
    return { saved: true }
  })
```

- [ ] **Step 5: Run to verify all pass**

Run: `cd daemon && npx vitest run src/ui/__tests__/localRoutes.test.ts`
Expected: PASS, 11 tests.

- [ ] **Step 6: Commit**

```bash
git add daemon/src/ui/localRoutes.ts daemon/src/ui/__tests__/localRoutes.test.ts
git commit -m "feat(daemon): port env-keys, alpaca creds and the read-only launcher routes"
```

---

## Task 6: Port `/api/higgsfield` and `/api/buffer`

**Files:**
- Modify: `daemon/src/ui/localRoutes.ts`
- Modify: `daemon/src/ui/__tests__/localRoutes.test.ts`

These are separate from the proxies in Task 7 because the Vite plugin implements them with Node's native `https.request` rather than as proxies — the comment at `vite.config.js:82` records why: undici SSL failures on Windows.

- [ ] **Step 1: Extract the originals verbatim**

```bash
sed -n "$(grep -n "use('/api/higgsfield'" vite-plugin-daemon-info.js | cut -d: -f1),+60p" vite-plugin-daemon-info.js
sed -n "$(grep -n "use('/api/buffer'" vite-plugin-daemon-info.js | cut -d: -f1),+60p" vite-plugin-daemon-info.js
```

Keep both bodies open while writing Step 4. Three endpoints in Task 5 had field
names that were not guessable (`logs` not `lines`, `key`/`secret` not
`keyId`/`secretKey`), and inventing them produces a 200 that silently does
nothing. Assume the same here.

- [ ] **Step 2: Write the failing test**

```typescript
describe('the native-request integrations', () => {
  // Not a network test. It asserts the route exists and refuses cleanly when
  // no credential is configured, which is the path most users hit.
  it('refuses higgsfield without a credential rather than throwing', async () => {
    const app = await build()
    const r = await app.inject({ method: 'POST', url: '/api/higgsfield', payload: {} })
    expect([400, 401, 503]).toContain(r.statusCode)
    expect(r.body).not.toMatch(/undefined|\[object Object\]/)
    await app.close()
  })

  it('refuses buffer without a credential rather than throwing', async () => {
    const app = await build()
    const r = await app.inject({ method: 'POST', url: '/api/buffer', payload: {} })
    expect([400, 401, 503]).toContain(r.statusCode)
    await app.close()
  })
})
```

- [ ] **Step 3: Run to verify it fails**

Run: `cd daemon && npx vitest run src/ui/__tests__/localRoutes.test.ts`
Expected: 2 FAIL (404).

- [ ] **Step 4: Port both handlers**

Copy each handler body from `vite-plugin-daemon-info.js` into `registerLocalRoutes`, converting the signature only:

- `(req, res)` becomes `async (req, reply)`
- `res.statusCode = N` becomes `reply.code(N)`
- `res.end(JSON.stringify(x))` becomes `return x`
- the request body is `req.body`, already parsed — remove the manual `req.on('data')` accumulation
- keep `https.request` exactly as it is; do not replace it with `fetch`, because the comment at `vite.config.js:82` records that undici fails on Windows here

- [ ] **Step 5: Run to verify they pass**

Run: `cd daemon && npx vitest run src/ui/__tests__/localRoutes.test.ts`
Expected: PASS, 11 tests.

- [ ] **Step 6: Commit**

```bash
git add daemon/src/ui/localRoutes.ts daemon/src/ui/__tests__/localRoutes.test.ts
git commit -m "feat(daemon): port the higgsfield and buffer integrations"
```

---

## Task 7: Port the nine CORS proxies

**Files:**
- Create: `daemon/src/ui/proxyRoutes.ts`
- Create: `daemon/src/ui/__tests__/proxyRoutes.test.ts`
- Modify: `daemon/src/server.ts`

All nine have the same shape — target, strip the prefix, forward — so they become one handler driven by a table rather than nine copies.

- [ ] **Step 1: Write the failing test**

```typescript
// daemon/src/ui/__tests__/proxyRoutes.test.ts
//
// These exist only to dodge CORS: the browser cannot call these hosts
// directly. The table is the contract, so the tests check the table and the
// URL rewriting rather than making real network calls.

import { describe, it, expect } from 'vitest'
import { PROXIES, targetFor } from '../proxyRoutes.js'

describe('the proxy table', () => {
  it('covers every prefix Vite proxied', () => {
    expect(Object.keys(PROXIES).sort()).toEqual([
      '/api/github', '/api/hn', '/api/ollama', '/api/reddit', '/api/searxng',
      '/api/stackexchange', '/api/stt', '/api/stt-fast', '/api/yahoo-finance',
    ])
  })

  it('strips the prefix when building the upstream URL', () => {
    expect(targetFor('/api/github/repos/a/b'))
      .toBe('https://api.github.com/repos/a/b')
  })

  it('keeps the query string', () => {
    expect(targetFor('/api/hn/search?query=x'))
      .toBe('https://hn.algolia.com/search?query=x')
  })

  // /api/stt-fast must win over /api/stt, or the fast route silently uses the
  // accurate container and the two settings become indistinguishable.
  it('matches the longer prefix first', () => {
    expect(targetFor('/api/stt-fast/asr')).toBe('http://127.0.0.1:9001/asr')
    expect(targetFor('/api/stt/asr')).toBe('http://127.0.0.1:9000/asr')
  })

  it('returns null for a path it does not handle', () => {
    expect(targetFor('/api/something-else')).toBeNull()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd daemon && npx vitest run src/ui/__tests__/proxyRoutes.test.ts`
Expected: FAIL — cannot resolve `../proxyRoutes.js`

- [ ] **Step 3: Write the implementation**

```typescript
// daemon/src/ui/proxyRoutes.ts
//
// The CORS proxies, which exist for one reason: a browser cannot call these
// hosts from http://localhost. Vite provided them as dev-server proxies, so
// they disappear when FlowAgent runs without Vite and every feature built on
// them stops working.
//
// One handler over a table rather than nine near-identical handlers: they
// differ only in target, and a copied handler is where the ninth one quietly
// keeps the eighth one's timeout.

import type { FastifyInstance } from 'fastify'

export interface ProxyTarget {
  target: string
  /** Idle timeout in ms. Only set where Vite set one. */
  timeoutMs?: number
}

export const PROXIES: Record<string, ProxyTarget> = {
  '/api/yahoo-finance': { target: 'https://query1.finance.yahoo.com' },
  '/api/reddit': { target: 'https://www.reddit.com' },
  '/api/hn': { target: 'https://hn.algolia.com' },
  '/api/stackexchange': { target: 'https://api.stackexchange.com' },
  '/api/github': { target: 'https://api.github.com' },
  // Self-hosted: docker run -d -p 8888:8080 searxng/searxng
  '/api/searxng': { target: 'http://127.0.0.1:8888' },
  // Vite set 60s idle here. Without it a stalled Ollama holds connections open,
  // the browser's ~6-per-origin cap queues every other /api call behind them,
  // and the whole app appears frozen.
  '/api/ollama': { target: 'http://127.0.0.1:11434', timeoutMs: 60_000 },
  '/api/stt-fast': { target: 'http://127.0.0.1:9001' },
  '/api/stt': { target: 'http://127.0.0.1:9000' },
}

// Longest prefix first, so /api/stt-fast is not swallowed by /api/stt.
const PREFIXES = Object.keys(PROXIES).sort((a, b) => b.length - a.length)

export function targetFor(url: string): string | null {
  for (const prefix of PREFIXES) {
    if (url === prefix || url.startsWith(`${prefix}/`) || url.startsWith(`${prefix}?`)) {
      return PROXIES[prefix]!.target + url.slice(prefix.length)
    }
  }
  return null
}

export async function registerProxyRoutes(app: FastifyInstance): Promise<void> {
  for (const prefix of PREFIXES) {
    app.all(`${prefix}/*`, async (req, reply) => {
      const upstream = targetFor(req.url)
      if (!upstream) { reply.code(404); return { error: 'no proxy for this path' } }

      const { timeoutMs } = PROXIES[prefix]!
      const controller = new AbortController()
      const timer = timeoutMs ? setTimeout(() => controller.abort(), timeoutMs) : null

      // The hop-by-hop headers and the browser's Host must not be forwarded:
      // Host would make the upstream reject, and the rest are ours, not theirs.
      const headers: Record<string, string> = {}
      for (const [k, v] of Object.entries(req.headers)) {
        if (/^(host|connection|content-length|accept-encoding)$/i.test(k)) continue
        if (typeof v === 'string') headers[k] = v
      }

      try {
        const res = await fetch(upstream, {
          method: req.method,
          headers,
          body: ['GET', 'HEAD'].includes(req.method) ? undefined : JSON.stringify(req.body),
          signal: controller.signal,
        })
        reply.code(res.status)
        const type = res.headers.get('content-type')
        if (type) reply.type(type)
        return Buffer.from(await res.arrayBuffer())
      } catch (err: any) {
        // A proxy that 500s on an upstream being down is indistinguishable from
        // a bug in FlowAgent. 502 says where the fault is.
        reply.code(502)
        return { error: `upstream unreachable: ${String(err?.message ?? err)}` }
      } finally {
        if (timer) clearTimeout(timer)
      }
    })
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd daemon && npx vitest run src/ui/__tests__/proxyRoutes.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Register it**

In `daemon/src/server.ts`, inside the `if (mode.serveUi)` block, **before** `registerUi`:

```typescript
    const { registerProxyRoutes } = await import('./ui/proxyRoutes.js')
    await registerProxyRoutes(app)
```

- [ ] **Step 6: Verify one proxy against a live upstream**

```bash
cd daemon && FLOWAGENT_SERVE_UI=1 npx tsx src/server.ts
```

```bash
curl -s "http://localhost:5273/api/hn/api/v1/search?query=flowagent" | head -c 120
```

Expected: JSON from Algolia, not a 404 or an HTML shell.

- [ ] **Step 7: Commit**

```bash
git add daemon/src/ui/proxyRoutes.ts daemon/src/ui/__tests__/proxyRoutes.test.ts daemon/src/server.ts
git commit -m "feat(daemon): port the nine CORS proxies onto one table-driven handler"
```

---

## Task 8: Drop the `/api/daemon-proxy` indirection

**Files:**
- Modify: `src/poschi/PoschiReportsPage.tsx:146-159`
- Modify: every other caller found in Step 1

Now that the daemon serves the page, `/api/daemon-proxy/X` is a same-origin request to the same server that would answer `X`. The hop exists only because Vite sat in between.

- [ ] **Step 1: Find every caller**

Run: `grep -rn "daemon-proxy" src --include="*.ts" --include="*.tsx" --include="*.js" --include="*.jsx"`

Record the list. Every one is changed in this task.

- [ ] **Step 2: Write the failing test**

```typescript
// src/poschi/__tests__/call.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { call } from '../PoschiReportsPage.js'

beforeEach(() => { vi.restoreAllMocks() })

describe('the daemon call helper', () => {
  it('calls the daemon route directly, with no proxy prefix', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await call('/os/poschi/analyses')
    const url = fetchMock.mock.calls.at(-1)?.[0]
    expect(url).toBe('/os/poschi/analyses')
    expect(String(url)).not.toContain('daemon-proxy')
  })

  it('sends no Authorization header, because the request is same-origin', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await call('/os/poschi/analyses')
    const init = fetchMock.mock.calls.at(-1)?.[1] as RequestInit | undefined
    expect((init?.headers as Record<string, string>)?.Authorization).toBeUndefined()
  })
})
```

This requires exporting `call` from `PoschiReportsPage.tsx`. Add `export` to its declaration at line 146.

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run src/poschi/__tests__/call.test.ts`
Expected: FAIL — the URL contains `daemon-proxy`.

- [ ] **Step 4: Simplify the helper**

Replace `src/poschi/PoschiReportsPage.tsx:146-159` with:

```typescript
/**
 * A daemon call.
 *
 * The daemon serves this page, so this is same-origin: no proxy hop, and no
 * bearer token, because the token existed to authenticate across the gap Vite
 * used to sit in. The security boundary is unchanged and is where it always
 * was — the daemon binds 127.0.0.1 only.
 */
export async function call(path: string, init: RequestInit = {}): Promise<Response | null> {
  try {
    return await fetch(path, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string> | undefined ?? {}),
        'Content-Type': 'application/json',
      },
    })
  } catch { return null }
}
```

Apply the same change to every other caller found in Step 1.

- [ ] **Step 5: Run to verify it passes**

Run: `npx vitest run src/poschi/__tests__/call.test.ts`
Expected: PASS, 2 tests.

- [ ] **Step 6: Verify in the running app**

Rebuild and restart, open `http://localhost:5273/poschi/reports`, and confirm every tab loads and a PDF downloads.

- [ ] **Step 7: Commit**

```bash
git add src/poschi/PoschiReportsPage.tsx src/poschi/__tests__/call.test.ts
git commit -m "refactor(ui): call the daemon directly now that it serves the page"
```

---

## Task 9: Keep daemon lifecycle out of the daemon

**Files:**
- Create: `daemon/src/ui/README.md`
- Modify: the launcher panel component found in Step 1

`start-daemon`, `stop-daemon` and `restart-daemon` are **not** ported. A process cannot reliably serve the request that kills it.

- [ ] **Step 1: Find the launcher UI**

Run: `grep -rln "api/launcher/restart-daemon\|api/launcher/stop-daemon" src`

- [ ] **Step 2: Make the absence visible rather than silent**

In that component, when `/api/launcher/status` returns `managed: false`, replace the start/stop/restart buttons with:

```tsx
{/* In production the daemon serves this page, so it cannot also be the thing
    that restarts itself. Saying so beats three buttons that do nothing. */}
<p className="text-[11px] leading-relaxed text-white/45">
  FlowAgent is serving this page, so it cannot restart itself from here.
  To restart it:
  <code className="ml-1 font-mono text-white/70">
    Start-ScheduledTask -TaskName FlowAgentDaemon
  </code>
</p>
```

- [ ] **Step 3: Record the rule where the next person will look**

```markdown
<!-- daemon/src/ui/README.md -->
# The production UI surface

Everything here runs only when `FLOWAGENT_SERVE_UI=1`. Without it the daemon
behaves exactly as it did before this directory existed.

## What is deliberately not here

`/api/launcher/start-daemon`, `/stop-daemon` and `/restart-daemon`.

A process that serves the endpoint which kills it cannot get that right: the
response never arrives, the caller cannot tell success from a crash, and a
restart mid-request leaves the UI convinced the daemon is down when it is
starting. They stay in `daemon/scripts/` where they act on the daemon from
outside it.

Restarting is `Start-ScheduledTask -TaskName FlowAgentDaemon`.
```

- [ ] **Step 4: Commit**

```bash
git add daemon/src/ui/README.md src/
git commit -m "docs(daemon): say why lifecycle control stays outside the daemon"
```

---

## Task 10: Start at logon in UI mode

> **Found during Task 2 review, and it must be handled here.** `saveActualPort`
> (`daemon/src/config.ts:42-48`) unconditionally writes whatever port was bound
> into `daemon.json`. Once UI mode runs, that file records 5273. The next plain
> (non-UI) daemon run then reads 5273 as its own sticky `cfg.port` and tries to
> bind it — turning a daemon-vs-Vite conflict into a daemon-vs-itself one, and
> the failure would look exactly like the port conflict this project exists to
> avoid. The pinned port is *declared*, not discovered, so it must not be
> persisted. Step 0 below fixes that before the flag is ever set.

- [ ] **Step 0: Stop UI mode from poisoning the sticky port**

Write the failing test first, in `daemon/src/ui/__tests__/uiConfig.test.ts`:

```typescript
describe('the pinned port is declared, not discovered', () => {
  // saveActualPort records the port the daemon actually bound, so that a plain
  // restart comes back on the same one. In UI mode the port is fixed by
  // uiConfig, so recording it would make the NEXT plain run inherit 5273 and
  // collide with a UI-mode daemon or with Vite.
  it('does not persist the port when it was pinned rather than discovered', () => {
    expect(shouldPersistPort(uiMode({ FLOWAGENT_SERVE_UI: '1' }))).toBe(false)
    expect(shouldPersistPort(uiMode({}))).toBe(true)
  })
})
```

Add to `daemon/src/ui/uiConfig.ts`:

```typescript
/**
 * Whether the bound port is worth remembering.
 *
 * `saveActualPort` exists so a plain restart returns to the port it had. A
 * pinned port needs no remembering — it is in the source — and writing it to
 * daemon.json would make the next NON-UI run inherit 5273 and fight whatever
 * holds it.
 */
export function shouldPersistPort(mode: UiMode): boolean {
  return !mode.serveUi
}
```

Then in `daemon/src/server.ts`, guard the existing call:

```typescript
  const port = (app.server.address() as any).port
  if (shouldPersistPort(mode)) saveActualPort(CONFIG_DIR, port)
```

Run: `cd daemon && npx vitest run src/ui/__tests__/uiConfig.test.ts`
Expected: PASS.


**Files:**
- Modify: `daemon/scripts/start-daemon.ps1`

- [ ] **Step 1: Set the variable in the starter**

Near the top of `daemon/scripts/start-daemon.ps1`, before the node invocation:

```powershell
# Serve the built UI on the pinned port. See daemon/src/ui/uiConfig.ts for why
# 5273 is not a preference: it is the origin the user's localStorage lives at.
$env:FLOWAGENT_SERVE_UI = '1'
```

- [ ] **Step 2: Verify from cold**

```bash
powershell -c "Stop-ScheduledTask -TaskName FlowAgentDaemon; Start-Sleep 2; Start-ScheduledTask -TaskName FlowAgentDaemon; Start-Sleep 12"
curl -s http://localhost:5273/api/daemon/info
```

Expected: `{"port":5273,...}`

- [ ] **Step 3: Verify the conflict path**

With the daemon running on 5273, try to start Vite:

```bash
npm run dev
```

Expected: Vite fails to bind (it has `strictPort: true`). This is the mutual exclusion working as designed. Stop the daemon to develop.

- [ ] **Step 4: Commit**

```bash
git add daemon/scripts/start-daemon.ps1
git commit -m "feat(daemon): serve the UI when started at logon"
```

---

## Task 11: The window

**Files:**
- Create: `scripts/install-desktop-shortcut.ps1`

- [ ] **Step 1: Write the installer**

```powershell
# scripts/install-desktop-shortcut.ps1
#
# A Start Menu shortcut that opens FlowAgent in a chromeless browser window:
# no tabs, no address bar, its own taskbar icon. This uses the browser already
# on the machine rather than bundling a second one, which is why there is
# nothing here to package, sign or update.

$ErrorActionPreference = 'Stop'

$url = 'http://localhost:5273'
$repo = Split-Path -Parent $PSScriptRoot
$icon = Join-Path $repo 'public\favicon.ico'

$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $edge)) { $edge = "${env:ProgramFiles}\Microsoft\Edge\Application\msedge.exe" }
if (-not (Test-Path $edge)) { throw "Edge not found. Point `$edge at chrome.exe instead." }

$startMenu = [Environment]::GetFolderPath('Programs')
$lnk = Join-Path $startMenu 'FlowAgent.lnk'

$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = $edge
$s.Arguments = "--app=$url --window-size=1600,1000"
$s.WorkingDirectory = $repo
if (Test-Path $icon) { $s.IconLocation = $icon }
$s.Description = 'FlowAgent'
$s.Save()

Write-Output "Shortcut created: $lnk"
Write-Output "The daemon must be running; it starts at logon via FlowAgentDaemon."
```

- [ ] **Step 2: Run it**

Run: `powershell -ExecutionPolicy Bypass -File scripts/install-desktop-shortcut.ps1`
Expected: `Shortcut created: ...\FlowAgent.lnk`

- [ ] **Step 3: Verify the whole thing**

Open the Start Menu, type FlowAgent, press Enter.

Expected: a window with no tabs and no address bar, FlowAgent loaded, **and every document and topic present**. Pin it to the taskbar.

- [ ] **Step 4: Commit**

```bash
git add scripts/install-desktop-shortcut.ps1
git commit -m "feat: a Start Menu shortcut that opens FlowAgent in its own window"
```

---

## Task 12: Prove it without Claude Code

- [ ] **Step 1: Close Claude Code entirely.**

- [ ] **Step 2: Reboot.**

- [ ] **Step 3: Open FlowAgent from the Start Menu.**

- [ ] **Step 4: Check every success criterion from the spec**

- [ ] App opens in its own window, no terminal involved
- [ ] Documents and topics are all present
- [ ] POSCHI Reports loads and a PDF downloads
- [ ] Flow Trade loads
- [ ] Settings shows the stored connections
- [ ] `~/.flowagent/connections.json` is unchanged from before this work

- [ ] **Step 5: Record the result**

```bash
git commit --allow-empty -m "test: FlowAgent verified running standalone after reboot"
```

---

## Rollback

Every task is reversible by unsetting one variable. Remove `$env:FLOWAGENT_SERVE_UI` from `daemon/scripts/start-daemon.ps1`, restart the daemon, and FlowAgent returns to Vite on 5273 with the daemon on its own port. Nothing under `~/.flowagent` or in `localStorage` is touched by any task here, which is why Task 1's backup should never be needed — and why it is Task 1 anyway.

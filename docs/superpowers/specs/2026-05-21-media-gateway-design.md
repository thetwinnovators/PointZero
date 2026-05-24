# Media Gateway — Daemon Migration Design

## Goal

Move all media generation (image + video) out of the React/Vite browser layer and into the local Fastify daemon. The browser becomes a thin HTTP client; the daemon owns credentials, provider calls, polling, job persistence, and live state.

## Context

FlowAgent has a fully-implemented local Fastify daemon (`daemon/src/server.ts`) with SQLite, bearer-token auth, job queue, and SSE streaming. Provider credentials (Higgsfield, Fal.ai) are currently stored in `~/.flowagent/connections.json` by the Vite middleware, but the daemon does not yet read them. All media generation currently runs in the browser via `mediaGeneration.js` → `providers/higgsfield.js` / `providers/falai.js`, with job state in `localStorage`. This design replaces that entirely.

---

## Architecture

```
Browser (FlowCreate.jsx)
  └─ mediaGeneration.js  [thin HTTP client]
       └─ /api/daemon-proxy/media/*  [Vite transparent proxy]
            └─ Fastify daemon  /media/*
                 ├─ credentialsReader.ts  ← ~/.flowagent/connections.json
                 ├─ mediaService.ts       ← provider orchestration + poll loops
                 ├─ mediaStore.ts         ← SQLite media_jobs table
                 └─ providers/
                      ├─ higgsfield.ts
                      └─ falai.ts
```

---

## New Files

### `daemon/src/media/credentialsReader.ts`
Reads `~/.flowagent/connections.json` synchronously on every call (cheap, ~1 KB, no caching needed). Returns typed, validated structs. Missing or empty keys return `undefined` for that provider.

```ts
interface HiggsfieldCreds { keyId: string; keySecret: string }
interface FalCreds        { key: string }
interface MediaCredentials {
  higgsfield?: HiggsfieldCreds
  falai?: FalCreds
}
function readMediaCredentials(): MediaCredentials
```

### `daemon/src/media/mediaStore.ts`
Opens the existing `jobs.db` (passed in via `dbPath`), creates the `media_jobs` table on first run. Exposes typed CRUD: `insert`, `get`, `update`, `list`, `cancel`.

**Schema:**
```sql
CREATE TABLE IF NOT EXISTS media_jobs (
  id             TEXT PRIMARY KEY,
  provider       TEXT NOT NULL,
  providerJobId  TEXT,
  type           TEXT NOT NULL,
  mode           TEXT NOT NULL,
  model          TEXT NOT NULL,
  prompt         TEXT NOT NULL,
  sourceImageUrl TEXT,
  status         TEXT NOT NULL,
  resultUrl      TEXT,
  error          TEXT,
  createdAt      TEXT NOT NULL,
  updatedAt      TEXT NOT NULL
)
CREATE INDEX IF NOT EXISTS media_jobs_createdAt_idx ON media_jobs (createdAt DESC)
```

**Status values:** `queued` | `generating` | `done` | `error` | `cancelled`

### `daemon/src/media/providers/higgsfield.ts`
Server-side Higgsfield adapter. Direct port of `src/lib/providers/higgsfield.js` with Node `https` fetch (already uses `fetch` in the browser version; Node 18+ has native `fetch`). Auth header: `Key ${keyId}:${keySecret}`.

Exports:
- `generateImage(creds, { prompt, model, aspectRatio }): Promise<{ resultUrl: string }>`
- `startVideoJob(creds, { prompt, sourceImageUrl, model }): Promise<{ providerJobId: string }>`
- `pollVideoJob(creds, providerJobId): Promise<{ status: 'generating' | 'done' | 'error'; resultUrl?: string; error?: string }>`
- `cancelJob(creds, providerJobId): Promise<void>`

### `daemon/src/media/providers/falai.ts`
Server-side Fal.ai adapter. Auth header: `Key ${key}`.

Exports:
- `generateImage(creds, { prompt, model, imageSize }): Promise<{ resultUrl: string }>`
- `startVideoJob(creds, { prompt, sourceImageUrl, model }): Promise<{ providerJobId: string }>`
- `pollVideoJob(creds, providerJobId, model): Promise<{ status: 'generating' | 'done' | 'error'; resultUrl?: string; error?: string }>`

### `daemon/src/media/mediaService.ts`
Orchestrates providers. Maintains `Map<jobId, NodeJS.Timeout>` for active video poll loops.

Key methods:
- `generateImage(provider, params)` — read creds, call provider, write result to SQLite, return job
- `generateVideo(provider, params)` — read creds, submit job, start poll interval, return job immediately
- `getJob(id)` — SQLite lookup
- `listJobs(limit)` — recent jobs
- `cancelJob(id)` — clear interval, update SQLite, call provider cancel if supported
- `shutdown()` — clear all active intervals (called from Fastify `onClose` hook)

Poll interval: **15 seconds** (matches existing browser interval). On terminal status (`done` / `error`), clears interval and removes from map.

### `daemon/src/media/routes.ts`
Registers all `/media/*` routes on the Fastify instance. Called from `server.ts` alongside existing route registrations.

```
POST /media/generate-image    body: { provider, model, prompt, width?, height? }
POST /media/generate-video    body: { provider, model, prompt, mode, sourceImageUrl? }
GET  /media/job/:id           returns current job from SQLite
GET  /media/jobs              returns last 50 jobs
POST /media/job/:id/cancel    stops poll loop, marks cancelled
GET  /media/providers         returns { higgsfield: boolean, falai: boolean }
```

All routes require `requireAuth`. All return the normalized job shape or an error object `{ code, message }`.

**Normalized job shape:**
```ts
{
  id: string
  provider: 'higgsfield' | 'falai'
  type: 'image' | 'video'
  mode: 'text-to-image' | 'image-to-video' | 'text-to-video'
  model: string
  prompt: string
  status: 'queued' | 'generating' | 'done' | 'error' | 'cancelled'
  resultUrl: string | null
  error: string | null
  createdAt: string
  updatedAt: string
}
```

**Error codes:** `no_credentials` | `provider_error` | `daemon_offline` | `busy` (one active job per type per provider)

---

## Modified Files

### `daemon/src/server.ts`
Add one import and one call:
```ts
import { registerMediaRoutes } from './media/routes.js'
// inside buildServer(), alongside existing route registrations:
registerMediaRoutes(app, requireAuth, opts.dbPath)
// inside onClose hook:
await mediaService.shutdown()
```

### `src/lib/mediaGeneration.js`
Rewritten as a thin daemon HTTP client. Exported signatures stay identical:

```js
generateImage({ prompt, model, width, height, provider })
generateVideo({ prompt, sourceImageUrl, model, mode, provider })
getJobStatus(jobId)
cancelJob(jobId)
loadJobs()              // new: replaces generationHistory.loadJobs()
resumeInterruptedJobs() // no-op stub (daemon handles this on restart)
```

Internal: calls `getDaemonClient()` (same pattern as `systemApi.js`) to get `{ baseUrl, token }` from `/api/daemon/info`. All calls go to `/api/daemon-proxy/media/*`.

**Daemon offline:** throws `{ code: 'daemon_offline', message: 'Start the FlowAgent daemon to generate media.' }` — same error shape as existing provider errors, handled by existing FlowCreate error display without changes.

---

## Deleted Files

```
src/lib/providers/higgsfield.js   — logic moves to daemon/src/media/providers/higgsfield.ts
src/lib/providers/falai.js        — logic moves to daemon/src/media/providers/falai.ts
src/lib/generationHistory.js      — replaced by mediaStore.ts + loadJobs() in mediaGeneration.js
src/lib/higgsfieldConfig.js       — credentials now daemon-only
src/lib/falConfig.js              — credentials now daemon-only
```

The Vite `/api/higgsfield` proxy middleware in `vite-plugin-daemon-info.js` can be left in place harmlessly — it will simply go unused once the browser no longer calls Higgsfield directly.

---

## FlowCreate.jsx Changes

Minimal. The component calls the same function signatures from `mediaGeneration.js`, so no generation logic changes. Three small adjustments:

1. Remove imports of `higgsfieldConfig.js`, `falConfig.js`, `generationHistory.js`
2. Replace `loadJobs()` call with the new `loadJobs()` from `mediaGeneration.js`
3. Move thumbnail helpers (`makeThumbnailFromImage`, `makeThumbnailFromVideo`) inline (they are canvas/DOM utilities, not storage concerns)

---

## Data Flow

**Image generation:**
```
FlowCreate → generateImage() → POST /media/generate-image
  → daemon: readMediaCredentials() → provider.generateImage()
  → daemon: write done job to SQLite → return job
→ FlowCreate: render result
```

**Video generation:**
```
FlowCreate → generateVideo() → POST /media/generate-video
  → daemon: readMediaCredentials() → provider.startVideoJob()
  → daemon: write 'generating' job to SQLite, start poll interval → return job
→ FlowCreate: poll GET /media/job/:id every 5 s
  → daemon: SQLite lookup → return current job
→ FlowCreate: on status='done', render result
```

---

## Error Handling

| Scenario | Code | Message |
|---|---|---|
| Daemon not running | `daemon_offline` | Start the FlowAgent daemon to generate media. |
| No credentials configured | `no_credentials` | Add your [Provider] credentials in Connections. |
| Invalid credentials | `auth` | Invalid [Provider] credentials — check Connections. |
| Rate limit | `rate_limit` | [Provider] rate limit hit — try again in a moment. |
| No credits | `no_credits` | [Provider] account has no credits remaining. |
| Job already active | `busy` | [type] is already generating… |
| Generation failed | `provider_error` | [provider message] |
| Network to provider | `network` | Could not reach [Provider] — check your internet connection. |

---

## Testing

- Unit tests for `credentialsReader.ts`: missing file, partial keys, valid keys
- Unit tests for `mediaStore.ts`: insert/get/update/cancel/list
- Unit tests for provider adapters: mock `fetch`, verify auth headers and request shapes
- Integration test for `POST /media/generate-image` with a mock provider: verifies route → service → store round-trip
- Browser `mediaGeneration.js`: mock `/api/daemon/info` and proxy routes, verify correct calls and error propagation

---

## Implementation Phases

**Phase 1 — Daemon media layer:**
`credentialsReader.ts`, `mediaStore.ts`, `providers/higgsfield.ts`, `providers/falai.ts`, `mediaService.ts`, `routes.ts`, wire into `server.ts`. All daemon-side. No browser changes yet.

**Phase 2 — Browser thin client + cleanup:**
Rewrite `mediaGeneration.js`. Delete browser provider files, config files, `generationHistory.js`. Minimal `FlowCreate.jsx` adjustments.

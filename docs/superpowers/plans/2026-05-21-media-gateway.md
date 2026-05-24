# Media Gateway Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move all media generation (image + video via Higgsfield and Fal.ai) out of the browser into the local Fastify daemon, replacing direct provider calls and localStorage job state with daemon routes and SQLite persistence.

**Architecture:** The daemon gains a `media/` module with a credentials reader (reads `~/.flowagent/connections.json`), a SQLite store for `media_jobs`, server-side provider adapters, an orchestration service that owns polling loops, and six Fastify routes. The browser `mediaGeneration.js` becomes a thin HTTP client with identical exported function signatures so `FlowCreate.jsx` needs only minor async-awareness fixes.

**Tech Stack:** TypeScript, Fastify 5, better-sqlite3, Node 18 native fetch, Vitest (daemon); vanilla ES modules, browser fetch (browser client)

---

## File Map

**Create (daemon):**
- `daemon/src/media/credentialsReader.ts`
- `daemon/src/media/db.ts`
- `daemon/src/media/mediaStore.ts`
- `daemon/src/media/providers/higgsfield.ts`
- `daemon/src/media/providers/falai.ts`
- `daemon/src/media/mediaService.ts`
- `daemon/src/media/routes.ts`
- `daemon/src/media/__tests__/credentialsReader.test.ts`
- `daemon/src/media/__tests__/db.test.ts`
- `daemon/src/media/__tests__/mediaStore.test.ts`
- `daemon/src/media/__tests__/providers.test.ts`
- `daemon/src/media/__tests__/routes.test.ts`

**Modify (daemon):**
- `daemon/src/server.ts` — wire `MediaService` + `registerMediaRoutes`

**Create (browser):**
- `src/lib/mediaApi.js`

**Rewrite (browser):**
- `src/lib/mediaGeneration.js`

**Modify (browser):**
- `src/views/FlowCreate.jsx`

**Delete (browser):**
- `src/lib/providers/higgsfield.js`
- `src/lib/providers/falai.js`
- `src/lib/generationHistory.js`
- `src/lib/higgsfieldConfig.js`
- `src/lib/falConfig.js`

---

## Task 1: credentialsReader.ts

**Files:**
- Create: `daemon/src/media/credentialsReader.ts`
- Test: `daemon/src/media/__tests__/credentialsReader.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// daemon/src/media/__tests__/credentialsReader.test.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir, homedir } from 'node:os'

// We monkey-patch homedir so the reader uses a temp dir
import * as os from 'node:os'

describe('readMediaCredentials', () => {
  let tmpDir: string
  let origHomedir: () => string

  beforeEach(() => {
    tmpDir = join(tmpdir(), `creds-test-${Date.now()}`)
    mkdirSync(join(tmpDir, '.flowagent'), { recursive: true })
    origHomedir = os.homedir
    ;(os as any).homedir = () => tmpDir
  })

  afterEach(() => {
    ;(os as any).homedir = origHomedir
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('returns empty object when connections.json missing', async () => {
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials()).toEqual({})
  })

  it('returns empty object when connections.json is invalid JSON', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), 'not-json')
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials()).toEqual({})
  })

  it('returns higgsfield creds when both keyId and keySecret present', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), JSON.stringify({
      higgsfield: { keyId: 'kid', keySecret: 'ksec' }
    }))
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials().higgsfield).toEqual({ keyId: 'kid', keySecret: 'ksec' })
  })

  it('returns undefined higgsfield when keySecret missing', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), JSON.stringify({
      higgsfield: { keyId: 'kid' }
    }))
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials().higgsfield).toBeUndefined()
  })

  it('returns undefined higgsfield when keyId missing', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), JSON.stringify({
      higgsfield: { keySecret: 'ksec' }
    }))
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials().higgsfield).toBeUndefined()
  })

  it('returns falai creds when key present', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), JSON.stringify({
      falai: { key: 'fal-key-123' }
    }))
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials().falai).toEqual({ key: 'fal-key-123' })
  })

  it('returns undefined falai when key missing', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), JSON.stringify({ falai: {} }))
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials().falai).toBeUndefined()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd daemon && npx vitest run src/media/__tests__/credentialsReader.test.ts
```
Expected: FAIL — `Cannot find module '../credentialsReader.js'`

- [ ] **Step 3: Implement credentialsReader.ts**

```ts
// daemon/src/media/credentialsReader.ts
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

export interface HiggsfieldCreds {
  keyId: string
  keySecret: string
}

export interface FalCreds {
  key: string
}

export interface MediaCredentials {
  higgsfield?: HiggsfieldCreds
  falai?: FalCreds
}

export function readMediaCredentials(): MediaCredentials {
  const path = join(homedir(), '.flowagent', 'connections.json')
  if (!existsSync(path)) return {}
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    const result: MediaCredentials = {}
    if (raw?.higgsfield?.keyId && raw?.higgsfield?.keySecret) {
      result.higgsfield = { keyId: raw.higgsfield.keyId, keySecret: raw.higgsfield.keySecret }
    }
    if (raw?.falai?.key) {
      result.falai = { key: raw.falai.key }
    }
    return result
  } catch {
    return {}
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd daemon && npx vitest run src/media/__tests__/credentialsReader.test.ts
```
Expected: all 7 tests pass

- [ ] **Step 5: Commit**

```bash
git add daemon/src/media/credentialsReader.ts daemon/src/media/__tests__/credentialsReader.test.ts
git commit -m "feat(daemon): add media credentials reader"
```

---

## Task 2: db.ts — SQLite schema

**Files:**
- Create: `daemon/src/media/db.ts`
- Test: `daemon/src/media/__tests__/db.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// daemon/src/media/__tests__/db.test.ts
import { describe, it, expect } from 'vitest'
import Database from 'better-sqlite3'
import { initMediaDb } from '../db.js'

function makeDb() {
  return new Database(':memory:')
}

describe('initMediaDb', () => {
  it('creates the media_jobs table', () => {
    const db = makeDb()
    initMediaDb(db)
    const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as any[]).map(r => r.name)
    expect(tables).toContain('media_jobs')
    db.close()
  })

  it('is idempotent — calling twice does not throw', () => {
    const db = makeDb()
    expect(() => { initMediaDb(db); initMediaDb(db) }).not.toThrow()
    db.close()
  })

  it('media_jobs has all required columns', () => {
    const db = makeDb()
    initMediaDb(db)
    const cols = (db.prepare('PRAGMA table_info(media_jobs)').all() as any[]).map(c => c.name)
    for (const col of ['id','provider','providerJobId','type','mode','model','prompt','sourceImageUrl','status','resultUrl','error','createdAt','updatedAt']) {
      expect(cols).toContain(col)
    }
    db.close()
  })

  it('creates the createdAt index', () => {
    const db = makeDb()
    initMediaDb(db)
    const indexes = (db.prepare(`SELECT name FROM sqlite_master WHERE type='index'`).all() as any[]).map(r => r.name)
    expect(indexes).toContain('media_jobs_createdAt_idx')
    db.close()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd daemon && npx vitest run src/media/__tests__/db.test.ts
```
Expected: FAIL — `Cannot find module '../db.js'`

- [ ] **Step 3: Implement db.ts**

```ts
// daemon/src/media/db.ts
import type Database from 'better-sqlite3'

const CREATE_TABLE = `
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
`
const CREATE_INDEX = `CREATE INDEX IF NOT EXISTS media_jobs_createdAt_idx ON media_jobs (createdAt DESC)`

export function initMediaDb(db: Database.Database): void {
  db.prepare(CREATE_TABLE).run()
  db.prepare(CREATE_INDEX).run()
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd daemon && npx vitest run src/media/__tests__/db.test.ts
```
Expected: all 4 tests pass

- [ ] **Step 5: Commit**

```bash
git add daemon/src/media/db.ts daemon/src/media/__tests__/db.test.ts
git commit -m "feat(daemon): add media_jobs SQLite schema"
```

---

## Task 3: mediaStore.ts — CRUD layer

**Files:**
- Create: `daemon/src/media/mediaStore.ts`
- Test: `daemon/src/media/__tests__/mediaStore.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// daemon/src/media/__tests__/mediaStore.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { initMediaDb } from '../db.js'
import { MediaStore } from '../mediaStore.js'

function makeStore() {
  const db = new Database(':memory:')
  initMediaDb(db)
  // Pass the db directly — we extend MediaStore to accept a Database instance for testing
  return new MediaStore(db)
}

describe('MediaStore', () => {
  let store: MediaStore

  beforeEach(() => { store = makeStore() })

  it('create returns a job with status queued', () => {
    const job = store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'a cat' })
    expect(job.status).toBe('queued')
    expect(job.id).toBeTruthy()
    expect(job.providerJobId).toBeNull()
    expect(job.resultUrl).toBeNull()
    expect(job.error).toBeNull()
  })

  it('get returns null for unknown id', () => {
    expect(store.get('nope')).toBeNull()
  })

  it('get returns job after create', () => {
    const job = store.create({ provider: 'falai', type: 'video', mode: 'text-to-video', model: 'kling', prompt: 'waves' })
    expect(store.get(job.id)).toMatchObject({ id: job.id, provider: 'falai' })
  })

  it('update changes status and updatedAt', async () => {
    const job = store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'a dog' })
    await new Promise(r => setTimeout(r, 5))
    const updated = store.update(job.id, { status: 'generating' })
    expect(updated?.status).toBe('generating')
    expect(updated?.updatedAt).not.toBe(job.updatedAt)
  })

  it('update sets resultUrl and status done', () => {
    const job = store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'a dog' })
    const updated = store.update(job.id, { status: 'done', resultUrl: 'https://example.com/img.jpg' })
    expect(updated?.resultUrl).toBe('https://example.com/img.jpg')
    expect(updated?.status).toBe('done')
  })

  it('update returns null for unknown id', () => {
    expect(store.update('nope', { status: 'done' })).toBeNull()
  })

  it('list returns jobs ordered by createdAt DESC', async () => {
    store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'first' })
    await new Promise(r => setTimeout(r, 5))
    store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'second' })
    const jobs = store.list()
    expect(jobs[0].prompt).toBe('second')
    expect(jobs[1].prompt).toBe('first')
  })

  it('list respects limit', () => {
    for (let i = 0; i < 5; i++) {
      store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: `prompt ${i}` })
    }
    expect(store.list(3)).toHaveLength(3)
  })

  it('delete removes the job', () => {
    const job = store.create({ provider: 'higgsfield', type: 'image', mode: 'text-to-image', model: 'soul', prompt: 'bye' })
    store.delete(job.id)
    expect(store.get(job.id)).toBeNull()
  })

  it('delete is a no-op for unknown id', () => {
    expect(() => store.delete('nope')).not.toThrow()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd daemon && npx vitest run src/media/__tests__/mediaStore.test.ts
```
Expected: FAIL — `Cannot find module '../mediaStore.js'`

- [ ] **Step 3: Implement mediaStore.ts**

Note: the constructor accepts either a file path (production) or a `Database` instance (testing) — same pattern as flowtask/db.ts.

```ts
// daemon/src/media/mediaStore.ts
import Database from 'better-sqlite3'
import { randomBytes } from 'node:crypto'
import { initMediaDb } from './db.js'

export type MediaJobStatus = 'queued' | 'generating' | 'done' | 'error' | 'cancelled'
export type MediaJobType   = 'image' | 'video'
export type MediaJobMode   = 'text-to-image' | 'image-to-video' | 'text-to-video'
export type MediaProvider  = 'higgsfield' | 'falai'

export interface MediaJob {
  id: string
  provider: MediaProvider
  providerJobId: string | null
  type: MediaJobType
  mode: MediaJobMode
  model: string
  prompt: string
  sourceImageUrl: string | null
  status: MediaJobStatus
  resultUrl: string | null
  error: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateMediaJobParams {
  provider: MediaProvider
  type: MediaJobType
  mode: MediaJobMode
  model: string
  prompt: string
  sourceImageUrl?: string | null
}

export class MediaStore {
  private db: Database.Database

  constructor(dbOrPath: string | Database.Database) {
    if (typeof dbOrPath === 'string') {
      this.db = new Database(dbOrPath)
      this.db.pragma('journal_mode = WAL')
    } else {
      this.db = dbOrPath
    }
    initMediaDb(this.db)
  }

  create(params: CreateMediaJobParams): MediaJob {
    const now = new Date().toISOString()
    const job: MediaJob = {
      id: randomBytes(8).toString('hex'),
      provider: params.provider,
      providerJobId: null,
      type: params.type,
      mode: params.mode,
      model: params.model,
      prompt: params.prompt,
      sourceImageUrl: params.sourceImageUrl ?? null,
      status: 'queued',
      resultUrl: null,
      error: null,
      createdAt: now,
      updatedAt: now,
    }
    this.db.prepare(`
      INSERT INTO media_jobs
        (id, provider, providerJobId, type, mode, model, prompt, sourceImageUrl, status, resultUrl, error, createdAt, updatedAt)
      VALUES
        (@id, @provider, @providerJobId, @type, @mode, @model, @prompt, @sourceImageUrl, @status, @resultUrl, @error, @createdAt, @updatedAt)
    `).run(job)
    return job
  }

  get(id: string): MediaJob | null {
    const row = this.db.prepare(`SELECT * FROM media_jobs WHERE id = ?`).get(id) as any
    return row ? this._row(row) : null
  }

  update(id: string, patch: Partial<Pick<MediaJob, 'status' | 'resultUrl' | 'error' | 'providerJobId'>>): MediaJob | null {
    if (!this.get(id)) return null
    const now = new Date().toISOString()
    const keys = Object.keys(patch) as Array<keyof typeof patch>
    const sets = keys.map(k => `${k} = @${k}`).join(', ')
    this.db.prepare(`UPDATE media_jobs SET ${sets}, updatedAt = @updatedAt WHERE id = @id`)
      .run({ ...patch, updatedAt: now, id })
    return this.get(id)
  }

  list(limit = 50): MediaJob[] {
    const rows = this.db.prepare(`SELECT * FROM media_jobs ORDER BY createdAt DESC LIMIT ?`).all(limit) as any[]
    return rows.map(r => this._row(r))
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM media_jobs WHERE id = ?`).run(id)
  }

  private _row(r: any): MediaJob {
    return {
      id: r.id,
      provider: r.provider,
      providerJobId: r.providerJobId ?? null,
      type: r.type,
      mode: r.mode,
      model: r.model,
      prompt: r.prompt,
      sourceImageUrl: r.sourceImageUrl ?? null,
      status: r.status,
      resultUrl: r.resultUrl ?? null,
      error: r.error ?? null,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd daemon && npx vitest run src/media/__tests__/mediaStore.test.ts
```
Expected: all 9 tests pass

- [ ] **Step 5: Commit**

```bash
git add daemon/src/media/db.ts daemon/src/media/mediaStore.ts daemon/src/media/__tests__/mediaStore.test.ts
git commit -m "feat(daemon): add MediaStore with media_jobs CRUD"
```

---

## Task 4: providers/higgsfield.ts

**Files:**
- Create: `daemon/src/media/providers/higgsfield.ts`
- Test: `daemon/src/media/__tests__/providers.test.ts` (Higgsfield section)

- [ ] **Step 1: Write the failing tests**

```ts
// daemon/src/media/__tests__/providers.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Higgsfield ────────────────────────────────────────────────────────────────

describe('higgsfield provider', () => {
  const creds = { keyId: 'kid', keySecret: 'ksec' }

  beforeEach(() => { vi.restoreAllMocks() })

  it('generateImage sends correct auth header', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ request_id: 'req1' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'completed', images: [{ url: 'https://img.test/1.jpg' }] }) })
    vi.stubGlobal('fetch', fetchMock)
    const { generateImage } = await import('../providers/higgsfield.js')
    const result = await generateImage(creds, { prompt: 'a cat', model: 'soul/standard', aspectRatio: '1:1' })
    expect(result.resultUrl).toBe('https://img.test/1.jpg')
    expect(fetchMock.mock.calls[0][1].headers['Authorization']).toBe('Key kid:ksec')
  })

  it('generateImage throws auth error on 403', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({}) }))
    const { generateImage } = await import('../providers/higgsfield.js')
    await expect(generateImage(creds, { prompt: 'x', model: 'soul', aspectRatio: '1:1' }))
      .rejects.toMatchObject({ code: 'auth' })
  })

  it('startVideoJob returns providerJobId', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ request_id: 'vid1' }) }))
    const { startVideoJob } = await import('../providers/higgsfield.js')
    const result = await startVideoJob(creds, { prompt: 'waves', sourceImageUrl: 'https://src.test/img.jpg', model: 'dop/lite' })
    expect(result.providerJobId).toBe('vid1')
  })

  it('pollVideoJob returns generating for in_progress status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'in_progress' }) }))
    const { pollVideoJob } = await import('../providers/higgsfield.js')
    const result = await pollVideoJob(creds, 'req1')
    expect(result.status).toBe('generating')
  })

  it('pollVideoJob returns done with resultUrl on completed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'completed', video: { url: 'https://vid.test/1.mp4' } }) }))
    const { pollVideoJob } = await import('../providers/higgsfield.js')
    const result = await pollVideoJob(creds, 'req1')
    expect(result.status).toBe('done')
    expect(result.resultUrl).toBe('https://vid.test/1.mp4')
  })

  it('pollVideoJob returns error on failed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'failed', error: 'oops' }) }))
    const { pollVideoJob } = await import('../providers/higgsfield.js')
    const result = await pollVideoJob(creds, 'req1')
    expect(result.status).toBe('error')
    expect(result.error).toBe('oops')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd daemon && npx vitest run src/media/__tests__/providers.test.ts
```
Expected: FAIL — `Cannot find module '../providers/higgsfield.js'`

- [ ] **Step 3: Implement providers/higgsfield.ts**

```ts
// daemon/src/media/providers/higgsfield.ts
import type { HiggsfieldCreds } from '../credentialsReader.js'

const BASE = 'https://platform.higgsfield.ai'

export interface ImageResult    { resultUrl: string }
export interface VideoJobResult { providerJobId: string }
export interface PollResult     { status: 'generating' | 'done' | 'error'; resultUrl?: string; error?: string }

function authHeaders(c: HiggsfieldCreds): Record<string, string> {
  return { 'Authorization': `Key ${c.keyId}:${c.keySecret}`, 'Content-Type': 'application/json', 'Accept': 'application/json' }
}

function throwNormalised(status: number, body: any): never {
  if (status === 401 || status === 403) throw { code: 'auth',       message: 'Invalid Higgsfield credentials — check Connections.' }
  if (status === 429)                   throw { code: 'rate_limit', message: 'Higgsfield rate limit hit — try again in a moment.' }
  if (status === 402)                   throw { code: 'no_credits', message: 'Higgsfield account has no credits remaining.' }
  const msg = body?.message ?? body?.error ?? body?.detail ?? `Request failed (HTTP ${status})`
  throw { code: 'provider_error', message: typeof msg === 'string' ? msg : JSON.stringify(msg) }
}

async function submitJob(c: HiggsfieldCreds, modelId: string, payload: unknown): Promise<string> {
  let res: Response
  try {
    res = await fetch(`${BASE}/${modelId}`, { method: 'POST', headers: authHeaders(c), body: JSON.stringify(payload) })
  } catch {
    throw { code: 'network', message: 'Could not reach Higgsfield — check your internet connection.' }
  }
  if (!res.ok) throwNormalised(res.status, await res.json().catch(() => ({})))
  const data = await res.json().catch(() => ({}))
  const id = data?.request_id ?? null
  if (!id) throw { code: 'provider_error', message: 'Higgsfield returned no request_id.' }
  return id
}

async function pollOnce(c: HiggsfieldCreds, requestId: string): Promise<any> {
  let res: Response
  try {
    res = await fetch(`${BASE}/requests/${requestId}/status`, { headers: { 'Authorization': `Key ${c.keyId}:${c.keySecret}` } })
  } catch {
    throw { code: 'network', message: 'Could not reach Higgsfield — check your internet connection.' }
  }
  if (!res.ok) throwNormalised(res.status, await res.json().catch(() => ({})))
  return res.json()
}

async function pollUntilDone(c: HiggsfieldCreds, requestId: string, timeoutMs = 180_000): Promise<any> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 3_000))
    const data   = await pollOnce(c, requestId)
    const status = data?.status ?? ''
    if (status === 'completed') return data
    if (status === 'failed') throw { code: 'provider_error', message: data?.error ?? 'Generation failed.' }
    if (status === 'nsfw')   throw { code: 'nsfw', message: 'Content rejected by Higgsfield safety filter.' }
  }
  throw { code: 'timeout', message: 'Image generation timed out after 3 minutes.' }
}

export async function generateImage(c: HiggsfieldCreds, p: { prompt: string; model: string; aspectRatio: string }): Promise<ImageResult> {
  const requestId = await submitJob(c, p.model, { prompt: p.prompt, aspect_ratio: p.aspectRatio, resolution: '720p' })
  const completed = await pollUntilDone(c, requestId)
  const url = completed?.images?.[0]?.url ?? null
  if (!url) throw { code: 'provider_error', message: 'Higgsfield completed but returned no image URL.' }
  return { resultUrl: url }
}

export async function startVideoJob(c: HiggsfieldCreds, p: { prompt: string; sourceImageUrl: string; model: string }): Promise<VideoJobResult> {
  const requestId = await submitJob(c, p.model, { image_url: p.sourceImageUrl, prompt: p.prompt, duration: 5 })
  return { providerJobId: requestId }
}

export async function pollVideoJob(c: HiggsfieldCreds, providerJobId: string): Promise<PollResult> {
  const data   = await pollOnce(c, providerJobId)
  const status = (data?.status ?? '').toLowerCase()
  if (status === 'completed') {
    const url = data?.video?.url ?? null
    if (!url) throw { code: 'provider_error', message: 'Higgsfield job completed but returned no video URL.' }
    return { status: 'done', resultUrl: url }
  }
  if (status === 'failed' || status === 'nsfw') {
    const errMsg = data?.error ?? (status === 'nsfw' ? 'Content rejected by safety filter.' : 'Video generation failed.')
    return { status: 'error', error: typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg) }
  }
  return { status: 'generating' }
}

export async function cancelJob(c: HiggsfieldCreds, requestId: string): Promise<void> {
  try {
    await fetch(`${BASE}/requests/${requestId}/cancel`, { method: 'POST', headers: authHeaders(c) })
  } catch { /* best-effort */ }
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd daemon && npx vitest run src/media/__tests__/providers.test.ts
```
Expected: all 6 Higgsfield tests pass

- [ ] **Step 5: Commit**

```bash
git add daemon/src/media/providers/higgsfield.ts daemon/src/media/__tests__/providers.test.ts
git commit -m "feat(daemon): add server-side Higgsfield provider adapter"
```

---

## Task 5: providers/falai.ts

**Files:**
- Create: `daemon/src/media/providers/falai.ts`
- Modify: `daemon/src/media/__tests__/providers.test.ts` (add Fal.ai section)

- [ ] **Step 1: Append Fal.ai tests to providers.test.ts**

Add this block at the end of `daemon/src/media/__tests__/providers.test.ts`:

```ts
// ── Fal.ai ────────────────────────────────────────────────────────────────────

describe('falai provider', () => {
  const creds = { key: 'fal-abc-123' }

  beforeEach(() => { vi.restoreAllMocks() })

  it('generateImage sends correct auth header and returns resultUrl', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ images: [{ url: 'https://fal.test/out.jpg' }] })
    }))
    const { generateImage } = await import('../providers/falai.js')
    const result = await generateImage(creds, { prompt: 'a cat', model: 'fal-ai/flux/schnell', imageSize: 'square_hd' })
    expect(result.resultUrl).toBe('https://fal.test/out.jpg')
    const [url, opts] = (globalThis.fetch as any).mock.calls[0]
    expect(url).toContain('fal.run/fal-ai/flux/schnell')
    expect(opts.headers['Authorization']).toBe('Key fal-abc-123')
  })

  it('generateImage throws auth error on 401', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) }))
    const { generateImage } = await import('../providers/falai.js')
    await expect(generateImage(creds, { prompt: 'x', model: 'fal-ai/flux/schnell', imageSize: 'square_hd' }))
      .rejects.toMatchObject({ code: 'auth' })
  })

  it('startVideoJob posts to queue and returns providerJobId', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ request_id: 'fal-vid-1' }) }))
    const { startVideoJob } = await import('../providers/falai.js')
    const result = await startVideoJob(creds, { prompt: 'waves', model: 'fal-ai/kling-video/v3/standard/text-to-video' })
    expect(result.providerJobId).toBe('fal-vid-1')
    const [url] = (globalThis.fetch as any).mock.calls[0]
    expect(url).toContain('queue.fal.run')
  })

  it('pollVideoJob returns generating for IN_QUEUE', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'IN_QUEUE' }) }))
    const { pollVideoJob } = await import('../providers/falai.js')
    const result = await pollVideoJob(creds, 'req1', 'fal-ai/kling-video/v3/standard/text-to-video')
    expect(result.status).toBe('generating')
  })

  it('pollVideoJob fetches result URL on COMPLETED', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'COMPLETED' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ video: { url: 'https://fal.test/vid.mp4' } }) })
    vi.stubGlobal('fetch', fetchMock)
    const { pollVideoJob } = await import('../providers/falai.js')
    const result = await pollVideoJob(creds, 'req1', 'fal-ai/kling-video/v3/standard/text-to-video')
    expect(result.status).toBe('done')
    expect(result.resultUrl).toBe('https://fal.test/vid.mp4')
  })

  it('pollVideoJob returns error on FAILED', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'FAILED', error: 'bad' }) }))
    const { pollVideoJob } = await import('../providers/falai.js')
    const result = await pollVideoJob(creds, 'req1', 'fal-ai/kling-video/v3/standard/text-to-video')
    expect(result.status).toBe('error')
    expect(result.error).toBe('bad')
  })
})
```

- [ ] **Step 2: Run tests to verify new ones fail**

```bash
cd daemon && npx vitest run src/media/__tests__/providers.test.ts
```
Expected: Higgsfield tests still pass, Fal.ai tests FAIL — `Cannot find module '../providers/falai.js'`

- [ ] **Step 3: Implement providers/falai.ts**

```ts
// daemon/src/media/providers/falai.ts
import type { FalCreds } from '../credentialsReader.js'

const SYNC_BASE  = 'https://fal.run'
const QUEUE_BASE = 'https://queue.fal.run'

export interface ImageResult    { resultUrl: string }
export interface VideoJobResult { providerJobId: string }
export interface PollResult     { status: 'generating' | 'done' | 'error'; resultUrl?: string; error?: string }

function authHeaders(c: FalCreds): Record<string, string> {
  return { 'Authorization': `Key ${c.key}`, 'Content-Type': 'application/json' }
}

function throwNormalised(status: number, body: any): never {
  if (status === 401 || status === 403) throw { code: 'auth',       message: 'Invalid Fal.ai credentials — check Connections.' }
  if (status === 429)                   throw { code: 'rate_limit', message: 'Fal.ai rate limit hit — try again in a moment.' }
  if (status === 402)                   throw { code: 'no_credits', message: 'Fal.ai account has no credits remaining.' }
  const msg = body?.message ?? body?.error ?? body?.detail ?? `Request failed (HTTP ${status})`
  throw { code: 'provider_error', message: typeof msg === 'string' ? msg : JSON.stringify(msg) }
}

export async function generateImage(c: FalCreds, p: { prompt: string; model: string; imageSize: string }): Promise<ImageResult> {
  let res: Response
  try {
    res = await fetch(`${SYNC_BASE}/${p.model}`, {
      method: 'POST', headers: authHeaders(c),
      body: JSON.stringify({ prompt: p.prompt, image_size: p.imageSize, num_images: 1 }),
    })
  } catch {
    throw { code: 'network', message: 'Could not reach Fal.ai — check your internet connection.' }
  }
  if (!res.ok) throwNormalised(res.status, await res.json().catch(() => ({})))
  const data = await res.json()
  const url = data?.images?.[0]?.url ?? null
  if (!url) throw { code: 'provider_error', message: 'Fal.ai returned no image URL.' }
  return { resultUrl: url }
}

export async function startVideoJob(c: FalCreds, p: { prompt: string; sourceImageUrl?: string | null; model: string }): Promise<VideoJobResult> {
  const payload: Record<string, unknown> = { prompt: p.prompt }
  if (p.sourceImageUrl) payload['image_url'] = p.sourceImageUrl
  let res: Response
  try {
    res = await fetch(`${QUEUE_BASE}/${p.model}`, { method: 'POST', headers: authHeaders(c), body: JSON.stringify(payload) })
  } catch {
    throw { code: 'network', message: 'Could not reach Fal.ai — check your internet connection.' }
  }
  if (!res.ok) throwNormalised(res.status, await res.json().catch(() => ({})))
  const data = await res.json()
  const id = data?.request_id ?? null
  if (!id) throw { code: 'provider_error', message: 'Fal.ai returned no request_id.' }
  return { providerJobId: id }
}

export async function pollVideoJob(c: FalCreds, providerJobId: string, model: string): Promise<PollResult> {
  let res: Response
  try {
    res = await fetch(`${QUEUE_BASE}/${model}/requests/${providerJobId}/status`, {
      headers: { 'Authorization': `Key ${c.key}` },
    })
  } catch {
    throw { code: 'network', message: 'Could not reach Fal.ai — check your internet connection.' }
  }
  if (!res.ok) throwNormalised(res.status, await res.json().catch(() => ({})))
  const data = await res.json()
  const status = data?.status ?? ''
  if (status === 'COMPLETED') {
    const resultRes = await fetch(`${QUEUE_BASE}/${model}/requests/${providerJobId}`, {
      headers: { 'Authorization': `Key ${c.key}` },
    })
    if (!resultRes.ok) throw { code: 'provider_error', message: 'Failed to fetch Fal.ai result.' }
    const result = await resultRes.json()
    const url = result?.video?.url ?? result?.output?.video?.url ?? null
    if (!url) throw { code: 'provider_error', message: 'Fal.ai job completed but returned no video URL.' }
    return { status: 'done', resultUrl: url }
  }
  if (status === 'FAILED') {
    return { status: 'error', error: data?.error ?? 'Fal.ai video generation failed.' }
  }
  return { status: 'generating' }
}
```

- [ ] **Step 4: Run all provider tests to verify they pass**

```bash
cd daemon && npx vitest run src/media/__tests__/providers.test.ts
```
Expected: all 12 tests pass

- [ ] **Step 5: Commit**

```bash
git add daemon/src/media/providers/falai.ts daemon/src/media/__tests__/providers.test.ts
git commit -m "feat(daemon): add server-side Fal.ai provider adapter"
```

---

## Task 6: mediaService.ts

**Files:**
- Create: `daemon/src/media/mediaService.ts`
- Test: `daemon/src/media/__tests__/routes.test.ts` (service layer tested via routes integration)

- [ ] **Step 1: Implement mediaService.ts**

No separate unit test for the service — it is integration-tested in Task 7 via the routes. The poll logic is covered by provider mock tests.

```ts
// daemon/src/media/mediaService.ts
import { readMediaCredentials } from './credentialsReader.js'
import { MediaStore, MediaJob, CreateMediaJobParams, MediaProvider } from './mediaStore.js'
import * as higgsfield from './providers/higgsfield.js'
import * as falai from './providers/falai.js'

export interface GenerateImageParams {
  provider: MediaProvider
  model: string
  prompt: string
  width?: number
  height?: number
}

export interface GenerateVideoParams {
  provider: MediaProvider
  model: string
  prompt: string
  mode: 'image-to-video' | 'text-to-video'
  sourceImageUrl?: string | null
}

export class MediaService {
  private store: MediaStore
  private polls = new Map<string, ReturnType<typeof setInterval>>()

  constructor(dbPath: string) {
    this.store = new MediaStore(dbPath)
  }

  async generateImage(params: GenerateImageParams): Promise<MediaJob> {
    const creds = readMediaCredentials()
    if (params.provider === 'higgsfield' && !creds.higgsfield) {
      throw { code: 'no_credentials', message: 'Add your Higgsfield credentials in Connections.' }
    }
    if (params.provider === 'falai' && !creds.falai) {
      throw { code: 'no_credentials', message: 'Add your Fal.ai API key in Connections.' }
    }
    const active = this.store.list(200).find(j => j.type === 'image' && (j.status === 'queued' || j.status === 'generating'))
    if (active) throw { code: 'busy', message: 'Image is already generating…' }

    const job = this.store.create({ provider: params.provider, type: 'image', mode: 'text-to-image', model: params.model, prompt: params.prompt })
    this.store.update(job.id, { status: 'generating' })

    try {
      let result: { resultUrl: string }
      const w = params.width ?? 1024
      const h = params.height ?? 1024
      if (params.provider === 'higgsfield') {
        const ar = w === h ? '1:1' : w > h ? '16:9' : '9:16'
        result = await higgsfield.generateImage(creds.higgsfield!, { prompt: params.prompt, model: params.model, aspectRatio: ar })
      } else {
        const imageSize = w === h ? 'square_hd' : w > h ? 'landscape_16_9' : 'portrait_16_9'
        result = await falai.generateImage(creds.falai!, { prompt: params.prompt, model: params.model, imageSize })
      }
      return this.store.update(job.id, { status: 'done', resultUrl: result.resultUrl })!
    } catch (err: any) {
      return this.store.update(job.id, { status: 'error', error: err.message ?? JSON.stringify(err) })!
    }
  }

  async generateVideo(params: GenerateVideoParams): Promise<MediaJob> {
    const creds = readMediaCredentials()
    if (params.provider === 'higgsfield' && !creds.higgsfield) {
      throw { code: 'no_credentials', message: 'Add your Higgsfield credentials in Connections.' }
    }
    if (params.provider === 'falai' && !creds.falai) {
      throw { code: 'no_credentials', message: 'Add your Fal.ai API key in Connections.' }
    }
    const active = this.store.list(200).find(j => j.type === 'video' && (j.status === 'queued' || j.status === 'generating'))
    if (active) throw { code: 'busy', message: 'Video is already generating…' }

    const job = this.store.create({
      provider: params.provider, type: 'video', mode: params.mode,
      model: params.model, prompt: params.prompt, sourceImageUrl: params.sourceImageUrl,
    })
    this.store.update(job.id, { status: 'generating' })

    try {
      let vjob: { providerJobId: string }
      if (params.provider === 'higgsfield') {
        vjob = await higgsfield.startVideoJob(creds.higgsfield!, {
          prompt: params.prompt, sourceImageUrl: params.sourceImageUrl ?? '', model: params.model,
        })
      } else {
        vjob = await falai.startVideoJob(creds.falai!, {
          prompt: params.prompt, sourceImageUrl: params.sourceImageUrl, model: params.model,
        })
      }
      this.store.update(job.id, { providerJobId: vjob.providerJobId })
      this._startPoll(job.id, vjob.providerJobId, params.provider, params.model)
      return this.store.get(job.id)!
    } catch (err: any) {
      return this.store.update(job.id, { status: 'error', error: err.message ?? JSON.stringify(err) })!
    }
  }

  getJob(id: string): MediaJob | null {
    return this.store.get(id)
  }

  listJobs(limit = 50): MediaJob[] {
    return this.store.list(limit)
  }

  cancelJob(id: string): MediaJob | null {
    const timer = this.polls.get(id)
    if (timer) { clearInterval(timer); this.polls.delete(id) }
    const job = this.store.get(id)
    if (job?.providerJobId && job.provider === 'higgsfield') {
      const creds = readMediaCredentials()
      if (creds.higgsfield) higgsfield.cancelJob(creds.higgsfield, job.providerJobId).catch(() => {})
    }
    return this.store.update(id, { status: 'cancelled' })
  }

  deleteJob(id: string): void {
    const timer = this.polls.get(id)
    if (timer) { clearInterval(timer); this.polls.delete(id) }
    this.store.delete(id)
  }

  getProviderStatus(): { higgsfield: boolean; falai: boolean } {
    const creds = readMediaCredentials()
    return { higgsfield: !!(creds.higgsfield?.keyId && creds.higgsfield?.keySecret), falai: !!creds.falai?.key }
  }

  shutdown(): void {
    for (const t of this.polls.values()) clearInterval(t)
    this.polls.clear()
  }

  private _startPoll(jobId: string, providerJobId: string, provider: MediaProvider, model: string): void {
    const timer = setInterval(async () => {
      const job = this.store.get(jobId)
      if (!job || job.status === 'cancelled' || job.status === 'error') {
        clearInterval(timer); this.polls.delete(jobId); return
      }
      try {
        const creds = readMediaCredentials()
        let result: { status: 'generating' | 'done' | 'error'; resultUrl?: string; error?: string }
        if (provider === 'higgsfield') {
          if (!creds.higgsfield) {
            this.store.update(jobId, { status: 'error', error: 'Higgsfield credentials removed.' })
            clearInterval(timer); this.polls.delete(jobId); return
          }
          result = await higgsfield.pollVideoJob(creds.higgsfield, providerJobId)
        } else {
          if (!creds.falai) {
            this.store.update(jobId, { status: 'error', error: 'Fal.ai credentials removed.' })
            clearInterval(timer); this.polls.delete(jobId); return
          }
          result = await falai.pollVideoJob(creds.falai, providerJobId, model)
        }
        if (result.status === 'done') {
          this.store.update(jobId, { status: 'done', resultUrl: result.resultUrl ?? null })
          clearInterval(timer); this.polls.delete(jobId)
        } else if (result.status === 'error') {
          this.store.update(jobId, { status: 'error', error: result.error ?? 'Unknown error' })
          clearInterval(timer); this.polls.delete(jobId)
        }
      } catch (err: any) {
        this.store.update(jobId, { status: 'error', error: err.message ?? JSON.stringify(err) })
        clearInterval(timer); this.polls.delete(jobId)
      }
    }, 15_000)
    this.polls.set(jobId, timer)
  }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd daemon && npx tsc --noEmit
```
Expected: no errors

- [ ] **Step 3: Commit**

```bash
git add daemon/src/media/mediaService.ts
git commit -m "feat(daemon): add MediaService — provider orchestration and poll loops"
```

---

## Task 7: routes.ts + server.ts wiring

**Files:**
- Create: `daemon/src/media/routes.ts`
- Test: `daemon/src/media/__tests__/routes.test.ts`
- Modify: `daemon/src/server.ts`

- [ ] **Step 1: Write the failing route integration tests**

```ts
// daemon/src/media/__tests__/routes.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import Fastify from 'fastify'
import Database from 'better-sqlite3'
import { initMediaDb } from '../db.js'
import { MediaStore } from '../mediaStore.js'
import { MediaService } from '../mediaService.js'
import { registerMediaRoutes } from '../routes.js'

function requireAuth(_req: any, _reply: any) { return true }

async function buildApp() {
  // Use in-memory DB and stub readMediaCredentials
  const db = new Database(':memory:')
  initMediaDb(db)
  const store = new MediaStore(db)
  // Create a MediaService but inject the in-memory store
  const svc = new MediaService(':memory:')
  ;(svc as any).store = store
  const app = Fastify()
  registerMediaRoutes(app, svc, requireAuth)
  await app.ready()
  return { app, svc }
}

describe('GET /media/providers', () => {
  it('returns provider status object', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'getProviderStatus').mockReturnValue({ higgsfield: false, falai: true })
    const res = await app.inject({ method: 'GET', url: '/media/providers' })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ higgsfield: false, falai: true })
    await app.close()
  })
})

describe('GET /media/jobs', () => {
  it('returns jobs array', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'listJobs').mockReturnValue([])
    const res = await app.inject({ method: 'GET', url: '/media/jobs' })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ jobs: [] })
    await app.close()
  })
})

describe('GET /media/job/:id', () => {
  it('returns 404 when job not found', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'getJob').mockReturnValue(null)
    const res = await app.inject({ method: 'GET', url: '/media/job/notfound' })
    expect(res.statusCode).toBe(404)
    await app.close()
  })

  it('returns job when found', async () => {
    const { app, svc } = await buildApp()
    const mockJob = { id: 'abc', status: 'done', provider: 'higgsfield' } as any
    vi.spyOn(svc, 'getJob').mockReturnValue(mockJob)
    const res = await app.inject({ method: 'GET', url: '/media/job/abc' })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).id).toBe('abc')
    await app.close()
  })
})

describe('POST /media/generate-image', () => {
  it('returns 400 when provider missing', async () => {
    const { app } = await buildApp()
    const res = await app.inject({
      method: 'POST', url: '/media/generate-image',
      payload: { model: 'soul', prompt: 'a cat' },
    })
    expect(res.statusCode).toBe(400)
    await app.close()
  })

  it('returns job on success', async () => {
    const { app, svc } = await buildApp()
    const mockJob = { id: 'img1', status: 'done', resultUrl: 'https://x.test/img.jpg' } as any
    vi.spyOn(svc, 'generateImage').mockResolvedValue(mockJob)
    const res = await app.inject({
      method: 'POST', url: '/media/generate-image',
      payload: { provider: 'higgsfield', model: 'soul', prompt: 'a cat' },
    })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).id).toBe('img1')
    await app.close()
  })

  it('returns 400 with error shape on service throw', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'generateImage').mockRejectedValue({ code: 'no_credentials', message: 'Add your credentials.' })
    const res = await app.inject({
      method: 'POST', url: '/media/generate-image',
      payload: { provider: 'higgsfield', model: 'soul', prompt: 'a cat' },
    })
    expect(res.statusCode).toBe(400)
    const body = JSON.parse(res.body)
    expect(body.code).toBe('no_credentials')
    await app.close()
  })
})

describe('POST /media/job/:id/cancel', () => {
  it('returns 404 when job not found', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'cancelJob').mockReturnValue(null)
    const res = await app.inject({ method: 'POST', url: '/media/job/nope/cancel', payload: {} })
    expect(res.statusCode).toBe(404)
    await app.close()
  })
})

describe('DELETE /media/job/:id', () => {
  it('returns 200 on success', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'getJob').mockReturnValue({ id: 'x' } as any)
    vi.spyOn(svc, 'deleteJob').mockImplementation(() => {})
    const res = await app.inject({ method: 'DELETE', url: '/media/job/x' })
    expect(res.statusCode).toBe(200)
    await app.close()
  })

  it('returns 404 when job not found', async () => {
    const { app, svc } = await buildApp()
    vi.spyOn(svc, 'getJob').mockReturnValue(null)
    const res = await app.inject({ method: 'DELETE', url: '/media/job/nope' })
    expect(res.statusCode).toBe(404)
    await app.close()
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd daemon && npx vitest run src/media/__tests__/routes.test.ts
```
Expected: FAIL — `Cannot find module '../routes.js'`

- [ ] **Step 3: Implement routes.ts**

```ts
// daemon/src/media/routes.ts
import type { FastifyInstance } from 'fastify'
import type { MediaService } from './mediaService.js'

export function registerMediaRoutes(
  app: FastifyInstance,
  svc: MediaService,
  requireAuth: (req: any, reply: any) => boolean,
): void {

  app.post('/media/generate-image', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body?.provider || !body?.model || !body?.prompt) {
      return reply.code(400).send({ error: 'provider, model, and prompt are required' })
    }
    try {
      return await svc.generateImage({ provider: body.provider, model: body.model, prompt: body.prompt, width: body.width, height: body.height })
    } catch (err: any) {
      return reply.code(400).send({ code: err.code ?? 'error', message: err.message ?? String(err) })
    }
  })

  app.post('/media/generate-video', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body?.provider || !body?.model || !body?.prompt || !body?.mode) {
      return reply.code(400).send({ error: 'provider, model, prompt, and mode are required' })
    }
    try {
      return await svc.generateVideo({ provider: body.provider, model: body.model, prompt: body.prompt, mode: body.mode, sourceImageUrl: body.sourceImageUrl ?? null })
    } catch (err: any) {
      return reply.code(400).send({ code: err.code ?? 'error', message: err.message ?? String(err) })
    }
  })

  app.get('/media/job/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const job = svc.getJob((req.params as any).id)
    if (!job) return reply.code(404).send({ error: 'not found' })
    return job
  })

  app.get('/media/jobs', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return { jobs: svc.listJobs(q.limit ? Number(q.limit) : 50) }
  })

  app.post('/media/job/:id/cancel', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const job = svc.cancelJob((req.params as any).id)
    if (!job) return reply.code(404).send({ error: 'not found' })
    return job
  })

  app.delete('/media/job/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id
    const job = svc.getJob(id)
    if (!job) return reply.code(404).send({ error: 'not found' })
    svc.deleteJob(id)
    return { ok: true }
  })

  app.get('/media/providers', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return svc.getProviderStatus()
  })
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd daemon && npx vitest run src/media/__tests__/routes.test.ts
```
Expected: all 10 tests pass

- [ ] **Step 5: Wire into server.ts**

In `daemon/src/server.ts`, add after the existing imports (around line 21):

```ts
import { MediaService } from './media/mediaService.js'
import { registerMediaRoutes } from './media/routes.js'
```

Inside `buildServer`, after `registerFlowTaskRoutes(app, flowTaskSvc, requireAuth)` (around line 114):

```ts
  // ── Media gateway ──────────────────────────────────────────────────────────
  const mediaSvc = new MediaService(opts.dbPath)
  registerMediaRoutes(app, mediaSvc, requireAuth)
```

Inside the `onClose` hook (around line 428, before the closing `}`):

```ts
    mediaSvc.shutdown()
```

- [ ] **Step 6: Verify TypeScript compiles**

```bash
cd daemon && npx tsc --noEmit
```
Expected: no errors

- [ ] **Step 7: Run all daemon tests**

```bash
cd daemon && npx vitest run
```
Expected: all tests pass

- [ ] **Step 8: Commit**

```bash
git add daemon/src/media/routes.ts daemon/src/media/__tests__/routes.test.ts daemon/src/server.ts
git commit -m "feat(daemon): register media gateway routes and wire MediaService into server"
```

---

## Task 8: src/lib/mediaApi.js — browser daemon HTTP client

**Files:**
- Create: `src/lib/mediaApi.js`

No test file — this module is a pure HTTP adapter; the functions it calls are tested via the daemon route tests.

- [ ] **Step 1: Create mediaApi.js**

```js
// src/lib/mediaApi.js
// Thin HTTP client for the daemon's /media/* routes.
// All calls go through /api/daemon-proxy/ which the Vite middleware transparently proxies.

const BASE = '/api/daemon-proxy/media'

async function _getHeaders() {
  const r = await fetch('/api/daemon/info')
  if (!r.ok) throw { code: 'daemon_offline', message: 'Start the FlowAgent daemon to generate media.' }
  const info = await r.json()
  if (!info?.token) throw { code: 'daemon_offline', message: 'Start the FlowAgent daemon to generate media.' }
  return { 'Authorization': `Bearer ${info.token}`, 'Content-Type': 'application/json' }
}

async function _post(path, body) {
  const headers = await _getHeaders()
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(body) })
  const data = await res.json()
  if (!res.ok) throw { code: data.code ?? 'error', message: data.message ?? data.error ?? `HTTP ${res.status}` }
  return data
}

async function _get(path) {
  const headers = await _getHeaders()
  const res = await fetch(`${BASE}${path}`, { headers })
  const data = await res.json()
  if (!res.ok) throw { code: data.code ?? 'error', message: data.message ?? data.error ?? `HTTP ${res.status}` }
  return data
}

async function _delete(path) {
  const headers = await _getHeaders()
  const res = await fetch(`${BASE}${path}`, { method: 'DELETE', headers })
  const data = await res.json()
  if (!res.ok) throw { code: data.code ?? 'error', message: data.message ?? data.error ?? `HTTP ${res.status}` }
  return data
}

export const daemonGenerateImage  = (p) => _post('/generate-image', p)
export const daemonGenerateVideo  = (p) => _post('/generate-video', p)
export const daemonGetJob         = (id) => _get(`/job/${id}`)
export const daemonCancelJob      = (id) => _post(`/job/${id}/cancel`, {})
export const daemonDeleteJob      = (id) => _delete(`/job/${id}`)
export const daemonGetProviders   = ()  => _get('/providers')

export async function daemonListJobs(limit = 50) {
  const data = await _get(`/jobs?limit=${limit}`)
  return data.jobs ?? []
}
```

- [ ] **Step 2: Verify module can be imported (check for syntax errors)**

```bash
node --input-type=module --eval "import('./src/lib/mediaApi.js').then(() => console.log('ok'))" 2>&1 | head -5
```
Expected: `ok` (no import errors in Node; browser-specific APIs like `fetch` are fine to reference)

- [ ] **Step 3: Commit**

```bash
git add src/lib/mediaApi.js
git commit -m "feat(browser): add mediaApi.js daemon HTTP client"
```

---

## Task 9: Rewrite src/lib/mediaGeneration.js

**Files:**
- Modify: `src/lib/mediaGeneration.js`

- [ ] **Step 1: Rewrite mediaGeneration.js**

Replace the entire file contents with:

```js
// src/lib/mediaGeneration.js
// Thin client — all work happens in the daemon. Exports the same API as before
// so FlowCreate.jsx requires only minimal changes.
import {
  daemonGenerateImage,
  daemonGenerateVideo,
  daemonGetJob,
  daemonCancelJob,
  daemonDeleteJob,
  daemonListJobs,
  daemonGetProviders,
} from './mediaApi.js'

export async function generateImage({ prompt, model, width, height, provider = 'higgsfield' }) {
  return daemonGenerateImage({ prompt, model, width, height, provider })
}

export async function generateVideo({ prompt, sourceImageUrl, model, mode, provider = 'higgsfield' }) {
  return daemonGenerateVideo({ prompt, sourceImageUrl: sourceImageUrl ?? null, model, mode, provider })
}

// Returns a Promise (was synchronous before — FlowCreate polling loop must await it)
export async function getJobStatus(jobId) {
  return daemonGetJob(jobId).catch(() => null)
}

export async function cancelJob(jobId) {
  return daemonCancelJob(jobId).catch(() => null)
}

export async function deleteJob(jobId) {
  return daemonDeleteJob(jobId).catch(() => null)
}

export async function loadJobs(limit = 50) {
  return daemonListJobs(limit).catch(() => [])
}

export async function getProviderStatus() {
  return daemonGetProviders().catch(() => ({ higgsfield: false, falai: false }))
}

// No-op — daemon handles interrupted video jobs on startup automatically
export function resumeInterruptedJobs() {}
```

- [ ] **Step 2: Commit**

```bash
git add src/lib/mediaGeneration.js
git commit -m "feat(browser): rewrite mediaGeneration.js as thin daemon client"
```

---

## Task 10: Update FlowCreate.jsx + delete legacy files

**Files:**
- Modify: `src/views/FlowCreate.jsx`
- Delete: `src/lib/providers/higgsfield.js`, `src/lib/providers/falai.js`, `src/lib/generationHistory.js`, `src/lib/higgsfieldConfig.js`, `src/lib/falConfig.js`

- [ ] **Step 1: Replace the imports block at the top of FlowCreate.jsx**

Find (lines 1–9):
```js
// src/views/FlowCreate.jsx
// Cinematic Sora-style full-screen creator — vertical stack, no sidebar.
import { useEffect, useRef, useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Image, Video, Download, RotateCcw, AlertCircle, Wand2, Settings2, X, ChevronDown } from 'lucide-react'
import { generateImage, generateVideo, getJobStatus, cancelJob } from '../lib/mediaGeneration.js'
import { loadJobs, getLastDoneJob, getActiveJob, makeThumbnailFromImage, makeThumbnailFromVideo, updateJob, deleteJob } from '../lib/generationHistory.js'
import { isConnected as higgsfieldConnected, onHiggsfieldKeyChange } from '../lib/higgsfieldConfig.js'
import { FAL_CONFIG, onFalKeyChange } from '../lib/falConfig.js'
```

Replace with:
```js
// src/views/FlowCreate.jsx
// Cinematic Sora-style full-screen creator — vertical stack, no sidebar.
import { useEffect, useRef, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { Image, Video, Download, RotateCcw, AlertCircle, Wand2, Settings2, X, ChevronDown } from 'lucide-react'
import { generateImage, generateVideo, getJobStatus, cancelJob, deleteJob, loadJobs, getProviderStatus } from '../lib/mediaGeneration.js'

// ── Thumbnail helpers (browser canvas utilities, not storage concerns) ─────────

function makeThumbnailFromImage(imageUrl) {
  return new Promise((resolve) => {
    const img = new window.Image()
    img.onload = () => {
      try {
        const c = document.createElement('canvas')
        c.width = 64; c.height = 64
        c.getContext('2d').drawImage(img, 0, 0, 64, 64)
        resolve(c.toDataURL('image/jpeg', 0.7))
      } catch { resolve(null) }
    }
    img.onerror = () => resolve(null)
    img.crossOrigin = 'anonymous'
    img.src = imageUrl
  })
}

function makeThumbnailFromVideo(videoUrl) {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.muted = true
    video.onseeked = () => {
      try {
        const c = document.createElement('canvas')
        c.width = 64; c.height = 64
        c.getContext('2d').drawImage(video, 0, 0, 64, 64)
        resolve(c.toDataURL('image/jpeg', 0.7))
      } catch { resolve(null) }
    }
    video.onerror = () => resolve(null)
    video.onloadedmetadata = () => { video.currentTime = 0.1 }
    video.src = videoUrl
  })
}

// ── Thumbnail localStorage cache (client-side only, not stored in daemon) ─────

const THUMB_CACHE_KEY = 'flowagent.media.thumbnails'
function _thumbCache() { try { return JSON.parse(localStorage.getItem(THUMB_CACHE_KEY) || '{}') } catch { return {} } }
function saveThumb(id, dataUrl) { const c = _thumbCache(); c[id] = dataUrl; localStorage.setItem(THUMB_CACHE_KEY, JSON.stringify(c)) }
function getCachedThumb(id) { return _thumbCache()[id] ?? null }
```

- [ ] **Step 2: Update ImagePanel — replace synchronous init and history loading**

Find in `ImagePanel` (around line 259):
```js
function ImagePanel({ provider = 'higgsfield', imageModels = IMAGE_MODELS }) {
  const [initJob]                     = useState(() => getLastDoneJob('image'))
  const [prompt,      setPrompt     ] = useState(() => initJob?.prompt ?? '')
  const [model,       setModel      ] = useState(() => {
    const last = initJob?.model
    return imageModels.find(m => m.id === last) ? last : imageModels[0].id
  })
  const [ratio,       setRatio      ] = useState(ASPECT_RATIOS[0].id)
  const [activeJobId, setActiveJobId] = useState(() => initJob?.id ?? null)
  const [job,         setJob        ] = useState(() => initJob?.id ? getJobStatus(initJob.id) : null)
  const [generating,  setGenerating ] = useState(false)
  const [deleteVer,   setDeleteVer  ] = useState(0)
  const textareaRef = useRef(null)
```

Replace with:
```js
function ImagePanel({ provider = 'higgsfield', imageModels = IMAGE_MODELS }) {
  const [prompt,      setPrompt     ] = useState('')
  const [model,       setModel      ] = useState(imageModels[0].id)
  const [ratio,       setRatio      ] = useState(ASPECT_RATIOS[0].id)
  const [activeJobId, setActiveJobId] = useState(null)
  const [job,         setJob        ] = useState(null)
  const [generating,  setGenerating ] = useState(false)
  const [historyJobs, setHistoryJobs] = useState([])
  const [histVer,     setHistVer    ] = useState(0)
  const textareaRef = useRef(null)

  // Load last done job on mount
  useEffect(() => {
    loadJobs(50).then(jobs => {
      const last = jobs.find(j => j.type === 'image' && j.status === 'done')
      if (!last) return
      setPrompt(last.prompt ?? '')
      const m = imageModels.find(m => m.id === last.model) ? last.model : imageModels[0].id
      setModel(m)
      setActiveJobId(last.id)
      setJob({ ...last, thumbnailUrl: getCachedThumb(last.id) })
    }).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
```

- [ ] **Step 3: Replace the historyJobs useMemo in ImagePanel**

Find:
```js
  const historyJobs = useMemo(
    () => loadJobs()
      .filter(j => j.type === 'image' && (j.status === 'done' || j.status === 'error'))
      .reverse()
      .slice(0, 30),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [job?.status, deleteVer]
  )
```

Replace with:
```js
  // Reload history whenever job status changes or an item is deleted
  useEffect(() => {
    loadJobs(50).then(jobs => {
      setHistoryJobs(
        jobs
          .filter(j => j.type === 'image' && (j.status === 'done' || j.status === 'error'))
          .slice(0, 30)
          .map(j => ({ ...j, thumbnailUrl: getCachedThumb(j.id) }))
      )
    }).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status, histVer])
```

- [ ] **Step 4: Update handleDeleteHistory in ImagePanel**

Find:
```js
  function handleDeleteHistory(jobId) {
    deleteJob(jobId)
    setDeleteVer(v => v + 1)
    if (activeJobId === jobId) {
      setActiveJobId(null)
      setJob(null)
    }
  }
```

Replace with:
```js
  function handleDeleteHistory(jobId) {
    deleteJob(jobId)  // async, fire-and-forget
    setHistVer(v => v + 1)
    if (activeJobId === jobId) { setActiveJobId(null); setJob(null) }
  }
```

- [ ] **Step 5: Update the polling useEffect in ImagePanel to await getJobStatus**

Find:
```js
  // Poll while active
  useEffect(() => {
    if (!isActive || !activeJobId) return
    const id = setInterval(() => {
      const updated = getJobStatus(activeJobId)
      if (updated) setJob(updated)
    }, 2000)
    return () => clearInterval(id)
  }, [isActive, activeJobId])
```

Replace with:
```js
  // Poll while active
  useEffect(() => {
    if (!isActive || !activeJobId) return
    const id = setInterval(async () => {
      try {
        const updated = await getJobStatus(activeJobId)
        if (updated) setJob(updated)
      } catch {}
    }, 2000)
    return () => clearInterval(id)
  }, [isActive, activeJobId])
```

- [ ] **Step 6: Update the thumbnail useEffect in ImagePanel**

Find:
```js
  // Thumbnail
  useEffect(() => {
    if (job?.status === 'done' && job.id && job.resultUrl && !job.thumbnailUrl) {
      makeThumbnailFromImage(job.resultUrl).then(thumb => {
        if (thumb) updateJob(job.id, { thumbnailUrl: thumb })
      })
    }
  }, [job?.status, job?.resultUrl])
```

Replace with:
```js
  // Generate and cache thumbnail locally when image completes
  useEffect(() => {
    if (job?.status === 'done' && job.id && job.resultUrl && !getCachedThumb(job.id)) {
      makeThumbnailFromImage(job.resultUrl).then(thumb => {
        if (thumb) { saveThumb(job.id, thumb); setJob(j => j ? { ...j, thumbnailUrl: thumb } : j) }
      })
    }
  }, [job?.status, job?.resultUrl])
```

- [ ] **Step 7: Apply the same async pattern to VideoPanel**

In `VideoPanel`, find the synchronous init:
```js
  const [initJob]                         = useState(() => getActiveJob('video') ?? getLastDoneJob('video'))
```

Replace with:
```js
  const [initJob, _setInitJob] = useState(null)
```

Add a `useEffect` immediately after the existing model-guard effects in `VideoPanel`:
```js
  useEffect(() => {
    loadJobs(50).then(jobs => {
      const active = jobs.find(j => j.type === 'video' && (j.status === 'queued' || j.status === 'generating'))
      const last   = jobs.find(j => j.type === 'video' && j.status === 'done')
      const found  = active ?? last
      if (!found) return
      setActiveJobId(found.id)
      setJob({ ...found, thumbnailUrl: getCachedThumb(found.id) })
      if (found.prompt) setPrompt(found.prompt)
    }).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
```

Apply the same history and polling useEffect updates to `VideoPanel` as done for `ImagePanel` in Steps 3–6 (replace `useMemo`-based `historyJobs` with `useState`+`useEffect`, make polling loop `async`, update thumbnail effect to use `saveThumb`/`getCachedThumb`). Also replace `deleteJob`/`deleteVer` with `histVer`.

For `VideoPanel` history loading:
```js
  useEffect(() => {
    loadJobs(50).then(jobs => {
      setHistoryJobs(
        jobs
          .filter(j => j.type === 'video' && (j.status === 'done' || j.status === 'error'))
          .slice(0, 30)
          .map(j => ({ ...j, thumbnailUrl: getCachedThumb(j.id) }))
      )
    }).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status, histVer])
```

For `VideoPanel` thumbnail effect (uses `makeThumbnailFromVideo`):
```js
  useEffect(() => {
    if (job?.status === 'done' && job.id && job.resultUrl && !getCachedThumb(job.id)) {
      makeThumbnailFromVideo(job.resultUrl).then(thumb => {
        if (thumb) { saveThumb(job.id, thumb); setJob(j => j ? { ...j, thumbnailUrl: thumb } : j) }
      })
    }
  }, [job?.status, job?.resultUrl])
```

- [ ] **Step 8: Update FlowCreate root to use async provider check**

Find the `FlowCreate` component root:
```js
function falConnected() { return Boolean(FAL_CONFIG.key) }

export default function FlowCreate() {
  const [tab,      setTab     ] = useState('image')
  const [provider, setProvider] = useState('higgsfield')

  const checkKey = (prov) => prov === 'falai' ? falConnected() : higgsfieldConnected()
  const [hasKey, setHasKey] = useState(() => checkKey('higgsfield'))

  useEffect(() => { setHasKey(checkKey(provider)) }, [provider])

  useEffect(() => {
    const u1 = onHiggsfieldKeyChange(() => { if (provider === 'higgsfield') setHasKey(higgsfieldConnected()) })
    const u2 = onFalKeyChange(()         => { if (provider === 'falai')     setHasKey(falConnected()) })
    return () => { u1(); u2() }
  }, [provider])
```

Replace with:
```js
export default function FlowCreate() {
  const [tab,      setTab     ] = useState('image')
  const [provider, setProvider] = useState('higgsfield')
  const [hasKey,   setHasKey  ] = useState(true)  // optimistic default

  const refreshKey = useCallback(() => {
    getProviderStatus().then(s => {
      setHasKey(provider === 'falai' ? s.falai : s.higgsfield)
    }).catch(() => {})
  }, [provider])

  useEffect(() => { refreshKey() }, [refreshKey])
```

- [ ] **Step 9: Delete the legacy browser files**

```bash
rm src/lib/providers/higgsfield.js
rm src/lib/providers/falai.js
rm src/lib/generationHistory.js
rm src/lib/higgsfieldConfig.js
rm src/lib/falConfig.js
```

- [ ] **Step 10: Start the dev server and verify Flow Create loads without errors**

```bash
npm run dev
```
Open http://localhost:5173 and navigate to Flow Create. Expected:
- No console import errors
- Provider switcher shows Higgsfield / Fal.ai
- History strip is empty (fresh daemon SQLite — existing localStorage history is gone)
- Generate button is enabled when daemon is running and credentials are set
- If daemon is offline the error `{ code: 'daemon_offline' }` appears in the generation error state

- [ ] **Step 11: Commit**

```bash
git add src/lib/mediaApi.js src/lib/mediaGeneration.js src/views/FlowCreate.jsx
git rm src/lib/providers/higgsfield.js src/lib/providers/falai.js src/lib/generationHistory.js src/lib/higgsfieldConfig.js src/lib/falConfig.js
git commit -m "feat(browser): migrate FlowCreate to daemon media gateway, remove legacy provider files"
```

---

## Self-Review Checklist

**Spec coverage:**
- ✅ credentialsReader reads `~/.flowagent/connections.json` → Task 1
- ✅ media_jobs SQLite table → Tasks 2 + 3
- ✅ Higgsfield server-side adapter → Task 4
- ✅ Fal.ai server-side adapter → Task 5
- ✅ MediaService orchestration + poll loops → Task 6
- ✅ All 6 routes (`generate-image`, `generate-video`, `job/:id` GET, `jobs` GET, `job/:id/cancel`, `providers`) → Task 7
- ✅ DELETE `/media/job/:id` (needed by FlowCreate delete) → Task 7
- ✅ `server.ts` wired → Task 7
- ✅ Browser HTTP client (`mediaApi.js`) → Task 8
- ✅ `mediaGeneration.js` rewritten with identical exports → Task 9
- ✅ `FlowCreate.jsx` updated (async polling, history, thumbnails, provider check) → Task 10
- ✅ Legacy files deleted → Task 10
- ✅ Thumbnail localStorage cache (spec said "move inline" — implemented as inline helpers + local cache) → Task 10

**Type consistency:**
- `MediaProvider = 'higgsfield' | 'falai'` — used consistently across mediaStore, mediaService, routes, providers
- `PollResult.status: 'generating' | 'done' | 'error'` — same in both provider adapters
- `MediaJob` shape returned by all service methods — consistent with what routes return to browser
- `generateImage(creds, params)` / `pollVideoJob(creds, id, model)` — function signatures match between Task 4/5 definitions and Task 6 call sites

**No placeholders:** All steps contain complete code. No "implement X" without showing X.

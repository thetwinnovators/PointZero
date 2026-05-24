# Flow Create — Image & Video Generation Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a slide-over panel accessible from the left rail that generates images (strong v1) and short video clips (experimental beta) via a provider-agnostic media service backed by HuggingFace.

**Architecture:** Six new/modified files form three layers — persistence (`generationHistory.js`), provider adapter (`providers/huggingface.js`), service orchestration (`mediaGeneration.js`) — plus the panel UI (`FlowCreatePanel.jsx`) wired into `LeftRail.jsx` and `App.jsx`. The panel opens as a fixed overlay (no route change) and polls localStorage every 2 seconds while a job is active.

**Tech Stack:** React 18, Vite, Tailwind CSS, Lucide React icons, Vitest + jsdom for tests, HuggingFace Inference API (free tier), `localStorage` for job persistence.

---

## File Map

| File | Status | Responsibility |
|---|---|---|
| `src/lib/generationHistory.js` | Create | Job schema, CRUD, thumbnail helpers |
| `src/lib/generationHistory.test.js` | Create | Unit tests for above |
| `src/lib/providers/huggingface.js` | Create | HuggingFace adapter — image sync, video async+poll |
| `src/lib/providers/huggingface.test.js` | Create | Unit tests (mocked fetch) |
| `src/lib/mediaGeneration.js` | Create | Provider-agnostic service interface |
| `src/lib/mediaGeneration.test.js` | Create | Unit tests (mocked provider) |
| `src/components/create/FlowCreatePanel.jsx` | Create | Slide-over panel UI — all tabs, history strip |
| `src/components/layout/LeftRail.jsx` | Modify | Add Flow Create nav item + callback prop |
| `src/App.jsx` | Modify | Track panel open state, wire to LeftRail, render panel |

---

## Task 1: Generation History Library

**Files:**
- Create: `src/lib/generationHistory.js`
- Create: `src/lib/generationHistory.test.js`

- [ ] **Step 1: Write the failing test**

```js
// src/lib/generationHistory.test.js
import { describe, it, expect, beforeEach } from 'vitest'
import {
  createJob, saveJob, loadJobs, updateJob, getJob,
  getLastDoneJob, getActiveJob,
} from './generationHistory.js'

beforeEach(() => { localStorage.clear() })

describe('createJob', () => {
  it('returns a job with all required fields and sensible defaults', () => {
    const job = createJob({ prompt: 'a sunset' })
    expect(job.prompt).toBe('a sunset')
    expect(job.status).toBe('queued')
    expect(job.type).toBe('image')
    expect(job.mode).toBe('text-to-image')
    expect(job.provider).toBe('huggingface')
    expect(job.providerJobId).toBeNull()
    expect(job.resultUrl).toBeNull()
    expect(job.thumbnailUrl).toBeNull()
    expect(job.error).toBeNull()
    expect(typeof job.id).toBe('string')
    expect(job.id.length).toBeGreaterThan(0)
    expect(typeof job.createdAt).toBe('number')
    expect(typeof job.updatedAt).toBe('number')
  })

  it('allows overriding any default via partial', () => {
    const job = createJob({ type: 'video', mode: 'image-to-video', model: 'Wan-AI/Wan2.1-I2V-14B-720P' })
    expect(job.type).toBe('video')
    expect(job.mode).toBe('image-to-video')
    expect(job.model).toBe('Wan-AI/Wan2.1-I2V-14B-720P')
  })
})

describe('saveJob / loadJobs', () => {
  it('persists a new job and retrieves it', () => {
    const job = createJob({ prompt: 'hello' })
    saveJob(job)
    const jobs = loadJobs()
    expect(jobs).toHaveLength(1)
    expect(jobs[0].prompt).toBe('hello')
  })

  it('updates an existing job in-place (same id, no duplicate)', () => {
    const job = createJob({ prompt: 'hello' })
    saveJob(job)
    saveJob({ ...job, status: 'done' })
    const jobs = loadJobs()
    expect(jobs).toHaveLength(1)
    expect(jobs[0].status).toBe('done')
  })

  it('evicts the oldest job when the list exceeds 50 entries', () => {
    for (let i = 0; i < 52; i++) saveJob(createJob({ prompt: `job-${i}` }))
    const jobs = loadJobs()
    expect(jobs).toHaveLength(50)
    // oldest two (job-0, job-1) evicted; job-2 is now first
    expect(jobs[0].prompt).toBe('job-2')
  })
})

describe('updateJob', () => {
  it('merges the patch into the existing record', () => {
    const job = createJob({ prompt: 'p' })
    saveJob(job)
    const updated = updateJob(job.id, { status: 'done', resultUrl: 'blob:fake' })
    expect(updated.status).toBe('done')
    expect(updated.resultUrl).toBe('blob:fake')
    expect(updated.prompt).toBe('p')   // untouched fields preserved
  })

  it('sets updatedAt to a value >= createdAt', () => {
    const job = createJob({ prompt: 'p' })
    saveJob(job)
    const updated = updateJob(job.id, { status: 'generating' })
    expect(updated.updatedAt).toBeGreaterThanOrEqual(job.createdAt)
  })

  it('returns null for an unknown id', () => {
    expect(updateJob('nonexistent-id', { status: 'done' })).toBeNull()
  })
})

describe('getJob', () => {
  it('returns the job by id', () => {
    const job = createJob({ prompt: 'hi' })
    saveJob(job)
    expect(getJob(job.id)?.prompt).toBe('hi')
  })

  it('returns null when id not found', () => {
    expect(getJob('missing')).toBeNull()
  })
})

describe('getLastDoneJob', () => {
  it('returns the most recently saved done job of the requested type', () => {
    const a = createJob({ type: 'image', status: 'done', prompt: 'first' })
    const b = createJob({ type: 'image', status: 'done', prompt: 'second' })
    saveJob(a); saveJob(b)
    expect(getLastDoneJob('image').prompt).toBe('second')
  })

  it('ignores jobs of a different type', () => {
    saveJob(createJob({ type: 'image', status: 'done', prompt: 'img' }))
    expect(getLastDoneJob('video')).toBeNull()
  })

  it('ignores non-done jobs', () => {
    saveJob(createJob({ type: 'image', status: 'error', prompt: 'fail' }))
    expect(getLastDoneJob('image')).toBeNull()
  })
})

describe('getActiveJob', () => {
  it('returns a queued job', () => {
    const job = createJob({ type: 'image', status: 'queued' })
    saveJob(job)
    expect(getActiveJob('image')?.id).toBe(job.id)
  })

  it('returns a generating job', () => {
    const job = createJob({ type: 'video', status: 'generating' })
    saveJob(job)
    expect(getActiveJob('video')?.id).toBe(job.id)
  })

  it('returns null when no active job of the type exists', () => {
    saveJob(createJob({ type: 'image', status: 'done' }))
    expect(getActiveJob('image')).toBeNull()
  })

  it('returns null when active job is of a different type', () => {
    saveJob(createJob({ type: 'image', status: 'generating' }))
    expect(getActiveJob('video')).toBeNull()
  })
})
```

- [ ] **Step 2: Run the test to confirm it fails**

```bash
npx vitest run src/lib/generationHistory.test.js
```

Expected: FAIL — `Cannot find module './generationHistory.js'`

- [ ] **Step 3: Implement `src/lib/generationHistory.js`**

```js
// src/lib/generationHistory.js
const STORAGE_KEY = 'flowagent.generation.jobs'
const MAX_JOBS = 50

export function createJob(partial = {}) {
  const now = Date.now()
  return {
    id:             crypto.randomUUID(),
    providerJobId:  null,
    type:           'image',
    mode:           'text-to-image',
    provider:       'huggingface',
    model:          '',
    prompt:         '',
    sourceImageUrl: null,
    status:         'queued',
    createdAt:      now,
    updatedAt:      now,
    resultUrl:      null,
    thumbnailUrl:   null,
    error:          null,
    ...partial,
  }
}

export function loadJobs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}

function _persist(jobs) {
  const trimmed = jobs.slice(-MAX_JOBS)
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed)) } catch { /* quota */ }
  return trimmed
}

export function saveJob(job) {
  const jobs = loadJobs()
  const idx = jobs.findIndex(j => j.id === job.id)
  if (idx >= 0) jobs[idx] = job
  else jobs.push(job)
  _persist(jobs)
}

export function updateJob(id, patch) {
  const jobs = loadJobs()
  const idx = jobs.findIndex(j => j.id === id)
  if (idx < 0) return null
  const updated = { ...jobs[idx], ...patch, updatedAt: Date.now() }
  jobs[idx] = updated
  _persist(jobs)
  return updated
}

export function getJob(id) {
  return loadJobs().find(j => j.id === id) ?? null
}

export function getLastDoneJob(type) {
  const jobs = loadJobs()
  for (let i = jobs.length - 1; i >= 0; i--) {
    if (jobs[i].type === type && jobs[i].status === 'done') return jobs[i]
  }
  return null
}

export function getActiveJob(type) {
  return loadJobs().find(
    j => j.type === type && (j.status === 'queued' || j.status === 'generating')
  ) ?? null
}

// Returns a 64×64 base64 JPEG thumbnail from an image blob URL.
// Must be called in a browser context (uses HTMLImageElement + Canvas).
export function makeThumbnailFromImage(imageUrl) {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = 64; c.height = 64
      c.getContext('2d').drawImage(img, 0, 0, 64, 64)
      resolve(c.toDataURL('image/jpeg', 0.7))
    }
    img.onerror = () => resolve(null)
    img.src = imageUrl
  })
}

// Returns a 64×64 base64 JPEG thumbnail from the first frame of a video URL.
export function makeThumbnailFromVideo(videoUrl) {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.muted = true
    video.onseeked = () => {
      const c = document.createElement('canvas')
      c.width = 64; c.height = 64
      c.getContext('2d').drawImage(video, 0, 0, 64, 64)
      resolve(c.toDataURL('image/jpeg', 0.7))
    }
    video.onerror = () => resolve(null)
    video.onloadedmetadata = () => { video.currentTime = 0.1 }
    video.src = videoUrl
  })
}
```

- [ ] **Step 4: Run the test again — all should pass**

```bash
npx vitest run src/lib/generationHistory.test.js
```

Expected: all 14 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/generationHistory.js src/lib/generationHistory.test.js
git commit -m "feat: add generation history library with job schema and localStorage CRUD"
```

---

## Task 2: HuggingFace Provider Adapter

**Files:**
- Create: `src/lib/providers/huggingface.js`
- Create: `src/lib/providers/huggingface.test.js`

- [ ] **Step 1: Write the failing test**

```js
// src/lib/providers/huggingface.test.js
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { generateImage, startVideoJob, pollVideoJob, SUPPORTS_CANCEL } from './huggingface.js'
import { HF_CONFIG } from '../hfConfig.js'

// URL.createObjectURL is not available in jsdom — mock it
beforeEach(() => {
  HF_CONFIG.token = 'hf_test_token'
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/fake')
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined)
})
afterEach(() => { vi.restoreAllMocks() })

describe('SUPPORTS_CANCEL', () => {
  it('is false — HF has no reliable cancel endpoint', () => {
    expect(SUPPORTS_CANCEL).toBe(false)
  })
})

describe('generateImage', () => {
  it('throws no_token error when HF_CONFIG.token is empty', async () => {
    HF_CONFIG.token = ''
    await expect(
      generateImage({ prompt: 'sunset', model: 'black-forest-labs/FLUX.1-schnell', width: 1024, height: 1024 })
    ).rejects.toMatchObject({ code: 'no_token' })
  })

  it('POSTs to the correct HF endpoint and returns a blob URL on success', async () => {
    const blob = new Blob(['fake-image-bytes'], { type: 'image/jpeg' })
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      blob: async () => blob,
    })

    const result = await generateImage({
      prompt: 'a glowing city',
      model:  'black-forest-labs/FLUX.1-schnell',
      width:  1024,
      height: 1024,
    })

    expect(fetch).toHaveBeenCalledWith(
      'https://api-inference.huggingface.co/models/black-forest-labs/FLUX.1-schnell',
      expect.objectContaining({ method: 'POST' })
    )
    expect(result.resultUrl).toBe('blob:http://localhost/fake')
  })

  it('throws rate_limit on HTTP 429', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false, status: 429, json: async () => ({}),
    })
    await expect(
      generateImage({ prompt: 'p', model: 'm', width: 512, height: 512 })
    ).rejects.toMatchObject({ code: 'rate_limit' })
  })

  it('throws auth error on HTTP 401', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false, status: 401, json: async () => ({}),
    })
    await expect(
      generateImage({ prompt: 'p', model: 'm', width: 512, height: 512 })
    ).rejects.toMatchObject({ code: 'auth' })
  })

  it('retries 3 times on HTTP 503 then throws loading error', async () => {
    const mock503 = { ok: false, status: 503, json: async () => ({}) }
    vi.spyOn(global, 'fetch')
      .mockResolvedValue(mock503)
    // Use fake timers so the 5s retry delays don't actually wait
    vi.useFakeTimers()
    const promise = generateImage({ prompt: 'p', model: 'm', width: 512, height: 512 })
    // Advance through all 3 retry delays (3 × 5000ms)
    await vi.runAllTimersAsync()
    await expect(promise).rejects.toMatchObject({ code: 'loading' })
    vi.useRealTimers()
  })
})

describe('startVideoJob', () => {
  it('throws no_token when token is empty', async () => {
    HF_CONFIG.token = ''
    await expect(
      startVideoJob({ prompt: 'waves', sourceImageUrl: null, model: 'Wan-AI/Wan2.1-I2V-14B-720P' })
    ).rejects.toMatchObject({ code: 'no_token' })
  })

  it('returns providerJobId when HF responds with an async job id', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true, status: 202,
      json: async () => ({ id: 'hf-async-job-abc123' }),
    })
    const result = await startVideoJob({
      prompt: 'ocean waves',
      sourceImageUrl: 'data:image/jpeg;base64,/9j/fake',
      model: 'Wan-AI/Wan2.1-I2V-14B-720P',
    })
    expect(result.providerJobId).toBe('hf-async-job-abc123')
    expect(result.immediateUrl).toBeUndefined()
  })
})

describe('pollVideoJob', () => {
  it('returns { status: "done", resultUrl } when succeeded', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        status: 'succeeded',
        outputs: [{ url: 'https://cdn.hf.co/videos/result.mp4' }],
      }),
    })
    const result = await pollVideoJob('hf-async-job-abc123')
    expect(result).toEqual({ status: 'done', resultUrl: 'https://cdn.hf.co/videos/result.mp4' })
  })

  it('returns { status: "generating" } while in progress', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true, json: async () => ({ status: 'in_progress' }),
    })
    const result = await pollVideoJob('job-xyz')
    expect(result.status).toBe('generating')
  })

  it('returns { status: "error", error } when failed', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true, json: async () => ({ status: 'failed', error: 'CUDA OOM' }),
    })
    const result = await pollVideoJob('job-xyz')
    expect(result.status).toBe('error')
    expect(result.error).toBe('CUDA OOM')
  })
})
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npx vitest run src/lib/providers/huggingface.test.js
```

Expected: FAIL — `Cannot find module './huggingface.js'`

- [ ] **Step 3: Create `src/lib/providers/` directory and implement the adapter**

```js
// src/lib/providers/huggingface.js
import { HF_CONFIG } from '../hfConfig.js'

const BASE = 'https://api-inference.huggingface.co'

// HuggingFace's async inference API has no reliable cancel endpoint.
// cancelJob() in mediaGeneration.js only cancels locally.
export const SUPPORTS_CANCEL = false

function _authHeaders() {
  return {
    'Authorization': `Bearer ${HF_CONFIG.token}`,
    'Content-Type': 'application/json',
  }
}

function _normaliseError(res, body) {
  if (res.status === 401) return { code: 'auth',       message: 'Invalid HuggingFace token. Check Settings.' }
  if (res.status === 429) return { code: 'rate_limit', message: 'HuggingFace rate limit hit — try again in a moment.' }
  if (res.status === 503) return { code: 'loading',    message: 'Model is warming up — retrying…' }
  const msg = body?.error ?? body?.message ?? `Request failed (HTTP ${res.status})`
  return { code: 'unknown', message: msg }
}

// Synchronous image generation.
// Returns: { resultUrl: string }   (blob URL)
// Throws:  { code: string, message: string }
export async function generateImage({ prompt, model, width, height }) {
  if (!HF_CONFIG.token) throw { code: 'no_token', message: 'Add your HuggingFace token in Settings.' }

  const body = JSON.stringify({ inputs: prompt, parameters: { width, height } })
  const headers = _authHeaders()

  async function attempt() {
    return fetch(`${BASE}/models/${model}`, { method: 'POST', headers, body })
  }

  let res = await attempt()

  // Model loading: retry up to 3 times with a 5 s delay each time.
  if (res.status === 503) {
    for (let i = 0; i < 3; i++) {
      await new Promise(r => setTimeout(r, 5000))
      res = await attempt()
      if (res.status !== 503) break
    }
  }

  if (res.status === 503) throw { code: 'loading', message: 'Model failed to load after 3 retries.' }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError(res, errBody)
  }

  const blob = await res.blob()
  return { resultUrl: URL.createObjectURL(blob) }
}

// Kicks off an async video generation job.
// Returns: { providerJobId: string } for async jobs
//          { providerJobId: null, immediateUrl: string } if the model responded synchronously
// Throws:  { code, message }
export async function startVideoJob({ prompt, sourceImageUrl, model }) {
  if (!HF_CONFIG.token) throw { code: 'no_token', message: 'Add your HuggingFace token in Settings.' }

  const inputs = sourceImageUrl
    ? { inputs: sourceImageUrl, parameters: { prompt } }
    : { inputs: prompt }

  const res = await fetch(`${BASE}/models/${model}`, {
    method:  'POST',
    headers: { ..._authHeaders(), 'X-Wait-For-Model': 'false' },
    body:    JSON.stringify(inputs),
  })

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError(res, errBody)
  }

  const data = await res.json().catch(() => ({}))

  // Async path: HF returns { id: "..." }
  if (data?.id) return { providerJobId: data.id }

  // Synchronous path: model returned result immediately
  return { providerJobId: null, immediateUrl: data?.url ?? null }
}

// Polls the status of an async video job.
// Returns: { status: 'generating' }
//          { status: 'done', resultUrl: string }
//          { status: 'error', error: string }
// Throws:  { code, message } on HTTP error
export async function pollVideoJob(providerJobId) {
  if (!HF_CONFIG.token) throw { code: 'no_token', message: 'Add your HuggingFace token in Settings.' }

  const res = await fetch(`${BASE}/v1/async/jobs/${providerJobId}`, {
    headers: { 'Authorization': `Bearer ${HF_CONFIG.token}` },
  })

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw _normaliseError(res, errBody)
  }

  const data = await res.json()

  if (data.status === 'succeeded') {
    return { status: 'done', resultUrl: data.outputs?.[0]?.url ?? null }
  }
  if (data.status === 'failed') {
    return { status: 'error', error: data.error ?? 'Video generation failed.' }
  }
  return { status: 'generating' }
}
```

- [ ] **Step 4: Run the tests — all should pass**

```bash
npx vitest run src/lib/providers/huggingface.test.js
```

Expected: all 9 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/providers/huggingface.js src/lib/providers/huggingface.test.js
git commit -m "feat: add HuggingFace provider adapter with image sync + video async polling"
```

---

## Task 3: Media Generation Service

**Files:**
- Create: `src/lib/mediaGeneration.js`
- Create: `src/lib/mediaGeneration.test.js`

- [ ] **Step 1: Write the failing test**

```js
// src/lib/mediaGeneration.test.js
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as hf from './providers/huggingface.js'
import {
  generateImage, generateVideo, getJobStatus, cancelJob,
  resumeInterruptedJobs,
} from './mediaGeneration.js'

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('generateImage', () => {
  it('creates a done job with resultUrl on success', async () => {
    vi.spyOn(hf, 'generateImage').mockResolvedValueOnce({ resultUrl: 'blob:fake' })
    const job = await generateImage({
      prompt: 'sunset', model: 'black-forest-labs/FLUX.1-schnell', width: 1024, height: 1024,
    })
    expect(job.status).toBe('done')
    expect(job.resultUrl).toBe('blob:fake')
    expect(job.type).toBe('image')
  })

  it('creates an error job when the provider throws', async () => {
    vi.spyOn(hf, 'generateImage').mockRejectedValueOnce({ code: 'rate_limit', message: 'Rate limited.' })
    const job = await generateImage({
      prompt: 'x', model: 'black-forest-labs/FLUX.1-schnell', width: 1024, height: 1024,
    })
    expect(job.status).toBe('error')
    expect(job.error).toContain('Rate limited')
  })

  it('throws busy error when an image job is already active', async () => {
    vi.spyOn(hf, 'generateImage').mockResolvedValue({ resultUrl: 'blob:fake' })
    // Start one, don't await — leaves it in 'generating' state
    const p = generateImage({ prompt: 'a', model: 'm', width: 512, height: 512 })
    await expect(
      generateImage({ prompt: 'b', model: 'm', width: 512, height: 512 })
    ).rejects.toMatchObject({ code: 'busy' })
    await p // clean up
  })
})

describe('generateVideo', () => {
  it('creates a generating job and starts polling when providerJobId is returned', async () => {
    vi.spyOn(hf, 'startVideoJob').mockResolvedValueOnce({ providerJobId: 'pj-1' })
    vi.spyOn(hf, 'pollVideoJob').mockResolvedValue({ status: 'generating' })

    const job = await generateVideo({
      prompt: 'waves', sourceImageUrl: 'data:image/jpeg;base64,/9j/abc',
      model: 'Wan-AI/Wan2.1-I2V-14B-720P', mode: 'image-to-video',
    })
    expect(job.status).toBe('generating')
    expect(job.providerJobId).toBe('pj-1')
  })

  it('marks job done when polling returns succeeded', async () => {
    vi.spyOn(hf, 'startVideoJob').mockResolvedValueOnce({ providerJobId: 'pj-2' })
    vi.spyOn(hf, 'pollVideoJob')
      .mockResolvedValueOnce({ status: 'generating' })
      .mockResolvedValueOnce({ status: 'done', resultUrl: 'https://hf.co/video.mp4' })

    const job = await generateVideo({
      prompt: 'rain', sourceImageUrl: null,
      model: 'Wan-AI/Wan2.1-T2V-14B', mode: 'text-to-video',
    })

    // Advance two polling intervals (15 s each)
    await vi.advanceTimersByTimeAsync(15_000)
    await vi.advanceTimersByTimeAsync(15_000)

    const updated = getJobStatus(job.id)
    expect(updated.status).toBe('done')
    expect(updated.resultUrl).toBe('https://hf.co/video.mp4')
  })
})

describe('cancelJob', () => {
  it('marks the job as cancelled in localStorage', async () => {
    vi.spyOn(hf, 'startVideoJob').mockResolvedValueOnce({ providerJobId: 'pj-3' })
    vi.spyOn(hf, 'pollVideoJob').mockResolvedValue({ status: 'generating' })

    const job = await generateVideo({
      prompt: 'fire', sourceImageUrl: null,
      model: 'Wan-AI/Wan2.1-T2V-14B', mode: 'text-to-video',
    })
    cancelJob(job.id)
    expect(getJobStatus(job.id).status).toBe('cancelled')
  })

  it('stops polling after cancel — pollVideoJob not called after cancel', async () => {
    vi.spyOn(hf, 'startVideoJob').mockResolvedValueOnce({ providerJobId: 'pj-4' })
    const pollSpy = vi.spyOn(hf, 'pollVideoJob').mockResolvedValue({ status: 'generating' })

    const job = await generateVideo({
      prompt: 'storm', sourceImageUrl: null,
      model: 'Wan-AI/Wan2.1-T2V-14B', mode: 'text-to-video',
    })
    cancelJob(job.id)
    const callsBefore = pollSpy.mock.calls.length

    await vi.advanceTimersByTimeAsync(30_000) // two polling intervals
    expect(pollSpy.mock.calls.length).toBe(callsBefore) // no new polls
  })
})

describe('resumeInterruptedJobs', () => {
  it('marks stale image jobs as error on startup', async () => {
    // Simulate a job that was persisted as 'generating' before a reload
    const { createJob, saveJob } = await import('./generationHistory.js')
    const stale = createJob({ type: 'image', status: 'generating', prompt: 'stale' })
    saveJob(stale)

    resumeInterruptedJobs()

    const { getJob } = await import('./generationHistory.js')
    expect(getJob(stale.id).status).toBe('error')
  })
})
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
npx vitest run src/lib/mediaGeneration.test.js
```

Expected: FAIL — `Cannot find module './mediaGeneration.js'`

- [ ] **Step 3: Implement `src/lib/mediaGeneration.js`**

```js
// src/lib/mediaGeneration.js
import { createJob, saveJob, updateJob, getJob, getActiveJob, loadJobs } from './generationHistory.js'
import * as hf from './providers/huggingface.js'

const _providers = { huggingface: hf }
function _provider() { return _providers.huggingface }

// jobId → intervalId for active video polling loops
const _polls = new Map()

// ── Images ──────────────────────────────────────────────────────────────────

export async function generateImage({ prompt, model, width, height }) {
  if (getActiveJob('image')) throw { code: 'busy', message: 'Image is already generating…' }

  const job = createJob({ type: 'image', mode: 'text-to-image', provider: 'huggingface', model, prompt })
  saveJob(job)

  try {
    updateJob(job.id, { status: 'generating' })
    const { resultUrl } = await _provider().generateImage({ prompt, model, width, height })
    return updateJob(job.id, { status: 'done', resultUrl })
  } catch (err) {
    return updateJob(job.id, { status: 'error', error: err.message ?? JSON.stringify(err) })
  }
}

// ── Video ────────────────────────────────────────────────────────────────────

export async function generateVideo({ prompt, sourceImageUrl, model, mode }) {
  if (getActiveJob('video')) throw { code: 'busy', message: 'Video is already generating…' }

  const job = createJob({
    type: 'video', mode, provider: 'huggingface', model,
    prompt, sourceImageUrl: sourceImageUrl ?? null,
  })
  saveJob(job)

  try {
    updateJob(job.id, { status: 'generating' })
    const { providerJobId, immediateUrl } = await _provider().startVideoJob({ prompt, sourceImageUrl, model })

    if (immediateUrl) return updateJob(job.id, { status: 'done', resultUrl: immediateUrl })

    updateJob(job.id, { providerJobId })
    _startPoll(job.id, providerJobId)
    return getJob(job.id)
  } catch (err) {
    return updateJob(job.id, { status: 'error', error: err.message ?? JSON.stringify(err) })
  }
}

function _startPoll(jobId, providerJobId) {
  const id = setInterval(async () => {
    const current = getJob(jobId)
    if (!current || current.status === 'cancelled' || current.status === 'error') {
      clearInterval(id); _polls.delete(jobId); return
    }
    try {
      const result = await _provider().pollVideoJob(providerJobId)
      if (result.status === 'done') {
        updateJob(jobId, { status: 'done', resultUrl: result.resultUrl })
        clearInterval(id); _polls.delete(jobId)
      } else if (result.status === 'error') {
        updateJob(jobId, { status: 'error', error: result.error })
        clearInterval(id); _polls.delete(jobId)
      }
      // 'generating' → keep polling
    } catch (err) {
      updateJob(jobId, { status: 'error', error: err.message ?? JSON.stringify(err) })
      clearInterval(id); _polls.delete(jobId)
    }
  }, 15_000)
  _polls.set(jobId, id)
}

// ── Shared ───────────────────────────────────────────────────────────────────

export function getJobStatus(jobId) {
  return getJob(jobId)
}

// Local-only cancellation. HuggingFace does not support upstream job cancel.
export function cancelJob(jobId) {
  const id = _polls.get(jobId)
  if (id) { clearInterval(id); _polls.delete(jobId) }
  return updateJob(jobId, { status: 'cancelled' })
}

// Call once on app startup.
// Image jobs cannot be resumed (they were synchronous HTTP calls).
// Video jobs with a providerJobId can resume polling.
export function resumeInterruptedJobs() {
  for (const job of loadJobs()) {
    if (job.status !== 'queued' && job.status !== 'generating') continue
    if (job.type === 'video' && job.providerJobId) {
      _startPoll(job.id, job.providerJobId)
    } else {
      updateJob(job.id, { status: 'error', error: 'Generation interrupted by page reload.' })
    }
  }
}
```

- [ ] **Step 4: Run the tests — all should pass**

```bash
npx vitest run src/lib/mediaGeneration.test.js
```

Expected: all 7 tests PASS

- [ ] **Step 5: Run the full test suite to confirm nothing is broken**

```bash
npx vitest run
```

Expected: all existing tests still PASS, new tests also PASS

- [ ] **Step 6: Commit**

```bash
git add src/lib/mediaGeneration.js src/lib/mediaGeneration.test.js
git commit -m "feat: add provider-agnostic media generation service with image + video + polling"
```

---

## Task 4: Panel Shell + LeftRail Integration

**Files:**
- Create: `src/components/create/FlowCreatePanel.jsx`
- Modify: `src/components/layout/LeftRail.jsx`
- Modify: `src/App.jsx`

This task ships a working open/close panel with tabs but no generation logic yet. Manual verification only.

- [ ] **Step 1: Create the panel shell**

```jsx
// src/components/create/FlowCreatePanel.jsx
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X, Image, Video } from 'lucide-react'

export default function FlowCreatePanel({ open, onClose, tab, onTabChange }) {
  const panelRef = useRef(null)

  // Close on Escape
  useEffect(() => {
    if (!open) return
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return createPortal(
    <>
      {/* Backdrop — semi-transparent, click to close */}
      {open && (
        <div
          className="fixed inset-0 z-[79] bg-black/30"
          onClick={onClose}
        />
      )}

      {/* Slide-over panel */}
      <div
        ref={panelRef}
        className={`fixed inset-y-0 right-0 z-[80] flex flex-col w-[380px] transition-transform duration-300 ease-out ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
        style={{
          background: 'linear-gradient(160deg, rgba(12,14,26,0.98) 0%, rgba(6,8,16,0.99) 100%)',
          backdropFilter: 'blur(40px) saturate(160%)',
          WebkitBackdropFilter: 'blur(40px) saturate(160%)',
          borderLeft: '1px solid rgba(255,255,255,0.08)',
          boxShadow: '-8px 0 32px rgba(0,0,0,0.50)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.07] flex-shrink-0">
          <span className="text-[13px] font-semibold text-white/80 tracking-tight">Flow Create</span>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/30 hover:text-white/70 hover:bg-white/[0.06] transition-colors"
          >
            <X size={14} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/[0.07] flex-shrink-0">
          <button
            onClick={() => onTabChange('image')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-medium transition-colors border-b-2 ${
              tab === 'image'
                ? 'border-violet-500 text-white/80'
                : 'border-transparent text-white/30 hover:text-white/55'
            }`}
          >
            <Image size={12} />
            Image
          </button>
          <button
            onClick={() => onTabChange('video')}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 text-[11px] font-medium transition-colors border-b-2 ${
              tab === 'video'
                ? 'border-violet-500 text-white/80'
                : 'border-transparent text-white/30 hover:text-white/55'
            }`}
          >
            <Video size={12} />
            Video
            <span className="text-[9px] font-bold px-1 py-px rounded bg-amber-500/20 border border-amber-400/30 text-amber-300/80 uppercase tracking-wide">
              Beta
            </span>
          </button>
        </div>

        {/* Tab content — placeholder for now */}
        <div className="flex-1 overflow-y-auto p-4">
          {tab === 'image' ? (
            <p className="text-[11px] text-white/25">Image generation — coming in next task.</p>
          ) : (
            <p className="text-[11px] text-white/25">Video generation — coming in next task.</p>
          )}
        </div>
      </div>
    </>,
    document.body
  )
}
```

- [ ] **Step 2: Add the Flow Create nav item to LeftRail**

Open `src/components/layout/LeftRail.jsx`. Make these three changes:

**2a — Add `Wand2` to the lucide import:**

```jsx
// Replace existing lucide import line:
import {
  BookOpen, LayoutDashboard, Brain, FileText, Bot, Compass,
  Plug, Activity, GraduationCap, Code2,
  TrendingUp, Globe, ChevronLeft, ChevronRight, Telescope, Wand2,
} from 'lucide-react'
```

**2b — Add a `CreateItem` component below `NavItem`:**

```jsx
function CreateItem({ onClick, isActive, collapsed }) {
  return (
    <button
      onClick={onClick}
      title={collapsed ? 'Flow Create' : undefined}
      className={[
        'w-full flex items-center rounded-lg text-sm transition-colors',
        collapsed ? 'justify-center p-2' : 'gap-3 px-3 py-2',
        isActive
          ? 'text-[color:var(--color-text-primary)]'
          : 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-bg-glass)] hover:text-[color:var(--color-text-primary)]',
      ].join(' ')}
      style={isActive ? {
        background: 'linear-gradient(90deg, rgba(255,255,255,0.04) 0%, rgba(139,92,246,0.22) 100%)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)',
      } : undefined}
    >
      <Wand2 size={17} className="flex-shrink-0" />
      {!collapsed && <span>Flow Create</span>}
    </button>
  )
}
```

**2c — Update the `LeftRail` function signature and render the new item:**

```jsx
// Change:
export default function LeftRail() {
// To:
export default function LeftRail({ onToggleCreate, createOpen }) {
```

And add the `CreateItem` inside the nav, in the last group (alongside Flow Trade + Flow Globe):

```jsx
// In NAV_GROUPS, change the last group from:
  [
    { to: '/flow-trade', label: 'Flow Trade', icon: TrendingUp },
    { to: '/globe',      label: 'Flow Globe', icon: Globe      },
  ],
// To — remove from NAV_GROUPS array entirely and render it separately below the groups loop.
```

In the `<nav>` JSX, after the `NAV_GROUPS.map(...)` block, add:

```jsx
        {/* Flow Trade + Flow Globe stay as nav links */}
        <div className="my-2 border-t border-[color:var(--color-border-subtle)]" />
        <div className="flex flex-col gap-1">
          <NavItem to="/flow-trade" label="Flow Trade" icon={TrendingUp} collapsed={collapsed} />
          <NavItem to="/globe"      label="Flow Globe" icon={Globe}      collapsed={collapsed} />
          <CreateItem
            onClick={onToggleCreate}
            isActive={createOpen}
            collapsed={collapsed}
          />
        </div>
```

Then remove the last group from `NAV_GROUPS` so it isn't rendered twice:

```jsx
const NAV_GROUPS = [
  [
    { to: '/',         label: 'Flow Graph',        icon: LayoutDashboard },
    { to: '/memory',   label: 'Knowledge Base',   icon: Brain           },
  ],
  [
    { to: '/discover',       label: 'Discover',       icon: Compass   },
    { to: '/signals',        label: 'Latest Signals', icon: Activity  },
    { to: '/venture-scope',  label: 'Venture Scope',  icon: Telescope },
  ],
  [
    { to: '/topics',    label: 'My Topics',    icon: BookOpen  },
    { to: '/documents', label: 'My Documents', icon: FileText  },
  ],
  [
    { to: '/education',    label: 'Flow Academy', icon: GraduationCap },
    { to: '/code-academy', label: 'Flow Code',    icon: Code2         },
    { to: '/chat',         label: 'Ask Flow.AI',  icon: Bot           },
  ],
  // Flow Trade / Globe / Flow Create rendered separately below the loop
]
```

- [ ] **Step 3: Wire panel state into `AppShell` in `src/App.jsx`**

```jsx
// At the top of App.jsx, add these imports:
import { useState, useEffect } from 'react'  // useState is already imported — add useEffect if missing
import FlowCreatePanel from './components/create/FlowCreatePanel.jsx'
import { resumeInterruptedJobs } from './lib/mediaGeneration.js'
```

```jsx
// Inside AppShell(), add state before the return:
function AppShell() {
  const location = useLocation()
  const mainRef = useRef(null)
  const isWorkspace = WORKSPACE_ROUTES.includes(location.pathname)

  // Flow Create panel
  const [createOpen, setCreateOpen] = useState(false)
  const [createTab,  setCreateTab ] = useState('image')

  // Resume any interrupted video polling jobs from a previous session
  useEffect(() => { resumeInterruptedJobs() }, [])

  function toggleCreate() { setCreateOpen(v => !v) }

  return (
    <>
      <div className="flex h-full">
        <LeftRail onToggleCreate={toggleCreate} createOpen={createOpen} />
        <div className="flex flex-col flex-1 min-w-0">
          <TopBar />
          <main
            ref={mainRef}
            className={`flex-1 m-3 mt-3 ${isWorkspace ? 'overflow-hidden' : 'overflow-auto'}`}
          >
            <div className={`glass-panel overflow-clip ${isWorkspace ? 'h-full' : 'min-h-full'}`}>
              <AnimatedRoutes isWorkspace={isWorkspace} />
            </div>
          </main>
        </div>
      </div>
      <BackToTop scrollRef={mainRef} />
      {!isWorkspace && !location.pathname.startsWith('/chat') && <QuickChatLauncher />}
      <FlowCreatePanel
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        tab={createTab}
        onTabChange={setCreateTab}
      />
    </>
  )
}
```

- [ ] **Step 4: Manual verification**

```bash
npm run dev
```

1. Open the app in the browser.
2. Confirm "Flow Create" appears in the left rail with a wand icon.
3. Click it — panel slides in from the right.
4. Click the backdrop or press Escape — panel slides out.
5. Switch between Image and Video tabs.
6. Confirm the BETA badge appears on the Video tab.
7. Navigate to a different page — panel stays open.
8. Click Flow Create again — panel closes (toggle).

- [ ] **Step 5: Commit**

```bash
git add src/components/create/FlowCreatePanel.jsx src/components/layout/LeftRail.jsx src/App.jsx
git commit -m "feat: add Flow Create panel shell with left-rail toggle and tab switching"
```

---

## Task 5: Image Generation Tab

**Files:**
- Modify: `src/components/create/FlowCreatePanel.jsx`

- [ ] **Step 1: Replace the Image tab placeholder with the full implementation**

Replace the entire contents of `src/components/create/FlowCreatePanel.jsx` with the following:

```jsx
// src/components/create/FlowCreatePanel.jsx
import { useEffect, useRef, useState, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { X, Image, Video, Download, RotateCcw, AlertCircle, Settings2, Clock } from 'lucide-react'
import { generateImage as svcGenerateImage, getJobStatus, cancelJob } from '../../lib/mediaGeneration.js'
import { loadJobs, getLastDoneJob, makeThumbnailFromImage, updateJob } from '../../lib/generationHistory.js'
import { HF_CONFIG } from '../../lib/hfConfig.js'

// ── Constants ─────────────────────────────────────────────────────────────────

const IMAGE_MODELS = [
  { id: 'black-forest-labs/FLUX.1-schnell', label: 'FLUX.1-schnell · fast',    default: true },
  { id: 'black-forest-labs/FLUX.1-dev',     label: 'FLUX.1-dev · best quality'               },
  { id: 'stabilityai/stable-diffusion-xl-base-1.0', label: 'Stable Diffusion XL'             },
]

const ASPECT_RATIOS = [
  { id: '1:1',  label: '1:1',  width: 1024, height: 1024 },
  { id: '16:9', label: '16:9', width: 1024, height: 576  },
  { id: '9:16', label: '9:16', width: 576,  height: 1024 },
]

// ── Shimmer skeleton ──────────────────────────────────────────────────────────

function Shimmer({ className = '' }) {
  return (
    <div
      className={`rounded-xl animate-pulse ${className}`}
      style={{ background: 'linear-gradient(90deg, rgba(255,255,255,0.04) 25%, rgba(255,255,255,0.07) 50%, rgba(255,255,255,0.04) 75%)', backgroundSize: '200% 100%' }}
    />
  )
}

// ── History strip ─────────────────────────────────────────────────────────────

function HistoryStrip({ type, activeJobId, onSelect }) {
  const jobs = loadJobs()
    .filter(j => j.type === type && (j.status === 'done' || j.status === 'error'))
    .reverse()
    .slice(0, 20)

  if (jobs.length === 0) return null

  return (
    <div className="flex-shrink-0 border-t border-white/[0.06] pt-2 pb-1">
      <p className="text-[9px] text-white/20 uppercase tracking-wide px-1 mb-1.5">History</p>
      <div className="flex gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
        {jobs.map(job => (
          <button
            key={job.id}
            onClick={() => onSelect(job)}
            className="flex-shrink-0 relative rounded-lg overflow-hidden transition-opacity"
            style={{
              width: 52, height: 52,
              outline: job.id === activeJobId ? '2px solid rgba(139,92,246,0.7)' : 'none',
              outlineOffset: 1,
            }}
            title={job.prompt}
          >
            {job.thumbnailUrl ? (
              <img src={job.thumbnailUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-white/[0.05] flex items-center justify-center">
                {type === 'video' ? <Video size={16} className="text-white/20" /> : <Image size={16} className="text-white/20" />}
              </div>
            )}
            {/* Video play overlay */}
            {type === 'video' && job.thumbnailUrl && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                <div className="w-4 h-4 rounded-full bg-white/40 flex items-center justify-center">
                  <div style={{ width: 0, height: 0, borderStyle: 'solid', borderWidth: '4px 0 4px 7px', borderColor: 'transparent transparent transparent white', marginLeft: 1 }} />
                </div>
              </div>
            )}
            {job.status === 'error' && (
              <div className="absolute inset-0 bg-red-900/40 flex items-center justify-center">
                <AlertCircle size={14} className="text-red-400" />
              </div>
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

// ── No-token prompt ───────────────────────────────────────────────────────────

function NoTokenPrompt() {
  return (
    <div className="flex flex-col items-center justify-center flex-1 gap-3 text-center px-6">
      <Settings2 size={24} className="text-white/15" />
      <div>
        <p className="text-[12px] text-white/50 font-medium">HuggingFace token required</p>
        <p className="text-[11px] text-white/25 mt-1 leading-relaxed">
          Open <span className="text-white/45">Settings ⚙</span> and paste your{' '}
          <code className="font-mono text-white/40">hf_…</code> READ token.
        </p>
      </div>
    </div>
  )
}

// ── Image Tab ─────────────────────────────────────────────────────────────────

function ImageTab() {
  const [prompt,      setPrompt     ] = useState('')
  const [model,       setModel      ] = useState(IMAGE_MODELS[0].id)
  const [ratio,       setRatio      ] = useState(ASPECT_RATIOS[0].id)
  const [activeJobId, setActiveJobId] = useState(() => getLastDoneJob('image')?.id ?? null)
  const [job,         setJob        ] = useState(() => activeJobId ? getJobStatus(activeJobId) : null)
  const [generating,  setGenerating ] = useState(false)

  const isActive = job?.status === 'queued' || job?.status === 'generating'

  // Poll while active
  useEffect(() => {
    if (!isActive || !activeJobId) return
    const id = setInterval(() => {
      const updated = getJobStatus(activeJobId)
      if (updated) setJob(updated)
    }, 2000)
    return () => clearInterval(id)
  }, [isActive, activeJobId])

  // Generate thumbnail once job is done
  useEffect(() => {
    if (job?.status === 'done' && job.resultUrl && !job.thumbnailUrl) {
      makeThumbnailFromImage(job.resultUrl).then(thumb => {
        if (thumb) updateJob(job.id, { thumbnailUrl: thumb })
      })
    }
  }, [job?.status, job?.resultUrl])

  async function handleGenerate() {
    const trimmed = prompt.trim()
    if (!trimmed || generating) return
    const { width, height } = ASPECT_RATIOS.find(r => r.id === ratio)
    setGenerating(true)
    try {
      const newJob = await svcGenerateImage({ prompt: trimmed, model, width, height })
      setActiveJobId(newJob.id)
      setJob(newJob)
    } catch (err) {
      // busy or no_token — show inline
      setJob({ status: 'error', error: err.message ?? 'Could not start generation.' })
    } finally {
      setGenerating(false)
    }
  }

  function handleSelectHistory(histJob) {
    setActiveJobId(histJob.id)
    setJob(histJob)
    if (histJob.prompt) setPrompt(histJob.prompt)
    if (histJob.model) setModel(histJob.model)
  }

  function handleDownload() {
    if (!job?.resultUrl) return
    const a = document.createElement('a')
    a.href = job.resultUrl
    a.download = `flowcreate-${job.id.slice(0, 8)}.jpg`
    a.click()
  }

  function handleRetry() {
    handleGenerate()
  }

  const busy = isActive || generating

  return (
    <div className="flex flex-col h-full gap-3">
      {/* Prompt */}
      <textarea
        value={prompt}
        onChange={e => setPrompt(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleGenerate() }}
        placeholder="Describe the image… (Ctrl+Enter to generate)"
        rows={3}
        className="w-full resize-none rounded-xl px-3 py-2.5 text-[12px] text-white/80 placeholder:text-white/20 outline-none transition-colors"
        style={{
          background: 'rgba(255,255,255,0.04)',
          border: '1px solid rgba(255,255,255,0.09)',
        }}
        onFocus={e => { e.target.style.borderColor = 'rgba(139,92,246,0.4)' }}
        onBlur={e => { e.target.style.borderColor = 'rgba(255,255,255,0.09)' }}
      />

      {/* Model picker */}
      <select
        value={model}
        onChange={e => setModel(e.target.value)}
        className="w-full rounded-lg px-2.5 py-1.5 text-[11px] text-white/70 outline-none"
        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
      >
        {IMAGE_MODELS.map(m => (
          <option key={m.id} value={m.id} style={{ background: '#0a0c18' }}>{m.label}</option>
        ))}
      </select>

      {/* Aspect ratio */}
      <div className="flex gap-1.5">
        {ASPECT_RATIOS.map(r => (
          <button
            key={r.id}
            onClick={() => setRatio(r.id)}
            className={`flex-1 py-1.5 rounded-lg text-[10px] font-medium transition-colors border ${
              ratio === r.id
                ? 'text-violet-300/90 border-violet-500/40 bg-violet-500/12'
                : 'text-white/30 border-white/[0.08] hover:text-white/55'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Generate button */}
      <button
        onClick={handleGenerate}
        disabled={busy || !prompt.trim()}
        className="w-full py-2 rounded-xl text-[12px] font-semibold transition-all disabled:opacity-40 flex items-center justify-center gap-2"
        style={{
          background: busy ? 'rgba(139,92,246,0.1)' : 'linear-gradient(135deg, rgba(139,92,246,0.28), rgba(99,102,241,0.22))',
          border: '1px solid rgba(139,92,246,0.35)',
          color: 'rgba(196,181,253,0.9)',
          boxShadow: busy ? 'none' : '0 0 16px rgba(139,92,246,0.15)',
        }}
      >
        {busy ? (
          <>
            <div className="w-3 h-3 rounded-full border-2 border-violet-400/40 border-t-violet-400/90 animate-spin" />
            Generating…
          </>
        ) : (
          <>
            <Image size={13} />
            Generate Image
          </>
        )}
      </button>

      {/* Result area */}
      <div className="flex-1 min-h-0 flex flex-col gap-2">
        {isActive && (
          <Shimmer className="flex-1 min-h-[200px]" />
        )}

        {job?.status === 'done' && job.resultUrl && !isActive && (
          <>
            <div className="rounded-xl overflow-hidden border border-white/[0.07]" style={{ background: 'rgba(255,255,255,0.02)' }}>
              <img
                src={job.resultUrl}
                alt={job.prompt}
                className="w-full h-auto block"
                style={{ maxHeight: 280, objectFit: 'contain' }}
              />
            </div>
            <p className="text-[10px] text-white/25 px-0.5 leading-relaxed line-clamp-2">{job.prompt}</p>
            <div className="flex gap-2">
              <button
                onClick={handleDownload}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] text-white/60 hover:text-white/90 bg-white/[0.05] hover:bg-white/[0.09] transition-colors border border-white/[0.08]"
              >
                <Download size={11} /> Download
              </button>
              <button
                onClick={handleRetry}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] text-white/60 hover:text-white/90 bg-white/[0.05] hover:bg-white/[0.09] transition-colors border border-white/[0.08]"
              >
                <RotateCcw size={11} /> Retry
              </button>
            </div>
          </>
        )}

        {/* Expired — resultUrl is null after reload */}
        {job?.status === 'done' && !job.resultUrl && !isActive && (
          <div className="rounded-xl border border-white/[0.07] p-4 flex flex-col items-center gap-3 text-center" style={{ background: 'rgba(255,255,255,0.02)' }}>
            <Clock size={20} className="text-white/15" />
            <div>
              <p className="text-[11px] text-white/40">Image expired after reload</p>
              <p className="text-[10px] text-white/20 mt-0.5 leading-relaxed line-clamp-2">{job.prompt}</p>
            </div>
            <button
              onClick={handleRetry}
              className="px-3 py-1.5 rounded-lg text-[11px] text-violet-300/80 bg-violet-500/10 border border-violet-500/25 hover:bg-violet-500/18 transition-colors"
            >
              Re-run this prompt
            </button>
          </div>
        )}

        {job?.status === 'error' && (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-[11px] text-rose-300/80 border border-rose-500/20 bg-rose-500/[0.07]">
            <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
            <span className="leading-relaxed">{job.error}</span>
          </div>
        )}

        {!job && !generating && (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center py-8">
            <Image size={24} className="text-white/10" />
            <p className="text-[11px] text-white/20 leading-relaxed">
              Enter a prompt and hit Generate.<br />FLUX.1-schnell produces results in ~5–10 seconds.
            </p>
          </div>
        )}
      </div>

      {/* History strip */}
      <HistoryStrip type="image" activeJobId={activeJobId} onSelect={handleSelectHistory} />
    </div>
  )
}

// ── Main panel ────────────────────────────────────────────────────────────────

export default function FlowCreatePanel({ open, onClose, tab, onTabChange }) {
  const panelRef = useRef(null)

  useEffect(() => {
    if (!open) return
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const hasToken = Boolean(HF_CONFIG.token)

  return createPortal(
    <>
      {open && <div className="fixed inset-0 z-[79] bg-black/30" onClick={onClose} />}

      <div
        ref={panelRef}
        className={`fixed inset-y-0 right-0 z-[80] flex flex-col w-[380px] transition-transform duration-300 ease-out ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
        style={{
          background: 'linear-gradient(160deg, rgba(12,14,26,0.98) 0%, rgba(6,8,16,0.99) 100%)',
          backdropFilter: 'blur(40px) saturate(160%)',
          WebkitBackdropFilter: 'blur(40px) saturate(160%)',
          borderLeft: '1px solid rgba(255,255,255,0.08)',
          boxShadow: '-8px 0 32px rgba(0,0,0,0.50)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.07] flex-shrink-0">
          <span className="text-[13px] font-semibold text-white/80 tracking-tight">Flow Create</span>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/30 hover:text-white/70 hover:bg-white/[0.06] transition-colors"
          >
            <X size={14} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/[0.07] flex-shrink-0">
          {[
            { id: 'image', label: 'Image', Icon: Image, beta: false },
            { id: 'video', label: 'Video', Icon: Video, beta: true  },
          ].map(({ id, label, Icon, beta }) => (
            <button
              key={id}
              onClick={() => onTabChange(id)}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-medium transition-colors border-b-2 ${
                tab === id
                  ? 'border-violet-500 text-white/80'
                  : 'border-transparent text-white/30 hover:text-white/55'
              }`}
            >
              <Icon size={12} />
              {label}
              {beta && (
                <span className="text-[9px] font-bold px-1 py-px rounded bg-amber-500/20 border border-amber-400/30 text-amber-300/80 uppercase tracking-wide">
                  Beta
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto flex flex-col min-h-0 p-3">
          {!hasToken ? (
            <NoTokenPrompt />
          ) : tab === 'image' ? (
            <ImageTab />
          ) : (
            <div className="flex flex-col items-center justify-center flex-1 gap-2 text-center">
              <Video size={22} className="text-white/15" />
              <p className="text-[11px] text-white/25">Video generation coming in the next task.</p>
            </div>
          )}
        </div>
      </div>
    </>,
    document.body
  )
}
```

- [ ] **Step 2: Manual verification**

```bash
npm run dev
```

1. Add your HuggingFace token in Settings (⚙ icon, top bar) → paste `hf_…` into the HuggingFace field → press Enter.
2. Open Flow Create panel from the left rail.
3. Confirm "No token" message disappears and the Image tab controls appear.
4. Type a prompt, pick a model and aspect ratio, click Generate Image.
5. Confirm a shimmer skeleton shows during generation (~5–10 s for FLUX.1-schnell).
6. Confirm the generated image appears, with Download + Retry buttons.
7. Click Download — file should save.
8. Click Retry — re-generates with the same settings.
9. Reload the page, reopen the panel — confirm thumbnail appears in history strip and the expired state shows with "Re-run this prompt".
10. Click "Re-run this prompt" — confirm prompt is pre-filled and generation starts.

- [ ] **Step 3: Commit**

```bash
git add src/components/create/FlowCreatePanel.jsx
git commit -m "feat: implement image generation tab with FLUX/SDXL models, history strip, and expired-state handling"
```

---

## Task 6: Video Generation Tab

**Files:**
- Modify: `src/components/create/FlowCreatePanel.jsx`

- [ ] **Step 1: Add the `VideoTab` component**

Inside `FlowCreatePanel.jsx`, add the `VideoTab` component before the `FlowCreatePanel` export. Also add `generateVideo as svcGenerateVideo` to the import from `mediaGeneration.js` and `makeThumbnailFromVideo` to the import from `generationHistory.js`.

**Update the mediaGeneration import line:**
```jsx
import { generateImage as svcGenerateImage, generateVideo as svcGenerateVideo, getJobStatus, cancelJob } from '../../lib/mediaGeneration.js'
```

**Update the generationHistory import line:**
```jsx
import { loadJobs, getLastDoneJob, makeThumbnailFromImage, makeThumbnailFromVideo, updateJob } from '../../lib/generationHistory.js'
```

**Add these constants after the existing constants:**
```jsx
const VIDEO_I2V_MODELS = [
  { id: 'Wan-AI/Wan2.1-I2V-14B-720P', label: 'Wan 2.1 I2V · primary'   },
  { id: 'THUDM/CogVideoX-5b-I2V',     label: 'CogVideoX I2V · fallback' },
]

const VIDEO_T2V_MODELS = [
  { id: 'Wan-AI/Wan2.1-T2V-14B', label: 'Wan 2.1 T2V' },
  { id: 'THUDM/CogVideoX-5b',    label: 'CogVideoX 5B' },
]
```

**Add the `VideoTab` component (paste before the `FlowCreatePanel` export):**

```jsx
// ── Video Tab ─────────────────────────────────────────────────────────────────

function VideoTab() {
  const [videoMode,       setVideoMode      ] = useState('i2v') // 'i2v' | 'ttv'
  const [showExp,         setShowExp        ] = useState(false)
  const [prompt,          setPrompt         ] = useState('')
  const [sourceImage,     setSourceImage    ] = useState(null)  // { dataUrl, name }
  const [i2vModel,        setI2vModel       ] = useState(VIDEO_I2V_MODELS[0].id)
  const [t2vModel,        setT2vModel       ] = useState(VIDEO_T2V_MODELS[0].id)
  const [duration,        setDuration       ] = useState(3)
  const [activeJobId,     setActiveJobId    ] = useState(() => getLastDoneJob('video')?.id ?? null)
  const [job,             setJob            ] = useState(() => activeJobId ? getJobStatus(activeJobId) : null)
  const [startedAt,       setStartedAt      ] = useState(null)  // for elapsed timer
  const [elapsed,         setElapsed        ] = useState(0)
  const dropRef = useRef(null)

  const isActive = job?.status === 'queued' || job?.status === 'generating'

  // Poll while active
  useEffect(() => {
    if (!isActive || !activeJobId) return
    const id = setInterval(() => {
      const updated = getJobStatus(activeJobId)
      if (updated) setJob(updated)
    }, 2000)
    return () => clearInterval(id)
  }, [isActive, activeJobId])

  // Elapsed timer
  useEffect(() => {
    if (!isActive) { setElapsed(0); return }
    if (!startedAt) return
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000)
    return () => clearInterval(id)
  }, [isActive, startedAt])

  // Generate thumbnail once video job is done
  useEffect(() => {
    if (job?.status === 'done' && job.resultUrl && !job.thumbnailUrl) {
      makeThumbnailFromVideo(job.resultUrl).then(thumb => {
        if (thumb) updateJob(job.id, { thumbnailUrl: thumb })
      })
    }
  }, [job?.status, job?.resultUrl])

  function fmtElapsed(s) {
    const m = Math.floor(s / 60), sec = s % 60
    return m > 0 ? `${m}m ${sec}s` : `${sec}s`
  }

  function handleImageDrop(e) {
    e.preventDefault()
    const file = e.dataTransfer?.files?.[0] ?? e.target.files?.[0]
    if (!file || !file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => setSourceImage({ dataUrl: reader.result, name: file.name })
    reader.readAsDataURL(file)
  }

  async function handleGenerate() {
    const trimmed = prompt.trim()
    const mode    = videoMode === 'i2v' ? 'image-to-video' : 'text-to-video'
    const model   = videoMode === 'i2v' ? i2vModel : t2vModel

    if (videoMode === 'i2v' && !sourceImage) return
    if (!trimmed && videoMode === 'ttv') return

    setStartedAt(Date.now())
    try {
      const newJob = await svcGenerateVideo({
        prompt: trimmed || '.',
        sourceImageUrl: sourceImage?.dataUrl ?? null,
        model,
        mode,
      })
      setActiveJobId(newJob.id)
      setJob(newJob)
    } catch (err) {
      setJob({ status: 'error', error: err.message ?? 'Could not start generation.' })
    }
  }

  function handleSelectHistory(histJob) {
    setActiveJobId(histJob.id)
    setJob(histJob)
    if (histJob.prompt) setPrompt(histJob.prompt)
  }

  function handleCancel() {
    if (!activeJobId) return
    cancelJob(activeJobId)
    setJob(j => j ? { ...j, status: 'cancelled' } : j)
  }

  function handleDownload() {
    if (!job?.resultUrl) return
    const a = document.createElement('a')
    a.href = job.resultUrl
    a.download = `flowcreate-video-${job.id.slice(0, 8)}.mp4`
    a.click()
  }

  return (
    <div className="flex flex-col h-full gap-3">
      {/* Beta subtitle */}
      <p className="text-[10px] text-amber-300/50 italic px-0.5">
        Short clips · image-to-video · experimental · 2–10 min
      </p>

      {/* Mode toggle */}
      <div className="flex gap-1.5 p-1 rounded-xl" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
        <button
          onClick={() => setVideoMode('i2v')}
          className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
            videoMode === 'i2v'
              ? 'bg-amber-500/15 border border-amber-500/30 text-amber-300/90'
              : 'text-white/30 hover:text-white/55'
          }`}
        >
          Image → Video
        </button>
        {showExp && (
          <button
            onClick={() => setVideoMode('ttv')}
            className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
              videoMode === 'ttv'
                ? 'bg-red-500/10 border border-red-400/25 text-red-300/80'
                : 'text-white/30 hover:text-white/55'
            }`}
          >
            Text → Clip
            <span className="ml-1.5 text-[8px] font-bold px-1 py-px rounded bg-red-500/15 text-red-300/70 uppercase">Exp</span>
          </button>
        )}
      </div>

      {/* Image → Video: source image drop zone */}
      {videoMode === 'i2v' && (
        <div
          ref={dropRef}
          onDragOver={e => e.preventDefault()}
          onDrop={handleImageDrop}
          onClick={() => dropRef.current?.querySelector('input')?.click()}
          className="rounded-xl border-2 border-dashed border-white/[0.10] hover:border-violet-500/35 transition-colors cursor-pointer flex flex-col items-center justify-center gap-2 py-4"
          style={{ background: 'rgba(255,255,255,0.02)' }}
        >
          <input type="file" accept="image/*" className="hidden" onChange={handleImageDrop} />
          {sourceImage ? (
            <>
              <img src={sourceImage.dataUrl} alt="" className="w-20 h-20 object-cover rounded-lg" />
              <p className="text-[10px] text-white/35 max-w-[180px] truncate">{sourceImage.name}</p>
              <button
                onClick={e => { e.stopPropagation(); setSourceImage(null) }}
                className="text-[10px] text-white/25 hover:text-white/55"
              >
                Remove
              </button>
            </>
          ) : (
            <>
              <Image size={20} className="text-white/15" />
              <p className="text-[11px] text-white/25">Drop an image or click to choose</p>
            </>
          )}
        </div>
      )}

      {/* Motion prompt (always shown) */}
      <textarea
        value={prompt}
        onChange={e => setPrompt(e.target.value)}
        placeholder={videoMode === 'i2v' ? 'Motion prompt — e.g. "camera slowly zooms in"' : 'Describe the clip…'}
        rows={2}
        className="w-full resize-none rounded-xl px-3 py-2.5 text-[12px] text-white/80 placeholder:text-white/20 outline-none transition-colors"
        style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.09)' }}
        onFocus={e => { e.target.style.borderColor = 'rgba(245,158,11,0.35)' }}
        onBlur={e => { e.target.style.borderColor = 'rgba(255,255,255,0.09)' }}
      />

      {/* Model + duration row */}
      <div className="flex gap-2">
        <select
          value={videoMode === 'i2v' ? i2vModel : t2vModel}
          onChange={e => videoMode === 'i2v' ? setI2vModel(e.target.value) : setT2vModel(e.target.value)}
          className="flex-1 rounded-lg px-2 py-1.5 text-[10px] text-white/65 outline-none"
          style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
        >
          {(videoMode === 'i2v' ? VIDEO_I2V_MODELS : VIDEO_T2V_MODELS).map(m => (
            <option key={m.id} value={m.id} style={{ background: '#0a0c18' }}>{m.label}</option>
          ))}
        </select>
        <div className="flex gap-1">
          {[3, 5].map(s => (
            <button
              key={s}
              onClick={() => setDuration(s)}
              className={`px-2.5 py-1.5 rounded-lg text-[10px] font-medium transition-colors border ${
                duration === s
                  ? 'text-amber-300/90 border-amber-500/35 bg-amber-500/12'
                  : 'text-white/30 border-white/[0.08] hover:text-white/55'
              }`}
            >
              {s}s
            </button>
          ))}
        </div>
      </div>

      {/* Active status bar */}
      {isActive && (
        <div className="rounded-xl px-3 py-2.5 flex items-center gap-2" style={{ background: 'rgba(245,158,11,0.07)', border: '1px solid rgba(245,158,11,0.18)' }}>
          <div className="w-3 h-3 rounded-full border-2 border-amber-400/40 border-t-amber-400/90 animate-spin flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-amber-300/80">Generating video… {fmtElapsed(elapsed)}</p>
            <p className="text-[9px] text-amber-300/40 mt-0.5">Typical wait: 2–10 min</p>
          </div>
          <button onClick={handleCancel} className="text-[10px] text-white/30 hover:text-white/60 flex-shrink-0">Cancel</button>
        </div>
      )}

      {/* Generate / disabled-while-active button */}
      {!isActive && (
        <button
          onClick={handleGenerate}
          disabled={videoMode === 'i2v' ? !sourceImage : !prompt.trim()}
          className="w-full py-2 rounded-xl text-[12px] font-semibold transition-all disabled:opacity-40 flex items-center justify-center gap-2"
          style={{
            background: 'linear-gradient(135deg, rgba(245,158,11,0.22), rgba(239,68,68,0.16))',
            border: '1px solid rgba(245,158,11,0.35)',
            color: 'rgba(253,230,138,0.9)',
            boxShadow: '0 0 14px rgba(245,158,11,0.12)',
          }}
        >
          <Video size={13} />
          Generate Clip
        </button>
      )}

      {/* Result area */}
      <div className="flex-1 min-h-0 flex flex-col gap-2">
        {job?.status === 'done' && job.resultUrl && (
          <>
            <video
              src={job.resultUrl}
              controls
              loop
              muted
              className="w-full rounded-xl border border-white/[0.07]"
              style={{ maxHeight: 220 }}
            />
            <div className="flex gap-2">
              <button
                onClick={handleDownload}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] text-white/60 hover:text-white/90 bg-white/[0.05] hover:bg-white/[0.09] transition-colors border border-white/[0.08]"
              >
                <Download size={11} /> Download
              </button>
            </div>
          </>
        )}

        {job?.status === 'done' && !job.resultUrl && (
          <div className="rounded-xl border border-white/[0.07] p-4 flex flex-col items-center gap-2 text-center" style={{ background: 'rgba(255,255,255,0.02)' }}>
            <Clock size={18} className="text-white/15" />
            <p className="text-[11px] text-white/35">Clip expired after reload</p>
            <button onClick={handleGenerate} className="text-[11px] text-amber-300/70 hover:text-amber-300/90">Re-run</button>
          </div>
        )}

        {job?.status === 'cancelled' && (
          <p className="text-[11px] text-white/25 text-center">Generation cancelled.</p>
        )}

        {job?.status === 'error' && (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-[11px] text-rose-300/80 border border-rose-500/20 bg-rose-500/[0.07]">
            <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
            <span className="leading-relaxed">{job.error}</span>
          </div>
        )}

        {!job && !isActive && (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center py-6">
            <Video size={22} className="text-white/10" />
            <p className="text-[11px] text-white/20 leading-relaxed">
              Drop a source image, add a motion prompt,<br />and hit Generate Clip.
            </p>
          </div>
        )}
      </div>

      {/* History strip */}
      <HistoryStrip type="video" activeJobId={activeJobId} onSelect={handleSelectHistory} />

      {/* Experimental toggle — tucked at the bottom */}
      <button
        onClick={() => setShowExp(v => !v)}
        className="text-[9px] text-white/15 hover:text-white/35 transition-colors self-start mt-auto"
      >
        {showExp ? '▾ Hide experimental modes' : '▸ Show experimental modes'}
      </button>
    </div>
  )
}
```

- [ ] **Step 2: Wire `VideoTab` into the panel body**

In the `FlowCreatePanel` export, replace:
```jsx
          ) : (
            <div className="flex flex-col items-center justify-center flex-1 gap-2 text-center">
              <Video size={22} className="text-white/15" />
              <p className="text-[11px] text-white/25">Video generation coming in the next task.</p>
            </div>
          )}
```

With:
```jsx
          ) : (
            <VideoTab />
          )}
```

- [ ] **Step 3: Manual verification**

```bash
npm run dev
```

1. Open Flow Create panel, click the Video tab.
2. Confirm the amber "Short clips · image-to-video · experimental · 2–10 min" subtitle appears.
3. Confirm "Image → Video" mode is shown by default (Text → Clip hidden).
4. Drop an image into the drop zone — confirm preview appears.
5. Enter a motion prompt (e.g. "ocean waves slowly rippling").
6. Click Generate Clip — button should change to the amber status bar with elapsed timer.
7. Confirm panel remains usable while video generates (navigate to another page and back — status bar still shows).
8. Click "Show experimental modes" — Text → Clip button appears with Exp badge.
9. Click Cancel — job marked cancelled, message shown.
10. When a video job completes: video player appears with Download button.
11. Reload — confirm "Clip expired after reload" + Re-run button shown.

- [ ] **Step 4: Run the full test suite**

```bash
npx vitest run
```

Expected: all tests PASS (new UI code has no unit tests — UI is verified manually above)

- [ ] **Step 5: Commit**

```bash
git add src/components/create/FlowCreatePanel.jsx
git commit -m "feat: implement video generation tab with I2V primary, queue status bar, and experimental T2V mode"
```

---

## Final check

- [ ] **Run the full test suite one last time**

```bash
npx vitest run
```

Expected: all tests PASS

- [ ] **Smoke-test both tabs end-to-end, then push**

```bash
git log --oneline -6
```

Expected output (6 commits):
```
<sha> feat: implement video generation tab with I2V primary...
<sha> feat: implement image generation tab with FLUX/SDXL models...
<sha> feat: add Flow Create panel shell with left-rail toggle...
<sha> feat: add provider-agnostic media generation service...
<sha> feat: add HuggingFace provider adapter...
<sha> feat: add generation history library...
```

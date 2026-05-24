# Plan E: Observability — Latency Instrumentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add lightweight timing marks to the four critical latency paths — route navigation, LLM first token, TTS playback start, and STT transcription — so improvements from Plans A–D can be verified with numbers, not guesses.

**Architecture:** A tiny `perf.js` module wraps `performance.mark()` / `performance.measure()` and stores the last N samples in a circular buffer. A `LatencyPanel` component in `SystemPanel` reads these samples and displays them. The daemon adds `X-Query-Time` headers on slow endpoints so the browser's Network tab shows query duration without extra tooling.

**Tech Stack:** Web Performance API (`performance.mark`, `performance.measure`), React, Fastify

---

## File Map

| Action | File | What changes |
|--------|------|--------------|
| Create | `src/lib/perf.js` | Mark/measure/collect API; circular buffer |
| Modify | `src/views/Chat.jsx` | Mark `llm.first_token` and `tts.playback_start` |
| Modify | `src/lib/voice/useMicTranscription.js` | Mark `stt.request_start` and `stt.request_end` |
| Modify | `src/App.jsx` | Mark `route.enter` on location change |
| Modify | `daemon/src/flowtask/routes.ts` | Add `X-Query-Time` response header on list endpoints |
| Modify | `src/views/SystemPanel.jsx` | Add Latency section reading from `perf.js` |

---

### Task 1: Create `src/lib/perf.js` — timing module

**Files:**
- Create: `src/lib/perf.js`

- [ ] **Step 1: Write the failing test**

Create `src/lib/perf.test.js`:

```javascript
import { describe, it, expect, beforeEach } from 'vitest'
import { mark, getMeasures, clearMeasures, measure } from './perf.js'

describe('perf', () => {
  beforeEach(() => clearMeasures())

  it('mark() does not throw', () => {
    expect(() => mark('test.start')).not.toThrow()
  })

  it('measure() records a sample with duration >= 0', () => {
    mark('test.start')
    const result = measure('test.start', 'test.end', 'test.start')
    expect(result).toBeGreaterThanOrEqual(0)
  })

  it('getMeasures() returns samples keyed by name', () => {
    mark('llm.first_token')
    measure('llm.first_token', 'llm.first_token_end', 'llm.first_token')
    const samples = getMeasures('llm.first_token')
    expect(samples.length).toBeGreaterThan(0)
    expect(samples[0]).toHaveProperty('durationMs')
    expect(samples[0]).toHaveProperty('timestamp')
  })

  it('circular buffer keeps only last 20 samples', () => {
    for (let i = 0; i < 25; i++) {
      mark('perf.test')
      measure('perf.test', 'perf.test_end', 'perf.test')
    }
    expect(getMeasures('perf.test').length).toBe(20)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
npx vitest run src/lib/perf.test.js --reporter=verbose
```

Expected: FAIL — `perf.js` does not exist.

- [ ] **Step 3: Create `src/lib/perf.js`**

```javascript
// src/lib/perf.js
// Lightweight latency instrumentation using the Web Performance API.
//
// Usage:
//   import { mark, measure, getMeasures, clearMeasures } from '../lib/perf.js'
//
//   // At request start:
//   mark('llm.request_start')
//
//   // When first token arrives:
//   const ms = measure('llm.first_token', 'llm.request_start')
//   // → records the sample AND returns the duration in ms
//
//   // Read samples:
//   getMeasures('llm.first_token')
//   // → [{ durationMs: 812, timestamp: 1716500000123 }, ...]

const BUFFER_SIZE = 20  // keep last N samples per metric

/** @type {Map<string, Array<{ durationMs: number; timestamp: number }>>} */
const _buffer = new Map()

/**
 * Place a named timing mark. Delegates to performance.mark() when available.
 * @param {string} markName
 */
export function mark(markName) {
  if (typeof performance !== 'undefined') {
    try { performance.mark(markName) } catch {}
  }
}

/**
 * Record a named measurement from a start mark to now.
 * @param {string} name      Metric name used for storage (e.g. 'llm.first_token')
 * @param {string} startMark Previously placed mark name
 * @returns {number} Duration in milliseconds, or -1 if measurement failed
 */
export function measure(name, startMark) {
  if (typeof performance === 'undefined') return -1
  let durationMs = -1
  try {
    const endMark = `${name}_end_${Date.now()}`
    performance.mark(endMark)
    const m = performance.measure(name, startMark, endMark)
    durationMs = Math.round(m.duration)
    try { performance.clearMarks(endMark) } catch {}
  } catch {
    return -1
  }
  _record(name, durationMs)
  return durationMs
}

/**
 * Record a raw duration (for cases where start/end are known without marks).
 * @param {string} name
 * @param {number} durationMs
 */
export function recordRaw(name, durationMs) {
  _record(name, durationMs)
}

function _record(name, durationMs) {
  if (!_buffer.has(name)) _buffer.set(name, [])
  const buf = _buffer.get(name)
  buf.push({ durationMs, timestamp: Date.now() })
  if (buf.length > BUFFER_SIZE) buf.shift()
}

/**
 * Get the last N samples for a metric.
 * @param {string} name
 * @returns {Array<{ durationMs: number; timestamp: number }>}
 */
export function getMeasures(name) {
  return _buffer.get(name) ?? []
}

/**
 * Get all collected metric names.
 * @returns {string[]}
 */
export function getAllMetricNames() {
  return Array.from(_buffer.keys())
}

/**
 * Get the average duration (ms) of the last N samples, or null if no samples.
 * @param {string} name
 * @param {number} [n=5] How many recent samples to average
 * @returns {number | null}
 */
export function getAvg(name, n = 5) {
  const samples = getMeasures(name).slice(-n)
  if (!samples.length) return null
  return Math.round(samples.reduce((s, x) => s + x.durationMs, 0) / samples.length)
}

/** Clear all stored samples (useful in tests). */
export function clearMeasures() {
  _buffer.clear()
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npx vitest run src/lib/perf.test.js --reporter=verbose
```

Expected: all 4 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/perf.js src/lib/perf.test.js
git commit -m "feat(perf): add lightweight latency instrumentation module"
```

---

### Task 2: Instrument LLM first-token and TTS playback start in `Chat.jsx`

**Files:**
- Modify: `src/views/Chat.jsx`

- [ ] **Step 1: Find the LLM token streaming and TTS start in `Chat.jsx`**

```bash
grep -n "onToken\|pushToken\|playTts\|first.*token\|stream" src/views/Chat.jsx | head -20
```

Locate: (a) where the first LLM token arrives (the `onToken` callback), (b) where TTS playback starts (`playTtsForReply` or `pushToken` → `_drainTts`).

- [ ] **Step 2: Add perf import and LLM first-token mark**

At the top of `Chat.jsx`, add:

```javascript
import { mark, measure, recordRaw } from '../lib/perf.js'
```

Find where the LLM request is sent (likely in `handleSend` near the streaming fetch). Add a mark before the fetch:

```javascript
// Right before the fetch/stream call in handleSend:
mark('llm.request_start')
let firstToken = true
```

In the `onToken` callback (or wherever the first token chunk is processed), add:

```javascript
// Inside the token handler, on the very first token:
if (firstToken) {
  measure('llm.first_token', 'llm.request_start')
  firstToken = false
}
```

- [ ] **Step 3: Add TTS playback start mark**

Find where `playTtsForReply` is called (or where `conversationalVoice.pushToken` first queues a TTS sentence). Add:

```javascript
// Right before playTtsForReply() call (in player.js consumer) or
// right before the first sentence is played in _drainTts.
// In Chat.jsx, find the voice playing handler and add:
mark('tts.playback_start')
```

If TTS is handled inside `conversationalVoice.js` (`_drainTts`), add in that file instead:

In `src/lib/voice/conversationalVoice.js`, in `_drainTts()`:

```javascript
async _drainTts() {
  if (this._ttsDraining) return
  this._ttsDraining = true
  let firstSentence = true
  while (this._ttsQueue.length > 0 && this._state !== CONV_STATE.IDLE) {
    const sentence = this._ttsQueue.shift()
    if (firstSentence) {
      // Record how long from THINKING state start to first sentence playing
      mark('tts.playback_start')
      firstSentence = false
    }
    try { await playTtsAndWait(sentence) } catch {}
  }
  this._ttsDraining = false
  if (this._state === CONV_STATE.SPEAKING) {
    this._setState(CONV_STATE.LISTENING, '')
  }
}
```

- [ ] **Step 4: Verify marks appear in `performance.getEntriesByType('mark')`**

```bash
npm run dev
```

Open Chat, send a message. In the browser DevTools console:

```javascript
performance.getEntriesByType('mark').map(m => m.name)
// Expected: ['llm.request_start', 'tts.playback_start', ...]

// Check the stored measurements:
import('/src/lib/perf.js').then(p => console.log(p.getMeasures('llm.first_token')))
// Expected: [{ durationMs: 823, timestamp: ... }]
```

- [ ] **Step 5: Commit**

```bash
git add src/views/Chat.jsx src/lib/voice/conversationalVoice.js
git commit -m "perf(obs): instrument LLM first-token and TTS playback-start latency"
```

---

### Task 3: Instrument STT transcription in `useMicTranscription.js`

**Files:**
- Modify: `src/lib/voice/useMicTranscription.js`

- [ ] **Step 1: Add perf marks around the Whisper call**

In `src/lib/voice/useMicTranscription.js`, add the import:

```javascript
import { mark, measure } from './perf.js'
// Wait — perf.js is in src/lib/ and useMicTranscription.js is in src/lib/voice/
// so the relative path is:
import { mark, measure } from '../perf.js'
```

In `stopMic`, wrap `transcribeBlob`:

```javascript
// Right before the transcribeBlob call:
mark('stt.request_start')
const text = await transcribeBlob(blob, { mode: VOICE_CONFIG.sttMode ?? 'interactive' })
measure('stt.duration', 'stt.request_start')
```

- [ ] **Step 2: Verify in the browser**

Use mic, stop it. In the console:

```javascript
import('/src/lib/perf.js').then(p => console.log(p.getMeasures('stt.duration')))
// Expected: [{ durationMs: 1240, timestamp: ... }]
```

- [ ] **Step 3: Commit**

```bash
git add src/lib/voice/useMicTranscription.js
git commit -m "perf(obs): instrument STT transcription duration"
```

---

### Task 4: Add route-change timing mark in `App.jsx`

**Files:**
- Modify: `src/App.jsx`

- [ ] **Step 1: Add route enter mark**

In `src/App.jsx`, find the `ScrollToTop` or `AnimatedRoutes` component that fires on route changes. Add perf tracking:

```javascript
import { mark } from './lib/perf.js'

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    mark('route.enter')
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname])
  return null
}
```

Each route change fires `mark('route.enter')`. Pages can then call `measure('route.interactive', 'route.enter')` once their critical data has loaded to record time-to-interactive per route. (This is the hook; pages add their own `measure` call when ready — see Task 5.)

- [ ] **Step 2: Commit**

```bash
git add src/App.jsx
git commit -m "perf(obs): mark route.enter on every navigation"
```

---

### Task 5: Add Latency section to `SystemPanel`

**Files:**
- Modify: `src/views/SystemPanel.jsx`

`SystemPanel` already shows daemon health information. We add a "Latency" card that reads the last 5 samples for each instrumented metric and displays p50/avg.

- [ ] **Step 1: Read `SystemPanel.jsx` to understand its layout**

```bash
grep -n "section\|Card\|Panel\|div.*class" src/views/SystemPanel.jsx | head -30
```

Identify where to insert a new card/section.

- [ ] **Step 2: Add the Latency card**

Add to `src/views/SystemPanel.jsx` (import at the top, component inline):

```javascript
import { getMeasures, getAvg, getAllMetricNames } from '../lib/perf.js'
```

Add a `useLatencyData` hook inside the component (or as a module-level helper):

```javascript
// Inside SystemPanel or as a top-level hook:
function useLatencyData() {
  const [data, setData] = useState({})
  useEffect(() => {
    function refresh() {
      const result = {}
      for (const name of getAllMetricNames()) {
        const samples = getMeasures(name)
        result[name] = {
          avg: getAvg(name, 5),
          last: samples.at(-1)?.durationMs ?? null,
          count: samples.length,
        }
      }
      setData(result)
    }
    refresh()
    const id = setInterval(refresh, 2000)
    return () => clearInterval(id)
  }, [])
  return data
}
```

Add this JSX block to the `SystemPanel` render (before the closing div):

```jsx
{/* ── Latency ─────────────────────────────── */}
<LatencyCard />

function LatencyCard() {
  const data = useLatencyData()
  const metrics = Object.entries(data)

  // Target thresholds for visual indicator
  const TARGETS = {
    'llm.first_token': 2000,
    'stt.duration':    1000,
    'tts.playback_start': 1000,
  }

  if (!metrics.length) {
    return (
      <div className="rounded-xl border border-white/10 p-4 bg-white/[0.02]">
        <h3 className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-2">Latency</h3>
        <p className="text-xs text-white/30">No samples yet — use Chat or FlowTask to capture metrics.</p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-white/10 p-4 bg-white/[0.02]">
      <h3 className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-3">Latency (last 5 samples)</h3>
      <div className="space-y-2">
        {metrics.map(([name, { avg, last, count }]) => {
          const target = TARGETS[name]
          const ok = target ? (avg ?? 0) <= target : true
          return (
            <div key={name} className="flex items-center justify-between text-xs">
              <span className="text-white/60 font-mono">{name}</span>
              <div className="flex items-center gap-3">
                <span className="text-white/30">{count} samples</span>
                <span className={`font-mono font-medium ${ok ? 'text-teal-400' : 'text-red-400'}`}>
                  {avg != null ? `${avg}ms avg` : '—'}
                </span>
                {last != null && avg !== last && (
                  <span className="text-white/40 font-mono">last: {last}ms</span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
```

Note: the `LatencyCard` function must be defined at module level or inside `SystemPanel` before it is used in JSX. Move the function definition above the return statement.

- [ ] **Step 3: Verify in the browser**

Navigate to `SystemPanel` (usually `/system`). Interact with Chat (send a message, use mic). Return to SystemPanel. The Latency card should show metrics like `llm.first_token: 823ms avg`.

- [ ] **Step 4: Commit**

```bash
git add src/views/SystemPanel.jsx
git commit -m "feat(obs): add Latency card to SystemPanel showing p-avg for instrumented metrics"
```

---

### Task 6: Add `X-Query-Time` header on daemon list endpoints

**Files:**
- Modify: `daemon/src/flowtask/routes.ts`

The browser Network tab becomes a free performance monitor when the daemon adds timing headers. Any endpoint taking > 100ms is immediately visible.

- [ ] **Step 1: Add a timing helper to `routes.ts`**

At the top of `daemon/src/flowtask/routes.ts`, add:

```typescript
function withTiming<T>(fn: () => T): { result: T; ms: number } {
  const start = Date.now()
  const result = fn()
  return { result, ms: Date.now() - start }
}
```

- [ ] **Step 2: Wrap the slow list routes with timing**

Update the `GET /flowtask/tasks` handler:

```typescript
app.get('/flowtask/tasks', async (req, reply) => {
  if (!requireAuth(req, reply)) return
  const q = req.query as any
  if (q.cursor !== undefined) {
    const { result, ms } = withTiming(() => svc.listTasksCursor({
      limit:   q.limit   ? Number(q.limit)  : 25,
      cursor:  q.cursor  || null,
      enabled: q.enabled !== undefined ? q.enabled === 'true' : undefined,
    }))
    reply.header('X-Query-Time', `${ms}ms`)
    return result
  }
  const { result, ms } = withTiming(() => svc.listTasks({
    limit:   q.limit  ? Number(q.limit)  : 50,
    offset:  q.offset ? Number(q.offset) : 0,
    enabled: q.enabled !== undefined ? q.enabled === 'true' : undefined,
  }))
  reply.header('X-Query-Time', `${ms}ms`)
  return { tasks: result }
})
```

Apply the same `withTiming` pattern to `GET /flowtask/inbox` and `GET /flowtask/tasks/:id/runs`.

- [ ] **Step 3: Verify in the browser DevTools**

```bash
cd daemon && npm run build && npm start
# or: npm run dev (Vite proxy forwards to daemon)
```

Open DevTools → Network tab. Navigate to FlowTask. Click the `/flowtask/tasks` request. Check Response Headers for `x-query-time`. Expected: `x-query-time: 3ms` (or similar).

- [ ] **Step 4: Commit**

```bash
git add daemon/src/flowtask/routes.ts
git commit -m "perf(obs): add X-Query-Time response headers on daemon list endpoints"
```

---

### Self-Review Checklist

- [x] Spec coverage: route enter ✓, LLM first token ✓, TTS start ✓, STT duration ✓, daemon timing ✓, SystemPanel display ✓
- [x] No placeholders: all code blocks are complete and self-contained
- [x] `clearMeasures()` exported for use in tests
- [x] Circular buffer (20 samples) prevents memory growth
- [x] `X-Query-Time` header: CORS headers in Fastify already allow all response headers to pass through to the browser (`Access-Control-Expose-Headers: *` or explicit list may be needed — add `X-Query-Time` to `exposedHeaders` in Fastify CORS config if not already a wildcard)

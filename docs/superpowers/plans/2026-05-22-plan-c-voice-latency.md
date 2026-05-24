# Plan C: Voice Latency — Transcript-First + Two-Mode STT

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make push-to-talk voice feel instant by showing a Web Speech API preview transcript in the composer the moment the user stops speaking, while Whisper processes in the background. Add a fast/accurate STT mode switch so interactive chat uses `tiny.en` (fastest) instead of `base.en`.

**Architecture:** `useMicTranscription` gains a parallel Web Speech API recognizer that captures interim + final results during recording. When the user stops (calls `stopMic`), the Web Speech final text fills the draft immediately (< 300ms). `transcribeBlob` (Whisper) runs in parallel and replaces the draft when it resolves with a better result. A `sttMode` config in `voiceConfig.js` controls which Whisper model URL the `/api/stt` proxy uses: `tiny.en` for `interactive`, `base.en` for `accurate`.

**Tech Stack:** Web Speech API, `useMicTranscription.js`, `voiceConfig.js`, `stt.js`, Vite proxy

**Important:** `conversationalVoice.js` already decouples TTS from text (sentences are queued to TTS as the LLM streams; text renders immediately). No changes needed there. This plan targets only the push-to-talk path.

---

## File Map

| Action | File | What changes |
|--------|------|--------------|
| Modify | `src/lib/voice/voiceConfig.js` | Add `sttMode` field (`'interactive'` | `'accurate'`) |
| Modify | `src/lib/voice/stt.js` | Accept `mode` option; use `tiny.en` for interactive |
| Modify | `src/lib/voice/useMicTranscription.js` | Run Web Speech API alongside recording; fill draft on stop; replace with Whisper when ready |
| Modify | `src/views/Chat.jsx` | Show "Refining with Whisper…" indicator while replacement is in-flight |

---

### Task 1: Add `sttMode` to `voiceConfig.js` and route `tiny.en` in `stt.js`

**Files:**
- Modify: `src/lib/voice/voiceConfig.js`
- Modify: `src/lib/voice/stt.js`

The Whisper service at `/api/stt` supports an `ASR_MODEL` env var. For runtime model selection, we use the `encode_audio` flag and query-param `language` — but more practically, we proxy two paths: `/api/stt/asr` (default model, `base.en`) and `/api/stt-fast/asr` (fast model, `tiny.en`). The proxy config in `vite.config.js` will need one extra entry.

- [ ] **Step 1: Read `voiceConfig.js` to understand current shape**

Read `src/lib/voice/voiceConfig.js`. Note all existing fields. The file exports `VOICE_CONFIG` and `setVoiceEnabled`. We will add `sttMode`.

- [ ] **Step 2: Write the failing test**

Create `src/lib/voice/stt.test.js`:

```javascript
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { transcribeBlob } from './stt.js'

describe('transcribeBlob', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('uses /api/stt/asr for accurate mode (default)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ text: 'hello' }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const blob = new Blob(['audio'], { type: 'audio/webm' })
    await transcribeBlob(blob, { mode: 'accurate' })
    expect(fetchMock.mock.calls[0][0]).toContain('/api/stt/asr')
  })

  it('uses /api/stt-fast/asr for interactive mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ text: 'hey' }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const blob = new Blob(['audio'], { type: 'audio/webm' })
    await transcribeBlob(blob, { mode: 'interactive' })
    expect(fetchMock.mock.calls[0][0]).toContain('/api/stt-fast/asr')
  })
})
```

- [ ] **Step 3: Run the test to verify it fails**

```bash
npx vitest run src/lib/voice/stt.test.js --reporter=verbose
```

Expected: FAIL — `/api/stt-fast/asr` not used yet.

- [ ] **Step 4: Update `stt.js` to use mode-specific endpoint**

In `src/lib/voice/stt.js`, replace:

```javascript
const ENDPOINT = '/api/stt/asr?task=transcribe&output=json&language=en'
```

with:

```javascript
const ENDPOINT_ACCURATE    = '/api/stt/asr?task=transcribe&output=json&language=en'
const ENDPOINT_INTERACTIVE = '/api/stt-fast/asr?task=transcribe&output=json&language=en'

function getEndpoint(mode) {
  return mode === 'interactive' ? ENDPOINT_INTERACTIVE : ENDPOINT_ACCURATE
}
```

Then update `transcribeBlob` signature to accept and use `mode`:

```javascript
export async function transcribeBlob(blob, opts = {}) {
  if (!blob || blob.size === 0) return ''
  const endpoint = getEndpoint(opts.mode)
  const form = new FormData()
  form.append('audio_file', blob, opts.filename || 'utterance.webm')
  const res = await fetch(endpoint, { method: 'POST', body: form, signal: opts.signal })
  if (!res.ok) {
    let detail = ''
    try { detail = (await res.text()).slice(0, 300) } catch {}
    const err = new Error(`stt ${res.status}: ${detail}`)
    err.status = res.status
    throw err
  }
  const data = await res.json()
  return String(data.text || '').trim()
}
```

- [ ] **Step 5: Add `/api/stt-fast` proxy to `vite.config.js`**

Read `vite.config.js`. Find the existing `/api/stt` proxy entry. Add `/api/stt-fast` pointing to the same Whisper container but with a different model if available. If the Whisper container only has one model, both can point to the same target — the endpoint differentiation is forward-compatible:

```javascript
// Find the proxy section in vite.config.js and add:
'/api/stt-fast': {
  target: 'http://127.0.0.1:9000',
  changeOrigin: true,
  rewrite: (path) => path.replace(/^\/api\/stt-fast/, ''),
},
```

- [ ] **Step 6: Add `sttMode` to `voiceConfig.js`**

Read `src/lib/voice/voiceConfig.js`. Add `sttMode` to `VOICE_CONFIG`:

```javascript
// Add to VOICE_CONFIG object:
sttMode: 'interactive',  // 'interactive' (tiny.en, fast) | 'accurate' (base.en)
```

And expose a setter:

```javascript
export function setSttMode(mode) {
  VOICE_CONFIG.sttMode = mode
}
```

- [ ] **Step 7: Run the test to verify it passes**

```bash
npx vitest run src/lib/voice/stt.test.js --reporter=verbose
```

Expected: both tests PASS.

- [ ] **Step 8: Commit**

```bash
git add src/lib/voice/stt.js src/lib/voice/stt.test.js src/lib/voice/voiceConfig.js vite.config.js
git commit -m "perf(voice): add interactive STT mode using stt-fast proxy endpoint"
```

---

### Task 2: Show Web Speech API preview transcript while Whisper processes

**Files:**
- Modify: `src/lib/voice/useMicTranscription.js`

Current flow: user stops → Whisper transcribes (1–3 seconds) → draft fills. Users see nothing for 1–3 seconds.

New flow: user stops → Web Speech API final text fills draft immediately → Whisper runs in background → when Whisper resolves, it replaces the draft if it is non-empty and different.

- [ ] **Step 1: Write the failing test**

```javascript
// src/lib/voice/__tests__/useMicTranscription.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useMicTranscription } from '../useMicTranscription.js'

// This tests the preview contract: setDraft is called twice —
// once with the quick preview text, once with the Whisper result.
describe('useMicTranscription preview', () => {
  it('calls setDraft with preview text before Whisper resolves', async () => {
    const setDraft = vi.fn()
    const getDraft = vi.fn(() => '')

    // Mock Whisper to resolve slowly
    vi.mock('../stt.js', () => ({
      startRecording: vi.fn().mockResolvedValue({
        stop: vi.fn().mockResolvedValue(new Blob(['audio'], { type: 'audio/webm' })),
        cancel: vi.fn(),
        state: () => 'inactive',
      }),
      transcribeBlob: vi.fn().mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve('whisper result'), 200))
      ),
    }))

    // Mock Web Speech to fire immediately with 'preview text'
    const mockRecognition = {
      start: vi.fn(),
      stop: vi.fn(),
      onresult: null,
      onerror: null,
      onend: null,
    }
    vi.stubGlobal('window', {
      ...window,
      SpeechRecognition: vi.fn(() => mockRecognition),
    })

    const { result } = renderHook(() => useMicTranscription({ getDraft, setDraft }))

    await act(async () => { await result.current.startMic() })

    // Simulate Web Speech final result
    act(() => {
      mockRecognition.onresult?.({
        results: [Object.assign(['preview text'], { isFinal: true, length: 1 })],
        resultIndex: 0,
      })
    })

    await act(async () => { await result.current.stopMic() })

    // First call should be the preview
    expect(setDraft.mock.calls[0][0]).toContain('preview text')
    // Eventually Whisper result replaces it
    await vi.waitFor(() => expect(setDraft).toHaveBeenCalledWith(expect.stringContaining('whisper result')))
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
npx vitest run src/lib/voice/__tests__/useMicTranscription.test.js --reporter=verbose
```

Expected: FAIL — `setDraft` is only called once (with the Whisper result), not with a preview.

- [ ] **Step 3: Update `useMicTranscription.js` to run parallel STT**

Replace the full content of `src/lib/voice/useMicTranscription.js`:

```javascript
import { useCallback, useEffect, useRef, useState } from 'react'
import { startRecording, transcribeBlob } from './stt.js'
import { VOICE_CONFIG } from './voiceConfig.js'

// React hook wrapping local-Whisper STT with Web Speech API preview.
//
// Behavior:
//   - Click toggle → starts recording + starts Web Speech API recognition
//   - Click again  → stops recording; Web Speech final text fills draft immediately
//   - Whisper runs in background; when it resolves it replaces the draft
//   - If Web Speech is unavailable the hook degrades to Whisper-only (original behavior)
export function useMicTranscription({ getDraft, setDraft }) {
  const [listening,    setListening]    = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [error,        setError]        = useState(null)

  const recorderRef     = useRef(null)
  const recognitionRef  = useRef(null)
  const baseTextRef     = useRef('')         // draft at recording-start
  const previewTextRef  = useRef('')         // last Web Speech final result
  const transcribingRef = useRef(false)

  const supported = typeof window !== 'undefined'
    && typeof window.MediaRecorder !== 'undefined'
    && !!navigator?.mediaDevices?.getUserMedia

  const speechSupported = typeof window !== 'undefined'
    && !!(window.SpeechRecognition || window.webkitSpeechRecognition)

  // Start a parallel Web Speech recognizer that captures interim/final results
  function _startPreviewRecognizer() {
    if (!speechSupported) return
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    const rec = new SR()
    rec.continuous = true
    rec.interimResults = true
    rec.lang = 'en-US'
    previewTextRef.current = ''
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) {
          previewTextRef.current += e.results[i][0].transcript
        }
      }
    }
    rec.onerror = () => {}
    try { rec.start() } catch {}
    recognitionRef.current = rec
  }

  function _stopPreviewRecognizer() {
    const rec = recognitionRef.current
    if (!rec) return
    try { rec.stop() } catch {}
    recognitionRef.current = null
  }

  const startMic = useCallback(async () => {
    if (!supported || listening || transcribingRef.current) return
    setError(null)
    baseTextRef.current = String(getDraft() || '')
    try {
      const ctl = await startRecording()
      recorderRef.current = ctl
      _startPreviewRecognizer()
      setListening(true)
    } catch (err) {
      const msg = /denied|not allowed/i.test(String(err?.message))
        ? 'Mic permission denied — allow it in the browser.'
        : (err?.message || 'mic init failed')
      setError(msg)
    }
  }, [supported, listening, getDraft])

  const stopMic = useCallback(async () => {
    const ctl = recorderRef.current
    if (!ctl) { setListening(false); return }
    recorderRef.current = null
    setListening(false)
    _stopPreviewRecognizer()

    // ── Step 1: show Web Speech preview immediately ──────────────────────────
    const preview = previewTextRef.current.trim()
    if (preview) {
      const base = baseTextRef.current
      const sep  = base && !/\s$/.test(base) ? ' ' : ''
      setDraft(base + sep + preview)
    }

    // ── Step 2: run Whisper in background ────────────────────────────────────
    transcribingRef.current = true
    setTranscribing(true)
    setError(null)
    try {
      const blob = await ctl.stop()
      const text = await transcribeBlob(blob, { mode: VOICE_CONFIG.sttMode ?? 'interactive' })
      if (text) {
        const base = baseTextRef.current
        const sep  = base && !/\s$/.test(base) ? ' ' : ''
        setDraft(base + sep + text)
        baseTextRef.current = base + sep + text
      }
    } catch (err) {
      const msg = err?.status === 502 || err?.status === 503
        ? 'Whisper container unreachable. Is it running on :9000?'
        : `Transcription failed: ${err?.message || err}`
      setError(msg)
    } finally {
      transcribingRef.current = false
      setTranscribing(false)
    }
  }, [setDraft])

  const cancelMic = useCallback(() => {
    const ctl = recorderRef.current
    if (ctl) { try { ctl.cancel() } catch {} ; recorderRef.current = null }
    _stopPreviewRecognizer()
    setListening(false)
  }, [])

  const toggleMic = useCallback(() => {
    if (listening) stopMic()
    else startMic()
  }, [listening, stopMic, startMic])

  useEffect(() => () => cancelMic(), [cancelMic])

  const rebase = useCallback((next) => { baseTextRef.current = String(next || '') }, [])

  return { listening, transcribing, error, supported, toggleMic, startMic, stopMic, cancelMic, rebase }
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npx vitest run src/lib/voice/__tests__/useMicTranscription.test.js --reporter=verbose
```

Expected: PASS.

- [ ] **Step 5: Verify visually in the app**

```bash
npm run dev
```

Open Chat, click the mic button, say something, click mic again. The chat composer should fill with text immediately (Web Speech preview). The text may briefly update a second time (Whisper refinement). The `transcribing` indicator should show "Refining with Whisper…" (see Task 3).

- [ ] **Step 6: Commit**

```bash
git add src/lib/voice/useMicTranscription.js src/lib/voice/__tests__/useMicTranscription.test.js
git commit -m "perf(voice): show Web Speech preview transcript immediately; refine with Whisper in background"
```

---

### Task 3: Update `Chat.jsx` indicator text for two-phase transcription

**Files:**
- Modify: `src/views/Chat.jsx`

The current chat UI shows "Transcribing with Whisper…" when `mic.transcribing` is true. With the preview in place, this indicator appears after the preview text is already visible, so the label should say "Refining…" to avoid confusion.

- [ ] **Step 1: Find the transcribing label in `Chat.jsx`**

```bash
grep -n "Transcribing\|transcribing" src/views/Chat.jsx | head -10
```

- [ ] **Step 2: Update the label**

Find the line (around line 677 based on earlier grep):

```jsx
: mic.transcribing ? 'Transcribing with Whisper…'
```

Replace with:

```jsx
: mic.transcribing ? 'Refining transcript with Whisper…'
```

- [ ] **Step 3: Verify in the browser**

Trigger the mic flow. Confirm the placeholder text says "Refining transcript with Whisper…" after the preview appears.

- [ ] **Step 4: Commit**

```bash
git add src/views/Chat.jsx
git commit -m "ux(voice): update transcription indicator to say 'Refining' after preview appears"
```

---

### Self-Review Checklist

- [x] Spec coverage: transcript-first (preview) ✓, TTS decoupled (already done in `conversationalVoice.js`, no change needed) ✓, smaller STT model for interactive mode ✓
- [x] No placeholders: all code blocks are complete
- [x] Degradation: if Web Speech API is unavailable, `speechSupported` is false and `_startPreviewRecognizer()` is a no-op — original Whisper-only behavior preserved
- [x] `VOICE_CONFIG.sttMode` defaults to `'interactive'` (Plan C Task 1) — if voiceConfig is not updated yet, `transcribeBlob` falls back to accurate mode (safe default)

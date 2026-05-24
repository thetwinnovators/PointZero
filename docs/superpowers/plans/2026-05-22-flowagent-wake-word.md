# FlowAgent Wake Word Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Say "FlowAgent" anywhere in FlowAgent → Ask Flow.AI panel opens and Whisper mic starts immediately, hands-free.

**Architecture:** A `useWakeWord` hook runs Web Speech API in continuous background mode (mounted at app root so it's always alive). On detecting "FlowAgent" it fires a `fm-wake-word` DOM event. `QuickChatLauncher` catches that event and sets `pendingMicRef.current = true` before calling `setOpen(true)` — the exact same path `Ctrl+T` already uses, so Whisper recording starts automatically with zero new recording logic.

**Tech Stack:** React hooks, Web Speech API (`window.SpeechRecognition`), vitest + @testing-library/react

---

## File Map

| File | Status | What it does |
|------|--------|-------------|
| `src/lib/voice/wakeWordConfig.js` | **Create** | `WAKE_WORD_CONFIG` singleton + `setWakeWordEnabled()` with localStorage persistence. Mirrors `voiceConfig.js` pattern exactly. |
| `src/lib/voice/wakeWordConfig.test.js` | **Create** | Tests for default value, localStorage read, and setter mutation. |
| `src/lib/voice/useWakeWord.js` | **Create** | Hook: owns `SpeechRecognition` lifecycle, detects "flowagent" case-insensitively, dispatches `fm-wake-word`, auto-restarts on `onend`, stops on error/unmount. |
| `src/lib/voice/useWakeWord.test.js` | **Create** | Tests for start/stop lifecycle, wake word detection, false negatives, not-allowed error, unmount cleanup, auto-restart. |
| `src/App.jsx` | **Modify** | Add `WakeWordListener` null-render component (mirrors `IngestionWorker` pattern) and render it inside `App()`. |
| `src/components/flow/QuickChatLauncher.jsx` | **Modify** | Add `fm-wake-word` listener that sets `pendingMicRef + setOpen(true)`. Add `wakeWordOn` state + toggle button in toolbar (next to Voice toggle). |

---

### Task 1: wakeWordConfig.js — config singleton

**Files:**
- Create: `src/lib/voice/wakeWordConfig.js`
- Test: `src/lib/voice/wakeWordConfig.test.js`

- [ ] **Step 1: Write the failing test**

Create `src/lib/voice/wakeWordConfig.test.js`:

```js
import { vi, describe, it, expect, beforeEach } from 'vitest'

// Re-import fresh each test so the module re-reads localStorage
beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
})

describe('WAKE_WORD_CONFIG', () => {
  it('defaults to false when localStorage is empty', async () => {
    const { WAKE_WORD_CONFIG } = await import('./wakeWordConfig.js')
    expect(WAKE_WORD_CONFIG.enabled).toBe(false)
  })

  it('reads a persisted true from localStorage', async () => {
    localStorage.setItem('flowagent.voice.wakeWord', 'true')
    const { WAKE_WORD_CONFIG } = await import('./wakeWordConfig.js')
    expect(WAKE_WORD_CONFIG.enabled).toBe(true)
  })
})

describe('setWakeWordEnabled', () => {
  it('mutates WAKE_WORD_CONFIG.enabled', async () => {
    const { WAKE_WORD_CONFIG, setWakeWordEnabled } = await import('./wakeWordConfig.js')
    setWakeWordEnabled(true)
    expect(WAKE_WORD_CONFIG.enabled).toBe(true)
  })

  it('writes "true" to localStorage', async () => {
    const { setWakeWordEnabled } = await import('./wakeWordConfig.js')
    setWakeWordEnabled(true)
    expect(localStorage.getItem('flowagent.voice.wakeWord')).toBe('true')
  })

  it('writes "false" to localStorage', async () => {
    const { setWakeWordEnabled } = await import('./wakeWordConfig.js')
    setWakeWordEnabled(false)
    expect(localStorage.getItem('flowagent.voice.wakeWord')).toBe('false')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```
npm run test:run -- src/lib/voice/wakeWordConfig.test.js
```

Expected: FAIL — `Cannot find module './wakeWordConfig.js'`

- [ ] **Step 3: Create wakeWordConfig.js**

Create `src/lib/voice/wakeWordConfig.js`:

```js
// src/lib/voice/wakeWordConfig.js
// Runtime config for the "FlowAgent" wake-word listener.
// Same shape and persistence pattern as voiceConfig.js — a module-level
// singleton updated by setter functions, with localStorage-backed overrides.

const WAKE_WORD_KEY = 'flowagent.voice.wakeWord'

function readBoolOverride(key) {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    return raw === 'true'
  } catch { return null }
}

export const WAKE_WORD_CONFIG = {
  // Default OFF — opt-in. User enables via the gear button in QuickChatLauncher.
  enabled: readBoolOverride(WAKE_WORD_KEY) ?? false,
}

export function setWakeWordEnabled(enabled) {
  WAKE_WORD_CONFIG.enabled = !!enabled
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WAKE_WORD_KEY, String(!!enabled))
    }
  } catch { /* runtime override still applies for this session */ }
}
```

- [ ] **Step 4: Run test to verify it passes**

```
npm run test:run -- src/lib/voice/wakeWordConfig.test.js
```

Expected: PASS — 5 tests, all green

- [ ] **Step 5: Commit**

```bash
git add src/lib/voice/wakeWordConfig.js src/lib/voice/wakeWordConfig.test.js
git commit -m "feat: add wakeWordConfig — WAKE_WORD_CONFIG singleton with localStorage persistence"
```

---

### Task 2: useWakeWord.js — SpeechRecognition hook

**Files:**
- Create: `src/lib/voice/useWakeWord.js`
- Test: `src/lib/voice/useWakeWord.test.js`

- [ ] **Step 1: Write the failing test**

Create `src/lib/voice/useWakeWord.test.js`:

```js
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import useWakeWord from './useWakeWord.js'

// Build a fresh mock recognition object for each test.
// MockSpeechRecognition is defined once outside so it can be spied on.
let mockRecognition
const MockSpeechRecognition = vi.fn(() => mockRecognition)

beforeEach(() => {
  mockRecognition = {
    continuous: false,
    interimResults: false,
    lang: '',
    start: vi.fn(),
    stop: vi.fn(),
    onresult: null,
    onerror: null,
    onend: null,
  }
  MockSpeechRecognition.mockClear()
  // Inject mock into jsdom global so the hook can read it inside useEffect
  window.SpeechRecognition = MockSpeechRecognition
})

afterEach(() => {
  delete window.SpeechRecognition
})

// Helper — builds the minimal event shape that onresult expects
function fakeResultEvent(transcript) {
  return { resultIndex: 0, results: [[{ transcript }]] }
}

describe('useWakeWord', () => {
  it('does not start recognition when enabled is false', () => {
    renderHook(() => useWakeWord({ enabled: false }))
    expect(mockRecognition.start).not.toHaveBeenCalled()
  })

  it('starts recognition with correct settings when enabled', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    expect(mockRecognition.start).toHaveBeenCalledTimes(1)
    expect(mockRecognition.continuous).toBe(true)
    expect(mockRecognition.interimResults).toBe(true)
    expect(mockRecognition.lang).toBe('en-US')
  })

  it('dispatches fm-wake-word when transcript contains "flowagent"', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    const handler = vi.fn()
    window.addEventListener('fm-wake-word', handler)
    act(() => { mockRecognition.onresult(fakeResultEvent('hey FlowAgent open up')) })
    expect(handler).toHaveBeenCalledTimes(1)
    window.removeEventListener('fm-wake-word', handler)
  })

  it('does NOT dispatch fm-wake-word for unrelated speech', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    const handler = vi.fn()
    window.addEventListener('fm-wake-word', handler)
    act(() => { mockRecognition.onresult(fakeResultEvent('hello world')) })
    expect(handler).not.toHaveBeenCalled()
    window.removeEventListener('fm-wake-word', handler)
  })

  it('nulls onend and stops recognition on unmount', () => {
    const { unmount } = renderHook(() => useWakeWord({ enabled: true }))
    unmount()
    expect(mockRecognition.stop).toHaveBeenCalledTimes(1)
    expect(mockRecognition.onend).toBeNull()     // prevents restart loop after unmount
    expect(mockRecognition.start).toHaveBeenCalledTimes(1)  // only the initial start
  })

  it('auto-restarts when recognition ends without error', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    act(() => { mockRecognition.onend() })
    // initial start + restart from onend
    expect(mockRecognition.start).toHaveBeenCalledTimes(2)
  })

  it('does NOT restart after not-allowed permission error', () => {
    renderHook(() => useWakeWord({ enabled: true }))
    act(() => { mockRecognition.onerror({ error: 'not-allowed' }) })
    act(() => { mockRecognition.onend() })
    // only the initial start — onend did not restart because errorRef is set
    expect(mockRecognition.start).toHaveBeenCalledTimes(1)
  })

  it('does nothing when SpeechRecognition is unavailable (e.g. Firefox)', () => {
    delete window.SpeechRecognition
    expect(() => renderHook(() => useWakeWord({ enabled: true }))).not.toThrow()
    expect(MockSpeechRecognition).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```
npm run test:run -- src/lib/voice/useWakeWord.test.js
```

Expected: FAIL — `Cannot find module './useWakeWord.js'`

- [ ] **Step 3: Create useWakeWord.js**

Create `src/lib/voice/useWakeWord.js`:

```js
// src/lib/voice/useWakeWord.js
// React hook that runs Web Speech API in continuous background mode and fires
// a CustomEvent('fm-wake-word') on the window when it detects "FlowAgent".
//
// Lifecycle:
//   - Starts SpeechRecognition on mount when enabled=true
//   - Auto-restarts when Chrome stops recognition after silence (onend)
//   - Stops cleanly on unmount or when enabled flips false→true (effect re-runs)
//   - 3-second cooldown between consecutive wake-word fires (prevents double-trigger)
//   - Silently no-ops when SpeechRecognition is unavailable (Firefox, old browsers)
//   - Sets errorRef on 'not-allowed' to stop the restart loop permanently

import { useEffect, useRef } from 'react'

export default function useWakeWord({ enabled }) {
  const errorRef   = useRef(false)   // true after 'not-allowed' — stops restarts
  const cooldownRef = useRef(false)  // true for 3s after a wake word fires

  useEffect(() => {
    // Re-read on each effect run so tests can inject mocks before renderHook
    const SpeechAPI = typeof window !== 'undefined'
      && (window.SpeechRecognition || window.webkitSpeechRecognition)

    if (!SpeechAPI || !enabled) return

    errorRef.current = false  // reset on re-enable

    const recognition = new SpeechAPI()
    recognition.continuous     = true
    recognition.interimResults = true
    recognition.lang           = 'en-US'

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript
          .toLowerCase()
          .replace(/\s+/g, '')  // collapse whitespace so "Flow Agent" also matches
        if (transcript.includes('flowagent') && !cooldownRef.current) {
          cooldownRef.current = true
          setTimeout(() => { cooldownRef.current = false }, 3000)
          window.dispatchEvent(new CustomEvent('fm-wake-word'))
          break
        }
      }
    }

    recognition.onerror = (e) => {
      if (e.error === 'not-allowed') {
        errorRef.current = true  // mic permission denied — stop trying to restart
      }
      // Other errors (network, aborted) let onend handle the restart
    }

    recognition.onend = () => {
      // Chrome stops recognition after ~60s of silence; restart unless we're
      // shutting down (onend nulled by cleanup) or a fatal error occurred.
      if (enabled && !errorRef.current) {
        try { recognition.start() } catch { /* ignore race conditions */ }
      }
    }

    try { recognition.start() } catch { /* may fail if mic already in use */ }

    return () => {
      recognition.onend = null  // prevent restart when we intentionally stop
      try { recognition.stop() } catch {}
    }
  }, [enabled])
}
```

- [ ] **Step 4: Run test to verify it passes**

```
npm run test:run -- src/lib/voice/useWakeWord.test.js
```

Expected: PASS — 8 tests, all green

- [ ] **Step 5: Commit**

```bash
git add src/lib/voice/useWakeWord.js src/lib/voice/useWakeWord.test.js
git commit -m "feat: add useWakeWord hook — continuous SpeechRecognition wake-word detection"
```

---

### Task 3: App.jsx — mount WakeWordListener at root

**Files:**
- Modify: `src/App.jsx`

The hook must live at the app root (not inside `QuickChatLauncher`) because `QuickChatLauncher` unmounts when the panel closes. A null-render `WakeWordListener` component mirrors the existing `IngestionWorker` / `MemoryIndexUpdater` pattern.

`WakeWordListener` holds `enabled` as React state (not just reading `WAKE_WORD_CONFIG.enabled` at render time) so it can re-render — and thus restart the hook — when the user flips the toggle inside `QuickChatLauncher`. The toggle fires a `fm-wake-word-toggle` CustomEvent; `WakeWordListener` listens for it.

- [ ] **Step 1: Add imports at the top of src/App.jsx**

Find this line in `src/App.jsx` (it's on line 20):
```js
import ToastContainer from './notifications/ToastContainer.jsx'
```

Add two new imports immediately after it:
```js
import useWakeWord from './lib/voice/useWakeWord.js'
import { WAKE_WORD_CONFIG } from './lib/voice/wakeWordConfig.js'
```

- [ ] **Step 2: Add the WakeWordListener component**

Find this block in `src/App.jsx` (around lines 189-192):
```jsx
function MemoryIndexUpdater() {
  useMemoryIndex()
  return null
}
```

Add the new component immediately after it:
```jsx
// Mounts the wake-word listener at app root so it stays alive even when
// QuickChatLauncher is closed. Listens for fm-wake-word-toggle events so
// the gear toggle inside QuickChatLauncher can restart the hook with the
// new enabled value.
function WakeWordListener() {
  const [enabled, setEnabled] = useState(WAKE_WORD_CONFIG.enabled)
  useEffect(() => {
    const handler = (e) => setEnabled(Boolean(e.detail))
    window.addEventListener('fm-wake-word-toggle', handler)
    return () => window.removeEventListener('fm-wake-word-toggle', handler)
  }, [])
  useWakeWord({ enabled })
  return null
}
```

- [ ] **Step 3: Render WakeWordListener in App()**

Find this block in `src/App.jsx` (around lines 285-297):
```jsx
export default function App() {
  return (
    <BrowserRouter>
      <ConfirmProvider>
        <ApprovalDialogProvider>
          <DeferredWorkers />
          <AppShell />
          <ToastContainer />
        </ApprovalDialogProvider>
      </ConfirmProvider>
    </BrowserRouter>
  )
}
```

Replace it with:
```jsx
export default function App() {
  return (
    <BrowserRouter>
      <ConfirmProvider>
        <ApprovalDialogProvider>
          <WakeWordListener />
          <DeferredWorkers />
          <AppShell />
          <ToastContainer />
        </ApprovalDialogProvider>
      </ConfirmProvider>
    </BrowserRouter>
  )
}
```

`WakeWordListener` is placed before `DeferredWorkers` so wake word listening starts immediately at app boot, not waiting for the idle callback.

- [ ] **Step 4: Verify the app builds without errors**

```
npm run build 2>&1 | tail -5
```

Expected: Build completes without TypeScript/Vite errors. If you see "Cannot find module" errors, double-check the import paths added in Step 1.

- [ ] **Step 5: Commit**

```bash
git add src/App.jsx
git commit -m "feat: mount WakeWordListener at app root — always-on wake word background listener"
```

---

### Task 4: QuickChatLauncher.jsx — event listener + toggle button

**Files:**
- Modify: `src/components/flow/QuickChatLauncher.jsx`

Four changes, all in the same file:
1. Import `WAKE_WORD_CONFIG` and `setWakeWordEnabled`
2. Add `wakeWordOn` state + `openRef` (to avoid stale closure in the event listener)
3. Add `fm-wake-word` event listener that triggers Alexa-style open+mic
4. Add wake word toggle button in the toolbar

- [ ] **Step 1: Add import**

Find this line in `QuickChatLauncher.jsx` (line 12):
```js
import { VOICE_CONFIG, setVoiceEnabled } from '../../lib/voice/voiceConfig.js'
```

Add the wake word config import immediately after it:
```js
import { WAKE_WORD_CONFIG, setWakeWordEnabled } from '../../lib/voice/wakeWordConfig.js'
```

- [ ] **Step 2: Add wakeWordOn state and openRef**

Find this line (around line 43):
```jsx
const [voiceOn, setVoiceOn] = useState(VOICE_CONFIG.enabled)
```

Add the new state on the next line:
```jsx
const [wakeWordOn, setWakeWordOn] = useState(WAKE_WORD_CONFIG.enabled)
```

Find this line (around line 71):
```jsx
const pendingMicRef = useRef(false)         // set when Ctrl+T opens the panel from closed state
```

Add the openRef on the next line:
```jsx
const openRef = useRef(false)               // mirrors `open` state for use in [] effects
```

Find this line (around line 72):
```jsx
conversationModeRef.current = conversationMode
```

Add the openRef sync immediately after it:
```jsx
openRef.current = open
```

- [ ] **Step 3: Add the fm-wake-word event listener**

Find this block (around lines 540-550):
```jsx
  // Listen for messages injected from other pages (e.g. Venture Scope "Enhance with Flow.AI")
  useEffect(() => {
    function handleInject(e) {
      pendingInjectRef.current = e.detail?.message ?? ''
      if (e.detail?.conceptTarget) setConceptTarget(e.detail.conceptTarget)
      if (e.detail?.systemOverride) systemOverrideRef.current = e.detail.systemOverride
      setOpen(true)
    }
    window.addEventListener('fm-chat-inject', handleInject)
    return () => window.removeEventListener('fm-chat-inject', handleInject)
  }, [])
```

Add the following useEffect block immediately after the closing `}, [])`:
```jsx
  // Listen for wake-word events fired by useWakeWord (background SpeechRecognition).
  // Mirrors the Ctrl+T path: set pendingMicRef so the open-transition effect
  // calls startMic() automatically once the panel renders.
  useEffect(() => {
    function handleWakeWord() {
      if (openRef.current) return    // panel already open — ignore
      pendingMicRef.current = true
      setOpen(true)
    }
    window.addEventListener('fm-wake-word', handleWakeWord)
    return () => window.removeEventListener('fm-wake-word', handleWakeWord)
  }, [])
```

- [ ] **Step 4: Add the toggle button in the toolbar**

Find this block (around lines 975-998):
```jsx
            {/* Right-side buttons */}
            <div className="flex items-center gap-1">
            {/* Voice on/off indicator — click to toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !voiceOn
                setVoiceEnabled(next)
                setVoiceOn(next)
                if (!next) stopVoice()
              }}
              className={`relative p-1.5 rounded-md transition-colors ${
                voiceOn
                  ? 'text-emerald-400 hover:bg-emerald-500/15'
                  : 'text-white/25 hover:text-white/50 hover:bg-white/[0.06]'
              }`}
              title={voiceOn ? 'Voice responses ON — click to turn off' : 'Voice responses OFF — click to turn on'}
              aria-label="Toggle voice responses"
            >
              {voiceOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
              {voiceOn && (
                <span className="absolute bottom-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-emerald-400" />
              )}
            </button>
            {speechSupported ? (
```

Replace it with (add the new wake-word button between the voice toggle and `{speechSupported ? (`):
```jsx
            {/* Right-side buttons */}
            <div className="flex items-center gap-1">
            {/* Voice on/off indicator — click to toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !voiceOn
                setVoiceEnabled(next)
                setVoiceOn(next)
                if (!next) stopVoice()
              }}
              className={`relative p-1.5 rounded-md transition-colors ${
                voiceOn
                  ? 'text-emerald-400 hover:bg-emerald-500/15'
                  : 'text-white/25 hover:text-white/50 hover:bg-white/[0.06]'
              }`}
              title={voiceOn ? 'Voice responses ON — click to turn off' : 'Voice responses OFF — click to turn on'}
              aria-label="Toggle voice responses"
            >
              {voiceOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
              {voiceOn && (
                <span className="absolute bottom-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-emerald-400" />
              )}
            </button>
            {/* Wake word toggle — say "FlowAgent" to open panel + start mic */}
            <button
              type="button"
              onClick={() => {
                const next = !wakeWordOn
                setWakeWordEnabled(next)
                setWakeWordOn(next)
                // Notify WakeWordListener in App.jsx to restart/stop the hook
                window.dispatchEvent(new CustomEvent('fm-wake-word-toggle', { detail: next }))
              }}
              className={`relative p-1.5 rounded-md transition-colors ${
                wakeWordOn
                  ? 'text-violet-400 hover:bg-violet-500/15'
                  : 'text-white/25 hover:text-white/50 hover:bg-white/[0.06]'
              }`}
              title={wakeWordOn ? 'Wake word ON — say "FlowAgent" to activate' : 'Wake word OFF — click to enable "FlowAgent" trigger'}
              aria-label="Toggle wake word"
            >
              <Radio size={13} />
              {wakeWordOn && (
                <span className="absolute bottom-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-violet-400" />
              )}
            </button>
            {speechSupported ? (
```

- [ ] **Step 5: Add Radio to the lucide-react import**

Find line 2 in `QuickChatLauncher.jsx`:
```js
import { Sparkles, Send, X, Loader2, Mic, MicOff, Square, ChevronDown, Check, PanelRight, Minimize2, Zap, Hash, Volume2, VolumeX } from 'lucide-react'
```

Replace with:
```js
import { Sparkles, Send, X, Loader2, Mic, MicOff, Square, ChevronDown, Check, PanelRight, Minimize2, Zap, Hash, Volume2, VolumeX, Radio } from 'lucide-react'
```

- [ ] **Step 6: Verify the app builds without errors**

```
npm run build 2>&1 | tail -5
```

Expected: Build completes without errors.

- [ ] **Step 7: Manual smoke test in Chrome**

Start the dev server (`npm run dev`), open FlowAgent in Chrome, then:

1. Open QuickChatLauncher (click the pill or press `Ctrl+T`). Close it.
2. Find the `Radio` icon button in the toolbar. Click it — it should turn violet with a dot.
3. Click outside to close the panel. Grant mic permission if Chrome prompts.
4. Say "FlowAgent" aloud. The panel should open and the mic recording indicator should appear automatically.
5. Speak a question. It should transcribe and submit.
6. Click the `Radio` button again to turn wake word off. Say "FlowAgent" — nothing should happen.

- [ ] **Step 8: Commit**

```bash
git add src/components/flow/QuickChatLauncher.jsx
git commit -m "feat: wire fm-wake-word event + toggle button in QuickChatLauncher"
```

---

## Self-Review

**Spec coverage:**
- ✅ `wakeWordConfig.js` — `WAKE_WORD_CONFIG` + `setWakeWordEnabled` + localStorage (`flowagent.voice.wakeWord`)
- ✅ `useWakeWord.js` — continuous SpeechRecognition, "flowagent" detection, `fm-wake-word` event
- ✅ App.jsx `WakeWordListener` — mounted at root, always alive, listens for `fm-wake-word-toggle`
- ✅ `QuickChatLauncher` — `fm-wake-word` listener → `pendingMicRef + setOpen(true)` (Alexa path)
- ✅ Toggle button in toolbar — violet/off states, fires `fm-wake-word-toggle`
- ✅ Default off (opt-in)
- ✅ Auto-restart on `onend`
- ✅ `not-allowed` error stops restart loop
- ✅ SpeechRecognition unavailable → silent no-op
- ✅ 3s cooldown prevents double-fire
- ✅ Panel already open → `openRef.current` guard returns early
- ✅ Unmount cleanup nulls `onend` first, then stops

**Placeholder scan:** None found.

**Naming consistency:**
- Event name: `fm-wake-word` (hook → launcher)
- Toggle event: `fm-wake-word-toggle` (launcher → App)
- Config: `WAKE_WORD_CONFIG`, `setWakeWordEnabled`, `wakeWordOn` — consistent across all four files

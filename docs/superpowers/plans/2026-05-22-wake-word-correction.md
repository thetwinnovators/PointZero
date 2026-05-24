# Wake Word Architecture Correction — Browser-Safe Mode

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the unstable Web Speech API continuous-mode wake-word detector and replace it with a capability-gated system that ships push-to-talk in browser, with wake-word left behind a disabled capability flag ready for a future desktop build.

**Architecture:** A new `voiceCapability.js` module detects the runtime environment. `useWakeWord.js` becomes a no-op in browser context (always the case today — no Electron shell exists). The wake-word toggle in `QuickChatLauncher` shows "Desktop only" status. `VoiceSettingsPanel` gains a wake-word section explaining the limitation. Push-to-talk and click-to-talk are untouched.

**Tech Stack:** React 18, Vitest, Tailwind CSS

---

## File Map

| Action | File | What changes |
|--------|------|--------------|
| Create | `src/lib/voice/voiceCapability.js` | Environment detection; returns `VOICE_CAPS` constant |
| Create | `src/lib/voice/voiceCapability.test.js` | Tests for capability detection |
| Replace | `src/lib/voice/useWakeWord.js` | Remove Web Speech API continuous mode; no-op with capability gate |
| Replace | `src/lib/voice/useWakeWord.test.js` | Rewrite tests for new no-op behavior |
| Modify | `src/components/flow/QuickChatLauncher.jsx` | Wake word button shows "Desktop only"; disabled when not supported |
| Modify | `src/components/chat/VoiceSettingsPanel.jsx` | Add wake word section with capability status and explanation |

**Not touched:** `App.jsx` (WakeWordListener already calls useWakeWord; no-op makes it harmless), `wakeWordConfig.js` (config persistence stays as-is — user preference is still stored).

---

### Task 1: Create `voiceCapability.js` — environment detection

**Files:**
- Create: `src/lib/voice/voiceCapability.js`
- Create: `src/lib/voice/voiceCapability.test.js`

- [ ] **Step 1: Write the failing test**

Create `src/lib/voice/voiceCapability.test.js`:

```javascript
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'

// Re-import fresh each test group to avoid module-level caching
describe('VOICE_CAPS constants', () => {
  it('exports the three expected capability strings', async () => {
    const { VOICE_CAPS } = await import('./voiceCapability.js')
    expect(VOICE_CAPS.WAKE_WORD_SUPPORTED).toBe('wake_word_supported')
    expect(VOICE_CAPS.PUSH_TO_TALK_ONLY).toBe('push_to_talk_only')
    expect(VOICE_CAPS.VOICE_UNAVAILABLE).toBe('voice_unavailable')
  })
})

describe('getVoiceCapability', () => {
  afterEach(() => {
    delete window.__FLOWMAP_DESKTOP__
    delete window.electronAPI
  })

  it('returns push_to_talk_only when mediaDevices is present and no desktop flag', async () => {
    // Ensure mediaDevices.getUserMedia is present (jsdom may omit it)
    const orig = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { getVoiceCapability, VOICE_CAPS } = await import('./voiceCapability.js')
    expect(getVoiceCapability()).toBe(VOICE_CAPS.PUSH_TO_TALK_ONLY)
    // Restore
    if (orig) Object.defineProperty(navigator, 'mediaDevices', orig)
  })

  it('returns voice_unavailable when navigator.mediaDevices is absent', async () => {
    const orig = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
    Object.defineProperty(navigator, 'mediaDevices', {
      value: undefined,
      configurable: true, writable: true,
    })
    const { getVoiceCapability, VOICE_CAPS } = await import('./voiceCapability.js')
    expect(getVoiceCapability()).toBe(VOICE_CAPS.VOICE_UNAVAILABLE)
    if (orig) Object.defineProperty(navigator, 'mediaDevices', orig)
  })

  it('returns wake_word_supported when window.__FLOWMAP_DESKTOP__ is set', async () => {
    window.__FLOWMAP_DESKTOP__ = true
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { getVoiceCapability, VOICE_CAPS } = await import('./voiceCapability.js')
    expect(getVoiceCapability()).toBe(VOICE_CAPS.WAKE_WORD_SUPPORTED)
  })

  it('returns wake_word_supported when window.electronAPI is present', async () => {
    window.electronAPI = {}
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { getVoiceCapability, VOICE_CAPS } = await import('./voiceCapability.js')
    expect(getVoiceCapability()).toBe(VOICE_CAPS.WAKE_WORD_SUPPORTED)
    delete window.electronAPI
  })
})

describe('isWakeWordSupported', () => {
  afterEach(() => {
    delete window.__FLOWMAP_DESKTOP__
  })

  it('returns false in a normal browser environment', async () => {
    const orig = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { isWakeWordSupported } = await import('./voiceCapability.js')
    expect(isWakeWordSupported()).toBe(false)
    if (orig) Object.defineProperty(navigator, 'mediaDevices', orig)
  })

  it('returns true when __FLOWMAP_DESKTOP__ is set', async () => {
    window.__FLOWMAP_DESKTOP__ = true
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() },
      configurable: true, writable: true,
    })
    const { isWakeWordSupported } = await import('./voiceCapability.js')
    expect(isWakeWordSupported()).toBe(true)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd "C:\Users\JenoU\Desktop\FlowMap"
npx vitest run src/lib/voice/voiceCapability.test.js --reporter=verbose
```

Expected: FAIL — `voiceCapability.js` does not exist.

- [ ] **Step 3: Create `src/lib/voice/voiceCapability.js`**

```javascript
// src/lib/voice/voiceCapability.js
// Runtime environment detector for voice feature gating.
//
// Returns the appropriate capability level for the current environment:
//   WAKE_WORD_SUPPORTED — Desktop shell with reliable wake-word support (future Electron build)
//   PUSH_TO_TALK_ONLY   — Normal browser tab; push-to-talk and click-to-talk work
//   VOICE_UNAVAILABLE   — No MediaDevices API (server-side render, old browser)
//
// Usage:
//   import { getVoiceCapability, isWakeWordSupported, VOICE_CAPS } from './voiceCapability.js'
//
//   if (isWakeWordSupported()) {
//     // Start wake-word detector (desktop only)
//   } else {
//     // Show push-to-talk UI
//   }

export const VOICE_CAPS = {
  WAKE_WORD_SUPPORTED: 'wake_word_supported',
  PUSH_TO_TALK_ONLY:   'push_to_talk_only',
  VOICE_UNAVAILABLE:   'voice_unavailable',
}

/**
 * Detect the runtime voice capability.
 * @returns {string} One of the VOICE_CAPS constants
 */
export function getVoiceCapability() {
  // No window at all (SSR, worker)
  if (typeof window === 'undefined') return VOICE_CAPS.VOICE_UNAVAILABLE

  // No MediaDevices API — no mic possible at all
  if (!navigator?.mediaDevices?.getUserMedia) return VOICE_CAPS.VOICE_UNAVAILABLE

  // Desktop shell with access to reliable wake-word detector
  // Currently no desktop shell exists; this gate exists for a future Electron build.
  // Set window.__FLOWMAP_DESKTOP__ = true in the Electron preload script.
  if (window.__FLOWMAP_DESKTOP__ || window.electronAPI) {
    return VOICE_CAPS.WAKE_WORD_SUPPORTED
  }

  // Plain browser tab — push-to-talk only
  return VOICE_CAPS.PUSH_TO_TALK_ONLY
}

/**
 * Returns true only when running in a desktop shell with wake-word support.
 * Always false in a normal browser tab.
 * @returns {boolean}
 */
export function isWakeWordSupported() {
  return getVoiceCapability() === VOICE_CAPS.WAKE_WORD_SUPPORTED
}
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd "C:\Users\JenoU\Desktop\FlowMap"
npx vitest run src/lib/voice/voiceCapability.test.js --reporter=verbose
```

Expected: all 6 tests PASS.

- [ ] **Step 5: Commit**

```bash
cd "C:\Users\JenoU\Desktop\FlowMap"
git add src/lib/voice/voiceCapability.js src/lib/voice/voiceCapability.test.js
git commit -m "feat(voice): add voiceCapability.js — environment detection for voice feature gating"
```

---

### Task 2: Replace `useWakeWord.js` with capability-gated no-op

**Files:**
- Replace: `src/lib/voice/useWakeWord.js`
- Replace: `src/lib/voice/useWakeWord.test.js`

The existing `useWakeWord.js` uses `SpeechRecognition` in continuous mode as an always-on wake detector. This is the rejected architecture (see spec). It must be replaced with a no-op that only activates in a desktop shell. The current app is browser-only, so this is always a no-op.

- [ ] **Step 1: Write the new tests**

Replace the entire contents of `src/lib/voice/useWakeWord.test.js`:

```javascript
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import useWakeWord from './useWakeWord.js'

// ── Helpers ──────────────────────────────────────────────────────────────────

function withoutDesktopShell(fn) {
  const hadDesktop = '__FLOWMAP_DESKTOP__' in window
  delete window.__FLOWMAP_DESKTOP__
  try { return fn() } finally {
    if (hadDesktop) window.__FLOWMAP_DESKTOP__ = true
  }
}

function withDesktopShell(fn) {
  window.__FLOWMAP_DESKTOP__ = true
  try { return fn() } finally { delete window.__FLOWMAP_DESKTOP__ }
}

// ── Browser-mode tests (always the case today) ───────────────────────────────

describe('useWakeWord — browser mode (no desktop shell)', () => {
  it('does not throw when enabled=false', () => {
    withoutDesktopShell(() => {
      expect(() => renderHook(() => useWakeWord({ enabled: false }))).not.toThrow()
    })
  })

  it('does not throw when enabled=true', () => {
    withoutDesktopShell(() => {
      expect(() => renderHook(() => useWakeWord({ enabled: true }))).not.toThrow()
    })
  })

  it('never starts SpeechRecognition even when enabled=true', () => {
    withoutDesktopShell(() => {
      const mockStart = vi.fn()
      const MockSpeech = vi.fn(() => ({ start: mockStart, stop: vi.fn() }))
      window.SpeechRecognition = MockSpeech
      renderHook(() => useWakeWord({ enabled: true }))
      expect(mockStart).not.toHaveBeenCalled()
      expect(MockSpeech).not.toHaveBeenCalled()
      delete window.SpeechRecognition
    })
  })

  it('never dispatches fm-wake-word events', () => {
    withoutDesktopShell(() => {
      const handler = vi.fn()
      window.addEventListener('fm-wake-word', handler)
      renderHook(() => useWakeWord({ enabled: true }))
      expect(handler).not.toHaveBeenCalled()
      window.removeEventListener('fm-wake-word', handler)
    })
  })

  it('does not start SpeechRecognition when SpeechRecognition API is available', () => {
    withoutDesktopShell(() => {
      // Even though the SpeechRecognition API exists, browser mode ignores it
      const mockStart = vi.fn()
      window.SpeechRecognition = vi.fn(() => ({ start: mockStart, stop: vi.fn() }))
      renderHook(() => useWakeWord({ enabled: true }))
      expect(mockStart).not.toHaveBeenCalled()
      delete window.SpeechRecognition
    })
  })
})

// ── Desktop-mode tests (future Electron build) ───────────────────────────────

describe('useWakeWord — desktop mode (future)', () => {
  it('does not throw when __FLOWMAP_DESKTOP__ is set and enabled=true', () => {
    withDesktopShell(() => {
      expect(() => renderHook(() => useWakeWord({ enabled: true }))).not.toThrow()
    })
  })

  it('does not throw when __FLOWMAP_DESKTOP__ is set and enabled=false', () => {
    withDesktopShell(() => {
      expect(() => renderHook(() => useWakeWord({ enabled: false }))).not.toThrow()
    })
  })
})
```

- [ ] **Step 2: Run the new tests to verify they fail**

```bash
cd "C:\Users\JenoU\Desktop\FlowMap"
npx vitest run src/lib/voice/useWakeWord.test.js --reporter=verbose
```

Expected: Several FAILs — the old implementation still starts `SpeechRecognition` when enabled, violating the new "never starts SpeechRecognition in browser mode" contract.

- [ ] **Step 3: Replace `src/lib/voice/useWakeWord.js`**

Replace the entire file with:

```javascript
// src/lib/voice/useWakeWord.js
// Wake-word detection hook with capability gating.
//
// !! ARCHITECTURE DECISION !!
// The previous implementation used Web Speech API in continuous mode as the
// wake-word detector. That design is REJECTED. Do not restore it.
// Reasons:
//   1. SpeechRecognition is not a dedicated wake-word engine.
//   2. Continuous browser speech recognition is unreliable for Alexa-style use.
//   3. Dual-mic-path handoff (SpeechRecognition → Whisper) is non-deterministic.
//
// Current behavior (browser mode, always):
//   - This hook is a no-op. Nothing listens for a wake word.
//   - The UI shows "Desktop only" for the wake-word toggle.
//   - Push-to-talk and click-to-talk continue to work unchanged.
//
// Future behavior (desktop shell):
//   - When window.__FLOWMAP_DESKTOP__ === true (set by Electron preload),
//     this hook will initialize a dedicated wake-word detector (e.g. Porcupine).
//   - The detector will emit 'fm-wake-word' CustomEvents, just like the old design.
//   - Only one audio pipeline will own the mic at a time (VoiceSessionController).

import { useEffect } from 'react'
import { isWakeWordSupported } from './voiceCapability.js'

/**
 * Wake-word detection hook.
 *
 * @param {{ enabled: boolean }} options
 */
export default function useWakeWord({ enabled }) {
  useEffect(() => {
    if (!enabled) return
    if (!isWakeWordSupported()) return

    // ── Desktop wake-word implementation (future Electron build) ──────────────
    // This branch is unreachable in the current browser-only build.
    // When a desktop shell is added:
    //   1. Import the wake-word detector here.
    //   2. Start it on a single long-lived MediaStream from VoiceSessionController.
    //   3. On detection, emit: window.dispatchEvent(new CustomEvent('fm-wake-word'))
    //   4. Stop the detector on cleanup.
    // See voiceCapability.js for how to signal desktop availability.

    return () => {
      // Cleanup placeholder — will stop detector when implemented.
    }
  }, [enabled])
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
cd "C:\Users\JenoU\Desktop\FlowMap"
npx vitest run src/lib/voice/useWakeWord.test.js --reporter=verbose
```

Expected: all 7 tests PASS.

- [ ] **Step 5: Verify the build still passes**

```bash
cd "C:\Users\JenoU\Desktop\FlowMap"
npm run build 2>&1 | tail -5
```

Expected: `✓ built in ...` with no errors.

- [ ] **Step 6: Commit**

```bash
cd "C:\Users\JenoU\Desktop\FlowMap"
git add src/lib/voice/useWakeWord.js src/lib/voice/useWakeWord.test.js
git commit -m "fix(voice): replace Web Speech API continuous wake-word detector with capability-gated no-op"
```

---

### Task 3: Update wake word toggle in `QuickChatLauncher.jsx`

**Files:**
- Modify: `src/components/flow/QuickChatLauncher.jsx`

The current toggle button fires `fm-wake-word-toggle` and shows an active violet state when enabled. Since wake word is not functional in browser mode, the button must communicate capability status instead of silently doing nothing when clicked.

Two changes:
1. Import `isWakeWordSupported` from `voiceCapability.js`
2. Replace the wake word `<button>` with a disabled chip that shows `"Desktop only"` when capability is not supported, or the existing toggle when it is.

- [ ] **Step 1: Read the current wake word button**

The relevant section is at approximately line 1034 in `src/components/flow/QuickChatLauncher.jsx`. Read lines 1020–1060 to confirm before editing:

```bash
grep -n "Wake word\|wakeWord\|fm-wake-word\|Radio" src/components/flow/QuickChatLauncher.jsx | head -20
```

- [ ] **Step 2: Add `isWakeWordSupported` import**

Find the existing import from `wakeWordConfig.js` at the top of the file:

```javascript
import { WAKE_WORD_CONFIG, setWakeWordEnabled } from '../../lib/voice/wakeWordConfig.js'
```

Add the voiceCapability import directly after it:

```javascript
import { isWakeWordSupported } from '../../lib/voice/voiceCapability.js'
```

- [ ] **Step 3: Replace the wake word button**

Find this block (around line 1034–1056):

```jsx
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
```

Replace it with:

```jsx
            {/* Wake word toggle — desktop only; shows capability status in browser */}
            {isWakeWordSupported() ? (
              <button
                type="button"
                onClick={() => {
                  const next = !wakeWordOn
                  setWakeWordEnabled(next)
                  setWakeWordOn(next)
                  window.dispatchEvent(new CustomEvent('fm-wake-word-toggle', { detail: next }))
                }}
                className={`relative p-1.5 rounded-md transition-colors ${
                  wakeWordOn
                    ? 'text-violet-400 hover:bg-violet-500/15'
                    : 'text-white/25 hover:text-white/50 hover:bg-white/[0.06]'
                }`}
                title={wakeWordOn ? 'Wake word ON — say "FlowAgent" to activate' : 'Wake word OFF — click to enable'}
                aria-label="Toggle wake word"
              >
                <Radio size={13} />
                {wakeWordOn && (
                  <span className="absolute bottom-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-violet-400" />
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled
                className="relative p-1.5 rounded-md text-white/15 cursor-not-allowed"
                title="Wake word: Desktop app only — use push-to-talk in browser"
                aria-label="Wake word (desktop only)"
              >
                <Radio size={13} />
              </button>
            )}
```

- [ ] **Step 4: Verify in the browser**

```bash
cd "C:\Users\JenoU\Desktop\FlowMap"
npm run dev
```

Open `http://localhost:5173/flow`. Open the QuickChatLauncher (click the bottom pill). Confirm:
- The `Radio` icon button is visible but dimmed (`text-white/15`)
- Hovering shows the tooltip "Wake word: Desktop app only — use push-to-talk in browser"
- The button cannot be clicked (disabled)
- Push-to-talk mic button still works normally

- [ ] **Step 5: Commit**

```bash
cd "C:\Users\JenoU\Desktop\FlowMap"
git add src/components/flow/QuickChatLauncher.jsx
git commit -m "ux(voice): show disabled 'Desktop only' wake word button in browser mode"
```

---

### Task 4: Add wake word section to `VoiceSettingsPanel.jsx`

**Files:**
- Modify: `src/components/chat/VoiceSettingsPanel.jsx`

The VoiceSettingsPanel currently shows voice preset and speed controls. Add a "Wake Word" section at the bottom that explains why it's unavailable in browser mode and what conditions would enable it.

- [ ] **Step 1: Add `isWakeWordSupported` import**

At the top of `src/components/chat/VoiceSettingsPanel.jsx`, add to the existing imports:

```javascript
import { isWakeWordSupported } from '../../lib/voice/voiceCapability.js'
```

The current last import line is:
```javascript
import { isWebSpeechSupported } from '../../lib/voice/webSpeechPlayer.js'
```

Add after it:
```javascript
import { isWakeWordSupported } from '../../lib/voice/voiceCapability.js'
```

- [ ] **Step 2: Add the Wake Word section before the closing `</div>`**

Find the closing structure of the panel (the last `</div>` that closes the outermost container div, after the Speed section):

```jsx
      </div>
    </div>
  )
}
```

Replace the final closing with:

```jsx
      </div>

      {/* Wake Word */}
      <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
        <div
          className="px-3.5 pt-2.5 pb-1 flex items-center justify-between"
        >
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'rgba(255,255,255,0.35)' }}
          >
            Wake Word
          </span>
          <span
            className="text-[10px] font-medium px-2 py-0.5 rounded-full"
            style={{
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.10)',
              color: 'rgba(255,255,255,0.30)',
            }}
          >
            {isWakeWordSupported() ? 'Enabled' : 'Desktop only'}
          </span>
        </div>
        <p className="px-3.5 pb-3 text-[11px] leading-relaxed" style={{ color: 'rgba(255,255,255,0.28)' }}>
          {isWakeWordSupported()
            ? 'Say "FlowAgent" to open the panel and start recording.'
            : 'Wake word requires the FlowAgent desktop app. Use the mic button or keyboard shortcut in browser.'}
        </p>
      </div>
    </div>
  )
}
```

- [ ] **Step 3: Verify in the browser**

```bash
npm run dev
```

Open `/chat`. Click the voice settings gear icon (if present in Composer). The panel should show a "Wake Word" section at the bottom with:
- Header: `WAKE WORD` (uppercase) + pill: `Desktop only`
- Body text: "Wake word requires the FlowAgent desktop app. Use the mic button or keyboard shortcut in browser."

- [ ] **Step 4: Build check**

```bash
cd "C:\Users\JenoU\Desktop\FlowMap"
npm run build 2>&1 | tail -5
```

Expected: `✓ built in ...` with no errors.

- [ ] **Step 5: Commit**

```bash
cd "C:\Users\JenoU\Desktop\FlowMap"
git add src/components/chat/VoiceSettingsPanel.jsx
git commit -m "ux(voice): add wake word section to VoiceSettingsPanel showing capability status"
```

---

### Self-Review Checklist

**Spec coverage:**

| Spec requirement | Task |
|-----------------|------|
| Do not use Web Speech API as wake-word detector | Task 2: useWakeWord.js is a no-op |
| Do not use SpeechRecognition continuous mode | Task 2: SpeechRecognition never started |
| Do not use transcript string matching as core detector | Task 2: no transcript matching |
| Do not use onend restart loops | Task 2: no restart loops |
| Only one controller owns mic lifecycle | No change needed — useMicTranscription.js already owns recording; old wake listener removed |
| Wake detection and recording do not compete for mic | Task 2: no wake detection at all in browser mode |
| Explicit capability gate before showing wake-word controls | Task 1: voiceCapability.js + isWakeWordSupported() |
| UI degrades to push-to-talk in browser mode | Task 3: toggle shows "Desktop only" (disabled) |
| Wake word control in Settings > Voice | Task 4: VoiceSettingsPanel wake word section |
| Clear status labels: "Wake word: Desktop only" | Task 3 title text + Task 4 pill |
| Default off | Unchanged — wakeWordConfig.js defaults to false |
| Permission state visible | Task 4: panel shows capability status |

**Spec items explicitly NOT in this plan (YAGNI — no desktop shell exists yet):**

- `VoiceSessionController` — useMicTranscription.js already handles recording; refactor deferred until desktop shell exists
- `WakeWordEngine` with Porcupine or similar — no detector library available; stub exists in useWakeWord.js comments
- `RecorderEngine` as separate class — existing stt.js/useMicTranscription.js continue working
- Voice lifecycle logging — deferred; not needed for browser-only Mode B
- `VoiceStatusIndicator.jsx` — existing QuickChatLauncher UI is sufficient for Mode B

**Placeholder scan:** No TBDs. All code blocks are complete and self-contained.

**Type consistency:** `isWakeWordSupported()` imported consistently from `../../lib/voice/voiceCapability.js` in both files that use it (paths adjusted for each file's location).

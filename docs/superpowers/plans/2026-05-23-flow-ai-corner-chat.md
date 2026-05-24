# Flow AI Corner Chat & Ask Flow AI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign `QuickChatLauncher` to be a clean text-first chat panel with a collapsible voice options menu, removing the inline "Voice response" and wake-word buttons and replacing them with a structured 4-mode voice settings dropdown, plus a Minimize action that preserves conversation context.

**Architecture:** All changes live in three files: a new `voiceSettings.js` singleton for hotkey persistence, a new `VoiceOptionsMenu.jsx` dropdown component, and surgical edits to `QuickChatLauncher.jsx`. No new routes or stores required — existing config singletons (`VOICE_CONFIG`, `WAKE_WORD_CONFIG`) are reused.

**Tech Stack:** React 18, lucide-react icons, localStorage-backed config singletons, `useMicTranscription` hook (existing), `isWakeWordSupported()` capability gate (existing).

---

## File Map

| Action | Path | Responsibility |
|---|---|---|
| **Create** | `src/lib/voice/voiceSettings.js` | `HOTKEY_CONFIG` singleton — tracks whether Ctrl+T is enabled |
| **Create** | `src/components/flow/VoiceOptionsMenu.jsx` | Dropdown with 4 voice modes + voice picker + TTS toggle |
| **Modify** | `src/components/flow/QuickChatLauncher.jsx` | Remove Voice/Radio buttons; add Minimize + VoiceOptionsMenu |

---

### Task 1: Create `voiceSettings.js` hotkey config

**Files:**
- Create: `src/lib/voice/voiceSettings.js`

- [ ] **Step 1: Write the failing test**

Create `src/lib/voice/voiceSettings.test.js`:

```js
import { HOTKEY_CONFIG, setHotkeyEnabled } from './voiceSettings.js'

describe('voiceSettings', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('defaults hotkey to enabled', () => {
    expect(HOTKEY_CONFIG.enabled).toBe(true)
  })

  it('setHotkeyEnabled(false) updates config', () => {
    setHotkeyEnabled(false)
    expect(HOTKEY_CONFIG.enabled).toBe(false)
  })

  it('setHotkeyEnabled persists to localStorage', () => {
    setHotkeyEnabled(false)
    expect(localStorage.getItem('flowmap.voice.hotkey')).toBe('false')
  })

  it('setHotkeyEnabled(true) re-enables', () => {
    setHotkeyEnabled(false)
    setHotkeyEnabled(true)
    expect(HOTKEY_CONFIG.enabled).toBe(true)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

```bash
cd /c/Users/JenoU/Desktop/FlowMap
npx vitest run src/lib/voice/voiceSettings.test.js
```

Expected: `FAIL — Cannot find module './voiceSettings.js'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/voice/voiceSettings.js`:

```js
// src/lib/voice/voiceSettings.js
// Hotkey transcription config. Same pattern as voiceConfig.js / wakeWordConfig.js.
// Ctrl+T mic trigger is on by default and can be toggled off in the voice menu.

const HOTKEY_KEY = 'flowmap.voice.hotkey'

function readBool(key) {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(key)
    return raw === null ? null : raw === 'true'
  } catch { return null }
}

export const HOTKEY_CONFIG = {
  // Default ON — Ctrl+T starts dictation. User can disable in Voice Options menu.
  enabled: readBool(HOTKEY_KEY) ?? true,
}

export function setHotkeyEnabled(enabled) {
  HOTKEY_CONFIG.enabled = !!enabled
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(HOTKEY_KEY, String(!!enabled))
    }
  } catch { /* runtime update still applies */ }
}
```

- [ ] **Step 4: Run to verify it passes**

```bash
npx vitest run src/lib/voice/voiceSettings.test.js
```

Expected: `PASS — 4 tests passed`

- [ ] **Step 5: Commit**

```bash
git add src/lib/voice/voiceSettings.js src/lib/voice/voiceSettings.test.js
git commit -m "feat(voice): add HOTKEY_CONFIG singleton for Ctrl+T persistence"
```

---

### Task 2: Create `VoiceOptionsMenu` component

**Files:**
- Create: `src/components/flow/VoiceOptionsMenu.jsx`

- [ ] **Step 1: Identify what this component renders**

The menu contains five rows:

| Row | Config source | Setter | Capability gate |
|---|---|---|---|
| Voice-activated flow | `WAKE_WORD_CONFIG.enabled` | `setWakeWordEnabled` + `fm-wake-word-toggle` event | `isWakeWordSupported()` |
| Mic transcription | always On | — | `speechSupported` prop |
| Keyboard hotkey (Ctrl+T) | `HOTKEY_CONFIG.enabled` | `setHotkeyEnabled` | always available |
| Voice playback | `VOICE_CONFIG.enabled` | `setVoiceEnabled` | always available |
| Voice selection | `VOICE_CONFIG.voiceId` | `setVoiceId` | shown when playback is On |

- [ ] **Step 2: Write the component**

Create `src/components/flow/VoiceOptionsMenu.jsx`:

```jsx
import { useEffect, useRef, useState } from 'react'
import { Check, Radio, Mic, Keyboard, Volume2, ChevronRight } from 'lucide-react'
import { VOICE_CONFIG, setVoiceEnabled, setVoiceId, VOICE_PRESETS } from '../../lib/voice/voiceConfig.js'
import { WAKE_WORD_CONFIG, setWakeWordEnabled } from '../../lib/voice/wakeWordConfig.js'
import { HOTKEY_CONFIG, setHotkeyEnabled } from '../../lib/voice/voiceSettings.js'
import { isWakeWordSupported } from '../../lib/voice/voiceCapability.js'
import { stopVoice } from '../../lib/voice/player.js'

// ── Small helper row ────────────────────────────────────────────────────────────

function MenuRow({ icon: Icon, label, status, active, disabled, unavailable, onClick, children }) {
  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={disabled || unavailable ? undefined : onClick}
        className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors rounded-lg ${
          unavailable ? 'opacity-40 cursor-not-allowed' :
          disabled    ? 'opacity-40 cursor-not-allowed' :
          'hover:bg-white/[0.06] cursor-pointer'
        }`}
      >
        <Icon size={13} className={active && !unavailable ? 'text-violet-400' : 'text-white/35'} />
        <span className="flex-1 text-[12px] text-white/80">{label}</span>
        <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${
          unavailable ? 'text-white/25' :
          active      ? 'text-violet-300 bg-violet-500/15' :
                        'text-white/25'
        }`}>
          {unavailable ? 'Unavailable' : active ? 'On' : 'Off'}
        </span>
      </button>
      {children}
    </div>
  )
}

// ── Main menu ────────────────────────────────────────────────────────────────────

export default function VoiceOptionsMenu({ open, onClose, speechSupported }) {
  const menuRef = useRef(null)

  // Local mirror of config values so toggling re-renders the menu
  const [wakeOn,    setWakeOn   ] = useState(WAKE_WORD_CONFIG.enabled)
  const [hotkeyOn,  setHotkeyOn ] = useState(HOTKEY_CONFIG.enabled)
  const [voiceOn,   setVoiceOnL ] = useState(VOICE_CONFIG.enabled)
  const [voiceId,   setVoiceIdL ] = useState(VOICE_CONFIG.voiceId)
  const [showVoicePicker, setShowVoicePicker] = useState(false)

  const wakeSupported = isWakeWordSupported()

  // Close on outside click
  useEffect(() => {
    if (!open) return
    function onDoc(e) {
      if (!menuRef.current?.contains(e.target)) onClose()
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open, onClose])

  if (!open) return null

  function toggleWake() {
    const next = !wakeOn
    setWakeOn(next)
    setWakeWordEnabled(next)
    window.dispatchEvent(new CustomEvent('fm-wake-word-toggle', { detail: next }))
  }

  function toggleHotkey() {
    const next = !hotkeyOn
    setHotkeyOn(next)
    setHotkeyEnabled(next)
  }

  function toggleVoice() {
    const next = !voiceOn
    setVoiceOnL(next)
    setVoiceEnabled(next)
    if (!next) stopVoice()
    if (next) setShowVoicePicker(true)
  }

  function pickVoice(id) {
    setVoiceIdL(id)
    setVoiceId(id)
  }

  const hasAnyActive = (wakeOn && wakeSupported) || hotkeyOn || voiceOn

  return (
    <div
      ref={menuRef}
      className="absolute right-0 top-full mt-1 z-[100] w-[260px] rounded-xl border border-white/[0.10] py-1.5 overflow-hidden"
      style={{
        background:
          'linear-gradient(160deg, rgba(15,17,28,0.98) 0%, rgba(8,10,18,0.99) 100%)',
        backdropFilter: 'blur(40px) saturate(180%)',
        WebkitBackdropFilter: 'blur(40px) saturate(180%)',
        boxShadow:
          '0 16px 48px rgba(0,0,0,0.60),' +
          'inset 0 1px 0 rgba(255,255,255,0.07)',
      }}
    >
      {/* Menu title */}
      <p className="px-3 pb-1.5 pt-0.5 text-[10px] uppercase tracking-wider text-white/25 font-medium">
        Voice options
      </p>

      <div className="flex flex-col gap-0.5 px-1.5">
        {/* 1. Voice-activated conversational flow */}
        <MenuRow
          icon={Radio}
          label="Voice-activated flow"
          active={wakeOn && wakeSupported}
          unavailable={!wakeSupported}
          onClick={toggleWake}
        />

        {/* 2. Mic button transcription */}
        <MenuRow
          icon={Mic}
          label="Mic transcription"
          active={!!speechSupported}
          disabled={!speechSupported}
        />

        {/* 3. Keyboard hotkey (Ctrl+T) */}
        <MenuRow
          icon={Keyboard}
          label="Keyboard hotkey (Ctrl+T)"
          active={hotkeyOn}
          onClick={toggleHotkey}
        />

        {/* Divider */}
        <div className="my-1 border-t border-white/[0.06]" />

        {/* 4. Voice playback */}
        <MenuRow
          icon={Volume2}
          label="Voice playback"
          active={voiceOn}
          onClick={toggleVoice}
        >
          {/* Voice picker — shown when playback is on */}
          {voiceOn && (
            <div className="ml-7 mt-0.5 mb-1 flex flex-col gap-0.5">
              {VOICE_PRESETS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => pickVoice(v.id)}
                  className={`flex items-center gap-2 px-2 py-1 rounded-md text-[11px] transition-colors hover:bg-white/[0.06] ${
                    voiceId === v.id ? 'text-violet-300' : 'text-white/50'
                  }`}
                >
                  <Check size={10} className={voiceId === v.id ? 'opacity-100' : 'opacity-0'} />
                  <span className="font-medium">{v.label}</span>
                  <span className="text-white/25">{v.desc}</span>
                </button>
              ))}
            </div>
          )}
        </MenuRow>
      </div>
    </div>
  )
}
```

- [ ] **Step 3: Verify the file renders without errors**

Open the browser console after the next step. Verify no import errors from VoiceOptionsMenu.

- [ ] **Step 4: Commit**

```bash
git add src/components/flow/VoiceOptionsMenu.jsx
git commit -m "feat(voice): add VoiceOptionsMenu dropdown with 4-mode voice settings"
```

---

### Task 3: Update `QuickChatLauncher` — remove Voice/Radio buttons, add Minimize + VoiceOptionsMenu

**Files:**
- Modify: `src/components/flow/QuickChatLauncher.jsx`

This task is a series of surgical edits. Each sub-step is a focused change.

#### Sub-step A: Update imports

- [ ] **Step A1: Remove `Volume2, VolumeX, Radio`; add `Settings2, Minus`**

In `QuickChatLauncher.jsx` line 2, replace:

```js
import { Sparkles, Send, X, Loader2, Mic, MicOff, Square, ChevronDown, Check, PanelRight, Minimize2, Zap, Hash, Volume2, VolumeX, Radio } from 'lucide-react'
```

With:

```js
import { Sparkles, Send, X, Loader2, Mic, MicOff, Square, ChevronDown, Check, PanelRight, Minimize2, Zap, Hash, Settings2 } from 'lucide-react'
```

- [ ] **Step A2: Add new imports below the existing imports block (after line 20)**

After the `import ToolMentionPicker ...` line, add:

```js
import VoiceOptionsMenu from './VoiceOptionsMenu.jsx'
import { HOTKEY_CONFIG } from '../../lib/voice/voiceSettings.js'
```

#### Sub-step B: Remove stale state, add new state

- [ ] **Step B1: Remove `voiceOn` state (line ~42)**

Remove this line:

```js
  const [voiceOn, setVoiceOn] = useState(VOICE_CONFIG.enabled)
```

- [ ] **Step B2: Remove `wakeWordOn` state (line ~43)**

Remove this line:

```js
  const [wakeWordOn, setWakeWordOn] = useState(WAKE_WORD_CONFIG.enabled)
```

- [ ] **Step B3: Add `voiceMenuOpen` state and `voiceMenuRef` after the `panelMode` state**

Find the line:

```js
  const [panelMode, setPanelMode] = useState('floating') // 'floating' | 'side'
```

After it, add:

```js
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false)
  const voiceMenuAnchorRef = useRef(null)
```

#### Sub-step C: Add `minimize` function, update `close`

- [ ] **Step C1: Add `minimize()` beside the existing `close()` function**

Find:

```js
  function close() {
    reset()
    setOpen(false)
  }
```

Replace with:

```js
  function minimize() {
    // Collapse to launcher without clearing the conversation thread.
    if (listening) cancelMic()
    setOpen(false)
  }

  function close() {
    reset()
    setOpen(false)
  }
```

#### Sub-step D: Gate Ctrl+T on `HOTKEY_CONFIG.enabled`

- [ ] **Step D1: Add hotkey gate inside the existing keyboard handler**

Find:

```js
      if (e.key === 't' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        if (!open) {
```

Replace with:

```js
      if (e.key === 't' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        if (!HOTKEY_CONFIG.enabled) return
        if (!open) {
```

#### Sub-step E: Add Minimize + VoiceOptionsMenu to the header

- [ ] **Step E1: Replace the header `<span className="ml-auto ...">` block**

Find this block (inside the `<header>` element):

```jsx
        <span className="ml-auto inline-flex items-center gap-1">
          {messages.length > 0 ? (
            <button
              onClick={reset}
              className="text-[11px] text-white/50 hover:text-white px-2 py-1 rounded-lg hover:bg-white/[0.06]"
              title="Clear this thread"
            >
              Clear
            </button>
          ) : null}
          <button
            onClick={() => setPanelMode(isSide ? 'floating' : 'side')}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08]"
            aria-label={isSide ? 'Float panel' : 'Dock to side'}
            title={isSide ? 'Float panel' : 'Dock to side panel'}
          >
            {isSide ? <Minimize2 size={14} /> : <PanelRight size={14} />}
          </button>
          <button
            onClick={close}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08]"
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </span>
```

Replace with:

```jsx
        <span className="ml-auto inline-flex items-center gap-1 relative">
          {messages.length > 0 ? (
            <button
              onClick={reset}
              className="text-[11px] text-white/50 hover:text-white px-2 py-1 rounded-lg hover:bg-white/[0.06]"
              title="Clear this thread"
            >
              Clear
            </button>
          ) : null}
          {/* Voice options menu trigger */}
          <div ref={voiceMenuAnchorRef} className="relative">
            <button
              ref={voiceMenuAnchorRef}
              type="button"
              onClick={() => setVoiceMenuOpen((v) => !v)}
              className={`p-1.5 rounded-lg transition-colors ${
                voiceMenuOpen
                  ? 'text-violet-300 bg-violet-500/15'
                  : 'text-white/60 hover:text-white hover:bg-white/[0.08]'
              }`}
              aria-label="Voice options"
              title="Voice options"
            >
              <Settings2 size={14} />
            </button>
            <VoiceOptionsMenu
              open={voiceMenuOpen}
              onClose={() => setVoiceMenuOpen(false)}
              speechSupported={speechSupported}
            />
          </div>
          <button
            onClick={() => setPanelMode(isSide ? 'floating' : 'side')}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08]"
            aria-label={isSide ? 'Float panel' : 'Dock to side'}
            title={isSide ? 'Float panel' : 'Dock to side panel'}
          >
            {isSide ? <Minimize2 size={14} /> : <PanelRight size={14} />}
          </button>
          {/* Minimize — collapses panel, preserves thread */}
          {!isSide && (
            <button
              onClick={minimize}
              className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08]"
              aria-label="Minimize"
              title="Minimize (preserves conversation)"
            >
              <Minimize2 size={14} />
            </button>
          )}
          {/* Close — fully closes and clears the thread */}
          <button
            onClick={close}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08]"
            aria-label="Close and clear"
            title="Close and clear thread"
          >
            <X size={14} />
          </button>
        </span>
```

#### Sub-step F: Remove Voice response and Radio buttons from the footer

- [ ] **Step F1: Remove the Voice on/off button block**

Find and remove this entire button block (inside the right-side `<div className="flex items-center gap-1">`):

```jsx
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
```

- [ ] **Step F2: Remove the Wake word toggle block**

Find and remove this entire conditional block (the one with `isWakeWordSupported() ?`):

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

#### Sub-step G: Update empty state placeholder text

- [ ] **Step G1: Remove the stale "Voice responses" reference from the placeholder paragraph**

Find:

```jsx
          <p className="text-[13px] text-white/45">
            Ask anything about your topics, documents, or memory. Replies use the same retrieval as the main chat — and will speak aloud if Voice responses is on.
          </p>
```

Replace with:

```jsx
          <p className="text-[13px] text-white/45">
            Ask anything about your topics, documents, or memory. Use voice via the mic button, or Ctrl+T to dictate.
          </p>
```

#### Sub-step H: Remove now-unused imports from `QuickChatLauncher`

- [ ] **Step H1: Remove stale voice singleton imports no longer used directly in the component**

Find:

```js
import { VOICE_CONFIG, setVoiceEnabled } from '../../lib/voice/voiceConfig.js'
import { WAKE_WORD_CONFIG, setWakeWordEnabled } from '../../lib/voice/wakeWordConfig.js'
import { isWakeWordSupported } from '../../lib/voice/voiceCapability.js'
import { playTtsForReply, stopVoice, subscribeVoicePlaying, unlockAudio } from '../../lib/voice/player.js'
```

Replace with (`VOICE_CONFIG` and `stopVoice` still needed for `send()` and `stopAll()`):

```js
import { VOICE_CONFIG } from '../../lib/voice/voiceConfig.js'
import { playTtsForReply, stopVoice, subscribeVoicePlaying, unlockAudio } from '../../lib/voice/player.js'
```

> Note: `WAKE_WORD_CONFIG`, `setWakeWordEnabled`, `isWakeWordSupported`, and `setVoiceEnabled` are now only used inside `VoiceOptionsMenu.jsx`. This is the correct boundary — the launcher no longer directly manages those settings.

- [ ] **Step I: Verify the component compiles — check browser console for errors**

Start the dev server if not already running:

```bash
npm run dev
```

Open the FlowMap page. Verify:
- The launcher button appears in the bottom-right corner
- Clicking opens the panel
- `Settings2` icon appears in the header
- Clicking Settings2 opens the voice options dropdown
- Minimize (chevron-down style) button collapses panel but conversation is preserved on re-open
- X button clears and closes
- The footer no longer shows Volume2 or Radio icons
- Mic button still works for transcription
- Ctrl+T still triggers dictation (can be toggled off in the voice menu)

- [ ] **Step J: Commit**

```bash
git add src/components/flow/QuickChatLauncher.jsx
git commit -m "feat(chat): remove Voice response/Radio buttons, add Minimize + VoiceOptionsMenu"
```

---

### Task 4: Wire `hasAnyActive` dot indicator on the voice menu button

**Files:**
- Modify: `src/components/flow/QuickChatLauncher.jsx`
- Modify: `src/components/flow/VoiceOptionsMenu.jsx`

The PRD requires a visible indicator when any voice mode is active (FR7). The `Settings2` button should show a small dot when wake word, hotkey, or voice playback is on.

- [ ] **Step 1: Export active-status helper from `VoiceOptionsMenu.jsx`**

Add this to the bottom of `VoiceOptionsMenu.jsx` (above the `export default`):

```js
/**
 * Returns true if any voice mode is currently active.
 * Used by QuickChatLauncher to show a dot on the voice menu trigger.
 */
export function hasActiveVoiceMode() {
  return (
    (WAKE_WORD_CONFIG.enabled && isWakeWordSupported()) ||
    HOTKEY_CONFIG.enabled ||
    VOICE_CONFIG.enabled
  )
}
```

- [ ] **Step 2: Import and use `hasActiveVoiceMode` in QuickChatLauncher**

At the top of `QuickChatLauncher.jsx`, update the VoiceOptionsMenu import:

```js
import VoiceOptionsMenu, { hasActiveVoiceMode } from './VoiceOptionsMenu.jsx'
```

- [ ] **Step 3: Add the indicator dot to the voice menu trigger button**

Find the voice menu trigger button (Settings2 icon) added in Task 3, Sub-step E. Replace:

```jsx
            <button
              ref={voiceMenuAnchorRef}
              type="button"
              onClick={() => setVoiceMenuOpen((v) => !v)}
              className={`p-1.5 rounded-lg transition-colors ${
                voiceMenuOpen
                  ? 'text-violet-300 bg-violet-500/15'
                  : 'text-white/60 hover:text-white hover:bg-white/[0.08]'
              }`}
              aria-label="Voice options"
              title="Voice options"
            >
              <Settings2 size={14} />
            </button>
```

With:

```jsx
            <button
              ref={voiceMenuAnchorRef}
              type="button"
              onClick={() => setVoiceMenuOpen((v) => !v)}
              className={`relative p-1.5 rounded-lg transition-colors ${
                voiceMenuOpen
                  ? 'text-violet-300 bg-violet-500/15'
                  : 'text-white/60 hover:text-white hover:bg-white/[0.08]'
              }`}
              aria-label="Voice options"
              title="Voice options"
            >
              <Settings2 size={14} />
              {hasActiveVoiceMode() && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-violet-400" />
              )}
            </button>
```

- [ ] **Step 4: Verify indicator appears when any mode is on**

In the browser: open voice menu → enable "Keyboard hotkey" → close menu. Verify the Settings2 button now shows a small violet dot.

- [ ] **Step 5: Commit**

```bash
git add src/components/flow/VoiceOptionsMenu.jsx src/components/flow/QuickChatLauncher.jsx
git commit -m "feat(voice): add active-mode dot indicator on voice options trigger"
```

---

### Task 5: Add transcription status badges to composer (FR7 — explicit states)

**Files:**
- Modify: `src/components/flow/QuickChatLauncher.jsx`

The PRD defines four required transcription states: Listening, Transcribing, Ready to send, Transcription failed. The existing status bar covers the first two and errors. "Ready to send" is the normal idle state. No changes needed for that — the text field with content implies ready-to-send. The only state not yet covered is "Transcription failed" with a retry affordance.

- [ ] **Step 1: Update the mic error display to show a retry option**

Find the existing mic error display in the footer:

```jsx
        {micError ? (
          <p className="text-[11px] text-amber-300/80 px-1">{micError}</p>
        ) : null}
```

Replace with:

```jsx
        {micError ? (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.07]">
            <span className="text-[11px] text-amber-300/80 leading-relaxed">{micError}</span>
            <button
              type="button"
              onClick={() => { toggleMic() }}
              className="text-[10px] text-amber-300/60 hover:text-amber-300/90 flex-shrink-0 underline"
            >
              Retry
            </button>
          </div>
        ) : null}
```

- [ ] **Step 2: Update the "Transcribing" label to say "Transcription failed" on error in the status bar**

The existing status bar in `QuickChatLauncher.jsx` shows `Listening` or `Transcribing`. When `micError` is non-null and both `listening` and `transcribing` are false, the status is "failed" — already handled by the step above. Verify visually in browser.

- [ ] **Step 3: Commit**

```bash
git add src/components/flow/QuickChatLauncher.jsx
git commit -m "feat(chat): improve transcription error display with retry action"
```

---

## Self-Review

### Spec coverage check

| PRD requirement | Covered by |
|---|---|
| FR1: Round launcher persists | Existing, unchanged |
| FR2: Click opens panel with focus | Existing, unchanged |
| FR3: Text-first prompting | Existing, unchanged |
| FR4: Voice transcription retained | Mic button + Ctrl+T kept in Tasks 3+4 |
| FR5: Remove "Voice response" from panel | Task 3 Sub-steps F + G |
| FR6: Voice options menu with 4 items | Task 2 + Task 3 Sub-step E |
| FR7: Visible indicators (mode + listening/transcribing) | Task 4 (dot) + existing status bar + Task 5 (error) |
| FR8: Minimize and reopen | Task 3 Sub-step C (minimize fn) + Sub-step E (Minimize btn) |
| FR9: Fast response UX | Existing loading state, unchanged |
| FR10: Capability gating for conversational mode | `isWakeWordSupported()` in VoiceOptionsMenu, Task 2 |

### Placeholder scan

- All code blocks are complete and self-contained.
- No "TBD" or "add validation" phrases.
- Types and prop names are consistent across tasks (`speechSupported`, `voiceMenuOpen`, `voiceMenuAnchorRef`).

### Type consistency check

- `toggleMic` — defined in `useMicTranscription`, used in Task 5 ✓
- `speechSupported` — returned from `useMicTranscription`, passed as prop to `VoiceOptionsMenu` ✓
- `hasActiveVoiceMode` — exported from `VoiceOptionsMenu.jsx`, imported in `QuickChatLauncher.jsx` ✓
- `HOTKEY_CONFIG` — defined in `voiceSettings.js`, used in `VoiceOptionsMenu.jsx` and `QuickChatLauncher.jsx` ✓

# FlowAgent Wake Word Design

**Date:** 2026-05-22
**Status:** Approved

## Goal

Say "FlowAgent" anywhere in FlowAgent → the Ask Flow.AI panel opens and Whisper immediately starts recording, hands-free — exactly like Alexa.

## User Experience

1. User is on any page. Mic permission already granted from a previous session.
2. User says "FlowAgent".
3. Panel opens + Whisper mic starts automatically (same as Ctrl+T today).
4. User speaks their question without pressing anything.
5. Question is transcribed and submitted.

Wake word detection can be toggled on/off via a button in the QuickChatLauncher toolbar (next to the existing Voice responses toggle). Default: **off** (opt-in).

## Approach

**Web Speech API** in continuous background mode detects the wake word. When detected, it dispatches a `fm-wake-word` DOM event. QuickChatLauncher catches the event and opens the panel with `pendingMicRef.current = true` — which is the exact same path that `Ctrl+T` uses today. This means zero new recording logic; only the trigger is new.

Web Speech API is chosen over alternatives because:
- Zero dependencies — built into Chrome
- Runs entirely client-side, no server load
- "FlowAgent" is phonetically distinctive (low false-positive rate)
- Handles background listening lifecycle natively

Limitation: not available in Firefox or non-Chromium browsers. The hook detects support and silently disables in those environments.

## File Map

| File | Status | Responsibility |
|------|--------|---------------|
| `src/lib/voice/wakeWordConfig.js` | **Create** | `WAKE_WORD_CONFIG` runtime object + `setWakeWordEnabled()` + localStorage persistence. Mirrors `voiceConfig.js` pattern exactly. |
| `src/lib/voice/useWakeWord.js` | **Create** | React hook: owns `SpeechRecognition` lifecycle, detects "flowagent", dispatches `fm-wake-word` event, auto-restarts on `onend`, stops on error/unmount. |
| `src/App.jsx` | **Modify** | Import `useWakeWord` + `WAKE_WORD_CONFIG`. Render `<WakeWordListener />` helper component (null-render hook) inside the app shell — always mounted, even when QuickChatLauncher is closed. |
| `src/components/flow/QuickChatLauncher.jsx` | **Modify** | (1) Add `fm-wake-word` event listener → `pendingMicRef.current = true; setOpen(true)`. (2) Add `wakeWordOn` state + toggle button in toolbar (next to Volume2/VolumeX). |

## Data Flow

```
useWakeWord (always mounted in App)
  → SpeechRecognition { continuous: true, interimResults: true, lang: 'en-US' }
  → onresult: normalize transcript → search for "flowagent"
  → match + cooldown clear → dispatchEvent(new CustomEvent('fm-wake-word'))

QuickChatLauncher (useEffect, [])
  → window.addEventListener('fm-wake-word', handler)
  → handler: if (open) return  // panel already open — ignore
  → pendingMicRef.current = true
  → setOpen(true)

QuickChatLauncher (existing useEffect, [open])
  → if (!open || !pendingMicRef.current) return
  → pendingMicRef.current = false
  → setTimeout(startMic, 150)   ← Whisper recording begins
```

## useWakeWord Hook Spec

```js
// src/lib/voice/useWakeWord.js
export default function useWakeWord({ enabled }) {
  // 1. Check support: 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window
  // 2. If !supported || !enabled → return (no-op)
  // 3. Create recognition = new (window.SpeechRecognition || window.webkitSpeechRecognition)()
  //    recognition.continuous      = true
  //    recognition.interimResults  = true
  //    recognition.lang            = 'en-US'
  // 4. cooldownRef = useRef(false)  — 3s debounce after fire
  // 5. errorRef = useRef(false)     — set on 'not-allowed'; stops restart loop
  //
  // recognition.onresult = (event) => {
  //   for each result in event.results:
  //     transcript = result[0].transcript.toLowerCase().replace(/\s+/g, '')
  //     if transcript.includes('flowagent') && !cooldownRef.current:
  //       cooldownRef.current = true
  //       setTimeout(() => cooldownRef.current = false, 3000)
  //       dispatchEvent(new CustomEvent('fm-wake-word'))
  //       break
  // }
  //
  // recognition.onerror = (e) => {
  //   if (e.error === 'not-allowed') { errorRef.current = true }
  //   // other errors: Chrome will fire onend → handler restarts
  // }
  //
  // recognition.onend = () => {
  //   if (enabled && !errorRef.current) recognition.start()  // auto-restart
  // }
  //
  // recognition.start()
  // return () => { recognition.onend = null; recognition.stop() }  // cleanup
}
```

## wakeWordConfig.js Spec

Mirrors `voiceConfig.js` exactly:

```js
const WAKE_WORD_KEY = 'flowagent.voice.wakeWord'

export const WAKE_WORD_CONFIG = {
  enabled: readBoolOverride(WAKE_WORD_KEY) ?? false,  // opt-in default
}

export function setWakeWordEnabled(enabled) {
  WAKE_WORD_CONFIG.enabled = !!enabled
  localStorage.setItem(WAKE_WORD_KEY, String(!!enabled))
}
```

## App.jsx Changes

Add a null-render component that mounts the hook at root level (mirrors `IngestionWorker` / `MemoryIndexUpdater` pattern). This keeps wake word listening alive even when the panel is closed.

```jsx
function WakeWordListener() {
  const [enabled, setEnabled] = useState(WAKE_WORD_CONFIG.enabled)
  useEffect(() => {
    const handler = (e) => setEnabled(e.detail)
    window.addEventListener('fm-wake-word-toggle', handler)
    return () => window.removeEventListener('fm-wake-word-toggle', handler)
  }, [])
  useWakeWord({ enabled })
  return null
}
```

`WakeWordListener` listens for `fm-wake-word-toggle` custom events to re-render when the user flips the gear toggle inside QuickChatLauncher. `QuickChatLauncher` fires the event on toggle and also calls `setWakeWordEnabled(next)` for localStorage persistence. No props need to cross the App→QuickChatLauncher boundary.

## QuickChatLauncher Changes

**State:**
```jsx
const [wakeWordOn, setWakeWordOn] = useState(WAKE_WORD_CONFIG.enabled)
```

**fm-wake-word listener** (add to existing event-listener useEffect block):
```jsx
function handleWakeWord() {
  if (open) return  // already open
  pendingMicRef.current = true
  setOpen(true)
}
window.addEventListener('fm-wake-word', handleWakeWord)
return () => window.removeEventListener('fm-wake-word', handleWakeWord)
```

**Toggle button** (add next to Volume2/VolumeX button in toolbar):
```jsx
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
  title={wakeWordOn ? 'Wake word ON — say "FlowAgent" to open' : 'Wake word OFF'}
>
  <Mic size={13} />
  {wakeWordOn && (
    <span className="absolute bottom-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-violet-400" />
  )}
</button>
```

## Error Handling

| Error | Behaviour |
|-------|-----------|
| SpeechRecognition not supported (Firefox) | Hook returns early; toggle button grayed out with tooltip "Wake word requires Chrome" |
| Mic permission denied (`not-allowed`) | `errorRef.current = true`; auto-restart loop stops; toggle shows error color |
| Network error | Chrome fires `onend` → auto-restart handles it |
| Panel already open | `handleWakeWord` checks `open` ref and returns early |
| Rapid re-trigger | 3s cooldown on `cooldownRef` prevents double-fire |

## Not In Scope

- Custom wake word (always "FlowAgent")
- Multi-language detection
- Wake word confirmation sound
- Firefox support

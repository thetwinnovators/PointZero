# FlowAgent Voice Audit — ElevenLabs TTS + Whisper Transcription

**Date:** 2026-05-24
**Branch audited:** `master`
**Files read in full:**
- `vite-plugin-elevenlabs.js`
- `vite.config.js`
- `src/lib/voice/elevenLabsConfig.js`
- `src/lib/voice/voiceConfig.js`
- `src/lib/voice/player.js`
- `src/lib/voice/stt.js`
- `src/lib/voice/useMicTranscription.js`
- `src/lib/voice/conversationalVoice.js`
- `src/components/chat/VoiceSettingsPanel.jsx`
- `src/components/settings/ApiKeyCards.jsx`
- `src/lib/credentials/validateOnSave.js`

Every finding below is grounded in real file + line numbers.

---

## TL;DR — What's broken and why

| # | Severity | Symptom | Root cause |
|---|---|---|---|
| **V-1** | **Critical** | Whisper transcription fails — `502/503` or "Whisper container unreachable" | Whisper Docker container at `:9000` not running (or proxy can't reach it) |
| **V-2** | **Critical** | ElevenLabs TTS silently does nothing when API key is set in **localStorage** only and `/api/tts` proxy path is used | `player.js` lines 93-96 do NOT forward `apiKey` in the request body, so the Vite plugin's fallback path (`body.apiKey`) never receives it |
| **V-3** | **Major** | Voice features look enabled but make no sound — toggle on, nothing happens | `VOICE_CONFIG.enabled` is checked nowhere in `playTtsForReply`. It's a UI-only flag; the player runs whenever it's called |
| **V-4** | **Major** | TTS works for some replies, fails for others | Default `eleven_flash_v2_5` may not support `voice_settings.speed` / certain voice IDs on free tier |
| **V-5** | **Major** | First TTS playback after page load fails with no error | Browser autoplay policy — `new Audio(url)` needs a prior user gesture; `unlockAudio()` exists but isn't always called |
| **V-6** | **Major** | Mic transcription sometimes returns the word "you" | Whisper hallucination on near-silent audio; partially guarded but breaks Web Speech fallback chain |
| **V-7** | **Moderate** | Conversational mode never speaks — gets stuck in `thinking` | `conversationalVoice.js` `_sendMessage` requires `onSend` to call `onToken`/`onStreamEnd`, but Chat handler may not wire those |
| **V-8** | **Moderate** | "Voice responses" toggle works but UI shows ElevenLabs as connected even when key validation fails | `Connections` card calls `setElevenKey` only after `validateBeforeSave`, but if user opened `VoiceSettingsPanel` first with stale key, the panel shows green |
| **V-9** | **Minor** | TTS in Brave/Safari occasionally fails | Direct browser→ElevenLabs path uses `xi-api-key` header; some browsers strip non-CORS-safelisted headers |
| **V-10** | **Minor** | Mic permission denied error is shown forever even after user grants permission | `error` state isn't cleared on next `startMic` until manually retried |

The two **critical** items (V-1, V-2) are the most likely culprits for "transcription not working" and "ElevenLabs not working" specifically. Walk through their **Quick Diagnostic** sections first.

---

## V-1 — Whisper container not running (or unreachable through proxy)

**Files involved:**
- `src/lib/voice/stt.js` lines 22-27 — proxy URLs `/api/stt/asr` and `/api/stt-fast/asr`
- `vite.config.js` lines 68-78 — proxy targets `http://127.0.0.1:9000`
- `src/lib/voice/useMicTranscription.js` lines 125-130 — error mapping `502/503 → "Whisper container unreachable"`

### Why it's failing

The frontend doesn't run Whisper itself — it expects a **separate Docker container** listening on port 9000. The Vite proxy forwards `/api/stt-fast/asr` and `/api/stt/asr` to that container. If the container isn't running, every transcription attempt returns 502 from the Vite proxy, then the hook surfaces:

> "Whisper container unreachable. Is it running on :9000?"

The setup instructions are inline in `src/lib/voice/stt.js` lines 5-9 but easy to miss.

### Quick diagnostic (do this first)

```bash
# 1. Check if Whisper container is running
docker ps | grep whisper

# 2. If not listed, check if it exists but stopped
docker ps -a | grep whisper

# 3. Test the endpoint directly
curl -X POST -F "audio_file=@some.wav" \
  "http://127.0.0.1:9000/asr?task=transcribe&output=json&language=en"
# Expect: JSON with { text, segments, language } — or connection refused
```

### Fix — start Whisper

If the container has never been created:

```bash
# GPU version (if you have NVIDIA drivers + docker GPU support)
docker run -d --name whisper --gpus all -p 9000:9000 \
  -e ASR_MODEL=base.en -e ASR_ENGINE=faster_whisper \
  onerahmet/openai-whisper-asr-webservice:latest-gpu

# CPU version (works on any machine, slower)
docker run -d --name whisper -p 9000:9000 \
  -e ASR_MODEL=base.en -e ASR_ENGINE=faster_whisper \
  onerahmet/openai-whisper-asr-webservice:latest
```

If the container exists but is stopped:

```bash
docker start whisper
docker logs -f whisper   # confirm it's serving
```

After it's running, **fully restart `vite dev`** so the proxy reconnects.

### Code improvement — clearer "container not running" UX

`src/lib/voice/useMicTranscription.js` line 125 currently shows a useful error. Two improvements:

1. **Probe on app load**, not on first use. Show a one-time toast: "Whisper STT container isn't running — voice-to-text will fall back to browser Web Speech (Google-routed)." Add to `App.jsx` startup:

   ```js
   useEffect(() => {
     fetch('/api/stt-fast/asr', { method: 'HEAD' })
       .then(r => { if (r.status >= 500) showSttOfflineToast() })
       .catch(() => showSttOfflineToast())
   }, [])
   ```

2. **Auto-fall-back to Web Speech** when Whisper is 502. Right now the hook uses Web Speech as a *preview* (line 91 — `_startPreviewRecognizer`) but if Whisper fails it resets the draft (line 134 — `setDraft(baseTextRef.current)`), discarding the Web Speech result. Don't discard it:

   ```js
   } catch (err) {
     // Keep the Web Speech preview that's already in the draft.
     // Only show error; don't blow away the text.
     const msg = err?.status === 502 || err?.status === 503
       ? 'Whisper unavailable — using browser STT as fallback.'
       : `Transcription failed: ${err?.message || err}`
     setError(msg)
   }
   ```

---

## V-2 — ElevenLabs API key in localStorage doesn't reach the Vite plugin proxy

**Files involved:**
- `src/lib/voice/player.js` lines 77-99 — main TTS path
- `vite-plugin-elevenlabs.js` lines 158-160 — server-side fallback to `body.apiKey`

### The bug, exact

`player.js` has **three** request paths to `/api/tts`. The body shape is inconsistent:

| Path | When | Body |
|---|---|---|
| Direct browser→ElevenLabs (line 81-90) | `ELEVEN_CONFIG.key` is set | (skips proxy entirely) |
| `/api/tts` (line 93-97) | `ELEVEN_CONFIG.key` is empty | `{ text, voiceId, modelId }` — **no apiKey** |
| `/api/tts` with timestamps (line 196-204) | `playTtsWithCaptions()` | `{ text, voiceId, modelId, withTimestamps, apiKey? }` |

The Vite plugin (`vite-plugin-elevenlabs.js` lines 158-160) was designed for two scenarios:
- `ELEVENLABS_API_KEY` set on the server → uses env key (works)
- `body.apiKey` provided → fallback to user-provided key (works)

But path #2 in `player.js` (the most common one) **does not include `body.apiKey`**. So when:
- The user pasted their key into the Connections page (stored in localStorage)
- And the Vite plugin's env var `ELEVENLABS_API_KEY` is empty
- And the user is in a browser that for any reason routes through `/api/tts` instead of the direct path

…the plugin throws **"ELEVENLABS_API_KEY is not set on the server"** (line 49 of `synthesizeSpeech`) and the user hears nothing.

### Why the direct path doesn't always trigger

Look at the gate, `player.js` line 77:

```js
if (ELEVEN_CONFIG.key) { /* direct fetch to api.elevenlabs.io */ }
else { /* fetch /api/tts (no apiKey in body) */ }
```

`ELEVEN_CONFIG.key` is read **at module load** from `localStorage` (`elevenLabsConfig.js` line 16) and updated only via `setElevenKey`. If the key was set **in a different tab/session** and `elevenLabsConfig.js` runs before that tab's localStorage write is observed, `ELEVEN_CONFIG.key` is `''`. Then path #2 is taken and the plugin has no key.

There's also a subtle race: `elevenLabsConfig.js` line 16 runs at module-import time. Any code path that imports `player.js` before the user-settings UI has called `setElevenKey` will see an empty key.

### Fix (3 lines)

**`src/lib/voice/player.js` line 93-97**, add the localStorage key to every body:

```js
res = await fetch('/api/tts', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    text: trimmed.slice(0, 4500),
    voiceId,
    modelId,
    ...(ELEVEN_CONFIG.key ? { apiKey: ELEVEN_CONFIG.key } : {}),
  }),
  signal: ctrl.signal,
})
```

This makes path #2 symmetric with path #3 — the plugin's fallback now works.

### Better fix — always use the proxy

Direct browser→ElevenLabs has two downsides:

1. The key is exposed in network DevTools (visible in the request header `xi-api-key`)
2. Some browsers (Brave with shields up, Safari with cross-site protection) block third-party requests with custom headers

**Recommendation:** Remove the direct path entirely. Always route through `/api/tts`. The plugin already supports `body.apiKey` fallback. The comment on line 79-80 of `player.js` says the direct path exists to "avoid Node.js SSL issues on Windows", but that's a 2023 issue that's been fixed in undici. If you still need a Windows workaround, use native `https` like `vite-plugin-daemon-info.js` does (per the comment in `vite.config.js` line 51).

### Diagnostic

In the browser console while attempting TTS:

```js
// 1. Confirm the localStorage key is set
localStorage.getItem('flowagent.elevenlabs.key')

// 2. Confirm the in-memory config matches
import('./src/lib/voice/elevenLabsConfig.js').then(m => console.log(m.ELEVEN_CONFIG))

// 3. Test the proxy directly
fetch('/api/tts', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ text: 'hello', apiKey: localStorage.getItem('flowagent.elevenlabs.key') }),
}).then(r => r.status).then(console.log)
// 200 → proxy works with your key
// 500 → key invalid or env not set
// 502 → ElevenLabs upstream failure
```

---

## V-3 — `VOICE_CONFIG.enabled` toggle is decorative

**Files:**
- `src/lib/voice/voiceConfig.js` line 71 — `enabled: false` default
- `src/lib/voice/player.js` — never reads `VOICE_CONFIG.enabled`

`playTtsForReply()` (line 64) starts playback unconditionally whenever called. The `enabled` flag is only checked by **callers** — `Chat.jsx`, `QuickChatLauncher.jsx`, `NodeVoicePanel.jsx`. If any caller forgets to gate on the flag, voice plays even when "Voice responses" is off.

### Fix — gate inside the player

```js
// src/lib/voice/player.js, top of playTtsForReply
import { VOICE_CONFIG } from './voiceConfig.js'

export async function playTtsForReply(text, opts = {}) {
  if (!VOICE_CONFIG.enabled && !opts.force) return null   // ← add this
  // opts.force lets the voice preview button in VoiceSettingsPanel still play
  ...
}
```

Then `VoiceSettingsPanel.jsx` line 32 (the preview button) needs `{ force: true, voiceId: preset.id }`.

This is a defense-in-depth fix — it doesn't break anything that's currently working, and it stops surprise audio from new callers that forget to check the flag.

---

## V-4 — `eleven_flash_v2_5` default may not support every voice ID on free tier

**File:** `src/lib/voice/voiceConfig.js` line 80

The default model `eleven_flash_v2_5` is real but it's a **paid-only model on certain accounts**. Symptoms:

- Premium voices return 200 OK
- Some preset voices return 400 with `{ "detail": { "status": "voice_limit_reached" } }` or `model_not_authorized`

`vite-plugin-elevenlabs.js` line 137-142 surfaces these errors, but `player.js` swallows them silently into a `devWarn`:

```js
if (!res.ok) {
  let detail = ''
  try { detail = (await res.json())?.error || '' } catch { /* ignore */ }
  devWarn(`tts ${res.status}: ${detail || res.statusText}`)
  return null
}
```

So the user just hears nothing and doesn't know why.

### Fix

1. **Surface errors as toasts.** Already have a toast system (`ToastContainer` in App.jsx line 312). Add:

   ```js
   if (!res.ok) {
     const detail = (await res.json().catch(() => ({})))?.error || res.statusText
     showToast({ tone: 'error', message: `Voice failed: ${detail}` })
     return null
   }
   ```

2. **Fall back to a known-free model.** When `eleven_flash_v2_5` fails with 400/403, retry once with `eleven_monolingual_v1` (free tier safe).

3. **Validate the model + voice combo on key save.** Extend `validateElevenKey` (in `validateOnSave.js` line 6) to also call `/v1/voices` and confirm the configured `voiceId` exists in the user's library.

---

## V-5 — Browser autoplay policy blocks first TTS

**Files:**
- `src/lib/voice/player.js` lines 120-122 — `new Audio(url); audio.play()`
- `unlockAudio` is exported but only called by some entry points

Chrome / Safari / Firefox all require a **prior user gesture** before audio can play programmatically. A page load + an automatic TTS reply (e.g. the welcome message) will fail with:

> `NotAllowedError: play() failed because the user didn't interact with the document first`

`player.js` exports `unlockAudio()` (around line 220-230) but it's only called from `QuickChatLauncher` when the launcher opens. If TTS fires before the launcher opens — or in a chat that never opens the launcher — the audio is blocked.

### Fix

Call `unlockAudio()` automatically on the **first user click or keypress anywhere in the app**:

```js
// src/lib/voice/player.js
let _audioUnlocked = false
function autoUnlock() {
  if (_audioUnlocked) return
  unlockAudio()
  _audioUnlocked = true
  document.removeEventListener('click',   autoUnlock, true)
  document.removeEventListener('keydown', autoUnlock, true)
}
if (typeof document !== 'undefined') {
  document.addEventListener('click',   autoUnlock, true)
  document.addEventListener('keydown', autoUnlock, true)
}
```

Effort: 5 lines, no behavior change for users who already click the launcher first.

---

## V-6 — Whisper "you" hallucination breaks the Web Speech fallback chain

**File:** `src/lib/voice/useMicTranscription.js` lines 109-117

Whisper consistently transcribes near-silent audio as the single word "you". The hook guards against this (line 113-117) and tells the user "Nothing captured" — but **only if Web Speech also returned nothing useful**.

The current logic at lines 88-93 + 113-118 has a subtle bug: if Web Speech returned good text and Whisper returned "you", the hook leaves the Web Speech text in the draft. **Good.** But if Web Speech returned nothing and Whisper returned "you", it surfaces an error overwriting any draft. **Also OK.** The actual issue is the **`catch` block** at line 132-138:

```js
} catch (err) {
  setDraft(baseTextRef.current)   // ← wipes the Web Speech preview!
  ...
}
```

When Whisper *throws* (network failure, 502), the hook **resets the draft to baseline**, discarding the Web Speech preview that was already shown to the user. That's the actual UX bug — the user typed (spoke) something, saw it appear, and then it vanishes.

### Fix

```js
} catch (err) {
  // Keep whatever the Web Speech preview produced. Only set an error.
  // Do NOT call setDraft(baseTextRef.current).
  const msg = err?.status === 502 || err?.status === 503
    ? 'Whisper unavailable — using browser STT as fallback.'
    : `Transcription failed: ${err?.message || err}`
  setError(msg)
}
```

Combined with V-1's auto-fallback toast, voice input is now degradation-safe.

---

## V-7 — Conversational mode can get stuck in `thinking`

**File:** `src/lib/voice/conversationalVoice.js` lines 200-220 (`_sendMessage`)

```js
async _sendMessage(text) {
  if (!this._onSend || this._state === CONV_STATE.IDLE) return
  this._setState(CONV_STATE.THINKING, '')
  try {
    await cv._onSend(text, {
      onToken:     (chunk) => cv.pushToken(chunk),
      onStreamEnd: ()      => cv.finishStream(),
    })
  } catch (err) {
    if (err?.name !== 'AbortError') console.warn('[conv-voice] send error:', err)
  }
  // If stream ended without tokens, go back to listening
  if (cv._state === CONV_STATE.THINKING) {
    cv._setState(CONV_STATE.LISTENING, '')
  }
}
```

The state machine relies on the Chat handler's `handleSend` to call `onToken` and `onStreamEnd`. If `handleSend` (in `Chat.jsx`) is **not refactored to accept these callbacks**, the machine sits in `THINKING` until the timeout at line 218 fires. Then it goes back to LISTENING but no audio was ever spoken.

### Diagnostic

In the browser console with conv mode on:

```js
// Watch state transitions
import('./src/lib/voice/conversationalVoice.js').then(({ conversationalVoice }) =>
  conversationalVoice.subscribe((state, interim) => console.log('[conv]', state, interim))
)
```

You should see: `listening → thinking → speaking → listening`. If you see `listening → thinking → listening` (no speaking), the Chat handler isn't pushing tokens.

### Fix

Confirm `Chat.jsx` `handleSend` accepts and calls `opts.onToken(chunk)` inside its `for await (const chunk of streamChat(...))` loop, and `opts.onStreamEnd()` after the loop. The conversational voice docstring at line 18 says this is required but the implementation may have drifted.

---

## V-8 — `connected` UI state can drift

**File:** `src/components/settings/ApiKeyCards.jsx` line 322, 348

```js
const [value, setValue] = useState(() => ELEVEN_CONFIG.key)
...
connected={Boolean(ELEVEN_CONFIG.key)}
```

`connected` is read from `ELEVEN_CONFIG.key` (in-memory) and shows the green badge. But `ELEVEN_CONFIG.key` is set the moment `setElevenKey(trimmed)` runs (`elevenLabsConfig.js` line 24) — **before** the network validation in `validateBeforeSave` happens.

Wait — actually re-reading line 322-339 of `ApiKeyCards.jsx`:

```js
const result = await validateBeforeSave('elevenlabs', { key: trimmed })
if (!result.valid) {
  setSaveStatus({ ok: false, message: result.reason ?? 'Validation failed' })
  setTimeout(() => setSaveStatus(null), 4000)
  return    // ← bails before setElevenKey
}
setElevenKey(trimmed)
```

This is correct — `setElevenKey` only runs on valid. **However**, if the user previously had a valid key and now pastes an invalid one and presses Enter:

1. The input field updates (`setValue(e.target.value)`)
2. `save()` runs, validation fails
3. **But the old `ELEVEN_CONFIG.key` is still the previously-valid one** in memory
4. The `connected` badge stays green, suggesting the new key was accepted

### Fix

On validation failure, **clear the old key** if the input differs:

```js
if (!result.valid) {
  setSaveStatus({ ok: false, message: result.reason })
  if (ELEVEN_CONFIG.key && ELEVEN_CONFIG.key !== trimmed) {
    // User is overwriting with an invalid key — leave old key, but flash a hint
    setSaveStatus({ ok: false, message: `${result.reason} (previous key still active)` })
  }
  return
}
```

---

## V-9 — Brave / Safari may strip `xi-api-key` header on direct calls

`player.js` line 85:

```js
headers: { 'xi-api-key': ELEVEN_CONFIG.key, 'content-type': 'application/json', accept: 'audio/mpeg' },
```

`xi-api-key` is a custom header. Modern browsers preflight any non-CORS-safelisted header. ElevenLabs sets `Access-Control-Allow-Headers: xi-api-key` correctly, but **content-blocking extensions** (Brave shields, uBlock) sometimes strip the header before send. Symptoms: 401 from ElevenLabs even though the key works in curl.

### Fix

Same as V-2 — route everything through `/api/tts`. The proxy sets the header server-side, browser never sees it.

---

## V-10 — Mic error persists across attempts

**File:** `src/lib/voice/useMicTranscription.js` line 96

`startMic` does `setError(null)` only when called. If the previous attempt set an error and the user navigates away then back, the error remains visible until the next click.

### Fix

Clear error on **any draft change** or on the next render after a timeout:

```js
useEffect(() => {
  if (!error) return
  const t = setTimeout(() => setError(null), 5000)
  return () => clearTimeout(t)
}, [error])
```

5-second auto-dismiss is consistent with other toasts in the app.

---

## Concrete Action Plan

### Phase 1 — Resolve the two critical blockers (under an hour)

1. **Confirm Whisper container is running.** Run `docker ps | grep whisper`. If not running, start it (see V-1 command). Restart `vite dev`.
2. **Add `apiKey` to the `/api/tts` body in `player.js` line 96.** Three-line change (V-2 fix).
3. **Restart `vite dev`** to make sure the plugin re-reads `.env.local` if you set it there.

### Phase 2 — Resilience fixes (half day)

4. **Auto-fall-back to Web Speech in `useMicTranscription.js` catch block** (V-6 fix). Don't wipe the draft.
5. **Remove the direct browser→ElevenLabs path in `player.js`** (V-2/V-9 unified fix). Always proxy.
6. **Add `unlockAudio` global click listener** in `player.js` (V-5 fix). 5 lines.
7. **Gate `playTtsForReply` on `VOICE_CONFIG.enabled`** (V-3 fix). 2 lines.
8. **Surface TTS errors as toasts**, not just `devWarn` (V-4 fix).

### Phase 3 — Polish (a few hours)

9. **Add startup probe** for Whisper container + show a one-time toast if it's down (V-1 improvement).
10. **Extend `validateElevenKey`** to also verify the active `voiceId` exists (V-4).
11. **Auto-dismiss mic errors** after 5 seconds (V-10).
12. **Diagnostic surface in the System page** — show real-time status of Whisper :9000, ElevenLabs key validity, and the configured model. Two health checks, one panel.

### Phase 4 — Conversational mode verification (an hour)

13. **Test conversational mode end-to-end** with the diagnostic in V-7. Confirm `Chat.jsx` `handleSend` calls `opts.onToken` per chunk and `opts.onStreamEnd` at completion. If not, wire them up.

---

## Anti-Patterns to Stop Doing Going Forward

1. **Don't make the same backend call from two code paths with different request shapes** — V-2 was caused by `player.js` having three slightly-different `/api/tts` request shapes.
2. **Don't silently `devWarn` user-facing failures** — TTS not playing is something the user needs to know. Toast > console.
3. **Don't read API keys from `localStorage` at module-import time** — race-prone. Read inside the function call so the latest value is always used:
   ```js
   // ❌ player.js does:
   import { ELEVEN_CONFIG } from './elevenLabsConfig.js'
   if (ELEVEN_CONFIG.key) { ... }   // stale if key was set after import

   // ✅ Better:
   function getElevenKey() {
     try { return localStorage.getItem('flowagent.elevenlabs.key') || '' } catch { return '' }
   }
   if (getElevenKey()) { ... }
   ```
4. **Don't reset state on error** — V-6 was caused by `setDraft(baseTextRef.current)` in the catch block.
5. **Don't depend on undocumented caller contracts** — V-7 relies on `Chat.jsx` calling specific callbacks. Either enforce the contract with a type check at the boundary, or refactor so the orchestrator owns the stream loop directly.

---

## What to Test After Each Phase

| After | Test |
|---|---|
| Phase 1 | Click mic → speak → release. Whisper should transcribe. Trigger any TTS (preview button). Should hear audio. |
| Phase 2 | Stop the Whisper container mid-session → speak → release. Should keep the Web Speech preview, show a toast. Reload page → click any button → immediately trigger TTS. Should play (autoplay unlocked). |
| Phase 3 | Type wrong API key into Connections card → should show error, badge stays gray. Visit /system page → should see live status of both services. |
| Phase 4 | Toggle Conversational Mode → speak. Should hear assistant respond in voice. State should pass through `listening → thinking → speaking → listening`. |

---

## TL;DR for Claude / next implementer

```
Most likely both bugs are these two things together:

1) Whisper Docker container isn't running. Start it:
   docker run -d --name whisper -p 9000:9000 \
     -e ASR_MODEL=base.en -e ASR_ENGINE=faster_whisper \
     onerahmet/openai-whisper-asr-webservice:latest
   Restart `vite dev`.

2) src/lib/voice/player.js line 96 — add the apiKey to the /api/tts body so
   the Vite plugin can use the localStorage key when ELEVENLABS_API_KEY env
   var is empty:

   body: JSON.stringify({
     text: trimmed.slice(0, 4500),
     voiceId,
     modelId,
     ...(ELEVEN_CONFIG.key ? { apiKey: ELEVEN_CONFIG.key } : {}),
   }),

Everything else is a quality-of-life improvement on top.
```

# FlowAgent Voice Audit v2 — Mode • Response • Transcription

**Date:** May 25, 2026
**Master HEAD:** `080b9ed`
**Scope:** Full end-to-end audit of the three voice surfaces. Grounded in actual files, line numbers, and the screenshots you shared (Listening… → Nothing transcribed; Voice Modes panel with all three modes ON).

---

## TL;DR — the 4 bugs causing your current pain

1. **TTS has no real fallback.** `webSpeechPlayer.js` (the "Browser · free" path the settings pill advertises) is **orphaned dead code** — no file imports it. If you don't have ElevenLabs set up server-side or in localStorage, `playTtsForReply` silently returns `null` and **nothing speaks**. Voice response = silent failure.
2. **"Nothing transcribed" is correct in form but misleading in cause.** The pipeline expects **two parallel transcribers** — Web Speech (preview) + Whisper (final). The screenshot shows both returned empty. With Whisper Docker likely not running on :9000 AND Web Speech producing nothing (or just "you"), the user gets the error message. The level bars showing means the mic IS working; the failures are downstream.
3. **"Voice-activated flow" mode (wake word + conversational) has an architectural bug.** Wake-word `useWakeWord` runs SpeechRecognition continuously, AND conversational mode `ConversationalVoice` also runs SpeechRecognition continuously. **Only one SpeechRecognition instance can be active per page in Chrome.** The two fight for the mic, and Chrome typically aborts one with `aborted` / `audio-capture` errors. The wake-word handler in `useWakeWord.js` swallows all errors except `not-allowed` — silently broken.
4. **STT pipeline runs Whisper through TWO separate proxies** (`/api/stt` and `/api/stt-fast`) **both pointing to the same Docker port :9000**, which only serves one model at a time. The "Fast vs Accurate" toggle in VoiceSettingsPanel actually toggles between two endpoint paths that hit the same container, so the toggle does nothing unless you run two containers — but the docs and dev experience don't tell the user that. This is a **silent UX lie**.

The rest of this doc walks through every file, finding, and fix.

---

## Section 1 · Voice Mode (wake word + conversational)

### Files
- `src/lib/voice/useWakeWord.js` — wake-word detection hook
- `src/lib/voice/wakeWordConfig.js` — runtime config
- `src/lib/voice/voiceCapability.js` — capability checks (`WAKE_WORD_SUPPORTED`)
- `src/lib/voice/conversationalVoice.js` — real-time STT + sentence-by-sentence TTS state machine
- `src/lib/voice/sentenceSplitter.js` — token-to-sentence chunking
- `src/hooks/useConversationalVoice.js` — React hook wrapping the singleton
- `src/components/flow/QuickChatLauncher.jsx` — UI

### State machine (conversationalVoice.js)
```
idle → listening → thinking → speaking → listening → …
                       ↑                       │
                       └── user interrupts ────┘
```
**This part is well designed.** The `_interrupt()` flow correctly cancels TTS + drops the queue + resets splitter when the user talks during agent speech. The 900ms silence timer is reasonable. The `pushToken` / `finishStream` callbacks for streaming sentence-by-sentence TTS is solid engineering. ✅

### V2-VM1 · Wake word and conversational mode collide on SpeechRecognition ⚠️ **CRITICAL**

**Files:** `src/lib/voice/useWakeWord.js` L36, `src/lib/voice/conversationalVoice.js` L116
Both create a `new SpeechRecognition()` and call `.start()` with `continuous: true`. Chrome (and every Chromium-based browser) **only allows one active SpeechRecognition per page**. When the second starts, the first gets `onerror({ error: 'aborted' })` or `'audio-capture'`.

**Evidence:** `useWakeWord.js` L51 `recognition.onerror` ignores everything except `'not-allowed'`. So when conversational mode starts and steals the mic, wake-word fails silently and never restarts (because `onend` is set, but the start was actually aborted and onend never fires reliably). Conversely if wake word fires first, `conversationalVoice._startRecognition()` may throw — caught at L132 with only a `console.warn`.

In the screenshot (image-3) **all three modes are ON simultaneously**:
- Voice-activated flow (wake word) = ON
- Mic transcription = Active
- Hotkey transcription = Active
- Voice response = ON

This is currently **not a safe configuration** — wake-word + conversational mode will race. Only by accident does one usually win.

**Fix:**
1. Make `useWakeWord` and `ConversationalVoice` aware of each other through a shared mic-arbitration module (`src/lib/voice/micArbiter.js`):
   ```js
   // micArbiter.js
   let owner = null
   export function acquireMic(name) {
     if (owner && owner !== name) return false
     owner = name; return true
   }
   export function releaseMic(name) {
     if (owner === name) owner = null
   }
   ```
2. `useWakeWord` calls `releaseMic('wake-word')` before firing `fm-wake-word` event so conversational mode can take over.
3. `ConversationalVoice.start()` calls `acquireMic('conversation')`; on `stop()` calls `releaseMic('conversation')` so wake word can resume.
4. Don't let both run at once — even if the user toggles both ON in the panel, only one SpeechRecognition is alive.

### V2-VM2 · Wake-word restart loop has a tight-loop risk after cleanup

**File:** `src/lib/voice/useWakeWord.js` L67–73
```js
recognition.onend = () => {
  if (!activeRef.current || errorRef.current) return
  setTimeout(() => {
    if (!activeRef.current || errorRef.current) return
    try { recognition.start() } catch { /* race */ }
  }, 500)
}
```
The cleanup function L76 sets `recognition.onend = null` to prevent the timer firing post-cleanup. **But the timer scheduled BEFORE cleanup** still runs — it just calls `recognition.start()` on a stopped recognizer. The `try/catch` swallows it, but it's an unnecessary call. Use `clearTimeout` instead:
```js
let restartTimer = null
recognition.onend = () => { … restartTimer = setTimeout(…) }
return () => { clearTimeout(restartTimer); … }
```

### V2-VM3 · Wake-word `cooldownRef` doesn't reset if `useEffect` re-runs

**File:** `useWakeWord.js` L43–47
If the user toggles wake-word off then on within 3 seconds of detection, the new effect creates a new recognition but `cooldownRef.current` is module-scoped to a ref that persists across re-renders. Fine on its own — BUT, if you change `word` mid-cooldown, you immediately remount but cooldown is stale. Minor.

### V2-VM4 · Silence timeout is fixed at 900 ms — no user setting

**File:** `conversationalVoice.js` L34 `const SILENCE_MS = 900`
For some users 900 ms is too short (mid-thought pauses cut them off). Add a config setting `VOICE_CONFIG.silenceMs` with a slider in VoiceSettingsPanel — 600/900/1500 ms presets.

### V2-VM5 · Wake word UI sets phrase to "Hey Jarvis" but constants default to "FlowAgent"

**File:** `wakeWordConfig.js` L25 `word: readStringOverride(…) || 'FlowAgent'`
**Image-3:** Voice Modes panel shows wake phrase = "Hey Jarvis".
This is fine — the user has overridden it in localStorage. But the matching logic at `useWakeWord.js` L43–48 collapses **all whitespace** before comparing:
```js
const transcript = event.results[i][0].transcript
  .toLowerCase()
  .replace(/\s+/g, '')        // "hey jarvis" → "heyjarvis"
const needle = word.toLowerCase().replace(/\s+/g, '')   // "Hey Jarvis" → "heyjarvis"
```
So "Hey Jarvis" must appear contiguously in the recognizer output for a match. If Web Speech inserts punctuation (it sometimes does — "hey, jarvis"), the match fails. Strip punctuation too:
```js
.replace(/[^\w]/g, '')        // strip all non-word chars including punctuation
```

### V2-VM6 · No visible indicator when wake word is listening but mic is in use elsewhere

UX gap. If wake word "fires" but conversational mode is already running (or vice versa), there's no toast, no log. The user sees nothing. Surface a small badge in QuickChatLauncher when `acquireMic` returns false. **SUSPICIOUS** — couldn't fully audit because the arbiter doesn't exist yet.

---

## Section 2 · Voice Response (TTS)

### Files
- `src/lib/voice/player.js` — TTS fetch + Audio playback orchestrator
- `src/lib/voice/webSpeechPlayer.js` — **orphaned** SpeechSynthesis fallback
- `src/lib/voice/elevenLabsConfig.js` — API key storage + listeners
- `src/lib/voice/voiceConfig.js` — voice ID, model, speed, conversational mode
- `src/lib/voice/sentenceSplitter.js` — sentence chunking
- `vite-plugin-elevenlabs.js` — `/api/tts` middleware
- `src/components/chat/VoiceSettingsPanel.jsx` — UI

### V2-VR1 · `webSpeechPlayer.js` is dead code ⚠️ **HIGH IMPACT**

**Evidence:** GitHub search for `playTtsViaWebSpeech`, `webSpeechPlayer`, `isWebSpeechSupported` across the repo. Only `VoiceSettingsPanel.jsx` imports `isWebSpeechSupported` — and only to **display a "Browser · free" pill in the header**. **No code path ever calls the actual `playTtsViaWebSpeech` function.**

**player.js code that should call the fallback:**
```js
// player.js L137–158 (excerpt)
if (ELEVEN_CONFIG.key) {
  res = await fetch('https://api.elevenlabs.io/v1/text-to-speech/…', { … })
} else {
  // Fall back to the Vite plugin proxy when the key is only set server-side
  res = await fetch('/api/tts', { … })
}
// no third branch — if both fail, function returns null silently
```
If neither `ELEVEN_CONFIG.key` is set NOR `ELEVENLABS_API_KEY` is set on the server, `/api/tts` returns 500. Then L173 logs a `devWarn` and returns `null`. **The user gets total silence — and the settings panel still shows a green "Browser · free" pill claiming the fallback exists.** This is a lie the UI tells.

**Fix (concrete, minimal):**
```js
// At the top of player.js
import { playTtsViaWebSpeech, isWebSpeechSupported } from './webSpeechPlayer.js'

// In playTtsForReply, right before the try/catch:
const hasKey = !!ELEVEN_CONFIG.key
const willUseProxy = !hasKey   // will hit /api/tts

// In the error path (after res = await fetch(…) throws OR res.ok is false):
if (!res?.ok || !res) {
  // Final fallback to SpeechSynthesis — works offline, no key needed
  if (isWebSpeechSupported()) {
    await playTtsViaWebSpeech(trimmed, {
      rate: VOICE_CONFIG.speed,
      onPlayingChange: setPlaying,
    })
    return null   // no Audio element, but TTS happened
  }
  return null
}
```

### V2-VR2 · ElevenLabs key sent server-side via plugin body `apiKey`, but `synthesizeSpeech` for `withTimestamps` ignores it

**File:** `vite-plugin-elevenlabs.js` `synthesizeSpeech` function L34
The non-timestamps branch at L99 uses the `apiKey` parameter. But the **timestamps branch L62** also uses `apiKey` — that's fine. The bug is upstream: **the call from `player.js playTtsWithCaptions` at L256–268 puts `apiKey: ELEVEN_CONFIG.key` in the body** — but the plain `playTtsForReply` at L150–155 does **not** include `apiKey` when calling `/api/tts`. So if the user has a key in localStorage but it's not on the server, captions work but regular TTS via the server proxy will 500.

**Actual line in player.js L150–155:**
```js
res = await fetch('/api/tts', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ text: trimmed.slice(0, 4500), voiceId, modelId }),  // ← no apiKey
  signal: ctrl.signal,
})
```
Compare to `playTtsWithCaptions` L260–268 which DOES include `...(ELEVEN_CONFIG.key ? { apiKey: ELEVEN_CONFIG.key } : {})`. **Asymmetric.** Fix: add the same conditional spread to `playTtsForReply`.

> **NOTE:** This was flagged in the v1 voice audit. **Still not fixed in master.**

### V2-VR3 · Long-text reply chunking is silently truncated to 4500 chars

**File:** `player.js` L143 `body: JSON.stringify({ text: trimmed.slice(0, 4500), … })`
Anything over 4500 chars is dropped silently. ElevenLabs' default character limit per request varies (5000 for `eleven_flash_v2_5`, more for some models). Add a console.warn when slicing actually drops content, AND split into multiple requests stitched via the sentence splitter (which already exists for conversational mode — reuse it).

### V2-VR4 · Replay buffer holds 5 audio Blobs in memory forever until reload

**File:** `player.js` L48 `const REPLAY_MAX = 5`
This is fine for normal use but consider: each Blob is ~80–200 KB of MP3. Five replays = 1 MB of held memory per browser tab, never GC'd. Acceptable, but document it; or switch to IndexedDB-backed replay.

### V2-VR5 · `unlockAudio()` creates AudioContext at module load if called pre-gesture

**File:** `player.js` L13 `if (!_ctx) _ctx = new (window.AudioContext || …)()`
Calling this before user gesture creates a suspended AudioContext. Modern browsers will log a warning. The caller should be careful only to call `unlockAudio` from a user-gesture handler — verify all callers do.

### V2-VR6 · Voice Modes panel uses "Rachel" as the only displayed voice — no preset switcher in QuickChatLauncher

**File:** image-3 shows "Voice response: Rachel" but no way to change from this panel.
The voice ID is selectable in `VoiceSettingsPanel` (in Chat), but the **QuickChatLauncher** doesn't surface that — the user has to dive into Chat → composer settings to change voice while in ask-mode. Add a voice selector to the Voice Modes panel itself.

---

## Section 3 · Voice Transcription (STT)

### Files
- `src/lib/voice/useMicTranscription.js` — hook with Web Speech preview + Whisper final
- `src/lib/voice/stt.js` — `startRecording`, `transcribeBlob`, `recordAndTranscribe`
- `vite.config.js` — `/api/stt` + `/api/stt-fast` proxies

### V2-VT1 · Both `/api/stt` and `/api/stt-fast` proxy to the same `:9000` container ⚠️ **HIGH IMPACT (UX lie)**

**File:** `vite.config.js` L83–91
```js
'/api/stt-fast': { target: 'http://127.0.0.1:9000', … },
'/api/stt':      { target: 'http://127.0.0.1:9000', … },
```
The VoiceSettingsPanel has a Fast/Accurate toggle (`setSttMode('interactive'|'accurate')`) that selects between these two endpoints. **But they hit the same container, which has one `ASR_MODEL` env var set at startup.** The toggle UX implies you get tiny.en vs base.en at runtime; in reality whichever model the user's `docker run` command set is what they get. The "Fast" path is identical to the "Accurate" path unless you run **two whisper containers on different ports**.

**Fix options (pick one):**

A) **Run two containers** — document in README:
```bash
docker run -d --name whisper-fast    -p 9001:9000 -e ASR_MODEL=tiny.en ...
docker run -d --name whisper-accurate -p 9000:9000 -e ASR_MODEL=base.en ...
```
Update `vite.config.js`:
```js
'/api/stt-fast': { target: 'http://127.0.0.1:9001', … },
'/api/stt':      { target: 'http://127.0.0.1:9000', … },
```

B) **Remove the toggle.** Until B is acceptable, the toggle is misleading.

C) **Auto-detect.** Probe both ports on app start, expose only the modes that actually have a container.

### V2-VT2 · `Nothing transcribed` error is fired even when Whisper is unreachable ⚠️ **MATCHES YOUR SCREENSHOT**

**File:** `useMicTranscription.js` L121–127
The branch that fires this error:
```js
} else if (!preview || preview.toLowerCase() === 'you') {
  // Both Web Speech and Whisper returned nothing useful.
  setError('Nothing transcribed — watch the level bars while speaking. …')
}
```
This is inside the `try` branch after `text = await transcribeBlob(...)` — so Whisper **succeeded** but returned empty or "you". **That doesn't match a 502/503/no-Whisper case**, which would throw and land in the `catch` at L128.

**But your screenshot looks like the success-branch error.** That means Whisper IS responding — it's returning an empty string or "you". Likely causes:
1. **The Docker container is running but the wrong audio codec is being passed.** `stt.js pickMimeType()` returns `audio/webm;codecs=opus` on Chrome. Some `faster_whisper` builds choke on opus and silently return `""`.
2. **The audio level bars showed mic levels — so audio WAS captured — but Whisper produced nothing.** This is a classic Whisper "silence detected" or "hallucination filter" outcome.
3. **The blob.size check at L93 (`if (blob.size < 800)`) is misleading** — webm/opus overhead means even a 0-second recording can be ≥800 bytes. The threshold should be based on actual audio duration captured (track `recorder.start()` to `stop()` elapsed ms), not blob size.

**Fix:**
1. Use elapsed recording time, not blob size, to detect "too short": `if (elapsedMs < 500) { setError('...'); return }`
2. In the error message, distinguish the two cases:
   - Whisper container unreachable → "Whisper container unreachable. Check Docker container on :9000."
   - Whisper returned empty → "Whisper transcribed empty audio. Try speaking louder or closer to the mic."
   - Web Speech preview was "you" → likely a known Whisper hallucination on near-silent inputs. Show the actual blob length so user can diagnose.
3. Log the Whisper response status + body to the console (you already have a `console.log` for the result; add status code on errors).

### V2-VT3 · Web Speech preview "you" hallucination filter is too narrow

**File:** `useMicTranscription.js` L70 + L121
The code rejects `text.toLowerCase() === 'you'` as a known hallucination. But Whisper has many more hallucinations on silence:
- `"you"`, `"Thanks for watching!"`, `"Thank you for watching."`, `"."`, `"Bye."`
**Fix:** maintain an allowlist set:
```js
const WHISPER_HALLUCINATIONS = new Set([
  'you', 'thanks for watching!', 'thank you for watching.',
  'thank you for watching', '.', 'bye.', 'bye'
])
if (WHISPER_HALLUCINATIONS.has(text.toLowerCase().trim())) { /* discard */ }
```

### V2-VT4 · The "discard preview on Whisper failure" logic still has a subtle bug

**File:** `useMicTranscription.js` L132–137 (current carry-over from v3)
This was reported as broken in code-review v2 and v3. The current code is:
```js
} catch (err) {
  const hasGoodPreview = preview && preview.toLowerCase() !== 'you'
  if (!hasGoodPreview) setDraft(baseTextRef.current)   // ← still wipes draft
```
This DOES discard whatever the user typed during recording. v3 carry-over remains valid.

**Real fix:** Don't track `baseTextRef` as the rollback target. Track exactly what the **preview** inserted (which slice of the draft was Web Speech text). On error, splice that slice out — don't touch anything else.

### V2-VT5 · `transcribeBlob` doesn't pass `signal` from the hook

**File:** `useMicTranscription.js` L104 calls `transcribeBlob(blob, { mode: VOICE_CONFIG.sttMode })`
There's no `AbortController` passed. If the user clicks the mic button again to cancel, the Whisper request keeps running in the background and may overwrite the draft when it finishes 10s later. Add:
```js
const abortRef = useRef(null)
// in startMic:
abortRef.current = new AbortController()
// in transcribeBlob call:
const text = await transcribeBlob(blob, { mode: …, signal: abortRef.current.signal })
// in cancelMic:
abortRef.current?.abort()
```

### V2-VT6 · `MAX_RECORD_MS = 60_000` is silent — no countdown

**File:** `stt.js` L25
If the user holds the mic for > 60s, the recording auto-stops, the transcription fires, and the user has no warning. Add a visual countdown timer or warning toast when nearing the cap.

### V2-VT7 · Mic permission error path doesn't surface "blocked" vs "denied" distinction

**File:** `useMicTranscription.js` L77–81
```js
const msg = /denied|not allowed/i.test(String(err?.message))
  ? 'Mic permission denied — allow it in the browser.'
  : (err?.message || 'mic init failed')
```
On Chrome, if the user "Block this site" → permanent denial requires going into chrome://settings/content/microphone. The current message says "allow it in the browser" but doesn't link or instruct. Add deep-link guidance.

### V2-VT8 · No visual feedback during `transcribing: true` ⚠️ **MEDIUM**

**Image-2** shows the error but no spinner. While `transcribing` is true (Whisper request in flight), the UI should show a small "Transcribing…" pill near the input. The `transcribing` state from the hook is returned but I couldn't verify it's rendered. **SUSPICIOUS** — verify in `QuickChatLauncher.jsx` + composer code.

---

## Section 4 · Cross-cutting Findings

### V2-X1 · Voice settings split across multiple places ⚠️ **UX FRAGMENTATION**

The user has voice-related settings in:
- **VoiceSettingsPanel** (in Chat composer) — voice preset, speed, Whisper Fast/Accurate
- **Voice Modes panel** (image-3, in QuickChatLauncher) — wake phrase, three on/off toggles, voice name
- **Connections page** — ElevenLabs API key
- **Browser localStorage** — silent overrides

A single Voice settings surface (e.g. `Settings → Voice`) should consolidate everything. The "Voice Modes" panel in QuickChatLauncher should be the secondary, contextual view of those same settings.

### V2-X2 · No telemetry / metrics for STT/TTS success rates

You have no way to answer "what % of mic recordings fail?". Add a simple counter to localStorage:
```js
// mark in retrieve, increment in finally
localStorage.setItem('flowagent.voice.stt.success', String(count + 1))
```
Then surface it in the System dashboard.

### V2-X3 · `unlockAudio()` not called consistently on every send gesture

**File:** `player.js` L11
The comment says "called on every send gesture". I see callers in Chat.jsx and QuickChatLauncher importing it, but didn't fully trace whether every gesture (Enter key, Send button, voice-end auto-send) actually calls it. **SUSPICIOUS — verify each send path.**

### V2-X4 · Conversational mode interrupts are tied to `isFinal` results — not interim

**File:** `conversationalVoice.js` L132–137
`onresult` only triggers `_interrupt()` when finals arrive. But finals can take 1–2s after the user starts speaking — for fast-paced interruptions ("stop, stop"), interim results should also count. Add an interim-result threshold:
```js
if (interim && interim.length > 5 && this._state === CONV_STATE.SPEAKING) {
  this._interrupt()  // user is clearly talking
}
```

### V2-X5 · Dead/orphan files

| File | Status |
|---|---|
| `src/lib/voice/webSpeechPlayer.js` | **Orphaned function (`playTtsViaWebSpeech`)** — only `isWebSpeechSupported` is imported (for UI pill display only). The fallback never runs. |
| `flowagent-corrected-wake-word-architecture.md` (repo root) | Old planning doc still sitting at repo root — should move to `docs/superpowers/plans/`. |
| `flowai-voice-architecture-spec.md` (repo root) | Same. |

### V2-X6 · `stt.test.js`, `useWakeWord.test.js`, `voiceCapability.test.js`, `wakeWordConfig.test.js`

Tests exist — good. Couldn't run them this pass. Confirm they actually verify the new arbitration logic when V2-VM1 is fixed.

---

## Section 5 · The "Nothing transcribed" error path (your screenshot)

Walk through what happened in image-1 / image-2:

1. User clicked the mic in QuickChatLauncher (the red recording button visible in image-1).
2. `useMicTranscription.startMic()` ran. `getUserMedia` succeeded (mic levels showed).
3. `_startPreviewRecognizer()` started a Web Speech recognizer.
4. `startRecording()` started a MediaRecorder + audio level monitor (the bars you saw).
5. User stopped recording (clicked the stop button, visible in image-1).
6. `_stopPreviewRecognizer()` stopped the recognizer — `previewTextRef.current` was empty or "you".
7. Web Speech preview was empty → no draft inserted (L65 `if (preview && preview.toLowerCase() !== 'you')` was false).
8. Whisper request fired to `/api/stt-fast/asr`.
9. **Either:** Whisper returned empty `text: ""` (likely cause if your container is running but with a bad codec setting), **or** Whisper returned `"you"` (the hallucination on near-silent clips).
10. Branch at L121 fired: `setError('Nothing transcribed — watch the level bars while speaking. …')`.

**Most likely culprit:** Web Speech is **disabled / mic-stolen** by the wake-word recognizer running in parallel (V2-VM1), so the preview returned nothing. Whisper is running but returned silence/hallucination because the mic input was momentarily contended.

**Quick diagnostic for the user:**
1. Open browser DevTools → Console.
2. Click the mic, speak a clear "hello world", click stop.
3. Look for `[stt] blob size: X bytes` (should be > 5000).
4. Look for `[stt] whisper result: "..."` — if empty string, Whisper IS reachable but transcribing silence. If error, Whisper is unreachable.

---

## Section 6 · Prioritized Fix Plan

### P0 — Ship this week (the "voice doesn't work" pain)

1. **V2-VR1** Wire `playTtsViaWebSpeech` as the third branch in `playTtsForReply`. **5 lines.** Big win — user gets audio even with no ElevenLabs key. Stop lying about "Browser · free" with a non-functional fallback.
2. **V2-VR2** Add `apiKey: ELEVEN_CONFIG.key` to the `/api/tts` body in `playTtsForReply` (symmetry with `playTtsWithCaptions`). **1 line.**
3. **V2-VT1** Document the two-container Whisper setup OR remove the Fast/Accurate toggle until you ship two containers. **~10 lines + README update.**
4. **V2-VM1** Add `micArbiter.js` and wire it into both `useWakeWord` and `ConversationalVoice`. **~40 lines.** Prevents the silent mic-stealing race.

### P1 — Voice transcription robustness

5. **V2-VT4** Replace `setDraft(baseTextRef.current)` rollback with preview-slice removal. **~15 lines.**
6. **V2-VT3** Whisper hallucination allowlist (5+ phrases, not just `"you"`). **~5 lines.**
7. **V2-VT5** Pass AbortController signal from `useMicTranscription` to `transcribeBlob`. **~10 lines.**
8. **V2-VT2** Differentiate error messages by HTTP status + empty-text vs network-fail. **~10 lines.**
9. **V2-VT6** Visual countdown when approaching `MAX_RECORD_MS`. **~20 lines.**

### P2 — UX consolidation

10. **V2-X1** Unify Voice settings to one canonical surface (Settings → Voice).
11. **V2-X4** Trigger conversational `_interrupt()` on interim transcripts > 5 chars. **~5 lines.**
12. **V2-VR6** Voice preset switcher in the Voice Modes panel (image-3).
13. **V2-VM5** Strip punctuation in wake-word matcher.

### P3 — Polish + telemetry

14. **V2-X2** STT/TTS success counter in localStorage; expose in System dashboard.
15. **V2-X3** Verify every send gesture calls `unlockAudio()`.
16. **V2-X5** Delete `webSpeechPlayer.js` OR keep it after wiring per P0 #1.
17. **V2-VR3** Stitch long-text TTS via the sentence splitter (reuse existing splitter).

---

## Section 7 · What's Already Solid

- **`ConversationalVoice` state machine** — interrupt handling, sentence-by-sentence TTS, splitter integration. Genuinely well-thought-out.
- **Live mic level bars** — `stt.js` `_levelTimer` + AudioContext analyser. Gives the user a clear signal that the mic is capturing audio (which is critical when transcription returns empty).
- **`VoiceSettingsPanel`** — provider pill, preview button, key-change subscription via `onElevenKeyChange`. The v2 carry-over claim about this panel being stale is actually obsolete — the panel was fixed since v2. (✅ correcting my own previous finding.)
- **Replay-last buffer** + per-message mute — thoughtful UX touches.
- **`MAX_RECORD_MS` + `MAX_BODY_BYTES`** caps — good defensive engineering.

---

## Section 8 · File-Level Quick Reference

| File | Lines to edit (P0+P1) |
|---|---|
| `src/lib/voice/player.js` | L137–158 (add WebSpeech fallback), L150–155 (add `apiKey` body field) |
| `src/lib/voice/useMicTranscription.js` | L70 (hallucination list), L104 (pass signal), L121 (better error), L134 (preview slice) |
| `src/lib/voice/conversationalVoice.js` | L132 (interim interrupt), L116 (acquireMic) |
| `src/lib/voice/useWakeWord.js` | L36 (acquireMic), L43 (punctuation strip), L67 (clearTimeout cleanup) |
| `src/lib/voice/micArbiter.js` | **NEW FILE** — ~30 lines |
| `vite.config.js` | L83–91 (point /api/stt-fast to :9001 if running two containers) |
| `src/lib/voice/voiceConfig.js` | Add `silenceMs` config |
| `README.md` | Document two-container Whisper setup |

---

**End of audit.**

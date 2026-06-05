// Browser-side TTS player. Talks to /api/tts (the ElevenLabs Vite middleware
// plugin), gets back MP3 bytes, and plays them via HTMLAudioElement. Keeps a
// single "current" audio + AbortController so a new reply cancels any
// in-flight request and any audio still playing — no overlapping voices.

import { VOICE_CONFIG } from './voiceConfig.js'
import { ELEVEN_CONFIG } from './elevenLabsConfig.js'
import { playTtsViaWebSpeech, isWebSpeechSupported } from './webSpeechPlayer.js'
import { recordTtsSuccess } from './voiceMetrics.js'
import { createSentenceSplitter } from './sentenceSplitter.js'
import { mark, measure } from '../perf.js'

// unlockAudio — called on every send gesture so browsers that require a user
// activation before audio can play have a chance to unblock. No-op if audio
// is already allowed; safe to call multiple times.
let _ctx = null
export function unlockAudio() {
  try {
    if (!_ctx) _ctx = new (window.AudioContext || window.webkitAudioContext)()
    if (_ctx.state === 'suspended') _ctx.resume().catch(() => {})
  } catch {}
}

let currentAudio = null
let cancelEpoch = 0 // bumped by stopVoice() so the sentence-chunk loop aborts mid-playback
let currentUrl = null
let currentAbort = null

// Tiny pub/sub so other parts of the UI (e.g. the FlowGraph edge pulse) can
// react to "voice is currently speaking" without polling.
const playingListeners = new Set()
let _isPlaying = false
function setPlaying(next) {
  if (next === _isPlaying) return
  _isPlaying = next
  for (const fn of playingListeners) {
    try { fn(_isPlaying) } catch {}
  }
}
export function subscribeVoicePlaying(fn) {
  playingListeners.add(fn)
  try { fn(_isPlaying) } catch {}
  return () => playingListeners.delete(fn)
}

// ---------------------------------------------------------------------------
// Replay ring buffer — last 5 spoken audio Blobs kept in memory.
//
// Memory budget: MP3 at 128 kbps ≈ 16 KB/s. A typical 10-second response
// is ~160 KB. Five entries cap usage at ~800 KB — well within browser limits.
// Blobs are GC'd when they fall off the ring (no explicit revoke needed for
// Blobs, only for Object URLs). We create a fresh URL on each replay call
// so there are never dangling Object URLs.
//
// If memory pressure becomes a concern in the future, switch to IndexedDB:
//   - Store Blobs in a single IDB object store keyed by insertion order.
//   - On eviction (store.delete(oldestKey)), the Blob is released to GC.
//   - IndexedDB survives page reloads, enabling cross-session replay.
// ---------------------------------------------------------------------------
const REPLAY_MAX = 5
const _replayBuffer = []
const replayListeners = new Set()

function notifyReplayAvailable() {
  const avail = _replayBuffer.length > 0
  for (const fn of replayListeners) {
    try { fn(avail) } catch {}
  }
}

function pushReplay(blob) {
  _replayBuffer.push(blob)
  if (_replayBuffer.length > REPLAY_MAX) _replayBuffer.shift()
  notifyReplayAvailable()
}

/** Subscribe to replay-available changes. Returns an unsubscribe fn. */
export function subscribeReplayAvailable(fn) {
  replayListeners.add(fn)
  try { fn(_replayBuffer.length > 0) } catch {}
  return () => replayListeners.delete(fn)
}

// ---------------------------------------------------------------------------
// Per-message mute — messages opted out of TTS by the user.
// Lives only in memory; mutes reset on page reload (intentional — voice is
// a session-level preference, not a permanent property of a message).
// ---------------------------------------------------------------------------
const _mutedMessages = new Set()

/** Mute a specific message by ID. Future playTtsForReply calls for this ID will be no-ops. */
export function muteMessage(id) { if (id) _mutedMessages.add(id) }

/** Unmute a previously muted message. */
export function unmuteMessage(id) { if (id) _mutedMessages.delete(id) }

/** Returns true if the message with this ID has been muted by the user. */
export function isMessageMuted(id) { return Boolean(id && _mutedMessages.has(id)) }

/** Replay the most recently spoken response. No-op if buffer is empty. */
export async function replayLast() {
  const blob = _replayBuffer[_replayBuffer.length - 1]
  if (!blob) return
  cancelCurrent()
  const url = URL.createObjectURL(blob)
  const audio = new Audio(url)
  currentAudio = audio
  currentUrl = url
  audio.addEventListener('play', () => { if (currentAudio === audio) setPlaying(true) })
  audio.addEventListener('ended', () => {
    if (currentAudio === audio) {
      currentAudio = null
      try { URL.revokeObjectURL(url) } catch {}
      if (currentUrl === url) currentUrl = null
    }
    setPlaying(false)
  })
  audio.addEventListener('error', () => {
    devWarn('replay audio error')
    if (currentAudio === audio) {
      currentAudio = null
      try { URL.revokeObjectURL(url) } catch {}
      if (currentUrl === url) currentUrl = null
    }
    setPlaying(false)
  })
  try {
    await audio.play()
    setPlaying(true)
  } catch (err) {
    devWarn('replay play() blocked:', err?.message || err)
  }
}

function devWarn(...args) {
  if (typeof console !== 'undefined') console.warn('[voice]', ...args)
}

function cancelCurrent() {
  if (currentAbort) {
    try { currentAbort.abort() } catch {}
    currentAbort = null
  }
  if (currentAudio) {
    try { currentAudio.pause() } catch {}
    currentAudio.src = ''
    currentAudio = null
  }
  if (currentUrl) {
    try { URL.revokeObjectURL(currentUrl) } catch {}
    currentUrl = null
  }
  setPlaying(false)
}

// Split `text` into sentence-sized chunks using the streaming splitter.
// Returns an array of sentence strings. Used to stitch long TTS without truncation.
function splitIntoSentences(text) {
  const sentences = []
  const splitter = createSentenceSplitter((s) => sentences.push(s))
  splitter.push(text)
  splitter.finish()
  return sentences.length > 0 ? sentences : [text]
}

// Maximum characters per single ElevenLabs call.
const TTS_CHUNK_LIMIT = 4500

// Fetch TTS bytes for `text` and play them. Returns the Audio element so the
// caller can listen for `ended` / `error` if it wants finer control.
export async function playTtsForReply(text, opts = {}) {
  const trimmed = String(text || '').trim()
  if (!trimmed) return null
  // Skip TTS if the user has explicitly muted this specific message.
  if (opts.messageId && _mutedMessages.has(opts.messageId)) return null

  // Long-text stitching: if the reply is longer than one API call can handle,
  // split by sentence and play sequentially. The first sentence starts playing
  // while the rest are fetched, keeping perceived latency low.
  if (trimmed.length > TTS_CHUNK_LIMIT) {
    const chunks = splitIntoSentences(trimmed)
    if (!opts.noReplay) {
      // For the replay buffer, still push the full text as a single Blob — but
      // since we won't have one blob for the whole thing, skip replay here.
      // (Individual sentence blobs are not useful for replay anyway.)
    }
    let lastAudio = null
    const myEpoch = cancelEpoch
    for (const chunk of chunks) {
      if (cancelEpoch !== myEpoch || currentAbort?.signal.aborted) break // stopVoice() halts the remaining sentences
      // noReplay prevents sentence blobs from polluting the replay ring buffer
      lastAudio = await playTtsForReply(chunk, { ...opts, noReplay: true })
      if (lastAudio) {
        // Wait for the chunk to finish before playing the next one
        await new Promise((resolve) => {
          const done = () => {
            lastAudio.removeEventListener('ended', done)
            lastAudio.removeEventListener('error', done)
            resolve()
          }
          lastAudio.addEventListener('ended', done)
          lastAudio.addEventListener('error', done)
          // Already ended by the time we subscribe (very short chunk)
          if (lastAudio.ended) resolve()
        })
      }
    }
    return lastAudio
  }

  cancelCurrent()
  const ctrl = new AbortController()
  currentAbort = ctrl

  const voiceId = opts.voiceId || VOICE_CONFIG.voiceId
  const modelId = opts.modelId || VOICE_CONFIG.modelId

  // Latency: time from synth request to the first audio frame playing. Measured
  // at audio.play() below. Covers the launcher and conversation mode, since
  // playTtsAndWait routes through here too. (Long-text path recurses per
  // sentence, so each chunk records its own request->playback sample.)
  mark('tts.request_start')
  let res
  try {
    if (ELEVEN_CONFIG.key) {
      // Call ElevenLabs directly from the browser when a key is available.
      // This avoids Node.js SSL/network issues on some Windows setups where
      // the Vite plugin's server-side fetch fails to reach api.elevenlabs.io.
      res = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
        {
          method: 'POST',
          headers: { 'xi-api-key': ELEVEN_CONFIG.key, 'content-type': 'application/json', accept: 'audio/mpeg' },
          body: JSON.stringify({ text: trimmed.slice(0, TTS_CHUNK_LIMIT), model_id: modelId }),
          signal: ctrl.signal,
        }
      )
    } else {
      // Fall back to the Vite plugin proxy when the key is only set server-side
      // via ELEVENLABS_API_KEY in .env.local.
      res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: trimmed.slice(0, TTS_CHUNK_LIMIT), voiceId, modelId, ...(ELEVEN_CONFIG.key ? { apiKey: ELEVEN_CONFIG.key } : {}) }),
        signal: ctrl.signal,
      })
    }
  } catch (err) {
    if (err?.name !== 'AbortError') devWarn('tts fetch failed:', err?.message || err)
    // Final fallback: browser SpeechSynthesis — works offline, no key needed
    if (isWebSpeechSupported()) {
      await playTtsViaWebSpeech(trimmed, { rate: VOICE_CONFIG.speed, onPlayingChange: setPlaying })
    }
    return null
  }

  if (!res.ok) {
    let detail = ''
    try { detail = (await res.json())?.error || '' } catch { /* ignore */ }
    devWarn(`tts ${res.status}: ${detail || res.statusText}`)
    // Final fallback: browser SpeechSynthesis — works offline, no key needed
    if (isWebSpeechSupported()) {
      await playTtsViaWebSpeech(trimmed, { rate: VOICE_CONFIG.speed, onPlayingChange: setPlaying })
    }
    return null
  }

  const blob = await res.blob()
  if (ctrl.signal.aborted) return null

  // Only push full AI responses — not voice previews (noReplay:true) or individual
  // conversational-mode sentence fragments (caller passes noReplay:true via playTtsAndWait).
  if (!opts.noReplay) pushReplay(blob)

  const url = URL.createObjectURL(blob)
  const audio = new Audio(url)
  currentAudio = audio
  currentUrl = url

  audio.addEventListener('play',  () => { if (currentAudio === audio) setPlaying(true) })
  audio.addEventListener('pause', () => { if (currentAudio === audio && audio.ended) setPlaying(false) })
  audio.addEventListener('ended', () => {
    if (currentAudio === audio) {
      currentAudio = null
      try { URL.revokeObjectURL(url) } catch {}
      if (currentUrl === url) currentUrl = null
    }
    setPlaying(false)
  })
  audio.addEventListener('error', () => {
    devWarn('audio playback error')
    if (currentAudio === audio) {
      currentAudio = null
      try { URL.revokeObjectURL(url) } catch {}
      if (currentUrl === url) currentUrl = null
    }
    setPlaying(false)
  })

  try {
    await audio.play()
    setPlaying(true)
    measure('tts.playback_start', 'tts.request_start')
    recordTtsSuccess()
  } catch (err) {
    devWarn('play() blocked:', err?.message || err)
  }
  return audio
}

// Decode a base64 string to a Uint8Array. Used for the with-timestamps
// endpoint, which returns the audio body inline as base64.
function base64ToBytes(b64) {
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

// Group character-level alignment into word-level chunks so callers can
// highlight progressively without strobing every glyph.
export function tokenizeAlignment(alignment) {
  if (!alignment || !alignment.characters) return []
  const chars = alignment.characters
  const starts = alignment.character_start_times_seconds || []
  const ends = alignment.character_end_times_seconds || []
  const out = []
  let cur = null
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]
    const s = starts[i] ?? 0
    const e = ends[i] ?? s
    const isWS = /\s/.test(c)
    if (isWS) {
      if (cur) { out.push(cur); cur = null }
      out.push({ text: c, start: s, end: e, isSpace: true })
    } else {
      if (!cur) cur = { text: '', start: s, end: e, isSpace: false }
      cur.text += c
      cur.end = e
    }
  }
  if (cur) out.push(cur)
  return out
}

// Speak `text` AND get back alignment data for closed captions.
export async function playTtsWithCaptions(text, opts = {}) {
  const trimmed = String(text || '').trim()
  if (!trimmed) return null

  cancelCurrent()
  const ctrl = new AbortController()
  currentAbort = ctrl

  let res
  try {
    res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        text: trimmed.slice(0, TTS_CHUNK_LIMIT),
        voiceId: opts.voiceId || VOICE_CONFIG.voiceId,
        modelId: opts.modelId || VOICE_CONFIG.modelId,
        withTimestamps: true,
        ...(ELEVEN_CONFIG.key ? { apiKey: ELEVEN_CONFIG.key } : {}),
      }),
      signal: ctrl.signal,
    })
  } catch (err) {
    if (err?.name !== 'AbortError') devWarn('captions fetch failed:', err?.message || err)
    return null
  }

  if (!res.ok) {
    let detail = ''
    try { detail = (await res.json())?.error || '' } catch {}
    devWarn(`captions ${res.status}: ${detail || res.statusText}`)
    return null
  }

  let payload
  try { payload = await res.json() } catch (err) {
    devWarn('captions json parse failed:', err?.message || err)
    return null
  }
  if (ctrl.signal.aborted) return null

  const audioBytes = base64ToBytes(payload.audio_base64 || '')
  const blob = new Blob([audioBytes], { type: 'audio/mpeg' })
  if (!opts.noReplay) pushReplay(blob)

  const url = URL.createObjectURL(blob)
  const audio = new Audio(url)
  currentAudio = audio
  currentUrl = url

  audio.addEventListener('play',  () => { if (currentAudio === audio) setPlaying(true) })
  audio.addEventListener('ended', () => {
    if (currentAudio === audio) {
      currentAudio = null
      try { URL.revokeObjectURL(url) } catch {}
      if (currentUrl === url) currentUrl = null
    }
    setPlaying(false)
  })
  audio.addEventListener('error', () => {
    devWarn('audio playback error')
    if (currentAudio === audio) {
      currentAudio = null
      try { URL.revokeObjectURL(url) } catch {}
      if (currentUrl === url) currentUrl = null
    }
    setPlaying(false)
  })

  try {
    await audio.play()
    setPlaying(true)
  } catch (err) {
    devWarn('play() blocked:', err?.message || err)
  }

  const alignment = payload.normalized_alignment || payload.alignment || null
  return {
    audio,
    alignment,
    tokens: tokenizeAlignment(alignment),
    abort: () => cancelCurrent(),
  }
}

// Play `text` via TTS and resolve only after the audio finishes (or is stopped).
// Used by ConversationalVoice to serialise sentence-by-sentence playback.
export async function playTtsAndWait(text, opts = {}) {
  // Sentence-by-sentence playback — suppress replay-buffer push so the buffer
  // holds whole AI responses (pushed by the direct playTtsForReply callers in
  // Chat.jsx and QuickChatLauncher), not sentence fragments.
  const audio = await playTtsForReply(text, { ...opts, noReplay: true })
  if (!audio) return
  await new Promise((resolve) => {
    const cleanup = () => {
      audio.removeEventListener('ended', cleanup)
      audio.removeEventListener('error', cleanup)
      audio.removeEventListener('pause', onPause)
      resolve()
    }
    const onPause = () => {
      // Resolve early if audio was stopped externally (e.g. stopVoice call)
      if (audio.paused) cleanup()
    }
    audio.addEventListener('ended', cleanup)
    audio.addEventListener('error', cleanup)
    audio.addEventListener('pause', onPause)
  })
}

// Public stop — used by chat when the user clicks "stop voice" or starts a new conversation.
export function stopVoice() {
  cancelEpoch++
  cancelCurrent()
}

// Read-only snapshot for UI ("is voice currently speaking?").
export function isVoicePlaying() {
  return !!currentAudio && !currentAudio.paused
}

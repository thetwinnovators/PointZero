// src/lib/voice/conversationalVoice.js
// Real-time conversational voice orchestrator.
//
// State machine:
//   idle -> listening -> thinking -> speaking -> listening -> ...
//
// Flow:
//   1. User speaks  -> SpeechRecognition fires isFinal results
//   2. Silence timer fires -> call onSend(transcript)
//   3. handleSend streams tokens -> each chunk fed to sentence splitter
//   4. Splitter emits sentences -> queued for TTS playback
//   5. TTS queue drains -> back to listening
//   6. User speaks DURING thinking/speaking -> interrupt, restart
//
// Usage (from Chat.jsx hook):
//   const cv = new ConversationalVoice()
//   cv.start({ onSend: async (text, opts) => handleSend(text, [], opts) })
//   cv.stop()
//   cv.subscribe((state, interim) => ...)

import { playTtsAndWait, stopVoice } from './player.js'
import { createSentenceSplitter } from './sentenceSplitter.js'
import { mark } from '../perf.js'
import { acquireMic, releaseMic } from './micArbiter.js'
import { VOICE_CONFIG } from './voiceConfig.js'

export const CONV_STATE = {
  IDLE:      'idle',
  LISTENING: 'listening',
  THINKING:  'thinking',
  SPEAKING:  'speaking',
}

// How long to wait after the last isFinal result before sending the message.
// Falls back to 900 ms; overridden at runtime via VOICE_CONFIG.silenceMs.
function getSilenceMs() { return VOICE_CONFIG.silenceMs ?? 900 }

function isSpeechSupported() {
  return (
    typeof window !== 'undefined' &&
    (window.SpeechRecognition || window.webkitSpeechRecognition)
  )
}

export class ConversationalVoice {
  // ── private fields ──────────────────────────────────────────────────────
  _state = CONV_STATE.IDLE
  _recognition = null
  _interimTranscript = ''
  _finalTranscript = ''
  _silenceTimer = null
  _ttsQueue = []        // sentences waiting to be spoken
  _ttsDraining = false  // prevents concurrent drain loops
  _splitter = null
  _onSend = null        // async (text, opts) => void
  _listeners = new Set()

  // ── public API ──────────────────────────────────────────────────────────

  get state() { return this._state }
  get interimTranscript() { return this._interimTranscript }

  // Subscribe to state changes. Returns unsubscribe fn.
  subscribe(fn) {
    this._listeners.add(fn)
    fn(this._state, this._interimTranscript)
    return () => this._listeners.delete(fn)
  }

  // Start conversational mode. Returns false if SpeechRecognition unavailable.
  start({ onSend }) {
    if (!isSpeechSupported()) return false
    if (!acquireMic('conversation')) {
      console.warn('[conv-voice] mic already in use by wake-word — stop wake-word before starting conversational mode')
      return false
    }
    if (this._state !== CONV_STATE.IDLE) return true // already running
    this._onSend = onSend
    this._startRecognition()
    this._setState(CONV_STATE.LISTENING, '')
    return true
  }

  // Stop everything and return to idle.
  stop() {
    this._teardown()
    this._setState(CONV_STATE.IDLE, '')
  }

  // Feed an LLM token chunk. Called once per token from handleSend.
  pushToken(chunk) {
    if (this._state !== CONV_STATE.THINKING && this._state !== CONV_STATE.SPEAKING) return
    if (this._state === CONV_STATE.THINKING) this._setState(CONV_STATE.SPEAKING)
    this._splitter?.push(chunk)
  }

  // Signal LLM stream finished. Flushes any remaining buffer text.
  finishStream() {
    this._splitter?.finish()
    // Kick the drain loop — it'll go back to listening when queue is empty.
    this._drainTts()
  }


  // ── private helpers ──────────────────────────────────────────────────────

  _emit() {
    for (const fn of this._listeners) {
      try { fn(this._state, this._interimTranscript) } catch {}
    }
  }

  _setState(s, interim) {
    this._state = s
    if (interim !== undefined) this._interimTranscript = interim
    this._emit()
  }

  _startRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    const rec = new SpeechRecognition()
    rec.continuous = true
    rec.interimResults = true
    rec.lang = 'en-US'
    rec.maxAlternatives = 1
    this._recognition = rec

    rec.onresult = (e) => {
      let interim = ''
      let finals = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) finals += r[0].transcript
        else interim += r[0].transcript
      }
      if (interim) {
        this._interimTranscript = interim
        this._emit()
        // Interrupt early on substantial interim speech — don't wait for isFinal.
        if (interim.length > 5 && (this._state === CONV_STATE.SPEAKING || this._state === CONV_STATE.THINKING)) {
          this._interrupt()
        }
      }
      if (finals) {
        this._finalTranscript += finals
        this._interimTranscript = ''
        this._emit()
        // Interrupt any ongoing TTS/thinking when user speaks
        if (this._state === CONV_STATE.SPEAKING || this._state === CONV_STATE.THINKING) {
          this._interrupt()
        }
        this._scheduleSend()
      }
    }

    rec.onerror = (e) => {
      if (e.error === 'aborted' || e.error === 'no-speech') return
      console.warn('[conv-voice] recognition error:', e.error)
    }

    // Auto-restart: Chrome stops recognition after ~60 s of silence.
    rec.onend = () => {
      if (this._state !== CONV_STATE.IDLE) {
        try { rec.start() } catch {}
      }
    }

    try { rec.start() } catch (err) {
      console.warn('[conv-voice] recognition start failed:', err)
    }

    // Sentence splitter feeds TTS queue
    this._splitter = createSentenceSplitter((sentence) => {
      this._ttsQueue.push(sentence)
      this._drainTts()
    })
  }


  _teardown() {
    releaseMic('conversation')           // release before any async teardown steps
    this._clearSilenceTimer()
    if (this._recognition) {
      try { this._recognition.abort() } catch {}
      this._recognition = null
    }
    stopVoice()
    this._ttsQueue = []
    this._ttsDraining = false
    this._splitter?.reset()
    this._splitter = null
    this._finalTranscript = ''
    this._interimTranscript = ''
    this._onSend = null
  }

  _interrupt() {
    // Cancel TTS and discard sentence queue
    stopVoice()
    this._ttsQueue = []
    this._ttsDraining = false
    // Reset splitter so partial buffer from old stream is discarded
    this._splitter?.reset()
    this._setState(CONV_STATE.LISTENING, '')
  }

  _scheduleSend() {
    this._clearSilenceTimer()
    this._silenceTimer = setTimeout(() => {
      const text = this._finalTranscript.trim()
      this._finalTranscript = ''
      this._interimTranscript = ''
      if (!text || this._state === CONV_STATE.IDLE) return
      this._sendMessage(text)
    }, getSilenceMs())
  }

  _clearSilenceTimer() {
    if (this._silenceTimer !== null) {
      clearTimeout(this._silenceTimer)
      this._silenceTimer = null
    }
  }

  async _sendMessage(text) {
    if (!this._onSend || this._state === CONV_STATE.IDLE) return
    this._setState(CONV_STATE.THINKING, '')
    const cv = this  // keep reference stable across await
    try {
      await cv._onSend(text, {
        onToken:     (chunk) => cv.pushToken(chunk),
        onStreamEnd: ()      => cv.finishStream(),
      })
    } catch (err) {
      if (err?.name !== 'AbortError') console.warn('[conv-voice] send error:', err)
    }
    // If stream ended without tokens (e.g. Ollama offline), go back to listening
    if (cv._state === CONV_STATE.THINKING) {
      cv._setState(CONV_STATE.LISTENING, '')
    }
  }

  async _drainTts() {
    // Prevent re-entrant drains
    if (this._ttsDraining) return
    this._ttsDraining = true
    let firstSentence = true
    while (this._ttsQueue.length > 0 && this._state !== CONV_STATE.IDLE) {
      const sentence = this._ttsQueue.shift()
      if (firstSentence) {
        mark('tts.playback_start')
        firstSentence = false
      }
      try {
        await playTtsAndWait(sentence)
      } catch {}
    }
    this._ttsDraining = false
    // After TTS queue drains and stream is done, return to listening
    if (this._state === CONV_STATE.SPEAKING) {
      this._setState(CONV_STATE.LISTENING, '')
    }
  }
}

// Singleton for the Chat component to share
export const conversationalVoice = new ConversationalVoice()

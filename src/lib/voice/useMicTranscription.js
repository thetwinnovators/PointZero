import { useCallback, useEffect, useRef, useState } from 'react'
import { startRecording, transcribeBlob, MAX_RECORD_MS } from './stt.js'
import { VOICE_CONFIG } from './voiceConfig.js'
import { mark, measure } from '../perf.js'

// Known Whisper hallucinations on near-silent or very short recordings.
// These should be discarded rather than inserted into the draft.
const WHISPER_HALLUCINATIONS = new Set([
  'you', 'thanks for watching!', 'thank you for watching.',
  'thank you for watching', 'thanks for watching', '.', 'bye.', 'bye',
])

function isHallucination(text) {
  return WHISPER_HALLUCINATIONS.has(String(text || '').toLowerCase().trim())
}

// React hook wrapping local-Whisper STT with Web Speech API preview.
//
// Behavior:
//   - Click toggle → starts recording + starts Web Speech API recognition in parallel
//   - Click again  → stops recording; Web Speech final text fills draft immediately (<300ms)
//   - Whisper runs in background; when it resolves it replaces the draft with better result
//   - If Web Speech is unavailable the hook degrades to Whisper-only (original behavior)
export function useMicTranscription({ getDraft, setDraft }) {
  const [listening,    setListening]    = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [error,        setError]        = useState(null)
  const [audioLevel,   setAudioLevel]   = useState(0)   // 0–1 RMS mic level while recording
  const [secondsLeft, setSecondsLeft] = useState(null)   // null = not near limit; 1–15 = countdown

  const recorderRef     = useRef(null)
  const recognitionRef  = useRef(null)
  const baseTextRef     = useRef('')         // draft at recording-start
  const previewTextRef  = useRef('')         // last Web Speech final result
  const transcribingRef = useRef(false)
  const transcribeAbortRef = useRef(null)
  const countdownRef = useRef(null)

  const supported = typeof window !== 'undefined'
    && typeof window.MediaRecorder !== 'undefined'
    && !!navigator?.mediaDevices?.getUserMedia

  const speechSupported = typeof window !== 'undefined'
    && !!(window.SpeechRecognition || window.webkitSpeechRecognition)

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
          const t = e.results[i][0].transcript.trim()
          if (t) {
            previewTextRef.current = previewTextRef.current
              ? `${previewTextRef.current} ${t}`
              : t
          }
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
      transcribeAbortRef.current = new AbortController()
      const ctl = await startRecording({ onLevel: (l) => setAudioLevel(l) })
      recorderRef.current = ctl
      _startPreviewRecognizer()
      setListening(true)
      // Start a countdown timer — show a warning in the last 15 seconds before auto-stop.
      const recStart = Date.now()
      countdownRef.current = setInterval(() => {
        const remaining = Math.ceil((MAX_RECORD_MS - (Date.now() - recStart)) / 1000)
        if (remaining <= 15) setSecondsLeft(remaining)
        if (remaining <= 0) { clearInterval(countdownRef.current); countdownRef.current = null }
      }, 500)
    } catch (err) {
      const msg = /denied|not allowed/i.test(String(err?.message))
        ? 'Mic permission denied — allow it in the browser.'
        : (err?.message || 'mic init failed')
      setError(msg)
    }
  }, [supported, listening, getDraft])

  function _clearCountdown() {
    if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null }
    setSecondsLeft(null)
  }

  const stopMic = useCallback(async () => {
    const ctl = recorderRef.current
    if (!ctl) { setListening(false); return }
    recorderRef.current = null
    setListening(false)
    _clearCountdown()   // ← add this
    _stopPreviewRecognizer()

    // ── Step 1: show Web Speech preview immediately ──────────────────────────
    const preview = previewTextRef.current.trim()
    // Discard known Web Speech / Whisper hallucinations on near-silent clips.
    if (preview && !isHallucination(preview)) {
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

      // Debug: log so we can see what was captured in the browser console.
      if (import.meta.env.DEV) console.log('[stt] blob size:', blob.size, 'bytes · type:', blob.type)

      // A very small blob almost certainly means the recording was stopped
      // too quickly — there's no real audio to transcribe.
      if (blob.size < 800) {
        setError('Recording too short — hold the mic button while speaking.')
        return
      }

      mark('stt.request_start')
      const text = await transcribeBlob(blob, { mode: VOICE_CONFIG.sttMode ?? 'interactive', signal: transcribeAbortRef.current?.signal })
      measure('stt.duration', 'stt.request_start')

      // Debug: log what Whisper returned.
      if (import.meta.env.DEV) console.log('[stt] whisper result:', JSON.stringify(text))

      // Discard Whisper hallucination "you" — common on silent / very short clips.
      // Keep whatever Web Speech preview was already shown (Step 1) or the baseline.
      if (text && !isHallucination(text)) {
        const base = baseTextRef.current
        const sep  = base && !/\s$/.test(base) ? ' ' : ''
        setDraft(base + sep + text)
        baseTextRef.current = base + sep + text
      } else if (!preview || isHallucination(preview)) {
        // Whisper responded but returned empty or a known hallucination.
        // Most common cause: opus codec mismatch or near-silent recording.
        setError(
          text
            ? 'Whisper returned a hallucination — try speaking louder or closer to the mic.'
            : 'Whisper transcribed empty audio — try speaking louder, or check the Docker container logs on :9000 for codec errors.'
        )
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
    transcribeAbortRef.current?.abort()
    _clearCountdown()   // ← add this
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

  return { listening, transcribing, error, audioLevel, supported, toggleMic, startMic, stopMic, cancelMic, rebase, secondsLeft }
}

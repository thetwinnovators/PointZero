// src/lib/voice/useWakeWord.js
// Wake-word detection hook using Web Speech API continuous recognition.
//
// Browser implementation with accepted limitations:
//   - Uses SpeechRecognition (browser SR), not a dedicated wake-word engine.
//   - Chrome auto-stops recognition after ~60 s of silence; onend restarts it
//     with a 500 ms delay to prevent tight spin-loops on rapid auto-stops.
//   - The mic handoff on detection: recognition.stop() fires, QuickChatLauncher
//     waits 150 ms, then MediaRecorder.getUserMedia() starts — that gap is
//     enough for Chrome to release the mic between the two capture paths.
//   - 3-second cooldown between consecutive wake-word fires (prevents double-trigger).
//
// Every failure mode is SURFACED, not swallowed: the hook publishes its state
// via getWakeWordStatus() + 'fm-wake-word-status' events so the voice panel can
// show WHY listening isn't happening (permission, mic contention, no speech
// service) instead of failing silently.
//
// Wake phrase: configurable (default "FlowAgent"). Non-word characters (spaces,
// punctuation) are stripped so "Hey, Jarvis" and "hey jarvis" both match "HeyJarvis" after normalisation.

import { useEffect, useRef } from 'react'
import { acquireMic, releaseMic } from './micArbiter.js'

// ── Observable status ────────────────────────────────────────────────────────
// 'off' | 'unsupported' | 'starting' | 'listening' | 'mic-busy'
// | 'permission-denied' | 'no-mic' | 'unavailable'
let _status = 'off'

export function getWakeWordStatus() { return _status }

function setStatus(next) {
  if (_status === next) return
  _status = next
  console.info(`[wake-word] status: ${next}`)
  try { window.dispatchEvent(new CustomEvent('fm-wake-word-status', { detail: next })) } catch { /* SSR */ }
}

export default function useWakeWord({ enabled, word = 'FlowAgent' }) {
  const errorRef    = useRef(false)  // true after a terminal error — stops restarts
  const cooldownRef = useRef(false)  // true for 3 s after a wake-word fires
  const activeRef   = useRef(false)  // flipped false on cleanup to guard timers

  useEffect(() => {
    const SpeechAPI = typeof window !== 'undefined'
      && (window.SpeechRecognition || window.webkitSpeechRecognition)

    if (!enabled)   { setStatus('off'); return }
    if (!SpeechAPI) { setStatus('unsupported'); return }

    errorRef.current    = false  // reset on re-enable
    cooldownRef.current = false  // clear any lingering cooldown on re-run (e.g. word changed mid-cooldown)
    activeRef.current   = true

    let recognition   = null
    let restartTimer  = null
    let acquireTimer  = null
    let networkErrors = 0
    let permWatch     = null

    const begin = () => {
      if (!activeRef.current || errorRef.current) return

      // Only one SpeechRecognition can run per page (Chrome limitation). If
      // conversation mode owns the mic, RETRY until it frees up — a one-shot
      // check here used to kill wake word for the whole session whenever the
      // toggle flipped while another voice mode was active.
      if (!acquireMic('wake-word')) {
        setStatus('mic-busy')
        acquireTimer = setTimeout(begin, 1500)
        return
      }

      recognition = new SpeechAPI()
      recognition.continuous     = true
      recognition.interimResults = true   // process partial results for faster detection
      recognition.lang           = 'en-US'

      recognition.onstart = () => setStatus('listening')

      recognition.onresult = (event) => {
        networkErrors = 0  // real results — the speech service is reachable
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript
            .toLowerCase()
            .replace(/[^\w]/g, '')  // strip spaces AND punctuation ("hey, jarvis" → "heyjarvis")
          const needle = word.toLowerCase().replace(/[^\w]/g, '')
          if (transcript.includes(needle) && !cooldownRef.current) {
            cooldownRef.current = true
            setTimeout(() => { cooldownRef.current = false }, 3000)
            // Hand the mic slot to conversational mode before firing the event
            // so it can acquire immediately without being blocked by us.
            releaseMic('wake-word')
            window.dispatchEvent(new CustomEvent('fm-wake-word'))
            break
          }
        }
      }

      recognition.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          errorRef.current = true  // mic permission denied — stop until granted (see permWatch)
          setStatus('permission-denied')
        } else if (e.error === 'audio-capture') {
          errorRef.current = true  // no microphone device at all
          setStatus('no-mic')
        } else if (e.error === 'network') {
          // Chromium forks without Google's speech backend (Brave, Electron,
          // ungoogled builds) fail EVERY start with 'network'. Three in a row
          // with zero results means the service isn't coming back — stop the
          // silent restart loop and say so.
          networkErrors++
          if (networkErrors >= 3) {
            errorRef.current = true
            setStatus('unavailable')
          }
        }
        // 'no-speech' / 'aborted' are normal — onend restarts naturally
      }

      recognition.onend = () => {
        // Chrome stops recognition after long silence even with continuous=true.
        // Restart after a short delay so a rapid sequence of auto-stops doesn't
        // create a tight loop that pegs the CPU.
        if (!activeRef.current || errorRef.current) return
        restartTimer = setTimeout(() => {
          restartTimer = null
          if (!activeRef.current || errorRef.current) return
          try { recognition.start() } catch { /* race: already started */ }
        }, 500)
      }

      setStatus('starting')
      try { recognition.start() } catch { /* may fail if mic already in use on load */ }
    }

    begin()

    // Permission recovery: if the user grants mic access AFTER a denial, resume
    // automatically instead of requiring an off/on toggle cycle.
    try {
      const q = navigator.permissions?.query?.({ name: 'microphone' })
      if (q?.then) {
        q.then((p) => {
          permWatch = p
          p.onchange = () => {
            if (p.state === 'granted' && activeRef.current && errorRef.current) {
              errorRef.current = false
              networkErrors = 0
              if (recognition) { try { recognition.start() } catch { /* already running */ } }
              else begin()
            }
          }
        }).catch(() => {})
      }
    } catch { /* Permissions API unavailable — manual toggle cycle still works */ }

    return () => {
      clearTimeout(restartTimer)   // cancel any pending restart before it fires
      clearTimeout(acquireTimer)   // cancel a pending mic-slot retry
      activeRef.current = false
      if (permWatch) permWatch.onchange = null
      releaseMic('wake-word')
      if (recognition) {
        recognition.onend = null   // prevent the restart timer from firing after cleanup
        try { recognition.stop() } catch { /* already stopped */ }
      }
      setStatus('off')
    }
  }, [enabled, word])
}

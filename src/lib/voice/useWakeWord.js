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
//   - Silently no-ops when SpeechRecognition is unavailable (Firefox, old browsers).
//   - Permanently stops restart loop on 'not-allowed' mic permission error.
//
// Wake phrase: configurable (default "FlowAgent"). Non-word characters (spaces,
// punctuation) are stripped so "Hey, Jarvis" and "hey jarvis" both match "HeyJarvis" after normalisation.

import { useEffect, useRef } from 'react'
import { acquireMic, releaseMic } from './micArbiter.js'

export default function useWakeWord({ enabled, word = 'FlowAgent' }) {
  const errorRef    = useRef(false)  // true after 'not-allowed' — stops restarts
  const cooldownRef = useRef(false)  // true for 3 s after a wake-word fires
  const activeRef   = useRef(false)  // flipped false on cleanup to guard the restart timer

  useEffect(() => {
    const SpeechAPI = typeof window !== 'undefined'
      && (window.SpeechRecognition || window.webkitSpeechRecognition)

    if (!SpeechAPI || !enabled) return

    errorRef.current   = false  // reset on re-enable
    cooldownRef.current = false  // clear any lingering cooldown on re-run (e.g. word changed mid-cooldown)
    activeRef.current  = true

    // Only one SpeechRecognition can run per page (Chrome limitation).
    // If conversation mode already owns the mic, skip wake-word recognition.
    if (!acquireMic('wake-word')) return

    const recognition = new SpeechAPI()
    recognition.continuous     = true
    recognition.interimResults = true   // process partial results for faster detection
    recognition.lang           = 'en-US'

    recognition.onresult = (event) => {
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
      if (e.error === 'not-allowed') {
        errorRef.current = true  // mic permission denied — stop restart loop permanently
      }
      // Other errors (network, aborted) are handled by onend restarting naturally
    }

    let restartTimer = null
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

    try { recognition.start() } catch { /* may fail if mic already in use on load */ }

    return () => {
      clearTimeout(restartTimer)         // cancel any pending restart before it fires
      activeRef.current = false
      releaseMic('wake-word')
      recognition.onend = null   // prevent the restart timer from firing after cleanup
      try { recognition.stop() } catch {}
    }
  }, [enabled, word])
}

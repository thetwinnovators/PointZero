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
// Wake phrase: configurable (default "FlowAgent"). Whitespace is collapsed so
// "Flow Agent" also matches "flowagent" after normalisation.

import { useEffect, useRef } from 'react'

export default function useWakeWord({ enabled, word = 'FlowAgent' }) {
  const errorRef    = useRef(false)  // true after 'not-allowed' — stops restarts
  const cooldownRef = useRef(false)  // true for 3 s after a wake-word fires
  const activeRef   = useRef(false)  // flipped false on cleanup to guard the restart timer

  useEffect(() => {
    const SpeechAPI = typeof window !== 'undefined'
      && (window.SpeechRecognition || window.webkitSpeechRecognition)

    if (!SpeechAPI || !enabled) return

    errorRef.current  = false   // reset on re-enable
    activeRef.current = true

    const recognition = new SpeechAPI()
    recognition.continuous     = true
    recognition.interimResults = true   // process partial results for faster detection
    recognition.lang           = 'en-US'

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript
          .toLowerCase()
          .replace(/\s+/g, '')  // collapse spaces so "Flow Agent" matches "flowagent"
        const needle = word.toLowerCase().replace(/\s+/g, '')
        if (transcript.includes(needle) && !cooldownRef.current) {
          cooldownRef.current = true
          setTimeout(() => { cooldownRef.current = false }, 3000)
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

    recognition.onend = () => {
      // Chrome stops recognition after long silence even with continuous=true.
      // Restart after a short delay so a rapid sequence of auto-stops doesn't
      // create a tight loop that pegs the CPU.
      if (!activeRef.current || errorRef.current) return
      setTimeout(() => {
        if (!activeRef.current || errorRef.current) return
        try { recognition.start() } catch { /* race: already started */ }
      }, 500)
    }

    try { recognition.start() } catch { /* may fail if mic already in use on load */ }

    return () => {
      activeRef.current = false
      recognition.onend = null   // prevent the restart timer from firing after cleanup
      try { recognition.stop() } catch {}
    }
  }, [enabled, word])
}

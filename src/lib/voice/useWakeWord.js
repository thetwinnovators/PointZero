// src/lib/voice/useWakeWord.js
// React hook that runs Web Speech API in continuous background mode and fires
// a CustomEvent('fm-wake-word') on the window when it detects "FlowAgent".
//
// Lifecycle:
//   - Starts SpeechRecognition on mount when enabled=true
//   - Auto-restarts when Chrome stops recognition after silence (onend)
//   - Stops cleanly on unmount or when enabled flips true→false (effect re-runs)
//   - 3-second cooldown between consecutive wake-word fires (prevents double-trigger)
//   - Silently no-ops when SpeechRecognition is unavailable (Firefox, old browsers)
//   - Sets errorRef on 'not-allowed' to stop the restart loop permanently

import { useEffect, useRef } from 'react'

export default function useWakeWord({ enabled }) {
  const errorRef   = useRef(false)   // true after 'not-allowed' — stops restarts
  const cooldownRef = useRef(false)  // true for 3s after a wake word fires

  useEffect(() => {
    // Re-read on each effect run so tests can inject mocks before renderHook
    const SpeechAPI = typeof window !== 'undefined'
      && (window.SpeechRecognition || window.webkitSpeechRecognition)

    if (!SpeechAPI || !enabled) return

    errorRef.current = false  // reset each time effect re-runs (e.g. user re-enables)

    const recognition = new SpeechAPI()
    recognition.continuous     = true
    recognition.interimResults = true
    recognition.lang           = 'en-US'

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript
          .toLowerCase()
          .replace(/\s+/g, '')  // collapse whitespace so "Flow Agent" also matches
        if (transcript.includes('flowagent') && !cooldownRef.current) {
          cooldownRef.current = true
          setTimeout(() => { cooldownRef.current = false }, 3000)
          window.dispatchEvent(new CustomEvent('fm-wake-word'))
          break
        }
      }
    }

    recognition.onerror = (e) => {
      if (e.error === 'not-allowed') {
        errorRef.current = true  // mic permission denied — stop trying to restart
      }
      // Other errors (network, aborted) let onend handle the restart
    }

    recognition.onend = () => {
      // Chrome stops recognition after ~60s of silence; restart unless we're
      // shutting down (onend nulled by cleanup) or a fatal error occurred.
      if (enabled && !errorRef.current) {
        try { recognition.start() } catch { /* ignore race conditions */ }
      }
    }

    try { recognition.start() } catch { /* may fail if mic already in use */ }

    return () => {
      recognition.onend = null  // prevent restart when we intentionally stop
      try { recognition.stop() } catch {}
    }
  }, [enabled])
}

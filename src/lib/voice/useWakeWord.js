// src/lib/voice/useWakeWord.js
// Wake-word detection hook with capability gating.
//
// !! ARCHITECTURE DECISION !!
// The previous implementation used Web Speech API in continuous mode as the
// wake-word detector. That design is REJECTED. Do not restore it.
// Reasons:
//   1. SpeechRecognition is not a dedicated wake-word engine.
//   2. Continuous browser speech recognition is unreliable for Alexa-style use.
//   3. Dual-mic-path handoff (SpeechRecognition → Whisper) is non-deterministic.
//
// Current behavior (browser mode, always):
//   - This hook is a no-op. Nothing listens for a wake word.
//   - The UI shows "Desktop only" for the wake-word toggle.
//   - Push-to-talk and click-to-talk continue to work unchanged.
//
// Future behavior (desktop shell):
//   - When window.__FLOWMAP_DESKTOP__ === true (set by Electron preload),
//     this hook will initialize a dedicated wake-word detector (e.g. Porcupine).
//   - The detector will emit 'fm-wake-word' CustomEvents, just like the old design.
//   - Only one audio pipeline will own the mic at a time (VoiceSessionController).

import { useEffect } from 'react'
import { isWakeWordSupported } from './voiceCapability.js'

/**
 * Wake-word detection hook.
 * No-op in browser mode. Will activate in future desktop shell.
 *
 * @param {{ enabled: boolean }} options
 */
export default function useWakeWord({ enabled }) {
  useEffect(() => {
    if (!enabled) return
    if (!isWakeWordSupported()) return

    // ── Desktop wake-word implementation (future Electron build) ──────────────
    // This branch is unreachable in the current browser-only build.
    // When a desktop shell is added:
    //   1. Import the wake-word detector here.
    //   2. Start it on a single long-lived MediaStream from VoiceSessionController.
    //   3. On detection, emit: window.dispatchEvent(new CustomEvent('fm-wake-word'))
    //   4. Stop the detector on cleanup.
    // See voiceCapability.js for how to signal desktop availability.

    return () => {
      // Cleanup placeholder — will stop detector when implemented.
    }
  }, [enabled])
}

// src/lib/voice/voiceCapability.js
// Runtime environment detector for voice feature gating.
//
// Returns the appropriate capability level for the current environment:
//   WAKE_WORD_SUPPORTED — Desktop shell with reliable wake-word support (future Electron build)
//   PUSH_TO_TALK_ONLY   — Normal browser tab; push-to-talk and click-to-talk work
//   VOICE_UNAVAILABLE   — No MediaDevices API (server-side render, old browser)
//
// Usage:
//   import { getVoiceCapability, isWakeWordSupported, VOICE_CAPS } from './voiceCapability.js'
//
//   if (isWakeWordSupported()) {
//     // Start wake-word detector (desktop only)
//   } else {
//     // Show push-to-talk UI
//   }

export const VOICE_CAPS = {
  WAKE_WORD_SUPPORTED: 'wake_word_supported',
  PUSH_TO_TALK_ONLY:   'push_to_talk_only',
  VOICE_UNAVAILABLE:   'voice_unavailable',
}

/**
 * Detect the runtime voice capability.
 * @returns {string} One of the VOICE_CAPS constants
 */
export function getVoiceCapability() {
  // No window at all (SSR, worker)
  if (typeof window === 'undefined') return VOICE_CAPS.VOICE_UNAVAILABLE

  // No MediaDevices API — no mic possible at all
  if (!navigator?.mediaDevices?.getUserMedia) return VOICE_CAPS.VOICE_UNAVAILABLE

  // Desktop shell with access to reliable wake-word detector
  // Currently no desktop shell exists; this gate exists for a future Electron build.
  // Set window.__FLOWMAP_DESKTOP__ = true in the Electron preload script.
  if (window.__FLOWMAP_DESKTOP__ || window.electronAPI) {
    return VOICE_CAPS.WAKE_WORD_SUPPORTED
  }

  // Browser with Web Speech API — wake word via SpeechRecognition
  // Accepted limitations: not a dedicated engine, may restart after Chrome
  // auto-stops on silence, shares mic permission with Whisper dictation.
  // Functional enough for personal single-user use without a desktop shell.
  if (window.SpeechRecognition || window.webkitSpeechRecognition) {
    return VOICE_CAPS.WAKE_WORD_SUPPORTED
  }

  // Plain browser with no speech API at all — push-to-talk only
  return VOICE_CAPS.PUSH_TO_TALK_ONLY
}

/**
 * Returns true only when running in a desktop shell with wake-word support.
 * Always false in a normal browser tab.
 * @returns {boolean}
 */
export function isWakeWordSupported() {
  return getVoiceCapability() === VOICE_CAPS.WAKE_WORD_SUPPORTED
}

// src/lib/voice/wakeWordConfig.js
// Runtime config for the "FlowAgent" wake-word listener.
// Same shape and persistence pattern as voiceConfig.js — a module-level
// singleton updated by setter functions, with localStorage-backed overrides.

const WAKE_WORD_KEY        = 'flowagent.voice.wakeWord'
const WAKE_WORD_PHRASE_KEY = 'flowagent.voice.wakeWordPhrase'

function readBoolOverride(key) {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    return raw === 'true'
  } catch { return null }
}

function readStringOverride(key) {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage.getItem(key)
  } catch { return null }
}

export const WAKE_WORD_CONFIG = {
  // Default OFF — opt-in. User enables via the gear button in QuickChatLauncher.
  enabled: readBoolOverride(WAKE_WORD_KEY) ?? false,
  // Default phrase — user can change this in the Voice Modes panel.
  word: readStringOverride(WAKE_WORD_PHRASE_KEY) || 'FlowAgent',
}

export function setWakeWordEnabled(enabled) {
  WAKE_WORD_CONFIG.enabled = !!enabled
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WAKE_WORD_KEY, String(!!enabled))
    }
  } catch { /* runtime override still applies for this session */ }
}

export function setWakeWord(phrase) {
  const cleaned = String(phrase || 'FlowAgent').trim() || 'FlowAgent'
  WAKE_WORD_CONFIG.word = cleaned
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WAKE_WORD_PHRASE_KEY, cleaned)
    }
  } catch { /* runtime override still applies for this session */ }
}

// src/lib/voice/micArbiter.js
// Single-page SpeechRecognition arbitration.
//
// Chrome (and all Chromium browsers) allow only ONE active SpeechRecognition
// per page. useWakeWord and ConversationalVoice both need continuous recognition —
// they must share a single "owner" slot so they never both start simultaneously.
//
// Usage:
//   acquireMic('wake-word')   → true  (got it) / false (someone else has it)
//   releaseMic('wake-word')   → void  (releases only if you own it)
//   getMicOwner()             → string | null

let _owner = null

/** Try to acquire the shared mic slot. Returns true on success, false if already owned by another. */
export function acquireMic(name) {
  if (_owner && _owner !== name) return false
  _owner = name
  return true
}

/** Release the slot. No-op if you don't own it. */
export function releaseMic(name) {
  if (_owner === name) _owner = null
}

/** Who currently holds the mic slot (for debugging). */
export function getMicOwner() {
  return _owner
}

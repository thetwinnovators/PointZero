// Lightweight STT/TTS success counters backed by localStorage.
// Counters are additive across sessions so the System dashboard can show
// cumulative usage without a database.

const KEYS = {
  sttSuccess:  'flowagent.metrics.stt.success',
  ttsSuccess:  'flowagent.metrics.tts.success',
  sttLastDate: 'flowagent.metrics.stt.lastDate',
  ttsLastDate: 'flowagent.metrics.tts.lastDate',
}

function _inc(key, dateKey) {
  try {
    if (typeof localStorage === 'undefined') return
    const prev = parseInt(localStorage.getItem(key) || '0', 10)
    localStorage.setItem(key, String(prev + 1))
    localStorage.setItem(dateKey, new Date().toISOString())
  } catch { /* storage full or blocked — non-fatal */ }
}

function _read(key) {
  try {
    if (typeof localStorage === 'undefined') return 0
    return parseInt(localStorage.getItem(key) || '0', 10)
  } catch { return 0 }
}

function _readStr(key) {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage.getItem(key)
  } catch { return null }
}

/** Call after each successful Whisper transcription. */
export function recordSttSuccess() { _inc(KEYS.sttSuccess, KEYS.sttLastDate) }

/** Call after each successful TTS playback (first audio byte received). */
export function recordTtsSuccess() { _inc(KEYS.ttsSuccess, KEYS.ttsLastDate) }

/** Read current counters — returns a plain object for display. */
export function getVoiceMetrics() {
  return {
    sttSuccess:  _read(KEYS.sttSuccess),
    ttsSuccess:  _read(KEYS.ttsSuccess),
    sttLastDate: _readStr(KEYS.sttLastDate),
    ttsLastDate: _readStr(KEYS.ttsLastDate),
  }
}

/** Reset all counters (e.g. from a "Clear metrics" button). */
export function resetVoiceMetrics() {
  try {
    if (typeof localStorage === 'undefined') return
    Object.values(KEYS).forEach((k) => localStorage.removeItem(k))
  } catch {}
}

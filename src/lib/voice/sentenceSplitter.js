// src/lib/voice/sentenceSplitter.js
// Accumulates streamed LLM tokens and calls `onSentence` whenever a complete
// sentence boundary is detected. Used by conversational voice mode to start
// TTS incrementally — the user hears the first sentence while the model is
// still generating the rest of the reply.
//
// Splitting rules:
//   • . ! ? followed by whitespace -> sentence end
//   • Two or more consecutive newlines -> paragraph break
//   • Minimum MIN_CHARS chars before boundary (avoids "e.g." "Dr." etc.)

const MIN_CHARS = 14

// Matches . ! ? followed by whitespace  OR  blank line (2+ newlines)
const BOUNDARY_RE = /[.!?](?=[ \t\n])|[ \t]*\n[ \t]*\n/

export function createSentenceSplitter(onSentence) {
  let buffer = ''

  function tryFlush() {
    while (buffer.length > MIN_CHARS) {
      const slice = buffer.slice(MIN_CHARS)
      const m = BOUNDARY_RE.exec(slice)
      if (!m) break
      const cutAt = MIN_CHARS + m.index + m[0].length
      const sentence = buffer.slice(0, cutAt).trim()
      buffer = buffer.slice(cutAt).replace(/^\s+/, '')
      if (sentence) onSentence(sentence)
    }
  }

  return {
    push(chunk) {
      buffer += chunk
      tryFlush()
    },
    finish() {
      const remaining = buffer.trim()
      buffer = ''
      if (remaining) onSentence(remaining)
    },
    reset() {
      buffer = ''
    },
  }
}

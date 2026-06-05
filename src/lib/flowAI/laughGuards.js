// src/lib/flowAI/laughGuards.js
const SARCASM_HINTS = [/now actually/i, /seriously\b/i, /not funny/i, /not the time/i]

export function shouldSuppressLaughReaction({ userMessage, lastJokeAt, hasErrorState }) {
  if (hasErrorState) return true
  if (!lastJokeAt) return true
  if (Date.now() - lastJokeAt > 2 * 60 * 1000) return true   // joke was > 2 min ago
  if (SARCASM_HINTS.some(re => re.test(userMessage))) return true
  // contains a real question alongside the laugh?
  if (/\?/.test(userMessage) && userMessage.replace(/(ha|he|lol|lmao|xd|🤣|😂)+/gi, '').trim().length > 10) {
    return true
  }
  return false
}

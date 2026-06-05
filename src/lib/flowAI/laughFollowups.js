// src/lib/flowAI/laughFollowups.js
export const LAUGH_FOLLOWUPS = {
  low: [
    "Where were we?",
    "Okay, back to it.",
    "Anyway, what's next?",
    "While I have you here:",
  ],
  medium: [
    "Alright, productive nudge incoming.",
    "Glad we did that. Now, what were we actually solving?",
    "I'll let myself enjoy that for one more second. Okay, done. What's next?",
  ],
  high: [
    "I needed that. You good? Let's keep going.",
    "Okay laughed-out. Let's do something real.",
    "I am putting my serious face back on. (I don't have a face. The metaphor stands.)",
  ],
}

export function pickFollowup(intensity = 'medium') {
  const pool = LAUGH_FOLLOWUPS[intensity] ?? LAUGH_FOLLOWUPS.medium
  return pool[Math.floor(Math.random() * pool.length)]
}

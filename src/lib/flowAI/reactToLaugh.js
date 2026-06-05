// src/lib/flowAI/reactToLaugh.js
import { detectAmusement } from './detectAmusement.js'
import { LAUGH_REACTIONS } from './laughReactions.js'
import { pickFollowup } from './laughFollowups.js'

// Call this on EVERY inbound user message. If it returns null, no laugh.
// If it returns a string, prepend it to whatever Flow.AI was about to say,
// OR send it standalone if the user only laughed and asked nothing else.
export function reactToLaugh(userMessage, lastJokeContext) {
  const amused = detectAmusement(userMessage)
  if (!amused) return null

  const ctx = lastJokeContext || 'small_talk'
  const reactions = LAUGH_REACTIONS[ctx] || LAUGH_REACTIONS.small_talk
  const reaction = reactions[amused.intensity] || reactions.medium

  const followup = pickFollowup(amused.intensity)

  return `${reaction} ${followup}`
}

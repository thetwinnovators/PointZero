// src/pointzero/core/copilot/clarify.js — find out what the person means
// before answering (user, 2026-12-08: "make sure Agent .0 finds out what the
// user's intention is before it starts to assume"). On a client project's
// intent map, "hi" got an offer to improve a problem statement and run /do,
// and "What problem statement?" got a page of figures it had assumed were
// wanted. Pure and without a model: a greeting gets a greeting and a
// question; a short message that could mean several things gets a question
// back with the likely meanings as choices. Nothing is answered until the
// person says which.

const words = (t) => String(t ?? '').trim().split(/\s+/).filter(Boolean)

const GREETING_RE = /^(hi|hello|hey|hiya|howdy|yo|good (morning|afternoon|evening|day)|thanks|thank you|thank u|thx|cheers|ok|okay|great|nice|cool)( there| agent( ?\.? ?0)?| again| a lot| so much)?[\s!.,:)]*$/i

/** Only a greeting, thanks or small talk, with no request in it. */
export const isGreeting = (text) => GREETING_RE.test(String(text ?? '').trim())

/** A thank-you rather than a hello. */
const isThanks = (text) => /^(thanks|thank|thx|cheers|great|nice|cool|ok|okay)/i.test(String(text ?? '').trim())

/** The greeting reply: no offer the page cannot keep; the chips below show what fits. */
export function greetingReply(text) {
  return isThanks(text)
    ? 'Glad that helped. What would you like to do next?'
    : 'Hello. What would you like to work on? The suggestions below fit this page, or ask me about anything you see here.'
}

// Verbs that make "What X?" a real question ("What is the verdict?").
const VERB = /\b(is|are|was|were|do|does|did|can|could|should|would|will|has|have|had|means?|happens?|makes?|goes|went|if|about|else|now|next)\b/i
const ECHO_RE = /^(what|which|whose|what's|whats)\s+(?:the |a |an |this |that |my |your )?([a-z][a-z'\- ]{1,40}?)\s*\?*$/i
const VAGUE_RE = /^(what|huh|eh|sorry|pardon|\?+|what do you mean|meaning|i don'?t (understand|get it)|confused|explain|help|fix it|do it|this|that|it|and|so)[\s?!.]*$/i

/**
 * Is this message too short or too open to answer without guessing?
 * `lastAnswer` is Agent .0's previous reply, to tell "What problem statement?"
 * (which one did you mean?) from a fresh question.
 * @returns {null | { kind: 'echo', topic: string, mentioned: boolean } | { kind: 'vague' }}
 */
export function unclearRequest(text, lastAnswer = '') {
  const t = String(text ?? '').trim()
  if (!t || t.startsWith('/') || words(t).length > 5) return null
  if (VAGUE_RE.test(t)) return { kind: 'vague' }
  const m = t.match(ECHO_RE)
  if (!m || VERB.test(m[2])) return null
  const topic = m[2].trim().toLowerCase()
  if (!topic || words(topic).length > 4) return null
  return { kind: 'echo', topic, mentioned: String(lastAnswer ?? '').toLowerCase().includes(topic) }
}

/** "a, b or c". */
const listOr = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}`)

/** The question back, with the likely meanings as choices the person can pick. */
export function clarifyReply(unclear, { hasLastAnswer = false, inProject = true } = {}) {
  if (unclear.kind === 'echo') {
    const { topic, mentioned } = unclear
    const mine = inProject ? `this project's ${topic}` : `the ${topic} on this page`
    const meanings = [`${mine} as it stands`, `what a ${topic} is in PointZero`, mentioned && 'why I brought it up'].filter(Boolean)
    const choices = [`Show ${mine}`, `What is a ${topic} in PointZero?`, mentioned && `Why did you mention the ${topic}?`].filter(Boolean)
    return {
      text: `Which do you mean: ${listOr(meanings)}? Pick one below or tell me in your own words, so I answer what you are asking.`,
      choices,
    }
  }
  return {
    text: hasLastAnswer
      ? 'I am not sure what you want me to do. Should I say my last answer more simply, or is there something else you are trying to do here?'
      : 'What would you like me to help with? Tell me what you are trying to do, or pick a suggestion below.',
    choices: hasLastAnswer ? ['Say that more simply', 'What can you do on this page?'] : [],
  }
}

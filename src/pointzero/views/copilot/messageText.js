// src/pointzero/views/copilot/messageText.js — words for the Agent .0 message
// layout (MessageParts.jsx): the time a message was sent, and a plain reason
// for an error, never the raw error text.

/** "14:05", in the person's own clock format; '' for a missing or bad date. */
export function timeOf(at) {
  const d = at ? new Date(at) : null
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
}

/** The start of the engine's answer when the model wrote nothing (engine.js). */
export const EMPTY_PREFIX = 'The model returned nothing'

/** A plain reason for an error (the raw message can hold a stack or an address). */
export function plainError(e) {
  const s = String(e?.message ?? e ?? '')
  if (/fetch|network|ECONNREFUSED|ECONNRESET|socket|Failed to|ollama|11434/i.test(s)) return 'The local model did not respond. Check that Ollama is running, then try again.'
  if (/model.*(not found|pull)|no such model/i.test(s)) return 'The model in Settings is not installed. Choose another model, then try again.'
  if (/context|too long|num_ctx/i.test(s)) return 'The question and the project were too long for the model. Try a shorter question.'
  return 'Something went wrong while writing the answer. Try again.'
}

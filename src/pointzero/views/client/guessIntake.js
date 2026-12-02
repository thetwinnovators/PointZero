// src/pointzero/views/client/guessIntake.js — runs "Guess the rest" in Frame
// (core/intakeGuess.js) through Ollama on this computer, the same way the
// section drafts do. What the model is sent is masked when Anonymize is on.

import { streamChat } from '../../lib/llm/ollama.js'
import { applyGuess, guessMessages, parseGuess } from '../../core/intakeGuess.js'

/** Ask the model, save the guesses. Returns { filled, problem, stopped }. */
export async function guessIntake(s, { signal } = {}) {
  const messages = guessMessages(s.latest.current)
  let raw = ''
  const meta = {}
  let error = null
  try {
    for await (const chunk of streamChat(messages, { signal, meta, format: 'json', temperature: 0.3 })) raw += chunk
  } catch (e) {
    if (!signal?.aborted) error = String(e?.message ?? e)
  }
  if (signal?.aborted) return { filled: [], problem: null, stopped: true }
  if (error) return { filled: [], problem: error, stopped: false }
  if (!raw) {
    return { filled: [], stopped: false, problem: meta.thinking
      ? 'The model spent its whole answer thinking and wrote nothing. Pick a non-thinking model in Settings.'
      : 'The model sent back nothing. Ollama may be offline, or the model failed to load.' }
  }
  const { values, problem } = parseGuess(raw, s.latest.current)
  if (problem) return { filled: [], problem, stopped: false }
  // Applied to the latest copy, so anything typed while the model ran is kept.
  const { item, filled } = applyGuess(s.latest.current, values)
  if (filled.length) await s.save(item)
  return { filled, problem: filled.length ? null : 'Every field was filled while the model was thinking.', stopped: false }
}

// src/pointzero/views/path/askRecommend.js — asks the model on this computer
// (Ollama) for "Recommend for me" (core/copilot/recommendOutputs.js). What it
// is sent is masked when Anonymize is on, like every other prompt.

import { streamChat } from '../../lib/llm/ollama.js'
import { recommendMessages, recommendationFrom } from '../../core/copilot/recommendOutputs.js'
import { maskClient } from '../../core/clientDiscovery.js'

/**
 * Returns { by: 'copilot'|'rules', outputs, why, note?, dropped? }, or
 * { stopped: true } when cancelled. `ctx`: { statement, answers, item } where
 * `item` carries the anonymize settings and the client's name, if any.
 */
export async function askRecommend(ctx = {}, { signal } = {}) {
  const mask = (v) => (ctx.item ? maskClient(v, ctx.item) : v)
  const answers = Object.fromEntries(Object.entries(ctx.answers ?? {}).map(([k, a]) => [k, a && typeof a === 'object' && typeof a.value === 'string' ? { ...a, value: mask(a.value) } : a]))
  const messages = recommendMessages({ statement: mask(ctx.statement ?? ''), answers })
  let raw = ''
  try {
    for await (const chunk of streamChat(messages, { signal, format: 'json', temperature: 0.2, num_predict: 300 })) raw += chunk
  } catch {
    if (signal?.aborted) return { stopped: true }
    return recommendationFrom(null, ctx.answers ?? {})
  }
  if (signal?.aborted) return { stopped: true }
  return recommendationFrom(raw || '', ctx.answers ?? {})
}

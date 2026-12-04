// src/pointzero/lib/llm/callModel.js — the one way the browser asks the model
// for structured output (F-2, roadmap 0b). The server has the same layer
// (daemon/src/pointzero/llm/callModel.ts) for research, covers and Scout.
//
//   const { data, text } = await callModel({ messages, schema, label: 'Stage 1' })
//
// In order:
//  1. Asks with Ollama's structured output: `format` is the JSON schema when
//     one is given ('json' with `json: true`, nothing otherwise). If Ollama refuses the
//     schema (HTTP 400 or 500), it asks again with 'json' and checks the shape
//     itself.
//  2. Parses the answer (the caller's `parse`, or the whole text, a fenced
//     block or the first balanced block) and checks it against the schema and
//     the caller's `validate`.
//  3. On a parse or check failure, ONE repair attempt: the answer and what was
//     wrong go back to the model, which is asked for the corrected JSON only.
//     An empty answer is not repaired: that is Ollama being off or a thinking
//     model spending its turn thinking, and a second call would not help.
//  4. Then a ModelOutputError that names the step and the fix. It carries both
//     answers, so a caller can still use the better of them.
//
// Calls stream (streamChat), share its limit of two at once, and keep the
// context window at OLLAMA_CONFIG.numCtx: a different window per call makes
// Ollama reload the model, so the layer reports a tight prompt instead.

import { streamChat } from './ollama.js'
import { OLLAMA_CONFIG } from './ollamaConfig.js'
import { contextPressure, estimateTokens, ANSWER_RESERVE } from './context.js'
import { parseModelJson, validateSchema } from './schema.js'

const REPAIR_TEXT_MAX = 8000

export class ModelOutputError extends Error {
  constructor(label, problem, text, attempts, firstText) {
    super(`${label}: the model's answer could not be used (${problem}). ${attempts > 1 ? 'A repair was tried and failed too. ' : ''}Run this step again; if it keeps failing, choose another model in Settings.`)
    this.name = 'ModelOutputError'
    this.label = label
    this.problem = problem
    this.text = text
    this.firstText = firstText ?? text
    this.attempts = attempts
  }
}

/** The default transport: streamChat, collected. Records the HTTP status of a refused call on `meta`. */
async function streamCollect(messages, opts) {
  let text = ''
  for await (const chunk of streamChat(messages, opts)) {
    text += chunk
    if (opts.signal?.aborted) break
  }
  return text
}

function repairMessages(original, text, problem, schema, numCtx) {
  const shape = schema ? `\nThe JSON must match this schema:\n${JSON.stringify(schema)}` : ''
  const fix = `Your answer could not be used: ${problem}.${shape}\nReply with the corrected JSON only: no explanation, no code fence.`
  const answer = text.length > REPAIR_TEXT_MAX ? `${text.slice(0, REPAIR_TEXT_MAX)}…` : text
  const full = [...original, { role: 'assistant', content: answer }, { role: 'user', content: fix }]
  if (estimateTokens(full) + ANSWER_RESERVE <= numCtx) return full
  // Too long to resend with the original prompt: a compact repair of the JSON alone.
  return [
    { role: 'system', content: 'You correct JSON. You change only what is needed to make it valid and complete.' },
    { role: 'user', content: `This answer could not be used: ${problem}.${shape}\n\nANSWER:\n${answer}\n\nReply with the corrected JSON only.` },
  ]
}

/**
 * @param {object} o
 * @param {string} [o.prompt]
 * @param {{ role: string, content: string }[]} [o.messages]
 * @param {object} [o.schema]    The answer's shape: Ollama `format`, and checked on the answer.
 * @param {boolean} [o.json]     Ask for JSON mode without a schema. Checking (parse, validate) does not imply it.
 * @param {(text: string) => any} [o.parse]  Read the answer; throw to say it is unusable.
 * @param {(data: any) => string | string[] | null} [o.validate]  The caller's own check.
 * @param {boolean} [o.repairOnce]  One repair attempt. Default true.
 * @param {number} [o.numCtx]    Never above OLLAMA_CONFIG.numCtx.
 * @param {number} [o.temperature]
 * @param {AbortSignal} [o.signal]
 * @param {object} [o.meta]      Passed to streamChat (`thinking` is set there).
 * @param {string} [o.label]     Names the step in errors.
 * @param {Function} [o.chat]    Transport (messages, opts) => text; tests replace it.
 */
export async function callModel(o) {
  const label = o.label ?? 'Model call'
  const messages = o.messages ?? (o.prompt != null ? [{ role: 'user', content: String(o.prompt) }] : [])
  if (!messages.some((m) => String(m?.content ?? '').trim())) throw new Error(`${label}: the prompt is empty`)
  const chat = o.chat ?? streamCollect
  const structured = !!(o.schema || o.json || o.validate || o.parse)
  const cap = OLLAMA_CONFIG.numCtx || 4096
  const numCtx = Math.min(cap, Number(o.numCtx) > 0 ? Number(o.numCtx) : cap)
  const pressure = contextPressure(messages, numCtx)
  // JSON mode only when asked: an answer that is a top-level array (stages
  // 2–4) is checked by its parser without a format, as it always was.
  let format = o.schema ? 'schema' : o.json ? 'json' : 'none'
  let attempts = 0

  const ask = async (msgs) => {
    const base = { signal: o.signal, meta: o.meta, temperature: o.temperature ?? 0.3, num_ctx: numCtx }
    const fmt = format === 'schema' ? o.schema : format === 'json' ? 'json' : undefined
    const meta = o.meta ?? {}
    delete meta.httpStatus
    attempts++
    let text = await chat(msgs, { ...base, meta, ...(fmt ? { format: fmt } : {}) })
    if (!text && format === 'schema' && (meta.httpStatus === 400 || meta.httpStatus === 500) && !o.signal?.aborted) {
      // This Ollama or model does not take a schema: JSON mode, and the check here does the rest.
      format = 'json'
      attempts++
      text = await chat(msgs, { ...base, meta, format: 'json' })
    }
    return String(text ?? '').trim()
  }

  const check = (text) => {
    let data
    try { data = o.parse ? o.parse(text) : parseModelJson(text) } catch (e) { return { data: null, problem: e?.message || 'the answer could not be read' } }
    const errs = o.schema ? validateSchema(data, o.schema) : []
    if (!errs.length && o.validate) {
      const v = o.validate(data)
      if (Array.isArray(v)) errs.push(...v)
      else if (v) errs.push(v)
    }
    return { data, problem: errs.length ? errs.slice(0, 6).join('; ') : null }
  }

  const result = (text, data, repaired, firstProblem) => ({
    data, text, model: OLLAMA_CONFIG.model, attempts, repaired, format, firstProblem,
    contextTight: pressure.tight, estimatedTokens: pressure.estimatedTokens,
  })

  const first = await ask(messages)
  if (!first) throw new ModelOutputError(label, 'the answer was empty', '', attempts)
  if (!structured) return result(first, null, false, null)
  const c1 = check(first)
  if (!c1.problem) return result(first, c1.data, false, null)
  if (o.repairOnce === false || o.signal?.aborted) throw new ModelOutputError(label, c1.problem, first, attempts)

  const second = await ask(repairMessages(messages, first, c1.problem, o.schema, numCtx))
  if (o.signal?.aborted) throw new ModelOutputError(label, c1.problem, first, attempts)
  const c2 = second ? check(second) : { problem: 'the repair answer was empty' }
  if (!c2.problem) return result(second, c2.data, true, c1.problem)
  throw new ModelOutputError(label, c2.problem, second, attempts, first)
}

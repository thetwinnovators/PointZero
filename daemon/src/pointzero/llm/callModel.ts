// daemon/src/pointzero/llm/callModel.ts — the one way the server asks the
// model for structured output (F-2, roadmap 0b).
//
//   const { data, text } = await callModel(ollama, { prompt, schema, label: 'Research summary' })
//
// What it does, in order:
//  1. Asks with Ollama's structured output: `format` is the JSON schema when
//     one is given ('json' with `json: true`, nothing otherwise). If this Ollama or model
//     refuses a schema, it asks again with 'json' and checks the shape itself.
//  2. Parses the answer (whole text, fenced, or first balanced block) and
//     checks it against the schema and the caller's own `validate`.
//  3. On a parse or check failure, ONE repair attempt: the answer and what was
//     wrong go back to the model, which is asked for the corrected JSON only.
//     The repair is one more model call; callers that count calls count it.
//  4. If that fails too, a ModelOutputError that names the step and the fix.
//
// The context window stays at one size (4096, PRD §14 invariant 5): measured
// on 2026-12-04, a call with a smaller num_ctx than the loaded model's makes
// Ollama reload it (and, while it is busy, refuse with "server busy"), so
// sizing the window per prompt costs more than it saves. Instead the layer
// estimates whether the prompt leaves room for the answer and reports
// `contextTight` when it does not.
//
// The browser has the same layer for the analysis stages
// (src/pointzero/lib/llm/callModel.js).

import type { ChatMessage, ChatOptions, ChatResult } from './ollama.js'
import { NUM_CTX } from './ollama.js'
import { parseModelJson, validateSchema, type JsonSchema } from './schema.js'

/** What callModel needs from a client: OllamaClient fits. */
export interface ModelChat { chat(messages: ChatMessage[], opts?: ChatOptions): Promise<ChatResult> }

export interface CallModelOptions {
  prompt?: string
  messages?: ChatMessage[]
  /** The answer's shape: sent to Ollama as `format` and checked on the answer. */
  schema?: JsonSchema
  /** Ask for JSON mode without a schema. Checking (`validate`) does not imply it. */
  json?: boolean
  /** The caller's own check on the parsed answer: problems, or none. */
  validate?: (data: unknown) => string[] | string | null | undefined
  /** One repair attempt after a parse or check failure. Default true. */
  repairOnce?: boolean
  /** Context window, never above 4096. Default 4096. */
  numCtx?: number
  model?: string
  temperature?: number
  maxTokens?: number
  timeoutMs?: number
  signal?: AbortSignal
  /** Names the step in errors, e.g. "Research summary". */
  label?: string
}

export interface CallModelResult<T = unknown> {
  /** The parsed answer (null for a plain-text call). */
  data: T
  /** The answer's text: the repaired one when a repair was needed. */
  text: string
  model: string
  /** Model calls made: 1, or 2 with a repair (a schema fallback adds one). */
  attempts: number
  repaired: boolean
  /** What `format` was in the end: a schema, 'json', or none. */
  format: 'schema' | 'json' | 'none'
  /** The first answer's problem, when a repair was tried. */
  firstProblem: string | null
  usage: { promptTokens: number; outputTokens: number }
  contextTight: boolean
  estimatedTokens: number
}

export class ModelOutputError extends Error {
  constructor(readonly label: string, readonly problem: string, readonly text: string, readonly attempts: number) {
    super(`${label}: the model's answer could not be used (${problem}). ${attempts > 1 ? 'A repair was tried and failed too. ' : ''}Run this step again; if it keeps failing, choose another model in Settings.`)
  }
}

/** Below this many tokens free for the answer, a prompt is tight (as the browser's context.js). */
export const ANSWER_RESERVE = 1500
const REPAIR_TEXT_MAX = 8000

export const estimateTokens = (messages: ChatMessage[]): number =>
  Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 4)

/** The window a call uses and whether the prompt leaves room for the answer. */
export function sizeContext(messages: ChatMessage[], opts: { numCtx?: number; maxTokens?: number } = {}) {
  const numCtx = Math.max(1024, Math.min(NUM_CTX, Math.floor(opts.numCtx ?? NUM_CTX)))
  const estimatedTokens = estimateTokens(messages)
  const reserve = opts.maxTokens && opts.maxTokens > 0 ? Math.min(opts.maxTokens, ANSWER_RESERVE) : ANSWER_RESERVE
  return { numCtx, estimatedTokens, tight: estimatedTokens + reserve > numCtx }
}

function problemsWith(data: unknown, o: CallModelOptions): string | null {
  const errs = o.schema ? validateSchema(data, o.schema) : []
  if (!errs.length && o.validate) {
    const v = o.validate(data)
    if (Array.isArray(v)) errs.push(...v)
    else if (v) errs.push(v)
  }
  return errs.length ? errs.slice(0, 6).join('; ') : null
}

function check(text: string, o: CallModelOptions): { data: unknown; problem: string | null } {
  let data: unknown
  try { data = parseModelJson(text) } catch (e) { return { data: null, problem: (e as Error).message } }
  return { data, problem: problemsWith(data, o) }
}

function repairMessages(original: ChatMessage[], text: string, problem: string, o: CallModelOptions, numCtx: number): ChatMessage[] {
  const shape = o.schema ? `\nThe JSON must match this schema:\n${JSON.stringify(o.schema)}` : ''
  const fix = `Your answer could not be used: ${problem}.${shape}\nReply with the corrected JSON only: no explanation, no code fence.`
  const answer = text.length > REPAIR_TEXT_MAX ? `${text.slice(0, REPAIR_TEXT_MAX)}…` : text
  const full: ChatMessage[] = [...original, { role: 'assistant', content: answer }, { role: 'user', content: fix }]
  if (estimateTokens(full) + ANSWER_RESERVE <= numCtx) return full
  // Too long to resend with the original prompt: a compact repair of the JSON alone.
  return [
    { role: 'system', content: 'You correct JSON. You change only what is needed to make it valid and complete.' },
    { role: 'user', content: `This answer could not be used: ${problem}.${shape}\n\nANSWER:\n${answer}\n\nReply with the corrected JSON only.` },
  ]
}

const schemaRefused = (e: unknown) => {
  const err = e as { status?: number; detail?: string; message?: string }
  return (err?.status === 400 || err?.status === 500) && /format|schema|grammar/i.test(`${err.detail ?? ''} ${err.message ?? ''}`)
}

export async function callModel<T = unknown>(client: ModelChat, o: CallModelOptions): Promise<CallModelResult<T>> {
  const label = o.label ?? 'Model call'
  const messages: ChatMessage[] = o.messages ?? (o.prompt != null ? [{ role: 'user', content: String(o.prompt) }] : [])
  if (!messages.some((m) => m.content.trim())) throw new Error(`${label}: the prompt is empty`)
  const structured = !!(o.schema || o.json || o.validate)
  const ctx = sizeContext(messages, o)
  let format: CallModelResult['format'] = o.schema ? 'schema' : o.json ? 'json' : 'none'
  const usage = { promptTokens: 0, outputTokens: 0 }
  let attempts = 0

  const ask = async (msgs: ChatMessage[]): Promise<ChatResult> => {
    const base: ChatOptions = {
      numCtx: ctx.numCtx,
      ...(o.model ? { model: o.model } : {}),
      ...(o.temperature != null ? { temperature: o.temperature } : {}),
      ...(o.maxTokens != null ? { maxTokens: o.maxTokens } : {}),
      ...(o.timeoutMs != null ? { timeoutMs: o.timeoutMs } : {}),
      ...(o.signal ? { signal: o.signal } : {}),
    }
    const fmt = format === 'schema' ? o.schema as Record<string, unknown> : format === 'json' ? 'json' as const : undefined
    attempts++
    let r: ChatResult
    try {
      r = await client.chat(msgs, { ...base, ...(fmt ? { format: fmt } : {}) })
    } catch (e) {
      if (format !== 'schema' || !schemaRefused(e)) throw e
      // This Ollama or model does not take a schema: JSON mode, and the check here does the rest.
      format = 'json'
      attempts++
      r = await client.chat(msgs, { ...base, format: 'json' })
    }
    usage.promptTokens += r.promptTokens
    usage.outputTokens += r.outputTokens
    return r
  }

  const first = await ask(messages)
  const result = (text: string, data: unknown, repaired: boolean, firstProblem: string | null): CallModelResult<T> => ({
    data: data as T, text, model: first.model, attempts, repaired, format, firstProblem, usage,
    contextTight: ctx.tight, estimatedTokens: ctx.estimatedTokens,
  })
  if (!structured) {
    if (!first.text.trim()) throw new ModelOutputError(label, 'the answer was empty', '', attempts)
    return result(first.text, null, false, null)
  }

  // An empty answer is not repaired: Ollama gave nothing, and a second call would not help.
  if (!first.text.trim()) throw new ModelOutputError(label, 'the answer was empty', '', attempts)
  const c1 = check(first.text, o)
  if (!c1.problem) return result(first.text, c1.data, false, null)
  if (o.repairOnce === false) throw new ModelOutputError(label, c1.problem, first.text, attempts)
  if (o.signal?.aborted) throw o.signal.reason ?? new Error('cancelled')

  const second = await ask(repairMessages(messages, first.text, c1.problem, o, ctx.numCtx))
  const c2 = check(second.text, o)
  if (!c2.problem) return result(second.text, c2.data, true, c1.problem)
  throw new ModelOutputError(label, c2.problem, second.text, attempts)
}

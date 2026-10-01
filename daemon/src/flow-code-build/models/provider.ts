/**
 * What Build needs from a model, and nothing more.
 *
 * Spec §3 asks for a provider interface so a stronger hosted model can be put
 * behind any role without changing anything else. Keeping this surface small is
 * what makes that true: four methods, no provider-specific options leaking
 * through, and capabilities reported rather than assumed.
 *
 * ── Why JSON parsing lives here ──────────────────────────────────────────
 *
 * Every phase in M2 asks a model for structured output, and every model returns
 * it wrapped in something — a code fence, a sentence of preamble, a trailing
 * apology. That is not a per-phase problem to solve five times; it is a
 * property of talking to a text generator. So the extraction is here, it is
 * deliberately narrow, and when it cannot find JSON it says what it got instead
 * of returning an empty object that reads downstream as a valid answer.
 */

import type { ZodTypeAny } from 'zod'
import { ProviderError } from './providerError.js'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
  /** Base64 images, for vision models. Ignored by providers without vision. */
  images?: string[]
}

export interface CallOptions {
  model?: string
  temperature?: number
  numCtx?: number
  timeoutMs?: number
  /**
   * The caller's wish to stop, which is not the same as running out of time.
   *
   * A timeout may be worth another attempt with less context. A cancellation
   * never is: somebody has already said stop. Providers must report the two
   * differently — `timeout` and `aborted` in FailureClass — which they can
   * only do by knowing which of the two signals fired.
   */
  signal?: AbortSignal
}

export interface TextResult {
  text: string
  model: string
  ms: number
}

export interface ProviderCapabilities {
  tools: boolean
  vision: boolean
  source: 'reported' | 'unknown'
}

/** A tool offered to a model, in the shape tool-calling APIs expect. */
export interface ToolSpec {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface ToolCall {
  name: string
  arguments: Record<string, unknown>
}

export interface ToolTurnResult extends TextResult {
  /** Empty when the model answered with prose instead of calling anything. */
  toolCalls: ToolCall[]
}

/** A tool result fed back to the model. */
export interface ToolMessage {
  role: 'tool'
  content: string
  name: string
}

export type ConversationMessage = ChatMessage | ToolMessage

export interface ModelProvider {
  readonly id: string
  chat(messages: ChatMessage[], opts?: CallOptions): Promise<TextResult>
  /**
   * One turn of a tool-calling conversation. Returns the calls the model wants
   * made; running them is the caller's job, because the caller is the only
   * thing that knows what is allowed.
   *
   * Throws rather than degrading when the model has no tool support: a silent
   * fallback to prose produces an agent that narrates edits it never made.
   */
  chatWithTools(messages: ConversationMessage[], tools: ToolSpec[], opts?: CallOptions): Promise<ToolTurnResult>
  /** Ask the provider what a model can do. Never guesses. */
  capabilities(model: string): Promise<ProviderCapabilities>
  /** Whether the provider is reachable at all. */
  available(): Promise<boolean>
}


/** Thrown when a model's answer could not be read as the requested shape. */
export class ModelOutputError extends Error {
  constructor(message: string, readonly raw: string) {
    super(message)
    this.name = 'ModelOutputError'
  }
}

/**
 * Pull a JSON object out of a model's reply.
 *
 * Handles the three wrappers that actually occur: a fenced block, prose either
 * side of the object, and a bare object. Brace-matching rather than a greedy
 * regex, because the last `}` in a reply is often in a trailing sentence about
 * the JSON rather than in the JSON.
 */
/**
 * Escape raw control characters that appear inside JSON string literals.
 *
 * Only inside strings: the same in-string/escaped walk the extractor uses, so
 * a control character between tokens — where it is legitimate whitespace — is
 * left exactly as it is. Nothing structural changes, which is what keeps this
 * a repair rather than a guess.
 */
function escapeControlCharsInStrings(json: string): string {
  const ESCAPES: Record<string, string> = {
    '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f',
  }
  let out = ''
  let inString = false
  let escaped = false

  for (const ch of json) {
    if (inString) {
      if (escaped) { out += ch; escaped = false; continue }
      if (ch === '\\') { out += ch; escaped = true; continue }
      if (ch === '"') { out += ch; inString = false; continue }
      if (ch < ' ') {
        out += ESCAPES[ch] ?? `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
        continue
      }
      out += ch
      continue
    }
    if (ch === '"') inString = true
    out += ch
  }
  return out
}

export const __jsonTesting = { escapeControlCharsInStrings }

export function extractJson(text: string): unknown {
  const trimmed = String(text ?? '').trim()
  if (!trimmed) throw new ModelOutputError('the model returned nothing', trimmed)

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
  const body = fenced?.[1]?.trim() ?? trimmed

  const start = body.search(/[[{]/)
  if (start === -1) throw new ModelOutputError('no JSON object in the reply', trimmed)

  const open = body[start] === '{' ? '{' : '['
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let inString = false
  let escaped = false

  for (let i = start; i < body.length; i++) {
    const ch = body[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') { inString = true; continue }
    if (ch === open) depth++
    else if (ch === close) {
      depth--
      if (depth === 0) {
        const slice = body.slice(start, i + 1)
        try {
          return JSON.parse(slice)
        } catch (e) {
          /*
           * ── One repair, for the one thing they always get wrong ─────────
           *
           * JSON forbids a raw newline inside a string literal; it has to be
           * written `\n`. Models write prose into a string field and press
           * return, and V8 says "Bad control character in string literal" —
           * which blocked a Design phase here after two attempts, both
           * failing the same way, because asking again produces prose with
           * newlines in it again.
           *
           * The repair is narrow on purpose. Control characters are escaped
           * only where the scanner already knows it is inside a string, so
           * nothing structural is touched: a genuinely malformed object still
           * fails, and fails with its own message. This is not a general
           * "make the model's JSON work" pass, which would hide real faults.
           */
          const repaired = escapeControlCharsInStrings(slice)
          if (repaired !== slice) {
            try { return JSON.parse(repaired) } catch { /* report the original */ }
          }
          throw new ModelOutputError(`the JSON did not parse: ${(e as Error).message}`, trimmed)
        }
      }
    }
  }
  throw new ModelOutputError('the JSON object was never closed', trimmed)
}

/**
 * Ask for structured output and validate it.
 *
 * One retry, and only one: the retry shows the model its own failure, which
 * fixes a malformed brace or a missing field most of the time. Looping past
 * that is how a phase spends a budget discovering that a model cannot produce
 * the shape at all, and the honest outcome then is to say so.
 */
// Generic over the schema, not over its type argument: `ZodType<T>` infers T
// from the schema's *input*, where every `.default()` field is optional. The
// value a caller gets back has been parsed, so it is the output type, and
// everything downstream depends on knowing those fields are present.
export async function askForJson<S extends ZodTypeAny>(
  provider: ModelProvider,
  messages: ChatMessage[],
  schema: S,
  opts: CallOptions = {},
): Promise<{ value: S['_output']; model: string; ms: number }> {
  let lastRaw = ''
  let lastProblem = ''

  for (let attempt = 0; attempt < 2; attempt++) {
    // The second attempt is for a model that produced the wrong shape. It is
    // not for a run somebody has stopped.
    if (opts.signal?.aborted) throw new ProviderError('cancelled', 'aborted')

    const convo = attempt === 0 ? messages : [
      ...messages,
      { role: 'assistant' as const, content: lastRaw.slice(0, 2000) },
      {
        role: 'user' as const,
        content: `That was not usable: ${lastProblem}\n\n`
          + 'Reply with the JSON object only — no prose, no code fence, every required field present.',
      },
    ]

    const result = await provider.chat(convo, opts)
    lastRaw = result.text
    try {
      const parsed = schema.safeParse(extractJson(result.text))
      if (parsed.success) return { value: parsed.data, model: result.model, ms: result.ms }
      lastProblem = parsed.error.issues
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('; ')
    } catch (e) {
      if (!(e instanceof ModelOutputError)) throw e
      lastProblem = e.message
    }
  }

  throw new ModelOutputError(
    `the model could not produce the requested shape after two attempts — ${lastProblem}`,
    lastRaw,
  )
}

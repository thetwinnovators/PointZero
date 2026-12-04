// daemon/src/pointzero/llm/ollama.ts
//
// Completions for the server side (research, cover phrases, Idea Scout). The
// app's own sprint calls stream from the browser through /api/ollama; this is
// only for work the server starts itself. Structured calls go through
// callModel.ts, which uses chat() below.
//
// num_ctx is capped at 4096: larger windows force a model reload that
// overflows VRAM on the target machine and hangs the request instead of
// failing it (PRD §14, invariant 5).
//
// The model is the one chosen in Settings (modelSetting.ts), read on every
// call so a change applies at once; without a choice, POINTZERO_MODEL or
// qwen2.5:7b as before.

export const NUM_CTX = 4096
export const DEFAULT_MODEL = 'qwen2.5:7b'

// Thinking off for the families Ollama can switch (qwen3, deepseek-r1), so a
// reply is not spent on a hidden thinking phase (user, 2026-12-04). Kept in
// step with src/pointzero/lib/llm/thinking.js.
const SWITCHABLE_THINKING = /^(qwen3(?!-coder)|deepseek-r1)/i
export const thinkOption = (model: string): { think?: false } =>
  (SWITCHABLE_THINKING.test(String(model).replace(/^.*\//, '')) ? { think: false } : {})

export interface GenerateOptions { temperature?: number; timeoutMs?: number; model?: string; maxTokens?: number }

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export interface ChatOptions extends GenerateOptions {
  /** 'json', or a JSON schema for Ollama's structured output. */
  format?: 'json' | Record<string, unknown>
  numCtx?: number
  signal?: AbortSignal
}

export interface ChatResult { text: string; model: string; promptTokens: number; outputTokens: number }

/** An HTTP error from Ollama, with its status and the error text it sent. */
export class OllamaHttpError extends Error {
  constructor(readonly status: number, readonly detail: string, model: string) {
    super(`Ollama answered HTTP ${status} for model ${model}${detail ? `: ${detail}` : ''}`)
  }
}

export class OllamaClient {
  constructor(private readonly o: { baseUrl: string; model?: string | (() => string | undefined) }) {}

  /** The model a call uses when it names none: the Settings choice, then the environment, then the default. */
  model(): string {
    const chosen = typeof this.o.model === 'function' ? this.o.model() : this.o.model
    return chosen || process.env['POINTZERO_MODEL'] || DEFAULT_MODEL
  }

  async generate(prompt: string, opts: GenerateOptions = {}): Promise<{ text: string; model: string }> {
    const text = String(prompt ?? '').trim()
    if (!text) throw new Error('prompt is empty')
    const model = opts.model ?? this.model()
    const res = await fetch(`${this.o.baseUrl.replace(/\/+$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model, ...thinkOption(model), prompt: text, stream: false, keep_alive: -1,
        options: { temperature: opts.temperature ?? 0.3, num_ctx: NUM_CTX, num_predict: opts.maxTokens ?? -1 },
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
    })
    if (!res.ok) throw new Error(`Ollama answered HTTP ${res.status} for model ${model}`)
    const json = (await res.json()) as { response?: string }
    const out = String(json.response ?? '')
    if (!out.trim()) throw new Error(`Ollama returned an empty response from ${model}`)
    return { text: out, model }
  }

  /**
   * One chat turn, streamed and collected. Streamed on purpose (as the
   * browser's chatJson is): Ollama cancels a streaming request when the
   * connection closes, but keeps working on a stream:false one, which then
   * blocks every call queued behind it.
   */
  async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
    if (!messages.length || !messages.some((m) => m.content.trim())) throw new Error('prompt is empty')
    const model = opts.model ?? this.model()
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? 120_000)
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout
    const res = await fetch(`${this.o.baseUrl.replace(/\/+$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model, ...thinkOption(model), messages, stream: true, keep_alive: -1,
        ...(opts.format ? { format: opts.format } : {}),
        options: {
          temperature: opts.temperature ?? 0.3,
          num_ctx: Math.min(NUM_CTX, opts.numCtx ?? NUM_CTX),
          num_predict: opts.maxTokens ?? -1,
        },
      }),
      signal,
    })
    if (!res.ok) {
      let detail = ''
      try { detail = String(((await res.json()) as { error?: string })?.error ?? '') } catch { /* no JSON body */ }
      throw new OllamaHttpError(res.status, detail, model)
    }
    if (!res.body) throw new Error(`Ollama sent no answer for model ${model}`)
    const decoder = new TextDecoder()
    let buffer = ''
    let text = ''
    let promptTokens = 0
    let outputTokens = 0
    const take = (line: string) => {
      if (!line.trim()) return
      let chunk: any
      try { chunk = JSON.parse(line) } catch { return }   // a malformed stream line: skip it
      if (chunk?.error) throw new Error(`Ollama: ${chunk.error}`)
      text += chunk?.message?.content ?? ''
      if (chunk?.done) { promptTokens = chunk.prompt_eval_count ?? 0; outputTokens = chunk.eval_count ?? 0 }
    }
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(part, { stream: true })
      let nl: number
      while ((nl = buffer.indexOf('\n')) !== -1) { take(buffer.slice(0, nl)); buffer = buffer.slice(nl + 1) }
    }
    take(buffer + decoder.decode())
    return { text, model, promptTokens, outputTokens }
  }
}

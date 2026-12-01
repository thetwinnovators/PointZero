// daemon/src/pointzero/llm/ollama.ts
//
// One-shot completions for the server side (Idea Scout). The app's own sprint
// calls stream from the browser through /api/ollama; this is only for work the
// server starts itself.
//
// num_ctx is capped at 4096: larger windows force a model reload that
// overflows VRAM on the target machine and hangs the request instead of
// failing it (PRD §14, invariant 5).

const NUM_CTX = 4096

export interface GenerateOptions { temperature?: number; timeoutMs?: number; model?: string; maxTokens?: number }

export class OllamaClient {
  constructor(private readonly o: { baseUrl: string; model?: string }) {}

  async generate(prompt: string, opts: GenerateOptions = {}): Promise<{ text: string; model: string }> {
    const text = String(prompt ?? '').trim()
    if (!text) throw new Error('prompt is empty')
    const model = opts.model ?? this.o.model ?? process.env['POINTZERO_MODEL'] ?? 'qwen2.5:7b'
    const res = await fetch(`${this.o.baseUrl.replace(/\/+$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model, prompt: text, stream: false, keep_alive: -1,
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
}

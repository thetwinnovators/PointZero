// Ollama LLM adapter. Calls the local Vite proxy at `/api/ollama` which
// forwards to the Docker container. Never throws — every failure path returns
// null so the caller can fall back gracefully (e.g. show "Summary pending").
//
// Dev-only `console.warn` output is throttled like the SearXNG adapter so a
// stopped container doesn't spam the console.

import { OLLAMA_CONFIG, addTokenUsage } from './ollamaConfig.js'
import { thinkOption } from './thinking.js'
import { callHealth, PromptCutError } from './context.js'

let lastErrorAt = 0
const ERROR_LOG_INTERVAL_MS = 30_000

function devWarn(message, detail) {
  if (!import.meta.env?.DEV) return
  const now = Date.now()
  if (now - lastErrorAt < ERROR_LOG_INTERVAL_MS) return
  lastErrorAt = now
  console.warn('[Ollama]', message, detail ?? '')
}

// ── Request semaphore ─────────────────────────────────────────────────────────
// Limits concurrent Ollama requests to MAX_CONCURRENT. When the TA agent scans
// a full watchlist AND signal cards all stagger-request recommendations at the
// same time, Ollama receives more simultaneous calls than it can queue and
// returns 503 "server busy". This semaphore makes callers wait their turn
// instead of failing — chat, scanner, and signal cards all share the same pool.
const MAX_CONCURRENT = 2   // safe ceiling for local single-GPU Ollama instances
let _active  = 0
const _queue = []

function acquire() {
  return new Promise(resolve => {
    if (_active < MAX_CONCURRENT) { _active++; resolve(); return }
    _queue.push(resolve)
  })
}

function release() {
  if (_queue.length > 0) {
    const next = _queue.shift()
    next()   // passes the slot to the next waiter without decrementing _active
  } else {
    _active--
  }
}

// Clamp any requested context window to the configured ceiling. Asking Ollama
// for a larger num_ctx than the GPU can hold forces a model reload whose KV
// cache overflows VRAM and hangs the request indefinitely — so OLLAMA_CONFIG.numCtx
// is a hard cap, never a default callers can exceed.
function effectiveNumCtx(requested) {
  const cap = OLLAMA_CONFIG.numCtx || 4096
  const want = Number(requested) > 0 ? Number(requested) : cap
  return Math.min(want, cap)
}

async function postJson(path, body, signal) {
  const url = `${OLLAMA_CONFIG.baseUrl}${path}`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), OLLAMA_CONFIG.timeoutMs)
  const onCallerAbort = () => ctrl.abort()
  signal?.addEventListener('abort', onCallerAbort)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
    if (!res.ok) {
      devWarn(
        `Ollama returned HTTP ${res.status}. ` +
        (res.status === 404 ? `Model "${body.model}" probably isn't pulled — try \`docker exec ollama ollama pull ${body.model}\`.` :
         res.status >= 500 ? 'Container is having problems; check `docker logs ollama`.' :
         'Unexpected status.'),
        url,
      )
      return null
    }
    return await res.json()
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') return null
    devWarn(
      'Network error reaching Ollama. Is the container running? `docker ps` should list `ollama`.',
      err?.message,
    )
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onCallerAbort)
  }
}

// Generate a 2-3 sentence factual summary of `text`. Returns null on any
// failure (Ollama off, instance down, model missing, etc.). Caller decides
// what to do with null — typically: leave the document's `summary` field
// empty so the UI shows the existing excerpt fallback.
export async function generateSummary(text, opts = {}) {
  if (!OLLAMA_CONFIG.enabled) return null
  const trimmed = String(text || '').trim()
  // Don't waste a model call on near-empty pastes.
  if (trimmed.length < 80) return null

  const prompt =
    `Summarize the following text in 2 to 3 sentences. Be concise and factual. ` +
    `Return only the summary itself with no preamble, headers, or commentary.\n\n` +
    `TEXT:\n${trimmed.slice(0, 8000)}\n\nSUMMARY:`

  const json = await postJson('/api/generate', {
    model: OLLAMA_CONFIG.model,
    ...thinkOption(OLLAMA_CONFIG.model),
    prompt,
    stream: false,
    keep_alive: -1,   // keep model resident — eviction adds ~10s cold-start per call
    options: { temperature: 0.2, num_ctx: effectiveNumCtx() },
  }, opts.signal)

  if (!json?.response) return null
  addTokenUsage(OLLAMA_CONFIG.model, (json.prompt_eval_count ?? 0) + (json.eval_count ?? 0))
  return String(json.response).trim() || null
}

// Generic response — takes a pre-built prompt and calls /api/generate without
// any wrapper. Used by the Telegram bot responder and other callers that need
// a conversational answer rather than a document summary.
export async function generateResponse(prompt, opts = {}) {
  if (!OLLAMA_CONFIG.enabled) return null
  const trimmed = String(prompt || '').trim()
  if (!trimmed) return null

  const json = await postJson('/api/generate', {
    model: OLLAMA_CONFIG.model,
    ...thinkOption(OLLAMA_CONFIG.model),
    prompt: trimmed,
    stream: false,
    keep_alive: -1,  // keep model loaded indefinitely — used by Telegram bot, cold-start adds ~15s delay
    options: { temperature: opts.temperature ?? 0.7, num_ctx: effectiveNumCtx() },
  }, opts.signal)

  if (!json?.response) return null
  addTokenUsage(OLLAMA_CONFIG.model, (json.prompt_eval_count ?? 0) + (json.eval_count ?? 0))
  return String(json.response).trim() || null
}

// Quick health check — does the proxy reach a running Ollama instance with the
// configured model available? Used by the gear menu to show a status hint.
// Returns one of: 'ok' | 'no-instance' | 'no-model' | 'disabled'.
export async function probeOllama() {
  if (!OLLAMA_CONFIG.enabled) return 'disabled'
  try {
    const res = await fetch(`${OLLAMA_CONFIG.baseUrl}/api/tags`, { method: 'GET' })
    if (!res.ok) return 'no-instance'
    const json = await res.json()
    const models = (json?.models || []).map((m) => m.name)
    if (!models.some((n) => n === OLLAMA_CONFIG.model || n.startsWith(`${OLLAMA_CONFIG.model.split(':')[0]}:`))) {
      return 'no-model'
    }
    return 'ok'
  } catch {
    return 'no-instance'
  }
}

// Phase 3 chat: streaming chat completion. Yields content chunks as they
// arrive so the UI can paint the answer progressively.
// Throws on Ollama-busy (503) so the caller can show a specific message.
// Returns silently on other failures (caller checks emitted text — empty = failed).
export async function* streamChat(messages, opts = {}) {
  if (!OLLAMA_CONFIG.enabled) return
  if (!Array.isArray(messages) || messages.length === 0) return

  // Wait for a semaphore slot — prevents 503 "server busy" when TA scanner
  // and signal cards all hammer Ollama simultaneously.
  await acquire()

  const url = `${OLLAMA_CONFIG.baseUrl}/api/chat`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), OLLAMA_CONFIG.timeoutMs)
  const onCallerAbort = () => ctrl.abort()
  opts.signal?.addEventListener('abort', onCallerAbort)

  let res
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/x-ndjson' },
      body: JSON.stringify({
        model: opts.model ?? OLLAMA_CONFIG.model,
        // Thinking off for qwen3 and deepseek-r1, so the answer is not spent on it (user, 2026-12-04).
        ...thinkOption(opts.model ?? OLLAMA_CONFIG.model),
        messages,
        stream: true,
        keep_alive: -1,   // keep model resident indefinitely — eviction would add ~10s cold-start per reply
        // JSON mode when asked (the hypothesis drafts); the text still streams and is kept raw.
        ...(opts.format ? { format: opts.format } : {}),
        options: {
          temperature: opts.temperature ?? 0.3,
          // Context window, clamped to OLLAMA_CONFIG.numCtx (the GPU-safe ceiling).
          // Requesting more than the GPU can hold forces a reload that overflows
          // VRAM and hangs the call — so we never exceed the cap.
          num_ctx: effectiveNumCtx(opts.num_ctx),
          // -1 = no hard output cap; model runs to natural completion (or num_ctx).
          num_predict: opts.num_predict ?? -1,
          // A fixed seed only when asked (the evaluation runs, agent-quality F7).
          ...(Number.isInteger(opts.seed) ? { seed: opts.seed } : {}),
        },
      }),
      signal: ctrl.signal,
    })
  } catch (err) {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onCallerAbort)
    release()
    if (opts.signal?.aborted || err?.name === 'AbortError') return
    devWarn('Network error reaching Ollama for chat. Is the container running?', err?.message)
    return
  }

  if (!res.ok) {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onCallerAbort)
    release()
    // callModel reads this to tell a refused schema (400/500) from a stopped Ollama.
    if (opts.meta) opts.meta.httpStatus = res.status
    if (res.status === 503) {
      // Throw so QuickChatLauncher can show a specific "busy" message rather
      // than the misleading "is Ollama running?" hint.
      throw new Error('ollama_busy')
    }
    devWarn(`Ollama chat returned HTTP ${res.status}.`, url)
    return
  }

  // Ollama streams NDJSON — one JSON object per line. Each chunk has
  // `message: { role, content }` and a final chunk with `done: true`.
  const reader = res.body?.getReader()
  if (!reader) { clearTimeout(timer); opts.signal?.removeEventListener('abort', onCallerAbort); release(); return }
  const decoder = new TextDecoder()
  let buffer = ''
  let final = null
  try {
    outer: while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).trim()
        buffer = buffer.slice(nl + 1)
        if (!line) continue
        try {
          const json = JSON.parse(line)
          const content = json?.message?.content
          // Thinking models stream their reasoning separately; a reply that
          // is all thinking and no answer is reported, not silently empty (FR-17).
          if (json?.message?.thinking && opts.meta) opts.meta.thinking = true
          if (content) yield content
          if (json?.done) { final = json; break outer }
        } catch { /* malformed chunk — skip */ }
      }
    }
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onCallerAbort)
    release()   // always free the semaphore slot when streaming ends or errors
  }
  // What Ollama reports at the end (agent-quality F1): how much of the prompt
  // it read and why it stopped. A cut prompt lost its instructions, so the
  // answer is not usable: say so instead of letting it pass as an answer.
  if (final) {
    const health = callHealth(messages, { promptEval: final.prompt_eval_count, doneReason: final.done_reason }, effectiveNumCtx(opts.num_ctx))
    if (opts.meta) Object.assign(opts.meta, { promptEval: health.readTokens, sentTokens: health.sentTokens, doneReason: final.done_reason ?? null, promptCut: health.promptCut, answerCut: health.answerCut })
    if (health.promptCut && !opts.allowPromptCut) throw new PromptCutError(health)
  }
}

// Fire-and-forget model warmup. Call on app boot so the first chat reply isn't
// delayed by the ~10 s cold-start from model eviction. Errors are silently swallowed.
export function warmupOllama() {
  if (!OLLAMA_CONFIG.enabled) return
  postJson('/api/generate', {
    model: OLLAMA_CONFIG.model,
    ...thinkOption(OLLAMA_CONFIG.model),
    prompt: ' ',
    stream: false,
    keep_alive: -1,
    options: { num_predict: 1 },
  }).catch?.(() => {})
}

// Non-streaming JSON-mode chat call for the agent loop.
// Uses /api/chat with format:'json' so the model is forced to return valid JSON.
// Returns the parsed JSON object, or null on any failure (Ollama off, network
// error, model returns non-JSON). Caller should validate the shape it receives.
//
// NOTE: uses stream:true internally even though the caller receives a single
// resolved value. This is intentional — stream:false requests are NOT cancelled
// by Ollama when the HTTP connection closes (e.g. component unmount / navigation),
// so they accumulate as zombie jobs in Ollama's internal queue and block every
// subsequent caller. stream:true lets Ollama monitor the connection and abort
// immediately when the client disappears.
export async function chatJson(messages, opts = {}) {
  if (!OLLAMA_CONFIG.enabled) return null
  if (!Array.isArray(messages) || messages.length === 0) return null

  // Semaphore — same pool as streamChat, so the scanner and chat don't race.
  await acquire()

  const model = opts.model ?? OLLAMA_CONFIG.model
  const url   = `${OLLAMA_CONFIG.baseUrl}/api/chat`
  const ctrl  = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), OLLAMA_CONFIG.timeoutMs)
  const onCallerAbort = () => ctrl.abort()
  opts.signal?.addEventListener('abort', onCallerAbort)

  let res
  try {
    res = await fetch(url, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/x-ndjson' },
      body: JSON.stringify({
        model,
        ...thinkOption(model),
        messages,
        stream:     true,   // ← stream so Ollama stops when connection drops
        format:     'json',
        keep_alive: -1,
        options: { temperature: opts.temperature ?? 0.1, num_ctx: effectiveNumCtx(opts.num_ctx) },
      }),
      signal: ctrl.signal,
    })
  } catch (err) {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onCallerAbort)
    release()
    if (opts.signal?.aborted || err?.name === 'AbortError') return null
    devWarn('Network error reaching Ollama for chatJson.', err?.message)
    return null
  }

  if (!res.ok) {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onCallerAbort)
    release()
    devWarn(`Ollama chatJson returned HTTP ${res.status}.`, url)
    return null
  }

  const reader = res.body?.getReader()
  if (!reader) {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onCallerAbort)
    release()   // without this, two bodiless responses deadlock every later call
    return null
  }

  const decoder = new TextDecoder()
  let buffer = '', content = '', promptEval = 0, evalCount = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).trim()
        buffer = buffer.slice(nl + 1)
        if (!line) continue
        try {
          const chunk = JSON.parse(line)
          content += chunk?.message?.content ?? ''
          if (chunk?.done) {
            promptEval = chunk.prompt_eval_count ?? 0
            evalCount  = chunk.eval_count ?? 0
          }
        } catch { /* malformed NDJSON chunk — skip */ }
      }
    }
  } catch (err) {
    if (opts.signal?.aborted || err?.name === 'AbortError') return null
    return null
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onCallerAbort)
    release()   // always free the semaphore slot
  }

  if (!content) return null
  addTokenUsage(model, promptEval + evalCount)
  // A cut prompt lost its instructions (agent-quality F1): no usable answer.
  const health = callHealth(messages, { promptEval }, effectiveNumCtx(opts.num_ctx))
  if (opts.meta) Object.assign(opts.meta, { promptEval: health.readTokens, sentTokens: health.sentTokens, promptCut: health.promptCut })
  if (health.promptCut) { devWarn('chatJson: the prompt was cut; answer dropped.', health); return null }
  try {
    return JSON.parse(content)
  } catch {
    return null
  }
}

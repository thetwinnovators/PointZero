// src/pointzero/lib/llm/health.js — is the model usable? (FR-16)
//
// Three questions, in order: is Ollama reachable, is the chosen model
// installed, and does it answer with text? The last one matters: a thinking
// model can answer with nothing at a small budget (FR-17), and a wrong tag
// answers 404 — both used to look like "PointZero does nothing". The check
// also loads the model, so it replaces the old silent warm-up.
//
// One shared result (subscribe/get/refresh) so the startup banner and the
// Settings page agree, and a check started by one is seen by the other.

import { OLLAMA_CONFIG } from './ollamaConfig.js'
import { streamChat } from './ollama.js'

/** Model families that think before answering; flagged in the picker. */
// qwen3-coder is the exception in its family: it answers without a thinking phase.
export const THINKING_FAMILIES = /^(qwen3(?!-coder)|deepseek-r1|gpt-oss|magistral|phi4-reasoning|qwq)/i

export const isThinkingModel = (name) => THINKING_FAMILIES.test(String(name ?? ''))

/** Installed models: [{ name, size }] or null when Ollama cannot be reached. */
export async function listModels(fetchImpl = fetch) {
  try {
    const r = await fetchImpl(`${OLLAMA_CONFIG.baseUrl}/api/tags`)
    if (!r.ok) return null
    const j = await r.json()
    return (j?.models ?? []).map((m) => ({ name: m.name, size: m.size ?? null })).filter((m) => m.name)
  } catch { return null }
}

const sameModel = (a, b) => a === b || a === `${b}:latest` || b === `${a}:latest`

/**
 * @returns {Promise<{ state: 'ok'|'disabled'|'no-instance'|'no-model'|'thinking'|'empty', model: string, installed: string[], message: string|null, checkedAt: string }>}
 */
export async function checkModelHealth({ fetchImpl = fetch, chat = streamChat } = {}) {
  const model = OLLAMA_CONFIG.model
  const base = { model, installed: [], checkedAt: new Date().toISOString() }
  if (!OLLAMA_CONFIG.enabled) return { ...base, state: 'disabled', message: 'The local model is turned off.' }
  const models = await listModels(fetchImpl)
  if (!models) return { ...base, state: 'no-instance', message: 'PointZero cannot reach Ollama. Start Ollama on this computer, then check again.' }
  const installed = models.map((m) => m.name)
  if (!installed.some((n) => sameModel(n, model))) {
    return { ...base, installed, state: 'no-model', message: `The model “${model}” is not installed in Ollama. Pick an installed model, or install it with: ollama pull ${model}` }
  }
  const meta = {}
  let text = ''
  try {
    for await (const chunk of chat([{ role: 'user', content: 'Reply with the single word READY.' }], { num_predict: 24, meta })) text += chunk
  } catch (e) {
    if (String(e?.message) === 'ollama_busy') return { ...base, installed, state: 'empty', message: 'Ollama is busy with another request. Check again in a moment.' }
  }
  if (text.trim()) return { ...base, installed, state: 'ok', message: null }
  if (meta.thinking || isThinkingModel(model)) {
    return { ...base, installed, state: 'thinking', message: `“${model}” thinks before it answers and returned no answer within a short budget. PointZero's stages would come back empty. Pick a non-thinking model, such as qwen2.5:7b.` }
  }
  return { ...base, installed, state: 'empty', message: `“${model}” answered with nothing. It may still be loading, or it may not fit in memory. Check again, or pick a smaller model.` }
}

// ── Shared result ──
let current = null
let running = null
const listeners = new Set()
const emit = () => { for (const fn of listeners) fn(current, !!running) }

export function subscribeHealth(fn) { listeners.add(fn); fn(current, !!running); return () => listeners.delete(fn) }
export function getHealth() { return current }

/** Run the check (one at a time) and publish the result. */
export function refreshHealth(opts) {
  if (running) return running
  running = checkModelHealth(opts).then((r) => { current = r; return r }).finally(() => { running = null; emit() })
  emit()
  return running
}

/** For tests. */
export function _resetHealth() { current = null; running = null; emit() }

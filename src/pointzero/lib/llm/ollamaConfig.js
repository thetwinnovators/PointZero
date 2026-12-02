import { saveLocal } from '../saveLocal.js'
// Ollama local LLM configuration. Drives Phase 2 document summaries and
// (eventually) Phase 3 Ask PointZero AI chat. Same shape and pattern as
// searchConfig.js — runtime toggle persisted in localStorage so the gear-icon
// menu choice survives reloads.
//
// To run Ollama locally:
//   docker run -d -p 11434:11434 -v ollama:/root/.ollama --name ollama ollama/ollama
//   docker exec -it ollama ollama pull llama3.2:3b
//
// To use a bigger / different model:
//   docker exec -it ollama ollama pull qwen2.5:7b   (or whatever)
//   then set the `model` field via setOllamaModel() — gear menu does this.
//
// To point at a remote / different Ollama instance:
//   1. Edit the `target:` URL in vite.config.js (`/api/ollama` block)
//   2. Restart `vite dev`
//
// To disable entirely (e.g. before you've spun up Docker):
//   toggle it off in the gear-icon menu, or change `enabled` default below.

const ENABLED_OVERRIDE_KEY = 'pz_ollama_enabled'
const MODEL_OVERRIDE_KEY   = 'pz_ollama_model'
const NUMCTX_OVERRIDE_KEY  = 'pz_ollama_num_ctx'
// Set when a person picks a model from a picker, so the auto-selector can tell a
// deliberate choice from one it (or an older default) left behind.
const MODEL_PINNED_KEY     = 'pz_ollama_model_pinned'
// The model that reads screenshots (D4 heuristic review). Empty = screenshots off.
const VISION_MODEL_KEY     = 'pz_ollama_vision_model'

function readBoolOverride(key) {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    return raw === 'true'
  } catch { return null }
}

function readStringOverride(key) {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage.getItem(key)
  } catch { return null }
}

/**
 * The context window, never above 4096 (a project invariant: larger windows
 * do not fit this GPU, and the request hangs instead of failing). A stored
 * larger value from an earlier release is read as 4096. Smaller values are
 * allowed, down to 1024.
 */
export const MAX_NUM_CTX = 4096
export function clampNumCtx(value) {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n) || n <= 0) return MAX_NUM_CTX
  return Math.max(1024, Math.min(MAX_NUM_CTX, n))
}

const _enabledOverride = readBoolOverride(ENABLED_OVERRIDE_KEY)
const _modelOverride = readStringOverride(MODEL_OVERRIDE_KEY)
const _numCtxOverride = readStringOverride(NUMCTX_OVERRIDE_KEY)

export const OLLAMA_CONFIG = {
  // Default ON — Ollama container is running locally on port 11434.
  // Toggle off via the gear menu or set pz_ollama_enabled=false in localStorage.
  enabled: _enabledOverride !== null ? _enabledOverride : true,

  // Vite proxy path; not the actual Ollama URL. See vite.config.js for that.
  baseUrl: '/api/ollama',

  // Default model. modelSelector.initModelSelection() auto-switches to the
  // best installed model on boot; this is only the compile-time default.
  //
  // ── It has to be a tag that exists ─────────────────────────────────────
  //
  // This read `qwen2.5:7b-instruct` until 2026-11-13, by which time that tag
  // had been removed from the local Ollama. Nothing had written a model
  // override to localStorage, so every browser-side AI call — PointZero,
  // PointZero chat, the TA agent — asked for a model that was not there and got
  // `model not found`.
  //
  // It read as "Ollama isn't working". Ollama was fine: /api/tags answered in
  // 88ms with eleven models, and the Vite proxy was healthy. Only the tag was
  // wrong, and a compile-time default is the one setting nothing corrects for
  // you when the auto-selector does not get a chance to run.
  //
  // `qwen2.5:7b` is the same family without the instruct tag, and is present.
  model: _modelOverride || 'qwen2.5:7b',

  // Per-request timeout. Raised to 5 min to allow long code-generation
  // responses to stream to completion without the abort timer firing.
  timeoutMs: 300_000,

  // Context window (tokens) — a HARD CEILING for every LLM call. Callers may
  // request a smaller window but never a larger one (ollama.js clamps to this).
  // Kept at 4096 because that's what fits qwen2.5:7b 100% on-GPU here; asking
  // for 8192+ forces a model reload whose KV cache overflows VRAM and hangs the
  // request indefinitely — which silently broke every AI feature (TA agent,
  // PointZero, chat). Raise this only if you have the VRAM headroom, via
  // localStorage key `pz_ollama_num_ctx`.
  numCtx: clampNumCtx(_numCtxOverride),

  // A vision model for screenshots in the heuristic review (D4, 2026-12-02).
  // Off ('') until a person chooses one in Settings; text drafting never uses it.
  visionModel: readStringOverride(VISION_MODEL_KEY) || '',
}

/** Names of vision models Ollama ships: qwen2.5vl, llava, llama3.2-vision, minicpm-v, gemma3 and the like. */
export const isVisionModel = (name) => /(vl|vision|llava|minicpm-v|bakllava|moondream|gemma3)/i.test(String(name ?? ''))

/** Choose the screenshot model, or '' to turn screenshots off. */
export function setOllamaVisionModel(model) {
  OLLAMA_CONFIG.visionModel = String(model || '')
  try {
    if (typeof localStorage !== 'undefined') {
      if (OLLAMA_CONFIG.visionModel) localStorage.setItem(VISION_MODEL_KEY, OLLAMA_CONFIG.visionModel)
      else localStorage.removeItem(VISION_MODEL_KEY)
    }
  } catch { /* runtime choice still applies for this session */ }
}

export function setOllamaEnabled(enabled) {
  OLLAMA_CONFIG.enabled = !!enabled
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ENABLED_OVERRIDE_KEY, String(!!enabled))
    }
  } catch { /* runtime override still applies for this session */ }
}

/**
 * @param {string} model
 * @param {{ explicit?: boolean }} [opts] `explicit: true` when a person chose
 *   this model from a picker. That choice is recorded and the auto-selector
 *   leaves it alone; without the marker, a model too weak for the agent loop
 *   sticks forever because nothing knows whether to correct it.
 */
export function setOllamaModel(model, opts = {}) {
  OLLAMA_CONFIG.model = String(model || 'qwen2.5:7b-instruct')
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MODEL_OVERRIDE_KEY, OLLAMA_CONFIG.model)
      if (opts.explicit) localStorage.setItem(MODEL_PINNED_KEY, '1')
      else localStorage.removeItem(MODEL_PINNED_KEY)
    }
  } catch { /* runtime override still applies for this session */ }
}

/** True when a person picked the current model themselves. */
export function isOllamaModelPinned() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(MODEL_PINNED_KEY) === '1'
  } catch { return false }
}

export function setOllamaNumCtx(numCtx) {
  OLLAMA_CONFIG.numCtx = clampNumCtx(numCtx)
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(NUMCTX_OVERRIDE_KEY, String(OLLAMA_CONFIG.numCtx))
    }
  } catch { /* runtime override still applies for this session */ }
}

// autoSelectOllamaModel logic lives in src/pointzero/lib/llm/modelSelector.js —
// it queries /api/tags on boot, applies the cascade, and shows a toast if
// qwen2.5:7b-instruct is absent. Called from App.jsx via initModelSelection().

// ── Token usage tracking ─────────────────────────────────────────────────────
// Cumulative totals + per-day history (last 30 days) per model.

const TOKEN_USAGE_KEY   = 'pz_ollama_token_usage'
const TOKEN_HISTORY_KEY = 'pz_ollama_token_history'

function todayKey() {
  // YYYY-MM-DD in local time
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function getTokenUsage() {
  try {
    if (typeof localStorage === 'undefined') return {}
    const raw = localStorage.getItem(TOKEN_USAGE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch { return {} }
}

// Returns { "YYYY-MM-DD": { modelName: tokenCount } }
export function getTokenHistory() {
  try {
    if (typeof localStorage === 'undefined') return {}
    const raw = localStorage.getItem(TOKEN_HISTORY_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch { return {} }
}

// Returns array of 7 numbers, oldest→newest, for the given model.
export function get7DayUsage(model, history) {
  const h = history ?? getTokenHistory()
  const result = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    result.push(h[key]?.[model] ?? 0)
  }
  return result
}

export function addTokenUsage(model, tokens) {
  if (!model || !tokens || tokens <= 0) return
  try {
    if (typeof localStorage === 'undefined') return
    // Cumulative total
    const usage = getTokenUsage()
    usage[model] = (usage[model] ?? 0) + Math.round(tokens)
    localStorage.setItem(TOKEN_USAGE_KEY, JSON.stringify(usage))
    // Daily history
    const history = getTokenHistory()
    const today   = todayKey()
    if (!history[today]) history[today] = {}
    history[today][model] = (history[today][model] ?? 0) + Math.round(tokens)
    // Prune entries older than 30 days
    const cutoff = new Date()
    cutoff.setDate(cutoff.getDate() - 30)
    const cutoffKey = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`
    for (const key of Object.keys(history)) {
      if (key < cutoffKey) delete history[key]
    }
    // Token-usage history, for a chart. Regenerates as soon as anything runs.
    saveLocal(TOKEN_HISTORY_KEY, history)
  } catch { /* the history is a chart, not a record */ }
}

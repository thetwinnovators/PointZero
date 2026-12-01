// src/pointzero/lib/llm/modelSelector.js
//
// §4 — Model auto-switch (locked decision #1). On app boot, pick the most
// capable installed Ollama model so PointZero follows its system prompt and
// tool-calls reliably. Small models ignore prompt rules (the page-awareness and
// robotic-tone bugs trace directly to running on 3b) and cannot sustain the
// agent loop's JSON contract.
//
// We auto-switch away from ANY model not in PREFERRED, not just from one
// hardcoded fallback tag — that earlier version corrected llama3.2:3b and
// nothing else, so phi4-mini sat as the active model indefinitely. A model the
// user picked themselves is recorded as pinned and never clobbered.

import { OLLAMA_CONFIG, setOllamaModel, isOllamaModelPinned } from './ollamaConfig.js'

// Best-first, matched against exact Ollama tags.
//
// ── Why the big models are not here ──────────────────────────────────────
//
// qwen3-coder:30b (18.6GB), gpt-oss:20b (13.8GB) and qwen3:14b (9.3GB) are
// installed and are better models. They are deliberately not preferred:
//
//  · Size. numCtx below is pinned to 4096 because that is what keeps
//    qwen2.5:7b entirely on this GPU. A model that does not fit spills to
//    CPU, and the comment on that setting records what happens then — the
//    KV cache overflows and the request hangs indefinitely rather than
//    failing, which silently broke every AI feature once already.
//
//  · Thinking. The qwen3 family emits reasoning before its answer, which
//    Ollama returns in a separate `thinking` field. Measured on 2026-11-13:
//    asked for one word with a small token budget, qwen3:8b returned an
//    empty response, and needed 69 tokens and 12.3s to say "READY".
//    qwen2.5:7b said it immediately. Anywhere a caller sets a tight
//    num_predict, a thinking model returns nothing and looks like a silent
//    failure rather than a misconfiguration.
//
// Adopting either class needs VRAM headroom and thinking-aware budgets
// first. Until then the 7–8B tier is what this machine can actually run.
//
// qwen2.5:7b-instruct is kept at the top in case it is pulled again; it was
// the best of these at structured tool-calling, and the list skips any tag
// that is not installed.
const PREFERRED = [
  'qwen2.5:7b-instruct',
  'qwen2.5:7b',
  'qwen2.5:7b-instruct-q4_K_M',
  'llama3.1:8b',
  'llama3.1:8b-instruct-q8_0',
  'llama3.1:latest',
]

const UPGRADE_PROMPT_KEY = 'pz_model_upgrade_prompt_seen'

// The tag actually present on this machine; the instruct variant was removed.
export const RECOMMENDED_MODEL = 'qwen2.5:7b'

async function listInstalledModels() {
  try {
    const r = await fetch('/api/ollama/api/tags')
    if (!r.ok) return null
    const j = await r.json()
    return (j?.models || []).map((m) => m.name).filter(Boolean)
  } catch {
    return null
  }
}

/**
 * Pick + apply the best installed model. Only switches when the current model
 * is the small fallback (or unset), so a deliberate gear-menu choice survives.
 * @returns {Promise<{ model: string, switched: boolean, recommendedInstalled: boolean|null }>}
 */
export async function selectDefaultModel() {
  const current = OLLAMA_CONFIG.model

  // Respect an explicit upgrade already in place.
  // Leave the current model alone only when it is one we consider capable, or
  // when a person picked it themselves.
  //
  // This used to read `current !== FALLBACK`, comparing against the single
  // string 'llama3.2:3b'. So the auto-upgrade fired for exactly one model and
  // no other: phi4-mini:latest is not in PREFERRED and is too small to drive
  // the agent loop, but because it also was not that one hardcoded string, it
  // was left in place indefinitely — the loop then failed at its first step and
  // blamed the model, which was true but not the model's fault to fix.
  if (current && (PREFERRED.includes(current) || isOllamaModelPinned())) {
    return { model: current, switched: false, recommendedInstalled: null }
  }

  const installed = await listInstalledModels()
  if (!installed) return { model: current, switched: false, recommendedInstalled: null }

  const best = PREFERRED.find((p) => installed.includes(p))
  const recommendedInstalled = installed.some((n) => n.startsWith('qwen2.5:7b'))

  if (best && best !== current) {
    setOllamaModel(best)
    if (typeof console !== 'undefined') {
      console.info(`[PointZero] auto-selected Ollama model: ${best} (was ${current})`)
    }
    return { model: best, switched: true, recommendedInstalled }
  }
  return { model: current, switched: false, recommendedInstalled }
}

/**
 * Boot entry: select the model, then a one-time nudge to pull the recommended
 * model if it isn't installed. Safe to call once on app mount.
 */
export async function initModelSelection() {
  const report = await selectDefaultModel()
  try {
    if (
      report.recommendedInstalled === false &&
      typeof localStorage !== 'undefined' &&
      !localStorage.getItem(UPGRADE_PROMPT_KEY)
    ) {
      const { showToast } = await import('../../ui/toastStore.js')
      showToast({
        severity: 'info',
        title: 'Want sharper PointZero?',
        body: report.switched
          ? `Now using ${report.model}. For the best tool-calling, pull qwen2.5:7b-instruct in Ollama (~5GB).`
          : 'Pull qwen2.5:7b-instruct in Ollama (~5GB) for the best PointZero responses.',
        durationMs: 9000,
      })
      localStorage.setItem(UPGRADE_PROMPT_KEY, '1')
    }
  } catch { /* toast is best-effort */ }
  return report
}

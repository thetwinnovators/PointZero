// src/lib/flowAI/modelSelector.js
//
// §4 — Model auto-switch (locked decision #1). On app boot, pick the most
// capable installed Ollama model so Flow.AI follows its system prompt and
// tool-calls reliably. llama3.2:3b is ONLY a hardware-constrained fallback — it
// ignores prompt rules (the page-awareness / robotic-tone bugs trace directly
// to running on 3b). We auto-switch AWAY from that small fallback only, so an
// explicit gear-menu upgrade is never clobbered.

import { OLLAMA_CONFIG, setOllamaModel } from '../llm/ollamaConfig.js'

// Best-first. qwen2.5:7b-instruct is the strongest at structured tool-calling;
// llama3.1:8b is the strong general fallback. Matched against exact Ollama tags.
const PREFERRED = [
  'qwen2.5:7b-instruct',
  'qwen2.5:7b',
  'qwen2.5:7b-instruct-q4_K_M',
  'llama3.1:8b',
  'llama3.1:8b-instruct-q8_0',
  'llama3.1:latest',
]

// The small fallback we auto-upgrade away from when something better exists.
const FALLBACK = 'llama3.2:3b'

const UPGRADE_PROMPT_KEY = 'fm_model_upgrade_prompt_seen'

export const RECOMMENDED_MODEL = 'qwen2.5:7b-instruct'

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
  if (current && current !== FALLBACK) {
    return { model: current, switched: false, recommendedInstalled: null }
  }

  const installed = await listInstalledModels()
  if (!installed) return { model: current, switched: false, recommendedInstalled: null }

  const best = PREFERRED.find((p) => installed.includes(p))
  const recommendedInstalled = installed.some((n) => n.startsWith('qwen2.5:7b'))

  if (best && best !== current) {
    setOllamaModel(best)
    if (typeof console !== 'undefined') {
      console.info(`[flowAI] auto-selected Ollama model: ${best} (was ${current})`)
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
      const { showToast } = await import('../../notifications/toastStore.js')
      showToast({
        severity: 'info',
        title: 'Want sharper Flow.AI?',
        body: report.switched
          ? `Now using ${report.model}. For the best tool-calling, pull qwen2.5:7b-instruct in Ollama (~5GB).`
          : 'Pull qwen2.5:7b-instruct in Ollama (~5GB) for the best Flow.AI responses.',
        durationMs: 9000,
      })
      localStorage.setItem(UPGRADE_PROMPT_KEY, '1')
    }
  } catch { /* toast is best-effort */ }
  return report
}

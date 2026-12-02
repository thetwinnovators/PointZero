// src/pointzero/core/imageGen.js — what Copilot needs to know about image
// generation: whether it is set up, which provider, and whether prompts
// leave this computer. Loaded once from the server, again after Settings
// change it.

import * as api from './api.js'

let cached = null

/** { configured, provider, label, model, local } or null when the server cannot be reached. */
export function loadImageSettings() {
  if (!cached) {
    // Copilot works without image generation: any failure here is just "not available".
    cached = Promise.resolve().then(() => api.getImageSettings()).then((s) => ({
      configured: !!s.configured,
      provider: s.provider,
      label: s.providers?.find((p) => p.id === s.provider)?.label ?? s.provider,
      model: s.model,
      local: !!s.local,
    })).catch(() => { cached = null; return null })
  }
  return cached
}

/** After Settings change the provider or its credentials. */
export function resetImageSettings() { cached = null }

// src/pointzero/lib/storageMigration.js
//
// pointzero-allow-retired-names
//   This module and its test are the only frontend files allowed to name the
//   previous release's storage keys: they read them, to carry values over.
//   scripts/pointzero/check-names.mjs skips files carrying the marker above.
//
// One-time, idempotent copy of browser storage from the key names the
// previous release used (fm_* / flowagent.*) to PointZero's (pz_*), on this
// origin. A value is copied only when the new key is still empty, so a newer
// PointZero value is never overwritten, and the old keys are left in place:
// nothing is deleted until the user has a release that no longer needs them.
// Done once per browser; `pz_storage_migrated` records when.
//
// Search-result caches are not carried over; they rebuild themselves.

export const STORAGE_MIGRATED_KEY = 'pz_storage_migrated'

/** Exact keys: old name → new name. */
export const KEY_MAP = {
  fm_vf_items: 'pz_sprints',
  fm_vf_migrated: 'pz_sprints_imported',
  fm_vf_build_kits: 'pz_launch_kits',
  'flowagent.venture.view': 'pz_ideas_view',
  'flowagent.ollama.enabled': 'pz_ollama_enabled',
  'flowagent.ollama.model': 'pz_ollama_model',
  'flowagent.ollama.modelPinned': 'pz_ollama_model_pinned',
  'flowagent.ollama.numCtx': 'pz_ollama_num_ctx',
  'flowagent.ollama.tokenUsage': 'pz_ollama_token_usage',
  'flowagent.ollama.tokenHistory': 'pz_ollama_token_history',
  fm_model_upgrade_prompt_seen: 'pz_model_upgrade_prompt_seen',
  'flowagent.search.benched': 'pz_search_benched',
  'flowagent.searxng.enabled': 'pz_searxng_enabled',
  'flowagent.jina.apiKey': 'pz_jina_api_key',
  'flowagent.signals': 'pz_signals',
}

/** Key prefixes: per-idea waitlist signups and prototype data written by
 *  generated pages previewed on this origin. */
export const PREFIX_MAP = {
  fm_waitlist_: 'pz_waitlist_',
  fm_proto_: 'pz_proto_',
}

/**
 * Copy old keys to new ones. Returns { copied: [[from, to], …], skipped: n }
 * or null when it already ran in this browser. Never throws: storage that is
 * unavailable (private mode, quota) leaves the app on its defaults.
 */
export function migrateStorageKeys(storage = globalThis.localStorage, now = () => new Date()) {
  try {
    if (!storage || storage.getItem(STORAGE_MIGRATED_KEY)) return null
    const pairs = Object.entries(KEY_MAP)
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      for (const [oldPrefix, newPrefix] of Object.entries(PREFIX_MAP)) {
        if (key?.startsWith(oldPrefix)) pairs.push([key, newPrefix + key.slice(oldPrefix.length)])
      }
    }
    const copied = []
    let skipped = 0
    for (const [from, to] of pairs) {
      const value = storage.getItem(from)
      if (value == null) continue
      if (storage.getItem(to) != null) { skipped++; continue }
      storage.setItem(to, value)
      copied.push([from, to])
    }
    storage.setItem(STORAGE_MIGRATED_KEY, now().toISOString())
    if (copied.length) console.info(`[PointZero] carried over ${copied.length} browser setting(s) from the previous release`)
    return { copied, skipped }
  } catch {
    return null
  }
}

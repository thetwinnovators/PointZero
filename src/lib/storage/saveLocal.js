// src/lib/storage/saveLocal.js
//
// Writing to localStorage, and deciding once what a failed write means.
//
// ── The pattern this replaces ────────────────────────────────────────────────
//
// Twenty-one sites in this repository wrote
//
//     try { localStorage.setItem(KEY, JSON.stringify(x)) } catch {}
//
// and a Flow Reports scan was right to flag every one. But they are not all the
// same fault, and treating them as one is why the pattern spread: the honest
// answer differs by what is being written.
//
// Losing "the sidebar is collapsed" costs nothing — the next render picks a
// default and nobody notices or cares. Losing a content draft costs the work
// somebody just did, and the screen goes on showing it as though it were saved.
// A helper that reported both would produce noise nobody reads, and one that
// reported neither is what we already had.
//
// So the call site says which it is, in one word, and this file holds the
// reasoning for both. `matters: true` is the claim that a person would want to
// know this did not save.
//
// ── Why a failed write is worth a word at all ────────────────────────────────
//
// `setItem` throws when the quota is reached, when site data is blocked, and in
// a private window. All three are states the app carries on in perfectly well
// while quietly keeping nothing — which is the exact shape of failure that took
// a whole session to find elsewhere in this codebase.

import { signal } from '../telemetry/signals.js'

/**
 * Write a value, and decide what silence means.
 *
 * @param {string} key
 * @param {unknown} value  Serialised with JSON.stringify unless already a string.
 * @param {object} [o]
 * @param {boolean} [o.matters=false]  True when a person would want to know this
 *   did not save. Use it for anything they typed, chose or generated; leave it
 *   off for layout, caches and anything a default covers.
 * @param {string} [o.what]  What was being saved, in the words a person would
 *   use. Only read when `matters` is true, and worth writing well because it is
 *   the whole message they see.
 * @returns {boolean} Whether it was written.
 */
export function saveLocal(key, value, { matters = false, what = null } = {}) {
  const raw = typeof value === 'string' ? value : JSON.stringify(value)
  try {
    localStorage.setItem(key, raw)
    return true
  } catch (e) {
    if (matters) {
      signal({
        level: 'error',
        source: 'storage',
        title: `${what ?? key} was not saved`,
        // The three real causes, named, because "storage error" sends somebody
        // looking in the wrong place. Quota is by far the commonest.
        detail: `The browser refused the write — storage is full, site data is blocked, or this `
          + `is a private window. The change is on screen only and will be gone on reload. `
          + `(${String(e?.name ?? e).slice(0, 60)})`,
        meta: { key, bytes: raw?.length ?? 0 },
      })
    }
    // Swallowed on purpose for everything else. A preference that did not
    // persist is not worth interrupting anybody over, and the next render
    // simply uses the default.
    return false
  }
}

/**
 * Read and parse, falling back when there is nothing usable.
 *
 * The read side of the same problem, and the opposite answer: a parse failure
 * here means the stored value is absent or corrupt, and a default is the
 * correct response to both. There is nothing a person would do with the news,
 * so this stays quiet — but it stays quiet in one place that says why, rather
 * than in thirty-seven `catch {}` blocks that do not.
 */
export function readLocal(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return fallback
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

/** Remove, ignoring the same three failures. Nothing downstream can act on a
 *  removal that did not happen: the value being gone is the goal, and a browser
 *  that refused the write has usually lost it anyway. */
export function dropLocal(key) {
  try { localStorage.removeItem(key); return true } catch { return false }
}

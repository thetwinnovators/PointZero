// src/pointzero/core/searchMatch.js: a plain word search for lists
// (user, 2026-12-09: "add search to info registry").
// A row matches when every typed word appears in one of its texts, in any order, any case.

/** matcher('price persona')(text, kind, ...) is true when every word is in one of the texts. */
export function matcher(query) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  return (...texts) => {
    if (!words.length) return true
    const hay = texts.filter(Boolean).join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  }
}

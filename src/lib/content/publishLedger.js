// src/lib/content/publishLedger.js
//
// Published-post ledger — the record half of FlowAgent's content loop.
// Every post that leaves the building (Buffer schedule/publish, or a manual
// "I posted this" mark) lands here, so performance can flow back into drafting.
//
// Key: 'flowagent.content.ledger' (localStorage, capped at 200, newest first)
// Entry shape:
//   {
//     id, draftId?, text (first 200 chars), channel: 'buffer' | 'manual',
//     publishedAt (ISO), bufferUpdateId?,
//     metrics?: { likes?, comments?, clicks?, reach?, fetchedAt? },
//     performanceTier?: 'top' | 'mid' | 'low' | 'unrated',
//   }
//
// Tiers are percentile-based within the ledger's measured entries (see
// computeTiers). Entries without metrics carry no tier — nothing is invented.

const KEY = 'flowagent.content.ledger'
const CAP = 200

export function getLedger() {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}

function saveLedger(entries) {
  const capped = entries.slice(0, CAP)
  try { localStorage.setItem(KEY, JSON.stringify(capped)) } catch { /* quota — ledger is advisory */ }
  // Synthetic storage event for same-tab reactivity (mirrors contentDrafts store)
  try {
    window.dispatchEvent(new StorageEvent('storage', {
      key: KEY,
      newValue: JSON.stringify(capped),
      storageArea: localStorage,
    }))
  } catch { /* non-browser env */ }
  return capped
}

export const LEDGER_STORAGE_KEY = KEY

/** True when the entry has at least one real, user- or API-provided number. */
export function hasMetrics(entry) {
  const m = entry?.metrics
  if (!m) return false
  return ['likes', 'comments', 'clicks', 'reach'].some((k) => Number.isFinite(m[k]))
}

/** Engagement score used for ranking. Reach is audience, not engagement — excluded. */
export function engagementScore(entry) {
  const m = entry?.metrics ?? {}
  return (Number.isFinite(m.likes) ? m.likes : 0)
    + (Number.isFinite(m.comments) ? m.comments : 0)
    + (Number.isFinite(m.clicks) ? m.clicks : 0)
}

/**
 * Percentile tiers across the measured cohort. Pure — returns a NEW array.
 * - < 4 measured entries → every measured entry is 'unrated' (cohort too small
 *   for percentiles to mean anything; we say so rather than pretend).
 * - Otherwise: top 25% → 'top', bottom 25% → 'low', middle → 'mid'
 *   (band size = max(1, floor(n * 0.25)), ranked by engagementScore desc).
 * - Entries without metrics keep NO tier.
 */
export function computeTiers(entries) {
  const measured = entries.filter(hasMetrics)
  const tierById = new Map()

  if (measured.length > 0 && measured.length < 4) {
    for (const e of measured) tierById.set(e.id, 'unrated')
  } else if (measured.length >= 4) {
    const ranked = [...measured].sort((a, b) =>
      engagementScore(b) - engagementScore(a)
      || String(b.publishedAt ?? '').localeCompare(String(a.publishedAt ?? '')))
    const band = Math.max(1, Math.floor(ranked.length * 0.25))
    ranked.forEach((e, i) => {
      tierById.set(e.id, i < band ? 'top' : i >= ranked.length - band ? 'low' : 'mid')
    })
  }

  return entries.map((e) => {
    const tier = tierById.get(e.id)
    if (tier) return { ...e, performanceTier: tier }
    if (e.performanceTier) {
      const rest = { ...e }
      delete rest.performanceTier // stale tier from a cohort this entry left
      return rest
    }
    return e
  })
}

/** Recompute + persist tiers for the stored ledger. Returns the updated ledger. */
export function recomputeTiers() {
  return saveLedger(computeTiers(getLedger()))
}

/**
 * Record a post as published. Dedupes on bufferUpdateId (a Buffer update that
 * was already recorded is returned as-is, not duplicated).
 * Returns the ledger entry.
 */
export function recordPublish({ draftId, text, channel, publishedAt, bufferUpdateId } = {}) {
  const ledger = getLedger()

  if (bufferUpdateId) {
    const existing = ledger.find((e) => e.bufferUpdateId === bufferUpdateId)
    if (existing) return existing
  }

  const fullText = String(text ?? '')
  const entry = {
    id: `pub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    ...(draftId ? { draftId } : {}),
    text: fullText.slice(0, 200),
    textLength: fullText.length, // full length — ledger text is capped at 200
    channel: channel === 'buffer' ? 'buffer' : 'manual',
    publishedAt: publishedAt ?? new Date().toISOString(),
    ...(bufferUpdateId ? { bufferUpdateId } : {}),
  }
  saveLedger([entry, ...ledger])
  return entry
}

/** Patch an entry by id. */
export function updateLedgerEntry(id, patch) {
  saveLedger(getLedger().map((e) => (e.id === id ? { ...e, ...patch } : e)))
}

/** Remove an entry by id. */
export function deleteLedgerEntry(id) {
  saveLedger(getLedger().filter((e) => e.id !== id))
}

/**
 * Set metrics on an entry (manual form or Buffer fetch), then re-tier the
 * whole ledger. Only finite numbers are stored — blanks stay absent.
 */
export function setEntryMetrics(id, { likes, comments, clicks, reach } = {}, source = 'manual') {
  const metrics = { fetchedAt: new Date().toISOString(), source }
  for (const [k, v] of Object.entries({ likes, comments, clicks, reach })) {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
    if (Number.isFinite(n)) metrics[k] = n
  }
  const next = getLedger().map((e) => (e.id === id ? { ...e, metrics: { ...e.metrics, ...metrics } } : e))
  saveLedger(computeTiers(next))
}

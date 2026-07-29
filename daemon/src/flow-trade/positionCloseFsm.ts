/**
 * Position close state machine (PRD §4) — serializes close requests so the
 * human and the AI can't double-fire exits on the same position.
 *
 * Every close attempt is stamped on the row BEFORE the first await
 * (close_state / close_source / close_requested_at), which makes the stamp
 * the serialization point: Node is single-threaded up to that write, so two
 * interleaved async paths can't both pass the gate.
 *
 * States: (null) → 'closing' → 'closed' | 'error'
 *   'closing' — a close is in flight with the provider
 *   'closed'  — booked; further requests rejected
 *   'error'   — the in-flight close failed; retryable
 *
 * Priority (PRD §4.3): HUMAN overrides — a human request supersedes an
 * in-flight AI/system close; AI never supersedes anyone. A stale 'closing'
 * (provider hung, daemon restarted mid-close) becomes retryable after
 * CLOSE_RETRY_AFTER_MS so a crashed attempt can't wedge the position forever.
 */

export type CloseSource = 'human' | 'ai' | 'system'

export interface CloseGuardRow {
  close_state?:        string | null
  close_source?:       string | null
  close_requested_at?: string | null
}

export const CLOSE_RETRY_AFTER_MS = 90_000

export function canRequestClose(
  row:    CloseGuardRow,
  source: CloseSource,
  nowMs:  number,
): { ok: true; note?: string } | { ok: false; reason: string } {
  const state = row.close_state ?? null
  if (state == null || state === '' || state === 'error') {
    return { ok: true, ...(state === 'error' ? { note: 'retrying after failed close' } : {}) }
  }
  if (state === 'closed') {
    return { ok: false, reason: 'position already closed' }
  }
  // state === 'closing'
  const requestedAt = Date.parse(row.close_requested_at ?? '')
  const stale = Number.isNaN(requestedAt) || nowMs - requestedAt > CLOSE_RETRY_AFTER_MS
  if (stale) {
    return { ok: true, note: 'retrying stale close' }
  }
  if (source === 'human' && row.close_source !== 'human') {
    return { ok: true, note: `human override of in-flight ${row.close_source ?? 'unknown'} close` }
  }
  return { ok: false, reason: `close already in flight (${row.close_source ?? 'unknown'})` }
}

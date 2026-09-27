// src/data-flow/BoardGallery.tsx
//
// The boards already saved, above the place you make a new one.
//
// ── Work you did before is the first thing on the screen ─────────────────────
//
// Somebody coming back to Data Flow usually wants what they made last time, not
// to start again. So the gallery sits above the upload box rather than behind a
// tab, and each card says what the board is about — the data, the number of
// charts, when it was last touched — rather than just its name.
//
// ── A daemon that is down says so, and does not block anything ───────────────
//
// Boards live in the daemon. Everything else in Data Flow runs in the browser,
// so when the daemon is stopped the gallery explains itself and gets out of the
// way: reading a file and charting it still work, and the save button is the
// only thing that cannot.

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, BarChart3, Check, Clock, Loader2, Trash2, X } from 'lucide-react'
import { DaemonError, deleteBoard, listBoards, type BoardSummary } from './api.js'

/** "3 minutes ago". Absolute dates are precise and unreadable at a glance; this
 *  answers the question somebody is actually asking of a list of their own work. */
function whenever(ms: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`
  return new Date(ms).toLocaleDateString()
}

export interface BoardGalleryProps {
  onOpen: (id: string) => void
  /** Bumped by the caller after a save, so the list refreshes without the
   *  gallery having to know when a save happened. */
  refreshKey?: number
}

export default function BoardGallery({ onOpen, refreshKey = 0 }: BoardGalleryProps) {
  const [boards, setBoards] = useState<BoardSummary[] | null>(null)
  const [offline, setOffline] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setBoards(await listBoards())
      setOffline(null)
    } catch (e) {
      setBoards([])
      setOffline(e instanceof DaemonError ? e.message : (e as Error).message)
    }
  }, [])

  useEffect(() => { void load() }, [load, refreshKey])

  const remove = useCallback(async (id: string) => {
    setBusy(id)
    try {
      await deleteBoard(id)
      await load()
    } catch (e) {
      setOffline((e as Error).message)
    } finally {
      setBusy(null)
      setConfirming(null)
    }
  }, [load])

  if (boards === null) {
    return (
      <p className="mb-5 flex items-center gap-2 text-[12px]
        text-[color:var(--color-text-secondary)]">
        <Loader2 size={13} className="animate-spin" /> Looking for saved boards…
      </p>
    )
  }

  // Nothing saved and nothing wrong: say nothing. An empty panel headed "Saved
  // boards" on a first visit is furniture.
  if (boards.length === 0 && !offline) return null

  return (
    <section className="mb-6" aria-label="Saved boards" data-fm-landmark="data-flow-boards">
      <h2 className="mb-2 text-[13px] font-semibold text-[color:var(--color-text-primary)]">
        Boards you saved
      </h2>

      {offline && (
        <p
          className="mb-3 flex items-start gap-2 rounded-lg bg-[color:var(--color-bg-glass)]
            px-3 py-2 text-[12px] leading-relaxed text-[color:var(--color-text-secondary)]"
          style={{ borderLeft: '2px solid var(--color-warning)' }}
        >
          <AlertTriangle
            size={13}
            className="mt-0.5 shrink-0"
            style={{ color: 'var(--color-warning)' }}
          />
          <span>{offline}</span>
        </p>
      )}

      {boards.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {boards.map((b) => (
            <li
              key={b.id}
              className="group relative rounded-lg border border-[color:var(--color-border-subtle)]
                bg-[color:var(--color-bg-glass)] transition-colors
                hover:border-[color:var(--color-border-strong)]"
            >
              <button
                type="button"
                onClick={() => onOpen(b.id)}
                className="flex w-full items-start gap-3 p-3 text-left
                  focus-visible:outline-none"
              >
                <span className="mt-0.5 shrink-0 rounded-lg bg-[color:var(--color-bg-glass)] p-2">
                  <BarChart3 size={15} style={{ color: 'var(--color-accent)' }} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate pr-6 text-[13px] font-semibold
                    text-[color:var(--color-text-primary)]">
                    {b.name}
                  </span>
                  <span className="mt-0.5 block text-[11.5px]
                    text-[color:var(--color-text-secondary)]">
                    {b.chartCount} chart{b.chartCount === 1 ? '' : 's'} ·{' '}
                    {b.rowCount.toLocaleString()} rows · {b.fieldCount} columns
                  </span>
                  <span className="mt-0.5 flex items-center gap-1 text-[11px]
                    text-[color:var(--color-text-tertiary)]">
                    <Clock size={9} aria-hidden="true" /> {whenever(b.updatedAt)}
                  </span>
                </span>
              </button>

              <div className="absolute right-1.5 top-1.5">
                {confirming === b.id ? (
                  <span className="flex items-center gap-1 rounded-lg bg-[#0b0d18] p-0.5">
                    <button
                      type="button"
                      onClick={() => void remove(b.id)}
                      disabled={busy === b.id}
                      className="flex items-center gap-1 rounded px-1.5 py-1 text-[11px]"
                      style={{ background: 'rgba(248,113,113,0.14)', color: 'var(--color-danger)' }}
                    >
                      {busy === b.id
                        ? <Loader2 size={10} className="animate-spin" />
                        : <Check size={10} />}
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirming(null)}
                      aria-label="Keep this board"
                      className="rounded p-1 text-[color:var(--color-text-tertiary)]
                        hover:text-white"
                    >
                      <X size={11} />
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirming(b.id)}
                    aria-label={`Delete the board ${b.name}`}
                    className="rounded-lg p-1.5 text-[color:var(--color-text-tertiary)]
                      opacity-0 transition-opacity hover:text-white focus-visible:opacity-100
                      group-hover:opacity-100"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// src/data-flow/ProjectGallery.tsx
//
// The projects already saved, above the place you make a new one.
//
// ── Work you did before is the first thing on the screen ─────────────────────
//
// Somebody coming back to Data Flow usually wants what they made last time, not
// to start again. So the gallery sits above the upload box rather than behind a
// tab, and each card says what the project is about — the data, the number of
// charts, when it was last touched — rather than just its name.
//
// ── A daemon that is down says so, and does not block anything ───────────────
//
// Projects live in the daemon. Everything else in Data Flow runs in the browser,
// so when the daemon is stopped the gallery explains itself and gets out of the
// way: reading a file and charting it still work, and the save button is the
// only thing that cannot.

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, BarChart3, Check, Clock, Loader2, Plus, Trash2, X } from 'lucide-react'
import { DaemonError, deleteProject, listProjects, type ProjectSummary } from './api.js'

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

export interface ProjectGalleryProps {
  onOpen: (id: string) => void
  /** Starting a new project. Rendered as the first card in the same grid, so
   *  making one and opening one are the same kind of act in the same place —
   *  rather than a separate box below the list that reads as a different part
   *  of the page. */
  onCreate: () => void
  /** True while the new-project panel is open, so the tile can show as active
   *  rather than looking like it did nothing. */
  creating?: boolean
  /** Bumped by the caller after a save, so the list refreshes without the
   *  gallery having to know when a save happened. */
  refreshKey?: number
}

export default function ProjectGallery({
  onOpen, onCreate, creating = false, refreshKey = 0,
}: ProjectGalleryProps) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [offline, setOffline] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setProjects(await listProjects())
      setOffline(null)
    } catch (e) {
      setProjects([])
      setOffline(e instanceof DaemonError ? e.message : (e as Error).message)
    }
  }, [])

  useEffect(() => { void load() }, [load, refreshKey])

  const remove = useCallback(async (id: string) => {
    setBusy(id)
    try {
      await deleteProject(id)
      await load()
    } catch (e) {
      setOffline((e as Error).message)
    } finally {
      setBusy(null)
      setConfirming(null)
    }
  }, [load])

  // The create tile is in the grid whether or not anything is saved, so a first
  // visit shows the one thing there is to do rather than an empty panel.
  const createTile = (
    <li>
      <button
        type="button"
        onClick={onCreate}
        data-fm-landmark="data-flow-new-project"
        className={`flex h-full w-full items-start gap-3 rounded-lg border border-dashed p-3
          text-left transition-colors focus-visible:outline-none ${creating
            ? 'border-[color:var(--color-border-strong)]'
            : 'border-[color:var(--color-border-default)] hover:border-[color:var(--color-border-strong)]'}`}
      >
        <span
          className="mt-0.5 flex h-[31px] w-[31px] shrink-0 items-center justify-center rounded-lg"
          style={{
            background: 'rgba(99,102,241,0.14)',
            border: '1px solid rgba(99,102,241,0.35)',
          }}
        >
          <Plus size={15} style={{ color: 'rgba(165,180,252,0.95)' }} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold
            text-[color:var(--color-text-primary)]">
            Create a new project
          </span>
          <span className="mt-0.5 block text-[11.5px] leading-snug
            text-[color:var(--color-text-secondary)]">
            Upload a spreadsheet, a CSV or a JSON export — or paste it in
          </span>
        </span>
      </button>
    </li>
  )

  if (projects === null) {
    return (
      <section className="mb-6" aria-label="Your projects" data-fm-landmark="data-flow-projects">
        <h2 className="mb-2 text-[13px] font-semibold text-[color:var(--color-text-primary)]">
          Your projects
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {createTile}
          <li className="flex items-center gap-2 rounded-lg border
            border-[color:var(--color-border-subtle)] p-3 text-[12px]
            text-[color:var(--color-text-tertiary)]">
            <Loader2 size={13} className="animate-spin" /> Looking for your projects…
          </li>
        </ul>
      </section>
    )
  }

  return (
    <section className="mb-6" aria-label="Your projects" data-fm-landmark="data-flow-projects">
      <h2 className="mb-2 text-[13px] font-semibold text-[color:var(--color-text-primary)]">
        Your projects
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

      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {createTile}
        {projects.map((b) => (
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
                      aria-label="Keep this project"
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
                    aria-label={`Delete the project ${b.name}`}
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
    </section>
  )
}

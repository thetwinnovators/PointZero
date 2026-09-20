// src/flow-reports/FolderPicker.tsx
//
// Choosing the repository to analyse.
//
// ── Why not a text box ───────────────────────────────────────────────────────
//
// A field asking somebody to type an absolute path is both hostile and the
// worse security posture. A typo produces a scan of the wrong tree, and nothing
// in the resulting report would say so — a report about the wrong codebase
// reads exactly like one about the right one. Browsing means the path was never
// typed, and the daemon validated it before a project existed.
//
// ── The browser lists; it never reads ────────────────────────────────────────
//
// `/flow-reports/browse` returns directory names and nothing else. It does not
// open a file, report a file's size, or descend on its own. The one hint it
// gives — whether a folder holds a manifest — is a convenience, not a gate: a
// folder without one is still a legitimate choice and is not marked as wrong.

import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ChevronRight, CornerLeftUp, Folder, FolderGit2, HardDrive, Loader2, X,
} from 'lucide-react'
import { browse, listRoots, type BrowseEntry } from './api.js'

interface Props {
  onCancel: () => void
  onChoose: (path: string, displayName: string) => void
  busy?: boolean
}

export default function FolderPicker({ onCancel, onChoose, busy = false }: Props) {
  const [roots, setRoots] = useState<Array<{ name: string; path: string }>>([])
  const [path, setPath] = useState<string | null>(null)
  const [parent, setParent] = useState<string | null>(null)
  const [entries, setEntries] = useState<BrowseEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const go = useCallback(async (target?: string) => {
    setLoading(true)
    setError(null)
    try {
      const r = await browse(target)
      setPath(r.path)
      setParent(r.parent)
      setEntries(r.entries)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void (async () => {
      try { setRoots((await listRoots()).roots) } catch { /* the list is a convenience */ }
      await go()
    })()
  }, [go])

  // Escape closes. A modal that traps somebody who opened it by accident is a
  // modal they learn not to open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel, busy])

  const leaf = path ? (path.split(/[\\/]/).filter(Boolean).pop() ?? path) : ''

  // ── Rendered into the body, not where it is written ────────────────────────
  //
  // `position: fixed` resolves against the viewport only while no ancestor has
  // a transform, a filter or a backdrop-filter — any of those makes that
  // ancestor the containing block instead. Every page in this app sits inside
  // `.page-transition`, whose fade-in animation ends on `transform:
  // translateY(0)` and holds it (`animation: … both`), so a fixed overlay
  // written here was sized and positioned against the page rather than the
  // screen: the dialog hung off the top and could not be centred by any amount
  // of flexbox.
  //
  // A portal steps outside that subtree entirely, which fixes it for good
  // rather than until the next ancestor grows a filter.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onCancel() }}
    >
      <div className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl
        border border-white/12 bg-[color:var(--color-bg-deep)] shadow-2xl">

        <div className="flex items-start justify-between gap-4 border-b border-white/8 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold">Choose a repository</h2>
            <p className="mt-0.5 text-[12px] text-white/45">
              FlowAgent reads the files in this folder. It never writes to it, never runs anything
              in it, and never installs a dependency.
            </p>
          </div>
          <button
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg p-1.5 text-white/40 transition-colors hover:bg-white/8
              hover:text-white disabled:opacity-40"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {roots.length > 1 && (
          <div className="flex flex-wrap gap-1.5 border-b border-white/8 px-5 py-2.5">
            {roots.map((r) => (
              <button
                key={r.path}
                onClick={() => go(r.path)}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/12
                  px-2 py-1 text-[11px] text-white/60 transition-colors hover:border-white/25
                  hover:text-white"
              >
                <HardDrive size={11} />
                {r.name}
              </button>
            ))}
          </div>
        )}

        {/* The current location, in full. The path is shown here and nowhere
            else: it is how somebody confirms they are about to analyse what
            they think they are, and it does not travel into a report. */}
        <div className="flex items-center gap-2 border-b border-white/8 px-5 py-2.5">
          <button
            onClick={() => parent && go(parent)}
            disabled={!parent || loading}
            className="rounded-md p-1 text-white/40 transition-colors hover:bg-white/8
              hover:text-white disabled:opacity-25"
            title="Up one level"
          >
            <CornerLeftUp size={14} />
          </button>
          <code className="min-w-0 flex-1 truncate text-[11.5px] text-white/55" title={path ?? ''}>
            {path ?? '…'}
          </code>
        </div>

        <div className="min-h-[220px] flex-1 overflow-y-auto">
          {loading && (
            <div className="flex items-center gap-2 px-5 py-6 text-[12.5px] text-white/40">
              <Loader2 size={14} className="animate-spin" />
              Reading the folder…
            </div>
          )}

          {!loading && error && (
            <p className="px-5 py-6 text-[12.5px] text-[color:var(--color-danger)]">{error}</p>
          )}

          {!loading && !error && entries.length === 0 && (
            <p className="px-5 py-6 text-[12.5px] text-white/40">
              No sub-folders here. This folder can still be chosen — use the button below.
            </p>
          )}

          {!loading && !error && entries.map((e) => (
            <button
              key={e.path}
              onClick={() => go(e.path)}
              className="flex w-full items-center gap-2.5 px-5 py-2 text-left transition-colors
                hover:bg-white/5"
            >
              {e.looksLikeRepository
                ? <FolderGit2 size={14} className="shrink-0 text-[color:var(--color-accent)]" />
                : <Folder size={14} className="shrink-0 text-white/30" />}
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-white/75">{e.name}</span>
              {e.looksLikeRepository && (
                <span className="shrink-0 text-[10px] uppercase tracking-wider text-white/30">
                  has a manifest
                </span>
              )}
              <ChevronRight size={13} className="shrink-0 text-white/20" />
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-white/8 px-5 py-3.5">
          <p className="min-w-0 flex-1 truncate text-[11.5px] text-white/40">
            {leaf ? <>Analyse <span className="text-white/70">{leaf}</span></> : ' '}
          </p>
          <div className="flex gap-2">
            <button
              onClick={onCancel}
              disabled={busy}
              className="rounded-lg px-3 py-2 text-[12px] text-white/50 transition-colors
                hover:text-white disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              onClick={() => path && onChoose(path, leaf)}
              disabled={!path || loading || busy}
              className="btn-magenta inline-flex items-center gap-2 rounded-lg px-3.5 py-2
                text-[12px] disabled:cursor-not-allowed"
            >
              {busy && <Loader2 size={13} className="animate-spin" />}
              {busy ? 'Creating…' : 'Use this folder'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

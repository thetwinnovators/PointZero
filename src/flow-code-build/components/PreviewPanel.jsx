/**
 * Running the build and looking at it.
 *
 * The dev server is started on demand rather than with the run: a personal
 * machine should not end up holding a port open for every project ever opened.
 *
 * ── The iframe is sandboxed ──────────────────────────────────────────────
 *
 * Spec §10. The previewed application is code a model wrote from a concept —
 * it is not trusted, and it is framed inside FlowAgent. `allow-same-origin` is
 * deliberately absent, so the page gets an opaque origin and cannot reach
 * FlowAgent's storage or cookies through the frame.
 *
 * That has a visible cost worth stating rather than hiding: a preview cannot
 * use localStorage, and Vite's HMR client may not reconnect inside the frame.
 * "Open in a tab" is there for when the real thing is needed.
 */

import { useState, useEffect, useCallback } from 'react'
import { Play, Square, ExternalLink, Monitor, Smartphone, Tablet, RotateCw } from 'lucide-react'
import { buildApi } from '../api.js'
import { Button, Busy, Problem } from './shared.jsx'
import '../tokens.extensions.css'

/** The widths the layout decisions live at, matching the critique loop's. */
const SIZES = [
  { id: 'phone', label: 'Phone', width: 375, Icon: Smartphone },
  { id: 'tablet', label: 'Tablet', width: 768, Icon: Tablet },
  { id: 'desktop', label: 'Desktop', width: null, Icon: Monitor },
]

export default function PreviewPanel({ runId }) {
  const [server, setServer] = useState(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState(null)
  const [logs, setLogs] = useState([])
  const [size, setSize] = useState('desktop')
  const [nonce, setNonce] = useState(0)

  const refresh = useCallback(async () => {
    try {
      const { server: s } = await buildApi.previewStatus(runId)
      setServer(s)
    } catch (e) {
      setError(e)
    }
  }, [runId])

  useEffect(() => { void refresh() }, [refresh])

  const start = async () => {
    setStarting(true)
    setError(null)
    setLogs([])
    try {
      const { server: s } = await buildApi.previewStart(runId)
      setServer(s)
    } catch (e) {
      setError(e)
      // A dev server that refuses to start has almost always said why.
      try { setLogs((await buildApi.previewLogs(runId)).lines ?? []) } catch { /* nothing to show */ }
    } finally {
      setStarting(false)
    }
  }

  const stop = async () => {
    await buildApi.previewStop(runId)
    setServer(null)
  }

  const chosen = SIZES.find((s) => s.id === size) ?? SIZES[2]

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {server?.url
          ? (
            <>
              <Button variant="danger" size="sm" onClick={stop}>
                <Square size={11} aria-hidden="true" /> Stop
              </Button>
              <Button size="sm" onClick={() => setNonce((n) => n + 1)} ariaLabel="Reload the preview">
                <RotateCw size={11} aria-hidden="true" /> Reload
              </Button>
              <div role="group" aria-label="Preview width" className="flex gap-1">
                {SIZES.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    onClick={() => setSize(id)}
                    aria-pressed={size === id}
                    aria-label={label}
                    className={`rounded px-2 py-1 transition-colors ${size === id
                      ? 'bg-[var(--color-accent-bg)] text-[var(--color-accent-text)]'
                      : 'text-[var(--color-text-quaternary)] hover:text-[var(--color-text-secondary)]'}`}
                  >
                    <Icon size={12} aria-hidden="true" />
                  </button>
                ))}
              </div>
              <a
                href={server.url}
                target="_blank"
                rel="noreferrer"
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium
                  text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]"
              >
                <ExternalLink size={11} aria-hidden="true" /> Open in a tab
              </a>
            </>
          )
          : (
            // Teal, and a size up: this is the one thing the panel exists to
            // do, and it was the same height as the toolbar beside it.
            <Button variant="accent" size="lg" onClick={start} disabled={starting}>
              <Play size={14} aria-hidden="true" /> {starting ? 'Starting…' : 'Run the build'}
            </Button>
          )}
      </div>

      {error && (
        <div>
          <Problem error={`${error.message ?? error}. The build may not have a dev script yet, or it may not have got that far.`} />
          {logs.length > 0 && (
            <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-[var(--terminal-bg)] p-3 font-mono text-xs
              leading-relaxed text-[var(--terminal-fg)] whitespace-pre-wrap">
              {logs.join('\n')}
            </pre>
          )}
        </div>
      )}

      {starting && <Busy label="Starting the dev server…" />}

      {server?.url
        ? (
          <div className="flex justify-center overflow-auto rounded-lg border border-[var(--color-border-subtle)]
            bg-[var(--color-surface-inset)] p-2">
            <iframe
              key={`${server.id}-${nonce}-${size}`}
              src={server.url}
              title="Build preview"
              // No allow-same-origin: the framed application is generated code.
              sandbox="allow-scripts allow-forms allow-popups allow-modals"
              className="fcb-preview-frame rounded border-0"
              // The one inline style Build allows itself: a custom property
              // carrying a runtime value into a class that owns the rest.
              style={{ '--preview-w': chosen.width ? `${chosen.width}px` : '100%' }}
            />
          </div>
        )
        : !starting && !error && (
          <p className="rounded-lg bg-[var(--color-surface-inset)] p-4 text-xs leading-relaxed
            text-[var(--color-text-quaternary)]">
            Nothing is running. <strong className="font-semibold text-[var(--color-text-tertiary)]">Run the build</strong> starts
            the project&rsquo;s own dev server in its sandboxed workspace and shows it here. It is framed without
            same-origin access, so the preview cannot use browser storage — open it in a tab when that matters.
          </p>
        )}
    </div>
  )
}

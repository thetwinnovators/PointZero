// src/data-flow/DataFlowSetup.tsx
//
// Where data gets in, and where FlowAgent says what it made of it.
//
// ── The reading is shown before the charting starts ──────────────────────────
//
// The detected type of every column, the conversions that were applied with
// their counts, and every warning — all on the screen before a single chart
// exists. A tool that silently decides "Revenue" is text and then draws nothing
// useful is one nobody can debug; a tool that says "read as currency, converted
// 412 values, 3 would not convert" is one somebody can correct.
//
// ── Nothing is uploaded anywhere ─────────────────────────────────────────────
//
// The file is read in the browser. There is no request, so there is nothing to
// say about where the data went — and that is worth saying on the screen,
// because somebody about to paste a revenue table has a right to know.

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowRight, BarChart3, ClipboardPaste, FileSpreadsheet, Info, Loader2,
  ShieldCheck, Upload, X,
} from 'lucide-react'
import {
  ACCEPT_ATTRIBUTE, MAX_BYTES, describeRead, ingestFile, ingestText,
  type IngestResult,
} from './data/ingest.js'
import ProjectGallery from './ProjectGallery.js'
import type { DatasetWarning, DataField } from './types/dataset.js'

const TYPE_LABEL: Record<DataField['type'], string> = {
  string: 'text', number: 'number', currency: 'currency', percentage: 'percentage',
  date: 'date', boolean: 'yes/no', category: 'category', identifier: 'identifier',
}

const SEVERITY_STYLE: Record<DatasetWarning['severity'], { color: string; label: string }> = {
  error: { color: 'var(--color-danger)', label: 'Blocks charting' },
  warning: { color: 'var(--color-warning)', label: 'Worth knowing' },
  info: { color: 'var(--color-info)', label: 'For information' },
}

export interface DataFlowSetupProps {
  /** Handed the dataset once it is read and the reader has chosen to go on. */
  onReady: (result: IngestResult) => void
  /** Reopen a saved project by id. */
  onOpenProject: (id: string) => void
  /** Bumped after a save so the gallery refetches. */
  projectsRefreshKey?: number
  /** Why the last attempt to open a board failed, if it did. */
  openFailure?: string | null
}

export default function DataFlowSetup({
  onReady, onOpenProject, projectsRefreshKey = 0, openFailure = null,
}: DataFlowSetupProps) {
  const [creating, setCreating] = useState(false)
  const [mode, setMode] = useState<'upload' | 'paste'>('upload')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [result, setResult] = useState<IngestResult | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement | null>(null)

  const close = useCallback(() => {
    setCreating(false)
    setResult(null)
    setFailure(null)
  }, [])

  // Escape closes it. A modal that can only be dismissed by finding the small
  // cross is a modal people feel trapped in.
  useEffect(() => {
    if (!creating) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [creating, close])

  const read = useCallback(async (run: () => IngestResult | Promise<IngestResult>) => {
    setBusy(true)
    setFailure(null)
    try {
      setResult(await run())
    } catch (e) {
      // The message from the parser, not a generic one: it names the row, the
      // sheet or the size that was the problem.
      setFailure((e as Error).message)
      setResult(null)
    } finally {
      setBusy(false)
    }
  }, [])

  const onFiles = useCallback((files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    void read(() => ingestFile(file))
  }, [read])

  const blocked = result?.warnings.some((w) => w.severity === 'error') ?? false

  return (
    <div className="flex h-full min-h-0 flex-col" data-fm-feature="data-flow">
      {/* ── Page header ── */}
      <div className="flex-shrink-0 px-6 pb-3 pt-6">
        <h1 className="inline-flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
          <BarChart3
            size={20}
            className="flex-shrink-0 text-[color:var(--color-topic)]"
            aria-hidden="true"
          />
          Data Flow
        </h1>
        <p className="mt-1 text-sm text-[color:var(--color-text-secondary)]">
          Bring a spreadsheet, a CSV or a JSON export — FlowAgent reads it, says what it made of
          each column, and suggests the charts that suit the shape of it.
        </p>
      </div>

      {/* The panel is full height on this route, so the scroll lives here
          rather than on the page — which keeps the heading in place while a
          long list of projects moves under it. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
      {/* What you made before, above the place you make something new. */}
      <ProjectGallery
        onOpen={onOpenProject}
        onCreate={() => { setCreating(true); setFailure(null) }}
        creating={creating}
        refreshKey={projectsRefreshKey}
      />

      {openFailure && (
        <div
          className="mb-5 flex items-start gap-2 rounded-lg bg-[color:var(--color-bg-glass)]
            px-3 py-2.5"
          style={{ borderLeft: '2px solid var(--color-danger)' }}
          role="alert"
        >
          <AlertTriangle
            size={13}
            className="mt-0.5 shrink-0"
            style={{ color: 'var(--color-danger)' }}
          />
          <div>
            <p className="text-[12.5px] text-[color:var(--color-text-primary)]">
              That project could not be opened.
            </p>
            <p className="mt-0.5 text-[12px] leading-relaxed
              text-[color:var(--color-text-secondary)]">{openFailure}</p>
          </div>
        </div>
      )}

      {/* The new-project panel. The tile that opens it lives in the gallery
          above, as the first card in the same grid — making a project and
          opening one are the same kind of act and belong in the same place. */}
      {creating && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto
            bg-black/60 px-4 py-10"
          role="dialog"
          aria-modal="true"
          aria-labelledby="data-flow-new-project-title"
          // Clicking the backdrop closes it; a click inside must not, which is
          // what the target check is for.
          onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}
        >
        <div className="w-full max-w-3xl rounded-lg border
          border-[color:var(--color-border-default)] bg-[#0b0d18] p-5 shadow-2xl">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h2
                id="data-flow-new-project-title"
                className="text-[15px] font-semibold text-[color:var(--color-text-primary)]"
              >
                New project
              </h2>
              <p className="mt-0.5 text-[12px] text-[color:var(--color-text-secondary)]">
                Bring the data and FlowAgent will say what it made of every column before
                anything is charted.
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Cancel"
              className="rounded-lg p-1 text-[color:var(--color-text-tertiary)] transition-colors
                hover:bg-[color:var(--color-bg-glass)] hover:text-white"
            >
              <X size={14} />
            </button>
          </div>

          {/* The source choice, now the second question rather than the first. */}
          <div
            className="mb-4 flex items-center gap-0 border-b
              border-[color:var(--color-border-subtle)]"
            data-fm-landmark="data-flow-source"
          >
            {(['upload', 'paste'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => { setMode(m); setFailure(null) }}
                className={`relative flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium
                  transition-colors ${mode === m
                    ? 'text-white'
                    : 'text-[color:var(--color-text-tertiary)] hover:text-white'}`}
              >
                {m === 'upload' ? <Upload size={13} /> : <ClipboardPaste size={13} />}
                {m === 'upload' ? 'Upload a file' : 'Paste data'}
                {mode === m && (
                  <span
                    className="pointer-events-none absolute bottom-0 left-0 right-0 h-0.5
                      rounded-t-sm"
                    style={{ background: 'linear-gradient(90deg, #818cf8, #6366f1)' }}
                  />
                )}
              </button>
            ))}
          </div>

          {/* Said plainly and up front, because somebody about to paste a revenue
              table is entitled to know before they paste it. */}
          <p className="mb-4 flex items-start gap-2 rounded-lg border
            border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-glass)] px-3 py-2
            text-[12px] leading-relaxed text-[color:var(--color-text-secondary)]">
            <ShieldCheck
              size={13}
              className="mt-0.5 shrink-0"
              style={{ color: 'var(--color-success)' }}
            />
            <span>
              The file is read here in your browser. Nothing is uploaded, and nothing is sent to
              a model unless you later ask for one.
            </span>
          </p>

      {mode === 'upload' ? (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); onFiles(e.dataTransfer.files) }}
          className={`rounded-lg border border-dashed px-6 py-10 text-center transition-colors
            ${dragging
              ? 'border-[color:var(--color-border-strong)] bg-[color:var(--color-bg-glass-strong)]'
              : 'border-[color:var(--color-border-default)] bg-[color:var(--color-bg-glass)]'}`}
        >
          <FileSpreadsheet size={22} className="mx-auto mb-3 text-[color:var(--color-text-tertiary)]" />
          <p className="text-sm text-[color:var(--color-text-secondary)]">
            Drop a file here, or{' '}
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="underline decoration-[color:var(--color-border-strong)] underline-offset-2
                hover:text-white"
            >
              choose one
            </button>
          </p>
          <p className="mt-1.5 text-[11.5px] text-[color:var(--color-text-tertiary)]">
            CSV, TSV, JSON or Excel, up to {MAX_BYTES / 1024 / 1024}MB
          </p>
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPT_ATTRIBUTE}
            className="hidden"
            onChange={(e) => onFiles(e.target.files)}
          />
        </div>
      ) : (
        <div>
          <label htmlFor="data-flow-paste" className="sr-only">Data to read</label>
          <textarea
            id="data-flow-paste"
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            rows={10}
            placeholder={'Region,Revenue,Month\nNorth,"$12,400",2026-01-15\nSouth,"$9,800",2026-01-15'}
            className="w-full resize-y rounded-lg border border-[color:var(--color-border-default)]
              bg-[color:var(--color-bg-input)] px-3 py-2 font-mono text-[12px] leading-relaxed
              text-[color:var(--color-text-primary)]
              placeholder:text-[color:var(--color-text-tertiary)]
              focus:border-[color:var(--color-border-strong)] focus:outline-none"
          />
          <button
            type="button"
            disabled={text.trim() === '' || busy}
            onClick={() => void read(() => ingestText(text))}
            className="mt-2 rounded-lg px-3.5 py-1.5 text-[12px] font-semibold
              transition-transform hover:-translate-y-[1px] disabled:opacity-40
              disabled:hover:translate-y-0"
            style={{
              background: 'rgba(99,102,241,0.14)',
              border: '1px solid rgba(99,102,241,0.35)',
              color: 'rgba(165,180,252,0.95)',
            }}
          >
            Read this
          </button>
        </div>
      )}

      {busy && (
        <p className="mt-4 flex items-center gap-2 text-[12px]
          text-[color:var(--color-text-secondary)]">
          <Loader2 size={13} className="animate-spin" /> Reading…
        </p>
      )}

      {failure && (
        <div
          className="mt-4 flex items-start gap-2 rounded-lg bg-[color:var(--color-bg-glass)] px-3 py-2.5"
          style={{ borderLeft: '2px solid var(--color-danger)' }}
          role="alert"
        >
          <AlertTriangle size={13} className="mt-0.5 shrink-0" style={{ color: 'var(--color-danger)' }} />
          <div>
            <p className="text-[12.5px] text-[color:var(--color-text-primary)]">That could not be read.</p>
            <p className="mt-0.5 text-[12px] leading-relaxed
              text-[color:var(--color-text-secondary)]">{failure}</p>
          </div>
        </div>
      )}

      {result && (
        <section className="mt-6" aria-label="What FlowAgent read">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[color:var(--color-text-primary)]">{result.dataset.name}</h2>
              <p className="mt-0.5 text-[12px] text-[color:var(--color-text-secondary)]">
                {result.dataset.rowCount.toLocaleString()} rows,{' '}
                {result.dataset.fields.length} columns. {describeRead(result)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => { setResult(null); setFailure(null) }}
              className="rounded-lg p-1 text-[color:var(--color-text-tertiary)] transition-colors
                hover:bg-[color:var(--color-bg-glass)] hover:text-white"
              aria-label="Discard this reading"
            >
              <X size={14} />
            </button>
          </div>

          {/* What each column was taken to be. The first thing to check when a
              chart looks wrong, so it is the first thing shown. */}
          <div className="mb-4 overflow-hidden rounded-lg border border-[color:var(--color-border-subtle)]">
            <table className="w-full border-collapse text-[11.5px]">
              <caption className="sr-only">
                The type and role FlowAgent inferred for each column
              </caption>
              <thead>
                <tr className="bg-[color:var(--color-bg-glass)]">
                  <th scope="col" className="px-2.5 py-1.5 text-left font-medium text-[color:var(--color-text-secondary)]">Column</th>
                  <th scope="col" className="px-2.5 py-1.5 text-left font-medium text-[color:var(--color-text-secondary)]">Read as</th>
                  <th scope="col" className="px-2.5 py-1.5 text-left font-medium text-[color:var(--color-text-secondary)]">Used for</th>
                  <th scope="col" className="px-2.5 py-1.5 text-left font-medium text-[color:var(--color-text-secondary)]">Distinct</th>
                  <th scope="col" className="px-2.5 py-1.5 text-left font-medium text-[color:var(--color-text-secondary)]">Examples</th>
                </tr>
              </thead>
              <tbody>
                {result.dataset.fields.map((f) => (
                  <tr key={f.id} className="border-t border-[color:var(--color-border-subtle)]">
                    <th scope="row" className="px-2.5 py-1.5 text-left font-normal text-[color:var(--color-text-primary)]">
                      {f.name}
                    </th>
                    <td className="px-2.5 py-1.5 text-[color:var(--color-text-secondary)]">{TYPE_LABEL[f.type]}</td>
                    <td className="px-2.5 py-1.5 text-[color:var(--color-text-tertiary)]">
                      {f.role === 'measure' ? 'a value to measure'
                        : f.role === 'time' ? 'a time axis'
                        : f.role === 'identifier' ? 'a reference, never summed'
                        : f.role === 'category' ? 'grouping'
                        : f.role === 'dimension' ? 'a label'
                        : 'not yet known'}
                    </td>
                    <td className="px-2.5 py-1.5 tabular-nums text-[color:var(--color-text-tertiary)]">
                      {f.uniqueCount?.toLocaleString() ?? '—'}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[11px] text-[color:var(--color-text-tertiary)]">
                      {(f.sampleValues ?? []).slice(0, 3).map(String).join(' · ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Every conversion, with its count. The original rows are untouched;
              this is the record of what the charted copy had done to it. */}
          {result.dataset.transformations.length > 0 && (
            <div className="mb-4">
              <h3 className="mb-1.5 text-[13px] font-semibold text-[color:var(--color-text-primary)]">
                What was changed to make it chartable
              </h3>
              <ul className="space-y-1">
                {result.dataset.transformations.map((t) => (
                  <li key={t.id} className="flex items-start gap-2 text-[12px] leading-relaxed
                    text-[color:var(--color-text-secondary)]">
                    <Info size={11} className="mt-[3px] shrink-0
                      text-[color:var(--color-text-tertiary)]" />
                    <span>{t.description}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[11.5px] text-[color:var(--color-text-tertiary)]">
                Your original rows are kept exactly as they arrived. These changes apply to the
                copy the charts read.
              </p>
            </div>
          )}

          {result.warnings.length > 0 && (
            <div className="mb-4">
              <h3 className="mb-1.5 text-[13px] font-semibold text-[color:var(--color-text-primary)]">
                What to know before charting this
              </h3>
              <ul className="space-y-1.5">
                {result.warnings.map((w) => (
                  <li
                    key={w.id}
                    className="rounded-lg bg-[color:var(--color-bg-glass)] px-2.5 py-2"
                    style={{ borderLeft: `2px solid ${SEVERITY_STYLE[w.severity].color}` }}
                  >
                    <p className="text-[12.5px] text-[color:var(--color-text-primary)]">{w.title}</p>
                    <p className="mt-0.5 text-[12px] leading-relaxed
                      text-[color:var(--color-text-secondary)]">
                      {w.description}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button
            type="button"
            disabled={blocked}
            onClick={() => onReady(result)}
            className="flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12.5px]
              font-semibold transition-transform hover:-translate-y-[1px] disabled:opacity-40
              disabled:hover:translate-y-0"
            style={blocked
              ? { background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)',
                  color: 'var(--color-text-tertiary)' }
              : { background: 'rgba(99,102,241,0.14)', border: '1px solid rgba(99,102,241,0.35)',
                  color: 'rgba(165,180,252,0.95)' }}
          >
            Chart this <ArrowRight size={13} />
          </button>
          {blocked && (
            <p className="mt-1.5 text-[12px] text-[color:var(--color-text-secondary)]">
              There is nothing here that can be charted. Fix what is listed above and read it again.
            </p>
          )}
        </section>
      )}
        </div>
        </div>
      )}
      </div>
    </div>
  )
}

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

import { useCallback, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowRight, ClipboardPaste, FileSpreadsheet, Info, Loader2,
  ShieldCheck, Upload, X,
} from 'lucide-react'
import {
  ACCEPT_ATTRIBUTE, MAX_BYTES, describeRead, ingestFile, ingestText,
  type IngestResult,
} from './data/ingest.js'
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
}

export default function DataFlowSetup({ onReady }: DataFlowSetupProps) {
  const [mode, setMode] = useState<'upload' | 'paste'>('upload')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [result, setResult] = useState<IngestResult | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement | null>(null)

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
    <div className="mx-auto max-w-4xl px-6 py-8" data-landmark="data-flow-setup">
      <header className="mb-6">
        <h1 className="text-[20px] font-semibold text-white/90">Data Flow</h1>
        <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-white/50">
          Bring a spreadsheet, a CSV or a JSON export. FlowAgent reads it, tells you what it
          made of each column, and suggests the charts that suit the shape of it.
        </p>
      </header>

      {/* Said plainly and up front, because somebody about to paste a revenue
          table is entitled to know before they paste it. */}
      <p className="mb-5 flex items-start gap-2 rounded-sm bg-white/[0.03] px-3 py-2
        text-[11.5px] leading-relaxed text-white/45">
        <ShieldCheck size={13} className="mt-0.5 shrink-0" style={{ color: 'var(--color-success)' }} />
        <span>
          The file is read here in your browser. Nothing is uploaded, and nothing is sent to a
          model unless you later ask for one.
        </span>
      </p>

      <div className="mb-4 flex gap-1">
        {(['upload', 'paste'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => { setMode(m); setFailure(null) }}
            className={`flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-[12px]
              transition-colors ${mode === m
                ? 'bg-white/[0.08] text-white/85'
                : 'text-white/45 hover:bg-white/[0.04] hover:text-white/70'}`}
          >
            {m === 'upload' ? <Upload size={13} /> : <ClipboardPaste size={13} />}
            {m === 'upload' ? 'Upload a file' : 'Paste data'}
          </button>
        ))}
      </div>

      {mode === 'upload' ? (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); onFiles(e.dataTransfer.files) }}
          className={`rounded-sm border border-dashed px-6 py-10 text-center transition-colors
            ${dragging ? 'border-white/30 bg-white/[0.05]' : 'border-white/12 bg-white/[0.02]'}`}
        >
          <FileSpreadsheet size={22} className="mx-auto mb-3 text-white/25" />
          <p className="text-[12.5px] text-white/60">
            Drop a file here, or{' '}
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="underline decoration-white/25 underline-offset-2 hover:text-white/85"
            >
              choose one
            </button>
          </p>
          <p className="mt-1.5 text-[11px] text-white/30">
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
            className="w-full resize-y rounded-sm border border-white/10 bg-white/[0.04] px-3 py-2
              font-mono text-[11.5px] leading-relaxed text-white/85 placeholder:text-white/20
              focus:border-white/25 focus:outline-none"
          />
          <button
            type="button"
            disabled={text.trim() === '' || busy}
            onClick={() => void read(() => ingestText(text))}
            className="mt-2 rounded-sm bg-white/[0.08] px-3 py-1.5 text-[12px] text-white/85
              transition-colors hover:bg-white/[0.12] disabled:opacity-35"
          >
            Read this
          </button>
        </div>
      )}

      {busy && (
        <p className="mt-4 flex items-center gap-2 text-[12px] text-white/50">
          <Loader2 size={13} className="animate-spin" /> Reading…
        </p>
      )}

      {failure && (
        <div
          className="mt-4 flex items-start gap-2 rounded-sm bg-white/[0.03] px-3 py-2.5"
          style={{ borderLeft: '2px solid var(--color-danger)' }}
          role="alert"
        >
          <AlertTriangle size={13} className="mt-0.5 shrink-0" style={{ color: 'var(--color-danger)' }} />
          <div>
            <p className="text-[12px] text-white/80">That could not be read.</p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-white/50">{failure}</p>
          </div>
        </div>
      )}

      {result && (
        <section className="mt-6" aria-label="What FlowAgent read">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[14px] font-medium text-white/85">{result.dataset.name}</h2>
              <p className="mt-0.5 text-[11.5px] text-white/45">
                {result.dataset.rowCount.toLocaleString()} rows,{' '}
                {result.dataset.fields.length} columns. {describeRead(result)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => { setResult(null); setFailure(null) }}
              className="rounded-sm p-1 text-white/35 transition-colors hover:bg-white/[0.06]
                hover:text-white/70"
              aria-label="Discard this reading"
            >
              <X size={14} />
            </button>
          </div>

          {/* What each column was taken to be. The first thing to check when a
              chart looks wrong, so it is the first thing shown. */}
          <div className="mb-4 overflow-hidden rounded-sm border border-white/[0.07]">
            <table className="w-full border-collapse text-[11.5px]">
              <caption className="sr-only">
                The type and role FlowAgent inferred for each column
              </caption>
              <thead>
                <tr className="bg-white/[0.04]">
                  <th scope="col" className="px-2.5 py-1.5 text-left font-medium text-white/55">Column</th>
                  <th scope="col" className="px-2.5 py-1.5 text-left font-medium text-white/55">Read as</th>
                  <th scope="col" className="px-2.5 py-1.5 text-left font-medium text-white/55">Used for</th>
                  <th scope="col" className="px-2.5 py-1.5 text-left font-medium text-white/55">Distinct</th>
                  <th scope="col" className="px-2.5 py-1.5 text-left font-medium text-white/55">Examples</th>
                </tr>
              </thead>
              <tbody>
                {result.dataset.fields.map((f) => (
                  <tr key={f.id} className="border-t border-white/[0.05]">
                    <th scope="row" className="px-2.5 py-1.5 text-left font-normal text-white/75">
                      {f.name}
                    </th>
                    <td className="px-2.5 py-1.5 text-white/55">{TYPE_LABEL[f.type]}</td>
                    <td className="px-2.5 py-1.5 text-white/40">
                      {f.role === 'measure' ? 'a value to measure'
                        : f.role === 'time' ? 'a time axis'
                        : f.role === 'identifier' ? 'a reference, never summed'
                        : f.role === 'category' ? 'grouping'
                        : f.role === 'dimension' ? 'a label'
                        : 'not yet known'}
                    </td>
                    <td className="px-2.5 py-1.5 tabular-nums text-white/40">
                      {f.uniqueCount?.toLocaleString() ?? '—'}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[10.5px] text-white/30">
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
              <h3 className="mb-1.5 text-[12px] font-medium text-white/65">
                What was changed to make it chartable
              </h3>
              <ul className="space-y-1">
                {result.dataset.transformations.map((t) => (
                  <li key={t.id} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-white/45">
                    <Info size={11} className="mt-[3px] shrink-0 text-white/25" />
                    <span>{t.description}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[11px] text-white/30">
                Your original rows are kept exactly as they arrived. These changes apply to the
                copy the charts read.
              </p>
            </div>
          )}

          {result.warnings.length > 0 && (
            <div className="mb-4">
              <h3 className="mb-1.5 text-[12px] font-medium text-white/65">
                What to know before charting this
              </h3>
              <ul className="space-y-1.5">
                {result.warnings.map((w) => (
                  <li
                    key={w.id}
                    className="rounded-sm bg-white/[0.03] px-2.5 py-2"
                    style={{ borderLeft: `2px solid ${SEVERITY_STYLE[w.severity].color}` }}
                  >
                    <p className="text-[12px] text-white/80">{w.title}</p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-white/45">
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
            className="flex items-center gap-1.5 rounded-sm px-3.5 py-2 text-[12.5px]
              text-white/90 transition-colors disabled:opacity-35"
            style={{ background: blocked ? 'rgba(255,255,255,0.06)' : 'var(--color-accent)' }}
          >
            Chart this <ArrowRight size={13} />
          </button>
          {blocked && (
            <p className="mt-1.5 text-[11.5px] text-white/40">
              There is nothing here that can be charted. Fix what is listed above and read it again.
            </p>
          )}
        </section>
      )}
    </div>
  )
}

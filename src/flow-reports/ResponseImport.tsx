// src/flow-reports/ResponseImport.tsx
//
// Uploading a document that answers the report, and seeing what it would do
// before it does it.
//
// ── The file never becomes a path ────────────────────────────────────────────
//
// FileReader gives the text in the browser and that text is posted. The daemon
// reads only inside the repository it was pointed at, and a file picked from
// anywhere on disk would be an exception to that rule for no gain.
//
// ── Nothing is written until the preview has been read ───────────────────────
//
// The verdicts are read out of prose somebody else wrote, and some of them close
// findings and move the score. So every proposal shows the words its status was
// read from, every status can be changed, and any row can be dropped. The cheap
// half and the irreversible half are two separate acts.
//
// ── A wrong file looks like a successful import ──────────────────────────────
//
// Titles are generic. "No robots.txt" matches any report that has one, so a
// document answering another project would match and read as a success. The
// panel leads with the document's own first heading and three counts, and a low
// match is stated rather than dressed up.

import { useRef, useState } from 'react'
import { AlertTriangle, FileUp, X } from 'lucide-react'
import {
  previewResponses, applyResponses, CATEGORY_LABEL, STATUS_LABEL,
  type FlowReportRun, type ImportPreview, type ProposedResponse, type FindingStatus,
} from './api.js'

/** The statuses an imported response can carry. `open` is absent because a row
 *  that changes nothing is a row to untick, not a status to choose. */
const CHOICES: FindingStatus[] = ['resolved', 'not_applicable', 'accepted_risk', 'noted']

const MAX_BYTES = 2 * 1024 * 1024

export default function ResponseImport({ run, onClose, onApplied }: {
  run: FlowReportRun
  onClose: () => void
  onApplied: (run: FlowReportRun, applied: number) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [filename, setFilename] = useState<string | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [rows, setRows] = useState<Array<ProposedResponse & { take: boolean }>>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pick = async (file: File) => {
    setError(null)
    if (file.size > MAX_BYTES) {
      setError(`That file is ${Math.round(file.size / 1024)}KB. The limit is 2MB.`)
      return
    }
    setBusy(true)
    try {
      const text = await file.text()
      const got = await previewResponses(run.id, text)
      setFilename(file.name)
      setPreview(got)
      setRows(got.proposals.map((p) => ({
        ...p,
        // A row the parser is unsure about, or one whose section disagrees with
        // where the title was found, starts unticked. It is still there to read
        // and to turn on deliberately.
        take: !p.categoryMismatch && p.verdictRule !== 'no verdict read',
      })))
    } catch (e) {
      setError((e as Error).message)
    } finally { setBusy(false) }
  }

  const apply = async () => {
    const taking = rows.filter((r) => r.take)
    if (taking.length === 0 || !preview) return
    setBusy(true)
    setError(null)
    try {
      const res = await applyResponses(run.id, filename ?? 'an uploaded document', taking)
      onApplied(res.run, res.applied)
    } catch (e) {
      setError((e as Error).message)
    } finally { setBusy(false) }
  }

  const taking = rows.filter((r) => r.take).length
  const closing = rows.filter((r) => r.take
    && (r.status === 'resolved' || r.status === 'not_applicable')).length

  return (
    <div className="mb-5 rounded-xl border border-white/10 bg-[color:var(--color-bg-glass)] p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[13px] font-semibold">Import responses</h3>
          <p className="mt-0.5 max-w-2xl text-[11.5px] text-white/40">
            A Markdown document that answers this report. Each heading carrying a
            finding's title becomes a response on that finding. Nothing is written
            until you have read what it would do.
          </p>
        </div>
        <button
          onClick={onClose}
          className="rounded p-1 text-white/35 transition-colors hover:text-white/80"
          aria-label="Close the importer"
        >
          <X size={14} />
        </button>
      </div>

      {!preview && (
        <div className="mt-4">
          <input
            ref={fileRef}
            type="file"
            accept=".md,.markdown,.txt,text/markdown,text/plain"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void pick(f)
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2
              text-[12px] text-white/70 transition-colors hover:border-white/30 hover:text-white
              disabled:opacity-50"
          >
            <FileUp size={13} />
            {busy ? 'Reading…' : 'Choose a .md file'}
          </button>
          <p className="mt-1.5 text-[11px] text-white/30">
            Markdown or plain text, up to 2MB. The file is read here and never leaves
            this machine.
          </p>
        </div>
      )}

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border px-3 py-2"
          style={{
            borderColor: 'var(--color-danger-border)',
            background: 'var(--color-danger-bg)',
          }}>
          <AlertTriangle size={13} className="mt-0.5 shrink-0"
            style={{ color: 'var(--color-danger)' }} />
          <p className="text-[12px] text-white/80">{error}</p>
        </div>
      )}

      {preview && (
        <>
          <div className="mt-4 rounded-lg border border-white/10 bg-black/25 p-3">
            <p className="text-[12px] text-white/75">
              <span className="text-white/40">Document. </span>
              {preview.documentTitle ?? 'It has no heading of its own.'}
              {filename ? ` · ${filename}` : ''}
            </p>
            <p className="mt-1.5 text-[11.5px] text-white/45">
              <span className="text-white/70">{preview.proposals.length}</span> matched a
              finding in this run · <span className="text-white/70">{preview.unmatched.length}</span>
              {' '}headings matched nothing · <span className="text-white/70">{preview.unanswered}</span>
              {' '}findings in this report go unanswered.
            </p>
            {preview.proposals.length === 0 && (
              <p className="mt-1.5 text-[11.5px]" style={{ color: 'var(--color-warning)' }}>
                Nothing in this document names a finding in this report. The likeliest
                reason is that it answers a different project.
              </p>
            )}
          </div>

          {rows.length > 0 && (
            <ul className="mt-3 max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
              {rows.map((r, i) => (
                <li
                  key={`${r.category}/${r.findingId}`}
                  className="rounded-lg border border-white/10 bg-black/20 p-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={r.take}
                      onChange={(e) => setRows(rows.map((x, j) =>
                        j === i ? { ...x, take: e.target.checked } : x))}
                      className="mt-0.5 shrink-0"
                      aria-label={`Import the response to ${r.findingTitle}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] leading-snug text-white/85">{r.findingTitle}</p>
                      <p className="mt-0.5 text-[10.5px] text-white/35">
                        {CATEGORY_LABEL[r.category] ?? r.category}
                        {' · read from '}
                        <span className="text-white/55">“{r.verdictText.slice(0, 64)}”</span>
                      </p>
                      {r.categoryMismatch && (
                        <p className="mt-1 text-[11px]" style={{ color: 'var(--color-warning)' }}>
                          The document files this under
                          {' '}{CATEGORY_LABEL[r.categoryMismatch.documentSection]
                            ?? r.categoryMismatch.documentSection},
                          {' '}but the finding is in
                          {' '}{CATEGORY_LABEL[r.categoryMismatch.actual] ?? r.categoryMismatch.actual}.
                        </p>
                      )}
                      {r.verdictRule === 'no verdict read' && (
                        <p className="mt-1 text-[11px]" style={{ color: 'var(--color-warning)' }}>
                          No verdict could be read from this. Choose a status if you want it.
                        </p>
                      )}
                    </div>
                    <select
                      value={r.status}
                      onChange={(e) => setRows(rows.map((x, j) =>
                        j === i ? { ...x, status: e.target.value as FindingStatus } : x))}
                      aria-label={`Status for ${r.findingTitle}`}
                      className="shrink-0 rounded-md border border-white/12 bg-black/40 px-2 py-1
                        text-[11px] text-white/80 outline-none"
                    >
                      {CHOICES.map((s) => (
                        <option key={s} value={s}>{STATUS_LABEL[s] ?? s}</option>
                      ))}
                    </select>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/8 pt-3">
            <button
              onClick={() => void apply()}
              disabled={busy || taking === 0}
              className="btn-magenta rounded-lg px-3.5 py-2 text-[12px] disabled:opacity-50"
            >
              {busy ? 'Writing…' : `Import ${taking} response${taking === 1 ? '' : 's'}`}
            </button>
            {/* Said before it happens. Closing a finding moves the section score
                and the overall score, and an import can do it thirty times in
                one click. */}
            {closing > 0 && (
              <p className="text-[11.5px] text-white/45">
                {closing} of these close a finding, which will move the score.
              </p>
            )}
            <button
              onClick={onClose}
              className="text-[11.5px] text-white/45 transition-colors hover:text-white/80"
            >
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  )
}

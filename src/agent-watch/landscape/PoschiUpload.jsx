// src/agent-watch/landscape/PoschiUpload.jsx
//
// Handing the Poschi agent a report by hand.
//
// ── Why this exists at all ───────────────────────────────────────────────────
//
// The email path is the intended one, and it is blocked whenever the Google
// grant is dead — which it can be for months without anything saying so. The
// reports exist regardless. Waiting on a consent flow to look at a file
// somebody already has on disk is a poor reason to stop.
//
// ── It is the same gate, and the difference is stated ────────────────────────
//
// The file goes through exactly the checks an emailed attachment does: schema
// validation, refusal of raw customer records, deduplication. What it cannot
// have is provenance — nothing verified that Poschi produced it. So the panel
// says so before the upload rather than after, and the import record carries
// that sentence through to the finished report.
//
// ── Refusals are the main output ─────────────────────────────────────────────
//
// Most of this component renders rejection. A gate whose refusals are a red
// toast is a gate people route around; a refusal has to say which field, and
// what would fix it, or the only available response is to give up.

import { useCallback, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileJson, Loader2, Upload } from 'lucide-react'
import { importPoschiReport } from '../../lib/daemon/osApi.js'

/** Matches the daemon's own ceiling. Checked here too so an obviously oversized
 *  file is refused without a round trip. */
const MAX_CHARS = 1_000_000

export default function PoschiUpload({ onImported }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef(null)

  const send = useCallback(async (file) => {
    setBusy(true); setError(null); setResult(null)
    try {
      const content = await file.text()
      if (content.length > MAX_CHARS) {
        setError(`That file is ${content.length.toLocaleString()} characters. A report of aggregates does not `
          + `reach ${MAX_CHARS.toLocaleString()} — this is carrying records.`)
        return
      }
      const res = await importPoschiReport({ content, filename: file.name })
      setResult(res)
      if (res?.accepted) onImported?.(res)
    } catch (e) {
      // Never blanked to a generic failure. The daemon being unreachable and
      // the report being refused are different problems with different fixes.
      setError(e?.message ?? String(e))
    } finally {
      setBusy(false)
    }
  }, [onImported])

  const onDrop = useCallback((e) => {
    e.preventDefault(); setDragging(false)
    const file = e.dataTransfer?.files?.[0]
    if (file) send(file)
  }, [send])

  const record = result?.import

  return (
    <div>
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click() } }}
        role="button"
        tabIndex={0}
        aria-label="Upload a Poschi intelligence report JSON file"
        className="rounded-lg border border-dashed px-3 py-5 text-center cursor-pointer transition-colors"
        style={{
          borderColor: dragging ? '#f59e0b' : 'var(--color-bg-glass-strong)',
          background: dragging ? 'rgba(245,158,11,0.07)' : 'rgba(255,255,255,0.02)',
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); e.target.value = '' }}
        />
        {busy ? (
          <span className="inline-flex items-center gap-2 text-[11.5px] text-white/70">
            <Loader2 size={14} className="animate-spin" /> Checking the file…
          </span>
        ) : (
          <>
            <Upload size={18} className="mx-auto mb-1.5 text-white/40" />
            <p className="text-[11.5px] text-white/75">Drop a report here, or click to choose one</p>
            <p className="text-[10px] text-white/35 mt-0.5">
              poschi-intelligence-report.json — the structured file, not the PDF
            </p>
          </>
        )}
      </div>

      {/* Said before the upload, not after. A manual import is legitimate; a
          report that reads as though Poschi sent it when somebody dropped a
          file onto a page is not. */}
      <p className="text-[10px] text-white/35 mt-2 leading-snug">
        Uploaded files go through the same checks as an emailed report — schema, refusal of raw customer
        records, and duplicate detection. What they cannot have is provenance: nothing verifies that Poschi
        produced the file. The finished report says so.
      </p>

      {error && (
        <div className="mt-3 rounded-md border px-2.5 py-2 text-[11px]"
          style={{ borderColor: 'rgba(251,113,133,0.4)', background: 'rgba(251,113,133,0.08)', color: '#fda4af' }}>
          <AlertTriangle size={12} className="inline mr-1.5 -mt-0.5" />
          {error}
        </div>
      )}

      {record?.status === 'accepted' && (
        <div className="mt-3 rounded-md border px-2.5 py-2"
          style={{ borderColor: 'rgba(52,211,153,0.4)', background: 'rgba(52,211,153,0.07)' }}>
          <p className="text-[11.5px]" style={{ color: '#6ee7b7' }}>
            <CheckCircle2 size={12} className="inline mr-1.5 -mt-0.5" />
            Accepted — {record.reportId}
          </p>
          <p className="text-[10.5px] text-white/55 mt-1">
            {record.period.from} to {record.period.to} · schema {record.schemaVersion}
          </p>
          <p className="text-[10px] text-white/35 mt-1">{record.provenanceNote}</p>
          {result?.task && (
            <p className="text-[10.5px] text-white/65 mt-1.5">
              Queued as “{result.task.title}”. Poschi Intelligence will draft it; the Critic reviews before
              anyone reads it as a finding.
            </p>
          )}
        </div>
      )}

      {record?.status === 'duplicate' && (
        <div className="mt-3 rounded-md border px-2.5 py-2 text-[11px]"
          style={{ borderColor: 'rgba(251,191,36,0.4)', background: 'rgba(251,191,36,0.07)', color: '#fcd34d' }}>
          Already imported — matched on {String(record.duplicateOf).replace(/_/g, ' ')}.
          Analysing it again would count one week's figures twice.
        </div>
      )}

      {record?.status === 'rejected' && (
        <div className="mt-3 rounded-md border px-2.5 py-2"
          style={{ borderColor: 'rgba(251,113,133,0.4)', background: 'rgba(251,113,133,0.07)' }}>
          <p className="text-[11.5px] mb-1.5" style={{ color: '#fda4af' }}>
            <AlertTriangle size={12} className="inline mr-1.5 -mt-0.5" />
            Refused — {record.rejections?.length ?? 0} problem
            {(record.rejections?.length ?? 0) === 1 ? '' : 's'}
          </p>
          {/* Every rejection, not the first. The person fixing the generator on
              the Poschi side wants the whole list; one at a time turns a single
              fix into a week of round trips. */}
          <ul className="space-y-1">
            {(record.rejections ?? []).map((r, i) => (
              <li key={i} className="text-[10.5px] text-white/65 leading-snug">
                <code className="text-white/45">{r.path || 'root'}</code>{' '}
                <span className="text-white/30">· {r.code.replace(/_/g, ' ')}</span>
                <br />
                {r.detail}
              </li>
            ))}
          </ul>
        </div>
      )}

      {record?.status === 'accepted' && (
        <p className="text-[10px] text-white/30 mt-2 inline-flex items-center gap-1.5">
          <FileJson size={11} /> {record.contentSha256.slice(0, 16)}…
        </p>
      )}
    </div>
  )
}

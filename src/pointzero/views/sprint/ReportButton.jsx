// src/pointzero/views/sprint/ReportButton.jsx — the project report, reachable
// from every phase (UX review G4, §6.1): a split button in the project header,
// beside Review and the next step, in both kinds of project.
//
// The main part downloads the full PDF in one click (open question §13.2,
// answered: the one-click full report is what people look for; choosing
// sections is a later step). The arrow opens a panel with what the report
// holds: "Report includes 9 of 13 sections", each section ticked or Not
// completed, the pages every report carries, and the PDF and Markdown
// downloads. If the server cannot make the PDF, the panel opens with the
// reason and the Markdown instead, which is made in the browser.

import { useEffect, useRef, useState } from 'react'
import { FileText, ChevronDown, Download, FileDown, CheckCircle2, Circle, Lock } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { reportSections, reportCompleteness, ALWAYS } from '../../core/reportOutline.js'
import { downloadSprintPdf, downloadReportMarkdown } from './downloads.js'
import { showToast } from '../../ui/toastStore.js'

export default function ReportButton({ item, latest }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const wrap = useRef(null)
  const current = () => latest?.current ?? item

  // Focus moves into the panel when it opens (usability test, 2026-12-03).
  useEffect(() => { if (open) wrap.current?.querySelector('#report-panel')?.focus() }, [open])

  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); wrap.current?.querySelector('[data-pz-id="report.menu"]')?.focus() } }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  async function pdf() {
    setBusy(true); setError(null)
    try {
      showToast({ severity: 'success', title: 'Report saved', body: await downloadSprintPdf(current()) })
      setOpen(false)
    } catch (e) {
      setError(`${e?.message ?? e}`)
      setOpen(true)
    } finally { setBusy(false) }
  }
  function markdown() {
    showToast({ severity: 'success', title: 'Markdown saved', body: downloadReportMarkdown(current()) })
    setOpen(false)
  }

  const sections = reportSections(item)
  const c = reportCompleteness(item)
  // A project with a path: its sections first, in path order (CP-16); the rest stay in the report.
  const mine = sections.filter((s) => s.fromPath)
  const groups = mine.length
    ? [{ id: 'report.sections.path', label: 'From your path, in path order', list: mine }, { id: 'report.sections.other', label: 'Also in the report', list: sections.filter((s) => !s.fromPath) }].filter((g) => g.list.length)
    : [{ id: 'report.sections.other', label: null, list: sections }]

  return (
    <div ref={wrap} className="relative flex">
      <Button pzId="report.download" variant="secondary" size="sm" icon={FileText} loading={busy} onClick={pdf}
        className="rounded-r-none" title={`The full report, as a PDF. ${c.text}.`}>
        Download PDF
      </Button>
      <Button pzId="report.menu" variant="secondary" size="icon" icon={ChevronDown} aria-label={`Report: sections and Markdown. ${c.text}`}
        aria-expanded={open} aria-controls="report-panel" onClick={() => setOpen((o) => !o)} className="-ml-px rounded-l-none" />
      {open && (
        <div id="report-panel" role="dialog" aria-label="Project report" data-pz-id="report.panel" tabIndex={-1}
          className="outline-none absolute right-0 top-full z-30 mt-2 flex w-80 flex-col gap-3 rounded-md border border-line bg-page p-4 shadow-pop">
          <div>
            <p className="text-h3 text-ink">Project report</p>
            <p className="text-caption text-ink">{c.text}. Sections the project has not reached print as Not completed.</p>
          </div>
          {error && (
            <div role="alert" className="rounded-md border border-drop-accent bg-drop-tint px-3 py-2 text-body text-ink">
              The PDF could not be made: {error}. The PDF is made by the PointZero server; check that it is running. The Markdown is made here and works without it.
            </div>
          )}
          {groups.map((g) => (
            <div key={g.label ?? 'all'} className="flex flex-col gap-1">
              {g.label && <p className="text-caption font-medium text-ink">{g.label}</p>}
              {/* Both anchors are written out so the manifest check finds them: data-pz-id="report.sections.path" and data-pz-id="report.sections.other". */}
              <ul className="flex flex-col gap-1" aria-label={g.label ?? 'Sections'} data-pz-id={g.id}>
                {g.list.map((s) => (
                  <li key={s.key} className="flex items-center gap-2 text-body text-ink">
                    {s.done
                      ? <CheckCircle2 size={16} strokeWidth={1.5} className="flex-shrink-0 text-build-accent" aria-hidden="true" />
                      : <Circle size={16} strokeWidth={1.5} className="flex-shrink-0 text-ink" aria-hidden="true" />}
                    <span className="flex-1">{s.title}</span>
                    {!s.done && <span className="text-caption text-ink">Not completed</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="flex items-start gap-2 text-caption text-ink">
            <Lock size={14} strokeWidth={1.5} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
            <span>Always included: {ALWAYS.join(', ')}. The unreviewed-content label on the cover cannot be turned off.</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button pzId="report.pdf" variant="primary" size="sm" icon={Download} loading={busy} onClick={pdf}>Download PDF</Button>
            <Button pzId="report.markdown" variant="secondary" size="sm" icon={FileDown} onClick={markdown}>Download Markdown</Button>
          </div>
        </div>
      )}
    </div>
  )
}

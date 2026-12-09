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
import { ChevronDown, Download, FileDown, Lock, Check } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Checkbox } from '../../design/components/Field.jsx'
import { reportSections, reportCompleteness, ALWAYS } from '../../core/reportOutline.js'
import { downloadSprintPdf, downloadReportMarkdown, downloadClientReport } from './downloads.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import { PHASE_LABELS } from '../../core/sprintFlow.js'
import { showToast } from '../../ui/toastStore.js'

// The sections you left out, per project, kept in this browser (user, 2026-12-03:
// "Can the user decide what they would like to have in the report?").
const SKIP_KEY = 'pz_report_skip'
const readSkip = (id) => { try { const v = JSON.parse(localStorage.getItem(SKIP_KEY) || '{}')[id]; return Array.isArray(v) ? v : [] } catch { return [] } }
const writeSkip = (id, list) => { try { const all = JSON.parse(localStorage.getItem(SKIP_KEY) || '{}'); all[id] = list; localStorage.setItem(SKIP_KEY, JSON.stringify(all)) } catch { /* this visit only */ } }

// Where an idea project's section is made, so a Not completed one can be reached
// from here (user, 2026-12-08: never a dead end). Client sections, and the launch
// kit (no screen makes it now), are not mapped.
const SECTION_PHASE = {
  recommendation: 'decide', problem: 'define', discovery: 'research', pains: 'analyse', preparation: 'analyse',
  execution: 'analyse', scoring: 'decide', evidence: 'decide', decision: 'decide', documents: 'build',
  interview: 'research', solution: 'analyse',
}

/**
 * `onGo(phase)` and `openPhases` (the phases that can be opened now), when the
 * project page passes them: each Not completed section then links to its phase.
 */
export default function ReportButton({ item, latest, onGo = null, openPhases = [] }) {
  const [open, setOpen] = useState(false)
  const [skip, setSkipState] = useState(() => readSkip(item?.id))
  const setSkip = (list) => { setSkipState(list); writeSkip(item?.id, list) }
  const toggle = (key, on) => setSkip(on ? skip.filter((k) => k !== key) : [...new Set([...skip, key])])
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
      showToast({ severity: 'success', title: 'Report saved', body: await downloadSprintPdf(current(), { skip }) })
      setOpen(false)
    } catch (e) {
      setError(`${e?.message ?? e}`)
      setOpen(true)
    } finally { setBusy(false) }
  }
  // A client report comes from the server in the PDF's order (user, 2026-12-07).
  const client = isClientProject(item)
  async function markdown() {
    showToast({ severity: 'success', title: 'Markdown saved', body: client ? await downloadClientReport(current(), 'md', { skip }) : downloadReportMarkdown(current()) })
    setOpen(false)
  }
  async function html() {
    setBusy(true); setError(null)
    try {
      showToast({ severity: 'success', title: 'HTML saved', body: await downloadClientReport(current(), 'html', { skip }) })
      setOpen(false)
    } catch (e) {
      setError(`${e?.message ?? e}`)
    } finally { setBusy(false) }
  }

  const sections = reportSections(item)
  const c = reportCompleteness(item)
  const chosen = sections.filter((x) => !skip.includes(x.key)).length
  // A project with a path: its sections first, in path order (CP-16); the rest stay in the report.
  const mine = sections.filter((s) => s.fromPath)
  const groups = mine.length
    ? [{ id: 'report.sections.path', label: 'From your path, in path order', list: mine }, { id: 'report.sections.other', label: 'Also in the report', list: sections.filter((s) => !s.fromPath) }].filter((g) => g.list.length)
    : [{ id: 'report.sections.other', label: null, list: sections }]

  return (
    <div ref={wrap} className="relative flex">
      {/* Download icon and "PDF" (user, 2026-12-08); screen readers still hear "Download PDF". */}
      <Button pzId="report.download" variant="secondary" size="sm" icon={Download} loading={busy} onClick={pdf}
        className="rounded-r-none" title={skip.length ? `Download the report, as a PDF, with the ${chosen} sections you chose.` : `Download the full report, as a PDF. ${c.text}.`}>
        <span className="sr-only">Download </span>PDF
        {/* How many sections are completed (user, 2026-12-04: "a number badge that shows the number of completed items"). */}
        <span aria-hidden="true" className="inline-flex h-5 min-w-5 items-center justify-center rounded-pill bg-primary px-1.5 text-caption leading-none font-semibold text-page tabular-nums">{c.done}</span>
        <span className="sr-only">({c.done} of {c.total} sections completed)</span>
      </Button>
      <Button pzId="report.menu" variant="secondary" size="icon" icon={ChevronDown} aria-label={`Report: sections and Markdown. ${c.text}`}
        aria-expanded={open} aria-controls="report-panel" onClick={() => setOpen((o) => !o)} className="-ml-px rounded-l-none" />
      {open && (
        <div id="report-panel" role="dialog" aria-label="Project report" data-pz-id="report.panel" tabIndex={-1}
          className="outline-none absolute right-0 top-full z-30 mt-2 flex w-[28rem] max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-md border border-line bg-page p-4 shadow-pop">
          <div>
            <p className="text-h3 text-heading">Project report</p>
            <p className="text-caption text-ink-soft">{c.text}. Untick a section to leave it out of the PDF. A section without a Completed mark prints as Not completed.</p>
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
              <ul className="flex flex-col divide-y divide-line border-y border-line" aria-label={g.label ?? 'Sections'} data-pz-id={g.id}>
                {g.list.map((s) => (
                  <li key={s.key} className="flex items-center gap-2 py-2 text-body text-ink">
                    <span className="flex-1">
                      <Checkbox pzId="report.section" data-pz-entity-id={s.key} checked={!skip.includes(s.key)}
                        onChange={(e) => toggle(s.key, e.target.checked)} label={s.title} />
                    </span>
                    {s.done && <span className="flex items-center gap-1 text-caption font-medium text-build"><Check size={16} aria-hidden="true" />Completed</span>}
                    {!s.done && !client && onGo && openPhases.includes(SECTION_PHASE[s.key]) && (
                      <Button pzId="report.section.go" data-pz-entity-id={s.key} variant="tertiary" size="sm" aria-label={`Go to ${PHASE_LABELS[SECTION_PHASE[s.key]]} to complete ${s.title}`}
                        onClick={() => { setOpen(false); onGo(SECTION_PHASE[s.key]) }}>
                        Go to {PHASE_LABELS[SECTION_PHASE[s.key]]}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {skip.length > 0 && (
            <p className="text-caption text-ink-soft">
              {chosen} of {sections.length} sections chosen.{' '}
              <button type="button" data-pz-id="report.sections.all" className="font-semibold text-primary underline-offset-2 hover:underline" onClick={() => setSkip([])}>Include all</button>
              {' '}The Markdown always has everything.
            </p>
          )}
          <p className="flex items-start gap-2 text-caption text-ink-soft">
            <Lock size={14} strokeWidth={1.5} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
            <span>Always included: {ALWAYS.join(', ')}. The unreviewed-content label on the cover cannot be turned off.</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {/* The format alone, beside a download icon (user, 2026-12-08); screen readers still hear "Download …". */}
            <Button pzId="report.pdf" variant="primary" size="inner" icon={Download} loading={busy} onClick={pdf}><span className="sr-only">Download </span>PDF</Button>
            {client && <Button pzId="report.html" variant="secondary" size="inner" icon={FileDown} loading={busy} onClick={html}><span className="sr-only">Download </span>HTML</Button>}
            <Button pzId="report.markdown" variant="secondary" size="inner" icon={FileDown} onClick={markdown}><span className="sr-only">Download </span>Markdown</Button>
          </div>
        </div>
      )}
    </div>
  )
}

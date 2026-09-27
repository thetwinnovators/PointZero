// src/flow-reports/FlowReportProjectPage.tsx
//
// One repository: its settings, its runs, and the report from whichever run is
// selected.
//
// ── Progress is followed, and also polled ────────────────────────────────────
//
// The SSE stream is the fast path. A poll runs alongside it at a low rate,
// because a stream that dies silently — a proxy timing out, the daemon
// restarting — leaves a progress bar frozen at 40% with no way to tell whether
// the run is still going. The poll is what makes the difference between "still
// working" and "stopped and nobody said so".
//
// ── A cancelled run is never shown as a report ───────────────────────────────
//
// It keeps whatever finished and says what it is. Somebody downloading a
// report of a third of their repository, believing it covers all of it, is the
// worst outcome this page can produce.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, Check, ChevronDown, Download, FileDown, Info,
  FileUp, Loader2, PenLine, Play, Settings2, Square, Terminal, X,
} from 'lucide-react'
import ReportView from './ReportView.js'
import { RunPicker } from './RunHistory.js'
import ResponseImport from './ResponseImport.js'
import {
  cancelRun, deleteRun, downloadArtifact, getProject, getRun, listRuns, runLog, startRun,
  subscribeRun, updateProject,
  CATEGORY_LABEL, REPORT_CATEGORIES, STATUS_LABEL, TERMINAL,
  type AnalysisSettings, type FlowReportProject, type FlowReportRun, type RunLogEvent,
} from './api.js'

export default function FlowReportProjectPage() {
  const { projectId = '' } = useParams()
  const [project, setProject] = useState<FlowReportProject | null>(null)
  const [runs, setRuns] = useState<FlowReportRun[]>([])
  const [run, setRun] = useState<FlowReportRun | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [log, setLog] = useState<RunLogEvent[] | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [renameFailure, setRenameFailure] = useState<string | null>(null)

  // Held in a ref so the poller and the stream can both see the current run id
  // without either becoming a dependency of the other's effect.
  const runIdRef = useRef<string | null>(null)
  runIdRef.current = run?.id ?? null

  const loadProject = useCallback(async () => {
    try {
      // The single-project endpoint rather than the list, because only it
      // carries the folder path this page shows.
      const p = await getProject(projectId)
      setProject(p)
      setNotFound(false)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [projectId])

  const loadRuns = useCallback(async (select?: string) => {
    try {
      const list = await listRuns(projectId)
      setRuns(list)
      const chosen = (select && list.find((r) => r.id === select)) ?? list[0] ?? null
      if (chosen) {
        const full = await getRun(chosen.id)
        setRun(full.run)
        setRunning(full.running)
      } else {
        setRun(null)
        setRunning(false)
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }, [projectId])

  useEffect(() => { void loadProject(); void loadRuns() }, [loadProject, loadRuns])

  // ── The live view ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!run || TERMINAL.has(run.status)) return
    let closed = false
    let close: (() => void) | undefined

    void subscribeRun(run.id, (e) => {
      if (closed) return
      setRun((prev) => (prev && prev.id === e.runId
        ? {
          ...prev,
          status: e.status ?? prev.status,
          progress: e.progress ?? prev.progress,
          currentStage: e.currentStage ?? prev.currentStage,
          sections: e.section
            ? prev.sections.map((s) => (s.category === e.section!.category
              ? { ...s, status: e.section!.status } : s))
            : prev.sections,
        }
        : prev))
      // The run's own record is the truth about what it produced; the stream
      // only says where it got to. On a terminal event the whole thing is
      // re-read rather than assembled from events.
      if (e.status && TERMINAL.has(e.status)) void loadRuns(e.runId)
    }).then((fn) => { close = fn; if (closed) fn() })

    // The stream can die without saying so. This is what notices.
    const poll = window.setInterval(() => {
      const id = runIdRef.current
      if (!id) return
      void getRun(id).then(({ run: fresh, running: live }) => {
        setRun((prev) => (prev && prev.id === fresh.id ? fresh : prev))
        setRunning(live)
        if (TERMINAL.has(fresh.status)) void loadRuns(fresh.id)
      }).catch(() => { /* the next tick tries again */ })
    }, 4000)

    return () => {
      closed = true
      close?.()
      window.clearInterval(poll)
    }
  }, [run?.id, run?.status, loadRuns])

  const start = async () => {
    setBusy('run')
    setError(null)
    try {
      const started = await startRun(projectId)
      setRunning(true)
      await loadRuns(started.id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const stop = async () => {
    if (!run) return
    setBusy('cancel')
    try { await cancelRun(run.id) } catch (e) { setError((e as Error).message) }
    finally { setBusy(null) }
  }

  /** The domains this run wrote a Markdown for, in report order. The PDF is
   *  not listed because it does not exist until somebody asks for it. */
  const perDomain = (run?.artifacts ?? [])
    .flatMap((a) => {
      const m = /^markdown:(.+)$/.exec(String(a.format))
      return m ? [{ category: m[1]!, label: CATEGORY_LABEL[m[1]!] ?? m[1]!, md: a }] : []
    })

  const download = async (format: string) => {
    const artifact = run?.artifacts.find((a) => a.format === format)
    if (!run || !artifact) return
    setBusy(format)
    setError(null)
    try {
      await downloadArtifact(run.id, format, artifact.filename)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const saveSettings = async (settings: AnalysisSettings) => {
    setBusy('settings')
    try {
      await updateProject(projectId, { settings })
      await loadProject()
      setShowSettings(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const saveName = async () => {
    const name = draftName.trim()
    if (name === '') return
    // Renaming to the same thing is not a request worth making.
    if (name === project?.name) { setRenaming(false); return }
    setBusy('rename')
    setRenameFailure(null)
    try {
      await updateProject(projectId, { name })
      await loadProject()
      setRenaming(false)
    } catch (e) {
      // Kept next to the field rather than in the page-level error, so the name
      // being typed is still on screen beside the reason it was not saved.
      setRenameFailure((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (notFound) {
    return (
      <div className="p-6">
        <BackLink />
        <p className="mt-6 text-[13px] text-white/50">
          That report project no longer exists. It may have been deleted.
        </p>
      </div>
    )
  }

  const live = run !== null && !TERMINAL.has(run.status)
  const cancelled = run?.status === 'cancelled'

  return (
    <div className="p-6">
      <BackLink />

      <div className="mb-5 mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          {/* ── The title is the name, and the name is editable ──
              A project is named after the folder it was made from, which is a
              path segment rather than anything a person chose. Renaming it is
              the first thing somebody wants and there was nowhere to do it. */}
          {renaming && project ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => { e.preventDefault(); void saveName() }}
            >
              <label htmlFor="flow-report-project-name" className="sr-only">Project name</label>
              <input
                id="flow-report-project-name"
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(false) }}
                className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/[0.05]
                  px-2 py-1 text-2xl font-semibold tracking-tight text-white
                  focus:border-white/35 focus:outline-none"
              />
              <button
                type="submit"
                disabled={draftName.trim() === '' || busy === 'rename'}
                aria-label="Save the name"
                className="rounded-lg p-1.5 text-white/60 transition-colors hover:bg-white/[0.06]
                  hover:text-white disabled:opacity-35"
              >
                {busy === 'rename'
                  ? <Loader2 size={15} className="animate-spin" />
                  : <Check size={15} />}
              </button>
              <button
                type="button"
                onClick={() => { setRenaming(false); setRenameFailure(null) }}
                aria-label="Keep the old name"
                className="rounded-lg p-1.5 text-white/40 transition-colors hover:bg-white/[0.06]
                  hover:text-white"
              >
                <X size={15} />
              </button>
            </form>
          ) : (
            <h1 className="group flex items-center gap-2">
              <button
                type="button"
                disabled={!project}
                onClick={() => {
                  if (!project) return
                  setDraftName(project.name)
                  setRenameFailure(null)
                  setRenaming(true)
                }}
                title={project ? 'Rename this project' : undefined}
                className="min-w-0 truncate rounded-lg text-left text-2xl font-semibold
                  tracking-tight transition-colors hover:text-white/70
                  focus-visible:text-white/70 focus-visible:outline-none disabled:hover:text-inherit"
              >
                {project?.name ?? 'Loading…'}
              </button>
              {project && (
                <PenLine
                  size={13}
                  aria-hidden="true"
                  className="shrink-0 text-white/25 opacity-0 transition-opacity
                    group-hover:opacity-100"
                />
              )}
            </h1>
          )}
          {renameFailure && (
            <p className="mt-1 text-[12px]" style={{ color: 'var(--color-danger)' }} role="alert">
              {renameFailure}
            </p>
          )}
          <p className="mt-1 text-[12.5px] text-white/40">
            {project
              ? <>Reading <span className="text-white/60">
                {project.repositoryDisplayName}</span> · {project.settings.depth} analysis
                {project.settings.networkResearch
                  ? ' · external research on'
                  : ' · nothing leaves this machine'}</>
              : ' '}
          </p>
          {/* The folder, in full. A display name is a basename, and two
              directories called `app` are indistinguishable by it — so this is
              the only thing on the page that answers "is it reading the right
              one?". Selectable, so it can be pasted into a terminal. */}
          {project?.repositoryPath && (
            <p
              className="mt-1 select-text break-all font-mono text-[11px] text-white/30"
              title="The folder being analysed"
            >
              {project.repositoryPath}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setShowSettings((v) => !v)}
            data-fm-landmark="report-settings"
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2
              text-[12px] text-white/70 transition-colors hover:border-white/30 hover:text-white"
          >
            <Settings2 size={13} />
            Settings
          </button>

          {/* Beside the exports, because importing answers to a report is the
              inverse of exporting it. Only for a finished run: there is nothing
              to answer while one is still going. */}
          {run && !live && (
            <button
              onClick={() => setShowImport((v) => !v)}
              data-fm-landmark="import-responses"
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2
                text-[12px] text-white/70 transition-colors hover:border-white/30 hover:text-white"
            >
              <FileUp size={13} />
              Import responses
            </button>
          )}

          {live ? (
            <button
              onClick={() => void stop()}
              disabled={busy === 'cancel'}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2
                text-[12px] text-white/70 transition-colors hover:border-white/30 hover:text-white
                disabled:opacity-50"
            >
              <Square size={12} />
              {busy === 'cancel' ? 'Stopping…' : 'Stop'}
            </button>
          ) : (
            <button
              onClick={() => void start()}
              disabled={busy === 'run'}
              className="btn-magenta inline-flex items-center gap-2 rounded-lg px-3.5 py-2
                text-[12px] disabled:opacity-50"
            >
              {busy === 'run' ? <Loader2 size={13} className="animate-spin" /> : <Play size={12} />}
              {busy === 'run' ? 'Starting…' : runs.length > 0 ? 'Re-run' : 'Run the analysis'}
            </button>
          )}

          {/* Two formats, two buttons. A single button with a dropdown hides
              that Markdown is the one that still works when the PDF renderer
              will not start — and that is exactly when somebody needs it. */}
          {(['pdf', 'markdown'] as const).map((format) => {
            const artifact = run?.artifacts.find((a) => a.format === format)
            if (!artifact) return null
            const Icon = format === 'pdf' ? Download : FileDown
            return (
              <button
                key={format}
                onClick={() => void download(format)}
                disabled={busy !== null}
                title={`${artifact.filename} · ${(artifact.bytes / 1024).toFixed(0)} KB`}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15
                  px-3 py-2 text-[12px] text-white/70 transition-colors hover:border-white/30
                  hover:text-white disabled:opacity-50"
              >
                <Icon size={13} className={busy === format ? 'animate-pulse' : ''} />
                {busy === format ? 'Saving…' : format === 'pdf' ? 'PDF' : 'Markdown'}
              </button>
            )
          })}
        </div>
      </div>

      {/* ── One report per domain ──────────────────────────────────────────
          The combined report is long, and somebody working through the
          security findings has no use for the forty pages about SEO. Every
          domain is written as its own Markdown on every run; its PDF is
          rendered the first time it is asked for, which is why that button can
          take a moment the first time and none of them cost anything until
          they are wanted. */}
      {perDomain.length > 0 && (
        <details className="mb-5 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3">
          <summary className="cursor-pointer text-[12px] text-white/60 hover:text-white">
            One report per domain ({perDomain.length})
          </summary>
          <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
            {perDomain.map(({ category, label, md }) => (
              <div
                key={category}
                className="flex items-center justify-between gap-3 rounded-lg
                  border border-white/[0.07] px-3 py-2"
              >
                <span className="truncate text-[12px] text-white/70">{label}</span>
                <span className="flex shrink-0 gap-1.5">
                  <button
                    onClick={() => void download(`markdown:${category}`)}
                    disabled={busy !== null}
                    title={`${md.filename} · ${(md.bytes / 1024).toFixed(0)} KB`}
                    className="rounded border border-white/15 px-2 py-1 text-[11px]
                      text-white/60 transition-colors hover:border-white/30 hover:text-white
                      disabled:opacity-50"
                  >
                    {busy === `markdown:${category}` ? '…' : '.md'}
                  </button>
                  <button
                    onClick={() => void download(`pdf:${category}`)}
                    disabled={busy !== null}
                    title="Rendered when you ask for it, then kept"
                    className="rounded border border-white/15 px-2 py-1 text-[11px]
                      text-white/60 transition-colors hover:border-white/30 hover:text-white
                      disabled:opacity-50"
                  >
                    {busy === `pdf:${category}` ? 'Rendering…' : '.pdf'}
                  </button>
                </span>
              </div>
            ))}
          </div>
        </details>
      )}

      {showImport && run && !live && (
        <ResponseImport
          run={run}
          onClose={() => setShowImport(false)}
          onApplied={(next, applied) => {
            setRun(next)
            setShowImport(false)
            setError(applied === 0
              ? 'Nothing was imported.'
              : null)
          }}
        />
      )}

      {showSettings && project && (
        <SettingsPanel
          settings={project.settings}
          busy={busy === 'settings'}
          onCancel={() => setShowSettings(false)}
          onSave={(s) => void saveSettings(s)}
        />
      )}

      {error && (
        <div className="mb-4 flex items-start gap-2.5 rounded-lg border
          border-[color:var(--color-danger-border)] bg-[color:var(--color-danger-bg)] px-4 py-3">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-[color:var(--color-danger)]" />
          <p className="text-[12.5px] text-white/80">{error}</p>
        </div>
      )}

      {/* The summary panel carries the chart and the list whenever it is on
          screen, so this row is what is left for the runs that have no summary
          to put them in: one still going, one that failed. Dropping it in those
          states would make selecting such a run a way in with no way back. */}
      {runs.length > 1 && !(run && !live && run.summary) && (
        <RunPicker
          runs={runs}
          selected={run?.id ?? null}
          onSelect={(id) => void loadRuns(id)}
        />
      )}

      {run === null && (
        <div className="rounded-xl border border-dashed border-white/12 px-8 py-12 text-center">
          <h2 className="text-[15px] font-semibold">Nothing has been read yet</h2>
          <p className="mx-auto mt-1.5 max-w-md text-[12.5px] text-white/45">
            Run the analysis and FlowAgent will read the files in this folder, produce fifteen sections,
            and write a Markdown and a PDF report you can download.
          </p>
        </div>
      )}

      {live && run && <LiveRun run={run} running={running} />}

      {cancelled && (
        <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-white/12
          bg-white/4 px-4 py-3">
          <Info size={14} className="mt-0.5 shrink-0 text-white/40" />
          <p className="text-[12.5px] leading-relaxed text-white/60">
            This run was cancelled. What is below is whatever finished before it stopped — sections
            not listed were never started, and this is not a reading of the whole repository.
          </p>
        </div>
      )}

      {run && (run.warnings.length > 0 || run.errors.length > 0) && (
        <Notices run={run} />
      )}

      {/* `!live` already means the run is finished, which is also the only time
          resolving makes sense — there is nothing settled to mark while the
          analysers are still writing findings. */}
      {run && !live && (
        <ReportView
          run={run}
          onRunChange={setRun}
          runs={runs}
          onSelectRun={(id) => void loadRuns(id)}
          onDeleteRun={(id) => {
            // No id passed to the reload: the run that was selected may be the
            // one that just went, so the newest surviving run is chosen rather
            // than asking for one that no longer exists.
            // Named, because the banner sits at the top of the page and the row
            // that failed is a long way down it. "Not Found" on its own reads as
            // something the page did, not as the answer to a click.
            void deleteRun(id)
              .then(() => loadRuns())
              .catch((e: Error) => setError(`That run could not be removed: ${e.message}`))
          }}
        />
      )}

      {run && (
        <DiagnosticLog
          runId={run.id}
          events={log}
          onOpen={() => void runLog(run.id).then(setLog).catch(() => setLog([]))}
        />
      )}
    </div>
  )
}

const BackLink = () => (
  <Link
    to="/flow-reports"
    className="inline-flex items-center gap-1.5 text-[12px] text-white/40
      transition-colors hover:text-white"
  >
    <ArrowLeft size={13} />
    All report projects
  </Link>
)

/**
 * The run as it happens.
 *
 * ── The bar is arithmetic over finished work ───────────────────────────────
 *
 * The number comes from the daemon, where it is derived from units that have
 * actually completed. Nothing here interpolates against a clock: a bar that
 * advances on a timer reaches 100% while work remains, and somebody who
 * believes it closes the window on a half-finished run.
 */
function LiveRun({ run, running }: { run: FlowReportRun; running: boolean }) {
  const pct = Math.round((run.progress ?? 0) * 100)
  const byCategory = new Map(run.sections.map((s) => [s.category, s]))

  return (
    <div className="mb-5 rounded-xl border border-white/10 bg-[color:var(--color-bg-glass)] p-5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <Loader2 size={15} className="shrink-0 animate-spin text-[color:var(--color-accent)]" />
          <span className="truncate text-[13px] text-white/80">
            {run.currentStage ?? STATUS_LABEL[run.status] ?? run.status}
          </span>
        </div>
        <span className="shrink-0 text-[13px] tabular-nums text-white/50">{pct}%</span>
      </div>

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/8">
        <div
          className="h-full rounded-full bg-[color:var(--color-accent)] transition-[width]
            duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>

      {!running && (
        <p className="mt-2.5 text-[11.5px] text-[color:var(--color-warning)]">
          The daemon is no longer reporting this run as active. It may have finished, or it may
          have stopped without saying so — this page will keep checking.
        </p>
      )}

      <div className="mt-4 grid gap-1.5 sm:grid-cols-2">
        {REPORT_CATEGORIES.map((c) => {
          const s = byCategory.get(c)
          const state = s?.status ?? 'pending'
          const done = state === 'completed' || state === 'completed_with_warnings'
          const active = state === 'in_progress'
          return (
            <div key={c} className="flex items-center gap-2 text-[11.5px]">
              {done
                ? <Check size={12} className="shrink-0 text-[color:var(--color-success)]" />
                : active
                  ? <Loader2 size={12}
                    className="shrink-0 animate-spin text-[color:var(--color-accent)]" />
                  : state === 'failed'
                    ? <AlertTriangle size={12}
                      className="shrink-0 text-[color:var(--color-danger)]" />
                    : <span className="h-3 w-3 shrink-0 rounded-full border border-white/15" />}
              <span className={done || active ? 'text-white/70' : 'text-white/30'}>
                {CATEGORY_LABEL[c]}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Warnings and errors, printed rather than folded away. A run that completed
 *  with warnings and shows no warnings is a run that lied. */
/**
 * What a run could not do, and a way to put it away.
 *
 * ── Dismissed, not deleted ───────────────────────────────────────────────────
 *
 * These say things like "the findings below are the general wording, because
 * the model produced no description to write them against". Somebody rereading
 * the report a week later needs to be able to find that out, so a dismissal
 * leaves a line saying how many are hidden and restores them on a click. A
 * notice that could be buried without a trace is a notice that can mislead, and
 * these are exactly the ones that would.
 *
 * ── Kept per run, in this browser ────────────────────────────────────────────
 *
 * Keyed by run id, so putting away one report's notices says nothing about the
 * next run's — a new scan that fails the same way should say so again. Stored
 * rather than held in state because the alternative is a notice that comes back
 * on every reload, which is the thing being complained about.
 *
 * Keyed by the text as well, not by position: a run re-read with one fewer
 * warning would otherwise shift the indices and hide the wrong one.
 */
const noticeStoreKey = (runId: string) => `flowagent.flow-reports.notices-dismissed.${runId}`

function readDismissed(runId: string): Set<string> {
  try {
    const raw = localStorage.getItem(noticeStoreKey(runId))
    return new Set(raw ? JSON.parse(raw) as string[] : [])
  } catch {
    // Private window, blocked storage, or unparseable. Showing every notice is
    // the safe direction to fail in.
    return new Set()
  }
}

function writeDismissed(runId: string, keys: Set<string>): void {
  try {
    localStorage.setItem(noticeStoreKey(runId), JSON.stringify([...keys]))
  } catch { /* the dismissal still holds for this session */ }
}

interface Notice { kind: 'error' | 'warning'; stage: string; message: string }
const noticeKey = (n: Notice) => `${n.kind}:${n.stage}:${n.message}`

function Notices({ run }: { run: FlowReportRun }) {
  const [dismissed, setDismissed] = useState<Set<string>>(() => readDismissed(run.id))
  const [showHidden, setShowHidden] = useState(false)

  // Each run has its own. Switching between them in the picker must not carry
  // one report's dismissals onto another.
  useEffect(() => {
    setDismissed(readDismissed(run.id))
    setShowHidden(false)
  }, [run.id])

  const notices: Notice[] = [
    ...run.errors.map((e) => ({ kind: 'error' as const, stage: e.stage, message: e.message })),
    ...run.warnings.map((w) => ({ kind: 'warning' as const, stage: w.stage, message: w.message })),
  ]
  const hiddenCount = notices.filter((n) => dismissed.has(noticeKey(n))).length
  const visible = showHidden ? notices : notices.filter((n) => !dismissed.has(noticeKey(n)))

  const put = (next: Set<string>) => { setDismissed(next); writeDismissed(run.id, next) }
  const dismiss = (n: Notice) => put(new Set(dismissed).add(noticeKey(n)))

  return (
    <div className="mb-5 space-y-2">
      {visible.map((n) => {
        const danger = n.kind === 'error'
        return (
          <div
            key={noticeKey(n)}
            className={`flex items-start gap-2.5 rounded-lg border px-4 py-2.5 ${danger
              ? 'border-[color:var(--color-danger-border)] bg-[color:var(--color-danger-bg)]'
              : 'border-[color:var(--color-warning-border)] bg-[color:var(--color-warning-bg)]'}`}
          >
            {danger
              ? <AlertTriangle size={13} className="mt-0.5 shrink-0 text-[color:var(--color-danger)]" />
              : <Info size={13} className="mt-0.5 shrink-0 text-[color:var(--color-warning)]" />}
            <p className="flex-1 text-[12px] leading-relaxed text-white/75">
              <span className="text-white/45">{n.stage}</span> — {n.message}
            </p>
            <button
              onClick={() => dismiss(n)}
              title="Dismiss this notice for this report"
              aria-label="Dismiss"
              className="-mr-1 mt-px shrink-0 rounded p-0.5 text-white/30 transition-colors
                hover:bg-white/8 hover:text-white/70"
            >
              <X size={13} />
            </button>
          </div>
        )
      })}

      {hiddenCount > 0 && (
        <button
          onClick={() => setShowHidden(!showHidden)}
          className="text-[11.5px] text-white/35 underline underline-offset-2
            transition-colors hover:text-white/70"
        >
          {showHidden
            ? 'Hide dismissed notices again'
            : `${hiddenCount} dismissed notice${hiddenCount === 1 ? '' : 's'} — show`}
        </button>
      )}
    </div>
  )
}

function SettingsPanel({ settings, busy, onCancel, onSave }: {
  settings: AnalysisSettings
  busy: boolean
  onCancel: () => void
  onSave: (s: AnalysisSettings) => void
}) {
  const [draft, setDraft] = useState<AnalysisSettings>(settings)
  const toggles: Array<[keyof AnalysisSettings, string, string]> = [
    ['includeTests', 'Read test files', 'Tests say what the project believes about itself.'],
    ['includeDocs', 'Read documentation',
      'Off by default. Prose about code quotes code, and an analyser reading it counts the '
      + 'quotation — a report kept in docs/ was being read back in as evidence for itself.'],
    ['includeDependencyManifests', 'Read dependency manifests',
      'package.json and its equivalents, for what the project depends on.'],
    ['excludeGenerated', 'Skip generated files',
      'Bundles, lockfiles and minified output. Nobody edits these, and findings in them are noise.'],
  ]

  return (
    <div className="mb-5 rounded-xl border border-white/10 bg-[color:var(--color-bg-glass)] p-5">
      <h3 className="text-[13px] font-semibold">Analysis settings</h3>
      <p className="mt-0.5 text-[11.5px] text-white/40">
        These apply to the next run. Existing reports keep the settings they were produced with.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-[11.5px] text-white/50">Depth</span>
        {(['quick', 'standard', 'deep'] as const).map((d) => (
          <button
            key={d}
            onClick={() => setDraft({ ...draft, depth: d })}
            className={`rounded-md border px-2.5 py-1 text-[11.5px] capitalize transition-colors ${
              draft.depth === d
                ? 'border-[color:var(--color-accent)] text-white'
                : 'border-white/12 text-white/45 hover:border-white/25'}`}
          >
            {d}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
        {toggles.map(([key, label, hint]) => (
          <label key={key} className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={Boolean(draft[key])}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
              className="mt-0.5 accent-[color:var(--color-accent)]"
            />
            <span>
              <span className="block text-[12px] text-white/75">{label}</span>
              <span className="block text-[11px] text-white/35">{hint}</span>
            </span>
          </label>
        ))}
      </div>

      {/* ── On by default, because without it the findings are a catalogue ──
          The measurements vary per repository; the words do not, unless this is
          on. It is a toggle rather than always-on because it costs time, and a
          re-run where only the measurements changed does not need it. */}
      <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-lg border
        border-white/10 bg-black/20 px-3.5 py-3">
        <input
          type="checkbox"
          checked={draft.tailoredWriting}
          onChange={(e) => setDraft({ ...draft, tailoredWriting: e.target.checked })}
          className="mt-0.5 accent-[color:var(--color-accent)]"
        />
        <span>
          <span className="block text-[12px] text-white/75">
            Write the findings for this product
          </span>
          <span className="block text-[11px] leading-relaxed text-white/40">
            A local model rewrites each finding in your product&rsquo;s own words — its users, its
            data, its flows — instead of the general wording. It cannot change what was found:
            same problem, same files, same severity, and the measured statement is printed beside
            it. Nothing leaves this machine. Adds roughly a minute or two to a run; turn it off
            for a quick re-run.
          </span>
        </span>
      </label>

      {/* ── Off by default, and it says what turning it on means ──
          The brief is explicit that competitive research is opt-in and that
          what leaves the machine has to be disclosed where the choice is made,
          not in a policy page nobody opens. */}
      <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-lg border
        border-white/10 bg-black/20 px-3.5 py-3">
        <input
          type="checkbox"
          checked={draft.networkResearch}
          onChange={(e) => setDraft({ ...draft, networkResearch: e.target.checked })}
          className="mt-0.5 accent-[color:var(--color-accent)]"
        />
        <span>
          <span className="block text-[12px] text-white/75">
            Allow external research for competitive gaps
          </span>
          <span className="block text-[11px] leading-relaxed text-white/40">
            Off by default. With it off, nothing about this repository leaves the machine and the
            competitive section compares against capabilities products of this kind commonly have,
            naming no competitor. Turning it on means search queries derived from the project go
            to an external service.
          </span>
        </span>
      </label>

      <div className="mt-4 flex justify-end gap-2">
        <button
          onClick={onCancel}
          className="rounded-lg px-3 py-2 text-[12px] text-white/50 hover:text-white"
        >
          Cancel
        </button>
        <button
          onClick={() => onSave(draft)}
          disabled={busy}
          className="btn-magenta rounded-lg px-3.5 py-2 text-[12px] disabled:opacity-50"
        >
          {busy ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </div>
  )
}

/** What the run actually did, in order. Collapsed by default — it is for the
 *  moment somebody needs to know why a section behaved the way it did. */
function DiagnosticLog({ runId, events, onOpen }: {
  runId: string
  events: RunLogEvent[] | null
  onOpen: () => void
}) {
  const [open, setOpen] = useState(false)
  const LEVEL: Record<string, string> = {
    info: 'text-white/40',
    warn: 'text-[color:var(--color-warning)]',
    error: 'text-[color:var(--color-danger)]',
  }

  return (
    <div className="mt-5 rounded-xl border border-white/10 bg-[color:var(--color-bg-glass)]">
      <button
        onClick={() => { setOpen((v) => !v); if (!open && events === null) onOpen() }}
        className="flex w-full items-center gap-2.5 px-4 py-3 text-left transition-colors
          hover:bg-white/4"
      >
        <Terminal size={13} className="shrink-0 text-white/35" />
        <span className="flex-1 text-[12.5px] text-white/60">What this run did, step by step</span>
        <ChevronDown size={14}
          className={`shrink-0 text-white/30 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="max-h-80 overflow-y-auto border-t border-white/8 px-4 py-3">
          {events === null && (
            <p className="text-[12px] text-white/35">Loading…</p>
          )}
          {events?.length === 0 && (
            <p className="text-[12px] text-white/35">No entries were recorded for this run.</p>
          )}
          {events?.map((e) => (
            <div key={e.id} className="flex gap-2.5 py-0.5 font-mono text-[11px]">
              <span className="shrink-0 text-white/20">
                {new Date(e.createdAt).toLocaleTimeString()}
              </span>
              <span className={`w-20 shrink-0 ${LEVEL[e.level] ?? 'text-white/40'}`}>
                {e.stage ?? e.level}
              </span>
              <span className="min-w-0 flex-1 break-words text-white/55">{e.message}</span>
            </div>
          ))}
          <p className="mt-2 border-t border-white/8 pt-2 text-[10.5px] text-white/25">
            Run {runId}
          </p>
        </div>
      )}
    </div>
  )
}

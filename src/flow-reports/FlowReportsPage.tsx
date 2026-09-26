// src/flow-reports/FlowReportsPage.tsx
//
// The list of report projects.
//
// ── A project is a folder you keep coming back to ────────────────────────────
//
// The unit here is not a report, it is a repository somebody analyses more than
// once. Keeping the project means the second run is comparable to the first —
// same settings, same analysis version printed on both — and that the history
// is somewhere rather than in a downloads folder.
//
// ── The card shows the last run, not the project ─────────────────────────────
//
// "Created three weeks ago" tells a reader nothing they can act on. What they
// want off this page is whether the last reading was clean, when it was taken,
// and whether it is still running. A project that has never been run says that
// plainly rather than showing an empty score.

import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle, ChevronRight, FileSearch, Loader2, Plus, RefreshCw, Trash2,
} from 'lucide-react'
import FolderPicker from './FolderPicker.js'
import {
  createProject, deleteProject, listProjects, listRuns, startRun,
  SEVERITY_COLOUR, SEVERITY_LABEL, SEVERITY_ORDER, STATUS_LABEL, TERMINAL,
  scoreBand,
  type FlowReportProject, type FlowReportRun,
} from './api.js'

/** A project plus the run that says something about it. Null while the runs are
 *  still loading, so "no runs yet" is never shown before it is known. */
type Row = { project: FlowReportProject; latest: FlowReportRun | null | undefined }

export default function FlowReportsPage() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [creating, setCreating] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const projects = await listProjects()
      setRows(projects.map((project) => ({ project, latest: undefined })))
      // Runs are fetched per project rather than in one call, so a project
      // whose history fails to load shows as unknown instead of taking the
      // whole page down with it.
      for (const project of projects) {
        void listRuns(project.id)
          .then((runs) => setRows((prev) => prev?.map((r) =>
            r.project.id === project.id ? { ...r, latest: runs[0] ?? null } : r) ?? null))
          .catch(() => setRows((prev) => prev?.map((r) =>
            r.project.id === project.id ? { ...r, latest: null } : r) ?? null))
      }
    } catch (e) {
      setError((e as Error).message)
      setRows([])
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const create = async (repositoryPath: string, displayName: string) => {
    setCreating(true)
    setError(null)
    try {
      const project = await createProject({ repositoryPath, name: displayName })
      setPicking(false)
      navigate(`/flow-reports/${project.id}`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setCreating(false)
    }
  }

  const run = async (id: string) => {
    setBusyId(id)
    setError(null)
    try {
      await startRun(id)
      navigate(`/flow-reports/${id}`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (id: string) => {
    setBusyId(id)
    try {
      await deleteProject(id)
      setConfirmDelete(null)
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="p-6">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="inline-flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
            <FileSearch size={20} className="text-[color:var(--color-accent)]" />
            Flow Reports
          </h1>
          <p className="mt-1 max-w-3xl text-[13px] text-white/45">
            Point FlowAgent at a folder on this machine and it reads the code — fourteen sections, from
            error handling to security. Nothing is executed, no dependency is installed, and no
            request leaves the machine.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2
              text-[12px] text-white/70 transition-colors hover:border-white/30 hover:text-white"
          >
            <RefreshCw size={13} />
            Refresh
          </button>
          <button
            onClick={() => setPicking(true)}
            className="btn-magenta inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[12px]"
          >
            <Plus size={13} />
            New report
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-5 flex items-start gap-2.5 rounded-lg border
          border-[color:var(--color-danger-border)] bg-[color:var(--color-danger-bg)] px-4 py-3">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-[color:var(--color-danger)]" />
          <p className="text-[12.5px] text-white/80">{error}</p>
        </div>
      )}

      {rows === null && (
        <div className="flex items-center gap-2 py-10 text-[13px] text-white/40">
          <Loader2 size={15} className="animate-spin" />
          Loading your report projects…
        </div>
      )}

      {rows?.length === 0 && !error && (
        <div className="rounded-xl border border-dashed border-white/12 px-8 py-12 text-center">
          <FileSearch size={26} className="mx-auto text-white/20" />
          <h2 className="mt-3 text-[15px] font-semibold">No report projects yet</h2>
          <p className="mx-auto mt-1.5 max-w-md text-[12.5px] text-white/45">
            Choose a repository folder to start. FlowAgent keeps the project so a second reading is
            comparable to the first, and so the history is somewhere you can find it.
          </p>
          <button
            onClick={() => setPicking(true)}
            className="btn-magenta mt-5 inline-flex items-center gap-2 rounded-lg px-4 py-2.5
              text-[12.5px]"
          >
            <Plus size={14} />
            Choose a repository
          </button>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        {rows?.map(({ project, latest }) => (
          <ProjectCard
            key={project.id}
            project={project}
            latest={latest}
            busy={busyId === project.id}
            confirming={confirmDelete === project.id}
            onOpen={() => navigate(`/flow-reports/${project.id}`)}
            onRun={() => void run(project.id)}
            onAskDelete={() => setConfirmDelete(
              confirmDelete === project.id ? null : project.id)}
            onDelete={() => void remove(project.id)}
          />
        ))}
      </div>

      {picking && (
        <FolderPicker
          busy={creating}
          onCancel={() => setPicking(false)}
          onChoose={(path, name) => void create(path, name)}
        />
      )}
    </div>
  )
}

function ProjectCard({
  project, latest, busy, confirming, onOpen, onRun, onAskDelete, onDelete,
}: {
  project: FlowReportProject
  latest: FlowReportRun | null | undefined
  busy: boolean
  confirming: boolean
  onOpen: () => void
  onRun: () => void
  onAskDelete: () => void
  onDelete: () => void
}) {
  const running = latest && !TERMINAL.has(latest.status)
  const band = scoreBand(latest?.summary?.overallScore ?? null)

  return (
    <div className="group flex flex-col rounded-xl border border-white/10
      bg-[color:var(--color-bg-glass)] transition-colors hover:border-white/20">
      <button onClick={onOpen} className="flex-1 px-4 pb-3 pt-4 text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-[14px] font-semibold">{project.name}</h3>
            {/* The display name, never the path. The folder's location is the
                daemon's business and appears on no screen but the picker. */}
            <p className="mt-0.5 truncate text-[11.5px] text-white/35">
              {project.repositoryDisplayName} · {project.settings.depth} analysis
            </p>
          </div>
          <ChevronRight size={15} className="mt-0.5 shrink-0 text-white/15
            transition-colors group-hover:text-white/40" />
        </div>

        <div className="mt-3.5 min-h-[52px]">
          {latest === undefined && (
            <p className="text-[12px] text-white/30">Loading history…</p>
          )}

          {latest === null && (
            <p className="text-[12px] text-white/40">
              Never run. Nothing has been read yet.
            </p>
          )}

          {latest && running && (
            <div>
              <div className="flex items-center gap-2 text-[12px] text-[color:var(--color-accent)]">
                <Loader2 size={12} className="animate-spin" />
                {latest.currentStage ?? STATUS_LABEL[latest.status] ?? latest.status}
              </div>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/8">
                <div
                  className="h-full rounded-full bg-[color:var(--color-accent)] transition-[width]"
                  style={{ width: `${Math.round((latest.progress ?? 0) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {latest && !running && (
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[22px] font-semibold leading-none"
                    style={{ color: band.colour }}>
                    {latest.summary?.overallScore ?? '—'}
                  </span>
                  {latest.summary?.overallScore != null && (
                    <span className="text-[11px] text-white/30">/ 100</span>
                  )}
                </div>
                <p className="mt-1 text-[11px]" style={{ color: band.colour }}>{band.word}</p>
              </div>

              {/* Every severity, including the zeros. Dropping the empty ones
                  would let "absent" read as "none found". */}
              <div className="flex gap-2.5">
                {SEVERITY_ORDER.map((s) => {
                  const n = latest.summary?.severityCounts?.[s] ?? 0
                  return (
                    <div key={s} className="text-center" title={SEVERITY_LABEL[s]}>
                      <div className="text-[13px] font-semibold leading-none"
                        style={{ color: n > 0 ? SEVERITY_COLOUR[s] : 'rgba(255,255,255,.2)' }}>
                        {n}
                      </div>
                      <div className="mt-1 h-1 w-4 rounded-full"
                        style={{ background: n > 0 ? SEVERITY_COLOUR[s] : 'rgba(255,255,255,.1)' }} />
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </button>

      <div className="flex items-center justify-between gap-2 border-t border-white/8 px-4 py-2.5">
        <span className="truncate text-[11px] text-white/30">
          {latest
            ? `${STATUS_LABEL[latest.status] ?? latest.status}${
              latest.completedAt ? ` · ${new Date(latest.completedAt).toLocaleDateString()}` : ''}`
            : 'No runs'}
        </span>
        <div className="flex items-center gap-1.5">
          {/* Two clicks to delete, and the second one says what goes. A project
              carries its whole run history; removing it by accident loses every
              reading ever taken of that repository. */}
          {confirming ? (
            <>
              <button
                onClick={onDelete}
                disabled={busy}
                className="rounded-md border border-[color:var(--color-danger-border)]
                  bg-[color:var(--color-danger-bg)] px-2 py-1 text-[11px]
                  text-[color:var(--color-danger)] disabled:opacity-50"
              >
                {busy ? 'Deleting…' : 'Delete project and all its runs'}
              </button>
              <button
                onClick={onAskDelete}
                className="px-1.5 py-1 text-[11px] text-white/40 hover:text-white"
              >
                Keep
              </button>
            </>
          ) : (
            <>
              <button
                onClick={onRun}
                disabled={busy || !!running}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/12
                  px-2 py-1 text-[11px] text-white/60 transition-colors hover:border-white/25
                  hover:text-white disabled:opacity-40"
              >
                <RefreshCw size={11} className={busy ? 'animate-spin' : ''} />
                {running ? 'Running' : latest ? 'Re-run' : 'Run'}
              </button>
              <button
                onClick={onAskDelete}
                className="rounded-md p-1 text-white/25 transition-colors hover:bg-white/8
                  hover:text-[color:var(--color-danger)]"
                aria-label="Delete project"
              >
                <Trash2 size={12} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

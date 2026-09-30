/**
 * Flow Code › Build (spec §9).
 *
 * Three views: the projects list, the intake form, and the run workspace.
 * Routed by local state rather than the router, because a build is a workspace
 * you are inside rather than a page you navigate to, and a browser back button
 * that dropped you out of a running build mid-approval would be wrong.
 *
 * The model-capability warning (§3) is shown on intake and again in the run
 * header. It is the one thing this interface must not let a user miss: a
 * critic without vision produces a build whose design was never looked at, and
 * every other number in the report will still say it passed.
 */

import { useState, useEffect, useCallback } from 'react'
import { Plus, Cpu, AlertTriangle, Hammer } from 'lucide-react'
import { buildApi } from './api.js'
import { Panel, Button, StatusChip, Busy, Problem, SectionLabel, when } from './components/shared.jsx'
import RunView from './components/RunView.jsx'

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 48) || 'build'
}

/** §3's warning, in the place it can still change a decision. */
function CapabilityNotice({ models }) {
  if (!models?.warning) return null
  return (
    <div
      className="rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-4 py-3"
      role="alert"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={14} className="text-[var(--color-danger)] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm text-[var(--color-text-primary)] leading-relaxed">{models.warning}</p>
          <ul className="mt-2 space-y-0.5">
            {models.roles.map((r) => (
              <li key={r.role} className="text-xs text-[var(--color-text-tertiary)] font-mono">
                {r.role}: {r.model}
                {r.capabilities.source === 'reported'
                  ? ` — tools ${r.capabilities.tools ? 'yes' : 'no'}, vision ${r.capabilities.vision ? 'yes' : 'no'}`
                  : ' — capabilities unknown'}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

const PHASE_LABEL = {
  gate0: 'Gate 0', research: 'Research', architecture: 'Architecture', design: 'Design',
  implementation: 'Implementation', critique: 'Critique', hardening: 'Hardening', done: 'Done',
}

/** How far along a run is, from its own nodes rather than from its phase name. */
function progressOf(run, nodesByRun) {
  const nodes = nodesByRun?.[run.id]
  if (!nodes) return null
  const done = nodes.filter((n) => n.status === 'done').length
  return { done, total: nodes.length }
}

function NewBuildCard({ onNew }) {
  return (
    <li>
      <button
        type="button"
        onClick={onNew}
        className="flex h-full w-full items-start gap-3 rounded-lg border border-dashed p-3 text-left
          transition-colors border-[var(--color-border-default)] hover:border-[var(--color-border-strong)]"
      >
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg
          border border-[var(--color-accent-border)] bg-[var(--color-accent-bg)]">
          <Plus size={15} className="text-[var(--color-accent-text)]" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-[var(--color-text-primary)]">New build</span>
          <span className="mt-0.5 block text-xs leading-snug text-[var(--color-text-secondary)]">
            A concept, some HTML, or a design reference — Build takes it to a running application
          </span>
        </span>
      </button>
    </li>
  )
}

function BuildCard({ run, project, onOpen }) {
  const phase = run.currentPhase ?? 'gate0'
  return (
    <li className="group rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-bg-glass)]
      transition-colors hover:border-[var(--color-border-strong)]">
      <button
        type="button"
        onClick={() => onOpen(run.id)}
        className="flex w-full items-start gap-3 p-3 text-left"
      >
        <span className="mt-0.5 shrink-0 rounded-lg bg-[var(--color-bg-glass)] p-2">
          <Hammer size={15} className="text-[var(--color-accent-soft)]" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-start gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--color-text-primary)]">
              {project?.name ?? 'Build'}
            </span>
            <StatusChip status={run.status} />
          </span>
          <span className="mt-1 block line-clamp-2 text-xs leading-snug text-[var(--color-text-secondary)]">
            {run.input?.concept || 'No concept recorded'}
          </span>
          <span className="mt-2 block text-xs text-[var(--color-text-quaternary)]">
            {PHASE_LABEL[phase] ?? phase} · {when(run.updatedAt)}
            {run.input?.stack ? ` · ${run.input.stack}` : ''}
          </span>
        </span>
      </button>
    </li>
  )
}

function ProjectsView({ onNew, onOpen }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    try {
      const [projects, runs] = await Promise.all([buildApi.listProjects(), buildApi.listRuns()])
      setData({ projects: projects.projects ?? [], runs: runs.runs ?? [] })
      setError(null)
    } catch (e) { setError(e) }
  }, [])

  useEffect(() => { void load() }, [load])

  if (error) return <Problem error={error} onRetry={load} />
  if (!data) return <Busy label="Reading your builds…" />

  return (
    <section aria-label="Builds">
      <h2 className="mb-2 text-xs font-semibold text-[var(--color-text-tertiary)]">Your builds</h2>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <NewBuildCard onNew={onNew} />
        {data.runs.map((run) => (
          <BuildCard
            key={run.id}
            run={run}
            project={data.projects.find((p) => p.id === run.projectId)}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </section>
  )
}

function IntakeView({ models, onStarted, onCancel }) {
  const [concept, setConcept] = useState('')
  const [stack, setStack] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      const slug = slugify(concept.split(/[.\n]/)[0] ?? 'build')
      let project
      try {
        project = (await buildApi.createProject(slug, slug.replace(/-/g, ' '))).project
      } catch (e) {
        // A slug collision is not a failure; reuse the project.
        const existing = (await buildApi.listProjects()).projects.find((p) => p.slug === slug)
        if (!existing) throw e
        project = existing
      }
      const { run } = await buildApi.startRun(project.id, {
        concept: concept.trim(),
        ...(stack.trim() ? { stack: stack.trim() } : {}),
      })
      onStarted(run.id)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 max-w-2xl">
      <CapabilityNotice models={models} />

      <Panel title="New build">
        <label className="block mb-4">
          <span className="block text-xs font-semibold text-[var(--color-text-tertiary)] mb-2">
            What are you building?
          </span>
          <textarea
            value={concept}
            onChange={(e) => setConcept(e.target.value)}
            rows={5}
            className="glass-input w-full text-sm"
            placeholder="A booking tool for an independent climbing gym. Members book induction sessions and belay tests; staff see who is in the building and which sessions are short of an instructor."
          />
          <span className="mt-1.5 block text-xs text-[var(--color-text-quaternary)] leading-relaxed">
            Say who uses it and what they are trying to do. Build scores this before it starts, and a
            one-line request usually comes back as &ldquo;this would be generic&rdquo; with suggestions.
          </span>
        </label>

        <label className="block mb-5">
          <span className="block text-xs font-semibold text-[var(--color-text-tertiary)] mb-2">
            Pin a stack <span className="normal-case font-normal">(optional)</span>
          </span>
          <input
            value={stack}
            onChange={(e) => setStack(e.target.value)}
            className="glass-input w-full text-sm"
            placeholder="vite-react"
          />
        </label>

        {error && <div className="mb-4"><Problem error={error} /></div>}

        <div className="flex gap-2">
          <Button variant="primary" onClick={start} disabled={busy || concept.trim().length < 10}>
            {busy ? 'Starting…' : 'Start the build'}
          </Button>
          <Button onClick={onCancel} disabled={busy}>Cancel</Button>
        </div>
      </Panel>

      {models && !models.warning && (
        <Panel title="Models">
          <ul className="space-y-1">
            {models.roles.map((r) => (
              <li key={r.role} className="flex items-center gap-2 text-xs">
                <Cpu size={11} className="text-[var(--color-text-quaternary)]" aria-hidden="true" />
                <span className="w-20 text-[var(--color-text-tertiary)]">{r.role}</span>
                <span className="font-mono text-[var(--color-text-secondary)]">{r.model}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  )
}

export default function BuildPage() {
  const [view, setView] = useState('projects')
  const [runId, setRunId] = useState(null)
  const [models, setModels] = useState(null)

  useEffect(() => {
    buildApi.models().then(setModels).catch(() => setModels(null))
  }, [])

  return (
    <section id="flow-code-build" aria-label="Build" className="p-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5
          text-[var(--color-text-primary)]">
          <Hammer size={20} className="text-[var(--color-accent-soft)]" aria-hidden="true" />
          Build
        </h1>
        <p className="mt-1 max-w-3xl text-xs text-[var(--color-text-tertiary)] leading-relaxed">
          Turn a concept, existing HTML or a design reference into a working application, in a sandboxed
          workspace on this machine. Build stops and asks before installing anything or running a command
          it does not recognise.
        </p>
        </div>
        {view === 'projects' && (
          <Button variant="primary" onClick={() => setView('intake')}>
            <Plus size={13} aria-hidden="true" /> New build
          </Button>
        )}
      </header>

      {view === 'projects' && (
        <div className="flex flex-col gap-4">
          <CapabilityNotice models={models} />
          <ProjectsView
            onNew={() => setView('intake')}
            onOpen={(id) => { setRunId(id); setView('run') }}
          />
        </div>
      )}

      {view === 'intake' && (
        <IntakeView
          models={models}
          onCancel={() => setView('projects')}
          onStarted={(id) => { setRunId(id); setView('run') }}
        />
      )}

      {view === 'run' && runId && (
        <RunView runId={runId} onBack={() => { setRunId(null); setView('projects') }} />
      )}
    </section>
  )
}

export { slugify, SectionLabel }

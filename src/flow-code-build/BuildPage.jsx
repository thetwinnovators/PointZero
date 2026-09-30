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
    <Panel
      title="Builds"
      action={<Button variant="primary" onClick={onNew}><Plus size={12} aria-hidden="true" /> New build</Button>}
      empty={data.runs.length === 0
        ? 'Nothing built yet. A build turns a concept, some HTML, or a design reference into a working application in a sandboxed workspace.'
        : null}
    >
      <ul className="space-y-2">
        {data.runs.map((run) => {
          const project = data.projects.find((p) => p.id === run.projectId)
          return (
            <li key={run.id}>
              <button
                onClick={() => onOpen(run.id)}
                className="w-full rounded-lg border border-[var(--color-border-subtle)] p-3 text-left
                  hover:border-[var(--color-border-default)] transition-colors"
              >
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[var(--color-text-primary)] truncate">
                      {project?.name ?? 'Build'}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--color-text-tertiary)] line-clamp-2 leading-relaxed">
                      {run.input?.concept || 'No concept recorded'}
                    </p>
                    <p className="mt-1 text-xs text-[var(--color-text-quaternary)]">
                      {run.currentPhase ?? '—'} · {when(run.updatedAt)}
                    </p>
                  </div>
                  <StatusChip status={run.status} />
                </div>
              </button>
            </li>
          )
        })}
      </ul>
    </Panel>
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
      <header className="mb-5">
        <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5 mb-1
          text-[var(--color-text-primary)]">
          <Hammer size={20} className="text-[var(--color-accent-soft)]" aria-hidden="true" />
          Build
        </h1>
        <p className="text-sm text-[var(--color-text-tertiary)] max-w-2xl">
          Turn a concept, existing HTML or a design reference into a working application, in a sandboxed
          workspace on this machine. Build stops and asks before installing anything or running a command
          it does not recognise.
        </p>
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

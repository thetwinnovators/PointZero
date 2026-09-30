/**
 * The run workspace (spec §9): phase timeline left, the current checkpoint or
 * activity centre, and the tabbed panels right.
 *
 * State comes from two places that have to agree: the run record, which is the
 * truth, and the event stream, which says when it changed. The stream is
 * treated as a notification rather than as data — every event that matters
 * triggers a re-read of the run. A UI that rebuilt its state from a stream it
 * might have joined late is a UI that is subtly wrong after a reconnect.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { ArrowLeft, Ban, RotateCw, Terminal, FolderTree, ShieldQuestion, Monitor } from 'lucide-react'
import { buildApi, subscribeToRun } from '../api.js'
import { Panel, Button, StatusChip, Busy, Problem, SectionLabel, when } from './shared.jsx'
import { GateHaltCard, DirectionPicker, ScreenshotReview, DoneReport } from './checkpoints.jsx'

const PHASE_LABEL = {
  gate0: 'Gate 0', research: 'Research', architecture: 'Architecture', design: 'Design',
  implementation: 'Implementation', critique: 'Critique', hardening: 'Hardening', done: 'Done',
}

const MAX_LOG_LINES = 400

export default function RunView({ runId, onBack }) {
  const [state, setState] = useState(null)
  const [error, setError] = useState(null)
  const [log, setLog] = useState([])
  const [tab, setTab] = useState('log')
  const [busy, setBusy] = useState(false)
  const [artifacts, setArtifacts] = useState({})
  const logRef = useRef(null)

  const reload = useCallback(async () => {
    try {
      const next = await buildApi.getRun(runId)
      setState(next)
      setError(null)
    } catch (e) {
      setError(e)
    }
  }, [runId])

  useEffect(() => { void reload() }, [reload])

  useEffect(() => {
    let abort = null
    let cancelled = false
    ;(async () => {
      try {
        abort = await subscribeToRun(runId, (event) => {
          if (cancelled) return
          if (event.type === 'log.line') {
            setLog((prev) => [...prev.slice(-MAX_LOG_LINES), event.line])
            return
          }
          if (event.type === 'snapshot') {
            setState((prev) => ({ ...(prev ?? {}), run: event.run, nodes: event.nodes, approvals: event.approvals }))
            return
          }
          // Everything else means the run changed; read it rather than guess.
          void reload()
        }, (e) => { if (!cancelled) setError(e) })
      } catch (e) {
        if (!cancelled) setError(e)
      }
    })()
    return () => { cancelled = true; abort?.() }
  }, [runId, reload])

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [log])

  // Checkpoint payloads live in the workspace, not the run record, so they are
  // fetched when the run says it is waiting on one.
  const run = state?.run
  const nodes = state?.nodes ?? []
  const approvals = state?.approvals ?? []
  const waitingOn = run?.status === 'awaiting_user' ? run.currentPhase : null

  useEffect(() => {
    if (!waitingOn) return
    const kind = waitingOn === 'gate0' ? 'gate0' : waitingOn === 'design' ? 'directions' : waitingOn === 'critique' ? 'critique' : null
    if (!kind || artifacts[kind]) return
    // The daemon serves these through the run record's artifact list; until the
    // file-serving route lands they are read from the node's evidence instead.
    setArtifacts((prev) => ({ ...prev, [kind]: null }))
  }, [waitingOn, artifacts])

  const decide = async (fn) => {
    setBusy(true)
    try { await fn(); await reload() } catch (e) { setError(e) } finally { setBusy(false) }
  }

  if (error && !state) return <Problem error={error} onRetry={reload} />
  if (!state) return <Busy label="Reading the run…" />

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center gap-3 flex-wrap">
        <Button onClick={onBack} ariaLabel="Back to projects">
          <ArrowLeft size={12} aria-hidden="true" /> Projects
        </Button>
        <h1 className="text-sm font-semibold text-[var(--color-text-primary)] flex-1 min-w-0 truncate">
          {run.input?.concept?.slice(0, 90) || 'Build'}
        </h1>
        <StatusChip status={run.status} />
        {run.status === 'running' && (
          <Button variant="danger" onClick={() => decide(() => buildApi.cancel(runId))} disabled={busy}>
            <Ban size={12} aria-hidden="true" /> Cancel
          </Button>
        )}
      </header>

      {run.error && <Problem error={run.error} />}

      <div className="grid gap-4 lg:grid-cols-[13rem_minmax(0,1fr)_22rem]">
        {/* ── Phase timeline ─────────────────────────────────────────── */}
        <nav aria-label="Build phases">
          <Panel title="Phases">
            <ol className="space-y-1">
              {nodes.map((node) => (
                <li key={node.phase}>
                  <div className="flex items-center gap-2 py-1">
                    <span className="flex-1 min-w-0 text-xs text-[var(--color-text-secondary)] truncate">
                      {PHASE_LABEL[node.phase] ?? node.phase}
                    </span>
                    <StatusChip status={node.status} />
                  </div>
                  {node.status === 'done' && node.evidence.length > 0 && (
                    <ul className="mb-1 ml-0 space-y-0.5">
                      {node.evidence.map((e) => (
                        <li key={e} className="text-xs text-[var(--color-text-quaternary)] leading-relaxed">{e}</li>
                      ))}
                    </ul>
                  )}
                  {node.status === 'blocked' && node.error && (
                    <p className="mb-1 text-xs text-[var(--color-danger)] leading-relaxed">{node.error}</p>
                  )}
                  {(node.status === 'done' || node.status === 'blocked') && (
                    <button
                      onClick={() => decide(() => buildApi.rerunPhase(runId, node.phase))}
                      disabled={busy}
                      className="text-xs text-[var(--color-text-quaternary)] hover:text-[var(--color-accent)] disabled:opacity-40"
                    >
                      <RotateCw size={10} className="inline" aria-hidden="true" /> Re-run this phase
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </Panel>
        </nav>

        {/* ── Centre: the checkpoint, or what is happening ────────────── */}
        <div className="min-w-0 flex flex-col gap-4">
          {waitingOn === 'gate0' && (
            <GateHaltCard
              gate={{ total: 0, scores: {}, critique: [nodes.find((n) => n.phase === 'gate0')?.error ?? 'Build stopped at the gate.'], upgrades: [] }}
              busy={busy}
              onDecide={(d) => decide(() => buildApi.gateDecision(runId, d))}
            />
          )}

          {waitingOn === 'design' && (
            <DirectionPicker
              directions={[]}
              busy={busy}
              onDecide={(d) => decide(() => buildApi.directionDecision(runId, d))}
            />
          )}

          {waitingOn === 'critique' && (
            <ScreenshotReview
              critique={{ rounds: [], final: null, outcome: { total: null, reason: nodes.find((n) => n.phase === 'critique')?.error ?? '' } }}
              busy={busy}
              onDecide={(d) => decide(() => buildApi.critiqueDecision(runId, d))}
            />
          )}

          {run.status === 'done' && <DoneReport report={nodes.find((n) => n.phase === 'done')?.evidence.join('\n') ?? 'Build complete.'} />}

          {run.status === 'running' && (
            <Panel title="Working" >
              <p className="text-sm text-[var(--color-text-secondary)]">
                {PHASE_LABEL[run.currentPhase] ?? run.currentPhase} is running. The log is on the right.
              </p>
            </Panel>
          )}
        </div>

        {/* ── Right: tabbed panels ───────────────────────────────────── */}
        <div className="min-w-0">
          <Panel
            title={null}
            action={null}
            className="h-full"
          >
            <div role="tablist" aria-label="Run panels" className="flex gap-1 mb-3">
              {[
                ['log', 'Log', Terminal],
                ['preview', 'Preview', Monitor],
                ['files', 'Files', FolderTree],
                ['approvals', `Approvals${approvals.length ? ` (${approvals.length})` : ''}`, ShieldQuestion],
              ].map(([id, label, Icon]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => setTab(id)}
                  className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs font-semibold transition-colors
                    ${tab === id
                      ? 'bg-[var(--color-accent-bg)] text-[var(--color-accent)]'
                      : 'text-[var(--color-text-quaternary)] hover:text-[var(--color-text-secondary)]'}`}
                >
                  <Icon size={11} aria-hidden="true" /> {label}
                </button>
              ))}
            </div>

            {tab === 'log' && (
              <div
                ref={logRef}
                className="h-80 overflow-y-auto rounded-lg bg-[var(--color-surface-inset)] p-3 font-mono text-xs leading-relaxed"
                role="log"
                aria-live="polite"
                aria-label="Build activity"
              >
                {log.length === 0
                  ? <p className="text-[var(--color-text-quaternary)]">Nothing yet. Activity appears here as the run works.</p>
                  : log.map((line, i) => (
                    <p key={`${i}-${line.slice(0, 12)}`} className="text-[var(--color-text-tertiary)] break-words">{line}</p>
                  ))}
              </div>
            )}

            {tab === 'preview' && (
              <div className="h-80 flex items-center justify-center rounded-lg bg-[var(--color-surface-inset)]">
                <p className="px-6 text-center text-xs text-[var(--color-text-quaternary)] leading-relaxed">
                  The preview appears once the build has a dev server running. It is served from the
                  sandboxed workspace on its own port.
                </p>
              </div>
            )}

            {tab === 'files' && (
              <div className="h-80 overflow-y-auto rounded-lg bg-[var(--color-surface-inset)] p-3">
                <SectionLabel>Artifacts</SectionLabel>
                {(state.artifacts ?? []).length === 0
                  ? <p className="text-xs text-[var(--color-text-quaternary)]">No files yet. Each phase writes its record here as it finishes.</p>
                  : (
                    <ul className="space-y-1">
                      {state.artifacts.map((a) => (
                        <li key={a.id} className="font-mono text-xs text-[var(--color-text-tertiary)] break-all">
                          {a.path}
                          <span className="text-[var(--color-text-quaternary)]"> · {a.phase}</span>
                        </li>
                      ))}
                    </ul>
                  )}
              </div>
            )}

            {tab === 'approvals' && (
              <div className="h-80 overflow-y-auto">
                {approvals.length === 0
                  ? <p className="text-xs text-[var(--color-text-quaternary)]">
                      Nothing waiting. Build asks before installing a dependency or running a command it does not
                      recognise; those requests appear here.
                    </p>
                  : (
                    <ul className="space-y-2">
                      {approvals.map((a) => (
                        <li key={a.id} className="rounded-lg border border-[var(--color-border-subtle)] p-3">
                          <p className="font-mono text-xs text-[var(--color-text-primary)] break-all">{a.action}</p>
                          <p className="mt-1 text-xs text-[var(--color-text-tertiary)] leading-relaxed">{a.reason}</p>
                          <p className="mt-1 text-xs text-[var(--color-text-quaternary)]">{when(a.createdAt)}</p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <Button variant="primary" disabled={busy} onClick={() => decide(() => buildApi.decideApproval(a.id, 'allowed_once'))}>
                              Allow once
                            </Button>
                            <Button disabled={busy} onClick={() => decide(() => buildApi.decideApproval(a.id, 'allowed_project'))}>
                              Allow for project
                            </Button>
                            <Button variant="danger" disabled={busy} onClick={() => decide(() => buildApi.decideApproval(a.id, 'denied'))}>
                              Deny
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  )
}

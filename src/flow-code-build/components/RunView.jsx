/**
 * The run workspace.
 *
 * Laid out like an editor rather than like a dashboard: a toolbar and a phase
 * strip across the top, the workspace files down the left, the work itself in
 * the middle, and a terminal panel along the bottom. Spec §9 describes a
 * three-column arrangement with the timeline on the left and tabs on the right;
 * this does the same job in the shape people already know, because a build is
 * somewhere you work rather than a report you read.
 *
 * State comes from two places that have to agree: the run record, which is the
 * truth, and the event stream, which says when it changed. The stream is a
 * notification, not data — anything that matters triggers a re-read. A UI that
 * rebuilt its state from a stream it might have joined late is a UI that is
 * quietly wrong after a reconnect.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import {
  ArrowLeft, Ban, RotateCw, Terminal, ShieldQuestion, FileCode2,
  ChevronRight, ChevronDown, CircleDot, Check, CircleSlash, Clock,
} from 'lucide-react'
import { buildApi, subscribeToRun } from '../api.js'
import { Panel, Button, Busy, Problem, when } from './shared.jsx'
import { GateHaltCard, DirectionPicker, ScreenshotReview, DoneReport } from './checkpoints.jsx'
import '../tokens.extensions.css'

const PHASE_LABEL = {
  gate0: 'Gate 0', research: 'Research', architecture: 'Architecture', design: 'Design',
  implementation: 'Implementation', critique: 'Critique', hardening: 'Hardening', done: 'Done',
}

/** The file each checkpoint needs in order to be answerable. */
const CHECKPOINT_FILE = {
  gate0: '.flow/build/gate0.json',
  design: '.flow/build/directions.json',
  critique: '.flow/build/critique.json',
}

const MAX_LOG_LINES = 500

const PHASE_ICON = {
  done: Check,
  running: CircleDot,
  awaiting_user: Clock,
  blocked: CircleSlash,
}

/** The phase strip — a build's progress, the way a toolbar shows it. */
function PhaseStrip({ nodes, current }) {
  return (
    <ol className="flex items-center gap-1 overflow-x-auto py-1" aria-label="Build phases">
      {nodes.map((node) => {
        const Icon = PHASE_ICON[node.status] ?? null
        const active = node.phase === current
        const tone = node.status === 'done'
          ? 'text-[var(--color-success)]'
          : node.status === 'blocked'
            ? 'text-[var(--color-danger)]'
            : node.status === 'awaiting_user'
              ? 'text-[var(--color-info)]'
              : node.status === 'running'
                ? 'text-[var(--color-accent-text)]'
                : 'text-[var(--color-text-quaternary)]'
        return (
          <li key={node.phase} className="flex items-center gap-1 shrink-0">
            <span
              className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs font-semibold ${tone}
                ${active ? 'bg-[var(--color-surface-active)]' : ''}`}
              title={node.error ?? node.evidence.join(' · ')}
            >
              {Icon ? <Icon size={11} aria-hidden="true" /> : <span className="w-3" aria-hidden="true" />}
              {PHASE_LABEL[node.phase] ?? node.phase}
            </span>
            <ChevronRight size={11} className="text-[var(--color-border-strong)] last:hidden" aria-hidden="true" />
          </li>
        )
      })}
    </ol>
  )
}

/**
 * What the run is waiting for, directly above the thing it is waiting with.
 *
 * A chip in the corner reading "waiting for you" is true and useless: it does
 * not say for what, and it sits nowhere near the control that answers it. This
 * says what stopped and what happens next, immediately above the choice.
 */
function NeedsYou({ phase, node, hasData }) {
  // Before the phase's own file is in hand, the banner must not describe what
  // is in it. "Three directions are ready" over an empty panel is worse than
  // saying nothing, because it sends the reader looking for something.
  if (!hasData) {
    return (
      <div className="rounded-xl border border-[var(--color-info-border)] bg-[var(--color-info-bg)] px-4 py-3" role="status">
        <p className="text-sm font-semibold text-[var(--color-text-primary)]">
          Your turn — {PHASE_LABEL[phase] ?? phase}
        </p>
        <p className="mt-0.5 text-xs text-[var(--color-text-secondary)] leading-relaxed">
          The run is parked here and needs you to start it again.
        </p>
      </div>
    )
  }

  const ask = {
    gate0: {
      what: 'Build scored this as likely to come out generic, and stopped before writing anything.',
      next: 'Take one of its suggestions, give it a different direction, or tell it to go ahead as-is.',
    },
    design: {
      what: 'Three design directions are ready.',
      next: 'Pick one to build with, or ask for three more. Nothing is written until you choose.',
    },
    critique: {
      what: 'The design review finished below the bar.',
      next: 'Look at the screenshots and the scores, then keep iterating, give it a direction, or accept it.',
    },
  }[phase] ?? {
    what: 'The run has gone as far as it can on its own.',
    next: 'Nothing is lost — every finished phase and its record are intact.',
  }

  return (
    <div className="rounded-xl border border-[var(--color-info-border)] bg-[var(--color-info-bg)] px-4 py-3" role="status">
      <p className="text-sm font-semibold text-[var(--color-text-primary)]">
        Your turn — {PHASE_LABEL[phase] ?? phase}
      </p>
      <p className="mt-0.5 text-xs text-[var(--color-text-secondary)] leading-relaxed">
        {ask.what} {ask.next}
      </p>
      {node?.error && (
        <p className="mt-1 text-xs text-[var(--color-text-tertiary)] leading-relaxed">{node.error}</p>
      )}
    </div>
  )
}

/** The workspace explorer: what each phase has written so far. */
function Explorer({ artifacts, nodes, selected, onSelect }) {
  const [openPhases, setOpenPhases] = useState(() => new Set(nodes.map((n) => n.phase)))
  const byPhase = new Map()
  for (const a of artifacts) {
    if (!byPhase.has(a.phase)) byPhase.set(a.phase, [])
    byPhase.get(a.phase).push(a)
  }

  if (artifacts.length === 0) {
    return (
      <p className="px-2 py-3 text-xs text-[var(--color-text-quaternary)] leading-relaxed">
        No files yet. Each phase writes its record here as it finishes.
      </p>
    )
  }

  return (
    <ul className="py-1">
      {[...byPhase.entries()].map(([phase, files]) => {
        const open = openPhases.has(phase)
        return (
          <li key={phase}>
            <button
              onClick={() => setOpenPhases((prev) => {
                const next = new Set(prev)
                if (next.has(phase)) next.delete(phase); else next.add(phase)
                return next
              })}
              aria-expanded={open}
              className="flex w-full items-center gap-1 px-2 py-1 text-xs font-semibold
                text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]"
            >
              {open
                ? <ChevronDown size={11} aria-hidden="true" />
                : <ChevronRight size={11} aria-hidden="true" />}
              {PHASE_LABEL[phase] ?? phase}
            </button>
            {open && (
              <ul>
                {files.map((f) => (
                  <li key={f.id}>
                    <button
                      onClick={() => onSelect(f.path)}
                      className={`flex w-full items-center gap-1.5 py-1 pl-6 pr-2 text-left font-mono text-xs
                        ${selected === f.path
                          ? 'bg-[var(--color-surface-active)] text-[var(--color-text-primary)]'
                          : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]'}`}
                    >
                      <FileCode2 size={11} className="shrink-0" aria-hidden="true" />
                      <span className="truncate">{f.path.split('/').pop()}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export default function RunView({ runId, onBack }) {
  const [state, setState] = useState(null)
  const [error, setError] = useState(null)
  const [log, setLog] = useState([])
  const [panelTab, setPanelTab] = useState('log')
  const [busy, setBusy] = useState(false)
  const [checkpoint, setCheckpoint] = useState({ status: 'idle' })
  const [openFile, setOpenFile] = useState(null)
  const logRef = useRef(null)

  const reload = useCallback(async () => {
    try {
      setState(await buildApi.getRun(runId))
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

  const run = state?.run
  const nodes = state?.nodes ?? []
  const approvals = state?.approvals ?? []
  const artifacts = state?.artifacts ?? []
  const waitingOn = run?.status === 'awaiting_user' ? run.currentPhase : null

  // The checkpoint's own file, read only when the run is actually waiting on it.
  useEffect(() => {
    const file = waitingOn ? CHECKPOINT_FILE[waitingOn] : null
    if (!file) { setCheckpoint({ status: 'idle' }); return undefined }
    let cancelled = false
    setCheckpoint({ status: 'loading' })
    buildApi.getArtifact(runId, file)
      .then(({ content }) => { if (!cancelled) setCheckpoint({ status: 'ready', data: JSON.parse(content) }) })
      .catch((e) => { if (!cancelled) setCheckpoint({ status: 'error', error: e }) })
    return () => { cancelled = true }
  }, [runId, waitingOn])

  useEffect(() => {
    if (!openFile) return undefined
    let cancelled = false
    setState((prev) => ({ ...prev, fileContent: null }))
    buildApi.getArtifact(runId, openFile)
      .then(({ content }) => { if (!cancelled) setState((prev) => ({ ...prev, fileContent: content })) })
      .catch((e) => { if (!cancelled) setState((prev) => ({ ...prev, fileContent: `Could not read ${openFile}: ${e.message}` })) })
    return () => { cancelled = true }
  }, [runId, openFile])

  const decide = async (fn) => {
    setBusy(true)
    try { await fn(); setOpenFile(null); await reload() } catch (e) { setError(e) } finally { setBusy(false) }
  }

  if (error && !state) return <Problem error={error} onRetry={reload} />
  if (!state) return <Busy label="Reading the run…" />

  const approvalsBadge = approvals.length ? ` (${approvals.length})` : ''

  return (
    <div className="flex flex-col gap-3">
      {/* ── Toolbar ──────────────────────────────────────────────────── */}
      <header className="flex items-center gap-3 flex-wrap">
        <Button onClick={onBack} ariaLabel="Back to projects">
          <ArrowLeft size={12} aria-hidden="true" /> Projects
        </Button>
        <h1 className="text-sm font-semibold text-[var(--color-text-primary)] flex-1 min-w-0 truncate">
          {run.input?.concept?.slice(0, 90) || 'Build'}
        </h1>
        {run.status === 'running' && (
          <Button variant="danger" onClick={() => decide(() => buildApi.cancel(runId))} disabled={busy}>
            <Ban size={12} aria-hidden="true" /> Cancel
          </Button>
        )}
      </header>

      {/* ── Phase strip ──────────────────────────────────────────────── */}
      <div className="glass-panel flex items-center gap-3 rounded-xl px-3 py-1.5">
        <div className="min-w-0 flex-1">
          <PhaseStrip nodes={nodes} current={run.currentPhase} />
        </div>
        {/*
          Re-running a phase is a normal thing to want and used to live beside
          each one in the old layout. Scoped to the current phase rather than
          offered on all eight, because re-running an earlier one invalidates
          everything after it and that should be a deliberate act, not a
          mis-click in a toolbar.
        */}
        {run.currentPhase && run.status !== 'running' && (
          <Button
            onClick={() => decide(() => buildApi.rerunPhase(runId, run.currentPhase))}
            disabled={busy}
            size="sm"
            ariaLabel={`Re-run the ${PHASE_LABEL[run.currentPhase] ?? run.currentPhase} phase`}
          >
            <RotateCw size={12} aria-hidden="true" /> Re-run {PHASE_LABEL[run.currentPhase] ?? run.currentPhase}
          </Button>
        )}
      </div>

      {run.error && <Problem error={run.error} />}

      {/* ── Explorer | work ──────────────────────────────────────────── */}
      <div className="grid gap-3 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="glass-panel rounded-xl overflow-hidden" aria-label="Workspace files">
          <p className="border-b border-[var(--color-border-subtle)] px-3 py-2 text-xs font-semibold text-[var(--color-text-tertiary)]">
            Workspace
          </p>
          <div className="max-h-96 overflow-y-auto">
            <Explorer artifacts={artifacts} nodes={nodes} selected={openFile} onSelect={setOpenFile} />
          </div>
        </aside>

        <main className="min-w-0 flex flex-col gap-3">
          {waitingOn && (
            <NeedsYou
              phase={waitingOn}
              node={nodes.find((n) => n.phase === waitingOn)}
              hasData={checkpoint.status === 'ready'}
            />
          )}

          {waitingOn && checkpoint.status === 'loading' && <Busy label="Reading what it produced…" />}

          {/*
            The file is missing rather than unreadable in the common case: a run
            parked by an older build of FlowAgent, before this phase had a
            handler. Running the phase is the whole fix, so the button is here
            rather than somewhere the user has to go looking for it.
          */}
          {waitingOn && checkpoint.status === 'error' && (
            <Panel title={`${PHASE_LABEL[waitingOn] ?? waitingOn} has not produced anything yet`}>
              <p className="mb-3 text-sm text-[var(--color-text-secondary)] leading-relaxed">
                This run stopped here before {PHASE_LABEL[waitingOn] ?? waitingOn} could run — usually because it
                was started by a version of FlowAgent that did not have this phase. Everything before it is
                intact; running it now picks up from there.
              </p>
              <p className="mb-3 text-xs text-[var(--color-text-quaternary)] font-mono break-all">
                {checkpoint.error?.message ?? 'file not found'}
              </p>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => decide(() => buildApi.rerunPhase(runId, waitingOn))}
              >
                <RotateCw size={12} aria-hidden="true" /> Run {PHASE_LABEL[waitingOn] ?? waitingOn} now
              </Button>
            </Panel>
          )}

          {waitingOn === 'gate0' && checkpoint.status === 'ready' && (
            <GateHaltCard
              gate={checkpoint.data}
              busy={busy}
              onDecide={(d) => decide(() => buildApi.gateDecision(runId, d))}
            />
          )}

          {waitingOn === 'design' && checkpoint.status === 'ready' && (
            <DirectionPicker
              directions={checkpoint.data.directions ?? []}
              busy={busy}
              onDecide={(d) => decide(() => buildApi.directionDecision(runId, d))}
            />
          )}

          {waitingOn === 'critique' && checkpoint.status === 'ready' && (
            <ScreenshotReview
              critique={checkpoint.data}
              busy={busy}
              onDecide={(d) => decide(() => buildApi.critiqueDecision(runId, d))}
            />
          )}

          {waitingOn && !CHECKPOINT_FILE[waitingOn] && (
            <Panel title={`${PHASE_LABEL[waitingOn] ?? waitingOn} is not built yet`}>
              <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
                Everything up to here is done. This phase arrives in a later version of FlowAgent — the
                run is parked rather than failed, and its record is intact.
              </p>
            </Panel>
          )}

          {run.status === 'blocked' && (
            <Panel title={`${PHASE_LABEL[run.currentPhase] ?? run.currentPhase} could not finish`}>
              <p className="mb-3 text-sm text-[var(--color-text-secondary)] leading-relaxed">
                {run.error ?? 'No reason was recorded.'}
              </p>
              <Button onClick={() => decide(() => buildApi.rerunPhase(runId, run.currentPhase))} disabled={busy}>
                <RotateCw size={12} aria-hidden="true" /> Try this phase again
              </Button>
            </Panel>
          )}

          {run.status === 'running' && (
            <Panel title="Working">
              <p className="text-sm text-[var(--color-text-secondary)]">
                {PHASE_LABEL[run.currentPhase] ?? run.currentPhase} is running. The terminal below shows what it is doing.
              </p>
            </Panel>
          )}

          {run.status === 'done' && (
            <DoneReport report={nodes.find((n) => n.phase === 'done')?.evidence.join('\n') ?? 'Build complete.'} />
          )}

          {openFile && (
            <Panel
              title={openFile}
              action={<Button onClick={() => setOpenFile(null)} ariaLabel="Close file">Close</Button>}
            >
              {state.fileContent == null
                ? <Busy label="Opening…" />
                : (
                  <pre className="max-h-96 overflow-auto font-mono text-xs leading-relaxed
                    text-[var(--color-text-secondary)] whitespace-pre-wrap">
                    {state.fileContent}
                  </pre>
                )}
            </Panel>
          )}
        </main>
      </div>

      {/* ── Terminal panel ───────────────────────────────────────────── */}
      <section className="glass-panel rounded-xl overflow-hidden" aria-label="Build output">
        <div role="tablist" aria-label="Output panels" className="flex gap-1 border-b border-[var(--color-border-subtle)] px-2 py-1.5">
          {[['log', 'Terminal', Terminal], ['approvals', `Approvals${approvalsBadge}`, ShieldQuestion]].map(([id, label, Icon]) => (
            <button
              key={id}
              role="tab"
              aria-selected={panelTab === id}
              onClick={() => setPanelTab(id)}
              className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs font-semibold transition-colors
                ${panelTab === id
                  ? 'bg-[var(--color-accent-bg)] text-[var(--color-accent-text)]'
                  : 'text-[var(--color-text-quaternary)] hover:text-[var(--color-text-secondary)]'}`}
            >
              <Icon size={11} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>

        {panelTab === 'log' && (
          <div
            ref={logRef}
            className="h-56 overflow-y-auto bg-[var(--terminal-bg)] p-3 font-mono text-xs leading-relaxed"
            role="log"
            aria-live="polite"
            aria-label="Build activity"
          >
            {log.length === 0
              ? <p className="text-[var(--color-text-quaternary)]">Nothing yet. Activity appears here as the run works.</p>
              : log.map((line, i) => (
                <p key={`${i}-${line.slice(0, 12)}`} className="text-[var(--terminal-fg)] break-words">{line}</p>
              ))}
          </div>
        )}

        {panelTab === 'approvals' && (
          <div className="h-56 overflow-y-auto p-3">
            {approvals.length === 0
              ? (
                <p className="text-xs text-[var(--color-text-quaternary)] leading-relaxed">
                  Nothing waiting. Build asks before installing a dependency or running a command it does not
                  recognise, and those requests appear here.
                </p>
              )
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
      </section>
    </div>
  )
}

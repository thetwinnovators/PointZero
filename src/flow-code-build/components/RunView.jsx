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

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import {
  Ban, RotateCw, Terminal, ShieldQuestion, FileCode2, FolderTree, Sparkles,
  ChevronRight, ChevronDown, CircleDot, Check, CircleSlash, Clock, Pencil, Monitor, Loader2,
  Activity,
} from 'lucide-react'
import { buildApi, subscribeToRun } from '../api.js'
import { Panel, Button, Busy, Problem, Tabs, when } from './shared.jsx'
import { GateHaltCard, DirectionPicker, ScreenshotReview, DoneReport } from './checkpoints.jsx'
import ChatPanel from './ChatPanel.jsx'
import PreviewPanel from './PreviewPanel.jsx'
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

/**
 * One event, as a line in the timeline — or null if it belongs elsewhere.
 *
 * The timeline is what happened, in order, with a tone that says how it went.
 * Everything that changes the state of the run appears here; the terminal
 * beside it carries only what commands printed.
 */
function activityEntryFor(event) {
  const base = { at: event.at, key: `${event.at}-${event.type}` }
  switch (event.type) {
    case 'log.line':
      return { ...base, tone: 'muted', text: event.line }
    case 'command.started':
      return {
        ...base,
        tone: 'running',
        text: `$ ${event.command}`,
        note: event.decision === 'approved' ? 'approved' : null,
      }
    case 'command.awaiting_approval':
      return { ...base, tone: 'waiting', text: `Waiting for you: ${event.command}`, note: event.reason }
    case 'command.completed':
      return { ...base, tone: 'ok', text: `${event.command} — done in ${formatMs(event.ms)}` }
    case 'command.failed':
      return { ...base, tone: 'bad', text: `${event.command} — exited ${event.exitCode} after ${formatMs(event.ms)}` }
    case 'command.timed_out':
      return { ...base, tone: 'bad', text: `${event.command} — timed out after ${formatMs(event.ms)}` }
    case 'command.cancelled':
      return { ...base, tone: 'waiting', text: `${event.command} — cancelled` }
    case 'command.retry':
      return { ...base, tone: 'waiting', text: `${event.command} — attempt ${event.attempt}` }
    case 'command.blocked':
      return {
        ...base,
        tone: 'bad',
        text: `Stopped: ${event.command} failed ${event.attempts} times with the same error`,
        note: event.recommendation,
      }
    case 'phase.started':
      return { ...base, tone: 'running', text: `${PHASE_LABEL[event.phase] ?? event.phase} started` }
    case 'phase.completed':
      return { ...base, tone: 'ok', text: `${PHASE_LABEL[event.phase] ?? event.phase} done` }
    case 'phase.blocked':
      return { ...base, tone: 'bad', text: `${PHASE_LABEL[event.phase] ?? event.phase} blocked — ${event.reason}` }
    default:
      return null
  }
}

const formatMs = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`)

const ACTIVITY_TONE = {
  muted: 'text-[var(--color-text-tertiary)]',
  running: 'text-[var(--color-accent-text)]',
  waiting: 'text-[var(--color-warning)]',
  ok: 'text-[var(--color-success)]',
  bad: 'text-[var(--color-danger)]',
}

/**
 * Why a run stopped, and what state it left the workspace in.
 *
 * The second half is the part worth building a component for. "Blocked" on its
 * own sends somebody to look through a folder wondering what is half-finished;
 * what they actually need to know is whether anything was written, and whether
 * anything has checked it. An unverified change is not a broken one, and
 * saying which is which is the difference between resuming and starting again.
 */
function BlockedReport({ blocks }) {
  return (
    <div className="mb-3 space-y-3 font-sans">
      {blocks.map((block) => (
        <div
          key={block.id}
          className="rounded-lg border border-[var(--color-danger-border)]
            bg-[var(--color-danger-bg)] p-3"
        >
          <p className="text-xs font-semibold text-[var(--color-danger)]">
            Stopped after {block.attempts} attempts at the same error
          </p>

          <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap rounded
            bg-[var(--terminal-bg)] p-2 font-mono text-[11px] text-[var(--color-text-secondary)]">
            {block.rootError}
          </pre>

          <p className="mt-2 text-xs text-[var(--color-text-secondary)]">{block.recommendation}</p>

          {block.commands?.length > 0 && (
            <ul className="mt-2 space-y-0.5 font-mono text-[11px] text-[var(--color-text-tertiary)]">
              {block.commands.map((c, i) => (
                <li key={`${block.id}-cmd-${i}`}>
                  $ {c.command} {c.argv?.join(' ')} <span className="opacity-60">→ exit {c.exitCode}</span>
                </li>
              ))}
            </ul>
          )}

          {/* The question somebody actually has when they find this. */}
          <div className="mt-3 rounded border border-[var(--color-border-subtle)] p-2">
            <p className="text-xs font-semibold text-[var(--color-text-primary)]">
              {block.rollback?.safeToResume ? 'Safe to resume' : 'Needs attention before resuming'}
              {block.rollback?.unverifiedChanges ? ' — with unverified changes' : ''}
            </p>
            <p className="mt-1 text-xs text-[var(--color-text-tertiary)]">{block.rollback?.because}</p>
            {block.files?.length > 0 && (
              <p className="mt-1 text-[11px] text-[var(--color-text-quaternary)]">
                {block.files.length} file{block.files.length === 1 ? '' : 's'} changed by this run:{' '}
                <span className="font-mono">{block.files.slice(0, 6).map((f) => f.path).join(', ')}</span>
                {block.files.length > 6 ? ` and ${block.files.length - 6} more` : ''}
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Below this the workspace stops shrinking and the page scrolls instead. */
const MIN_WORKSPACE_H = 360

/** h:mm:ss, or m:ss while it is still short enough to read at a glance. */
function clock(seconds) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const pad = (n) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/**
 * What "still working" looks like when there is no percentage to show.
 *
 * A phase runs for as long as the model needs it to, so there is no completion
 * fraction to report — only whether it is still moving. A determinate bar here
 * would be a number the UI invented. So: a sweep that says *moving*, a clock
 * that says how long it has been saying it, and the last line of output that
 * says what it is doing. Every part is read from the run.
 */
function RunningNow({ label, since, lastLine, waiting = 0 }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [])

  const started = since ? new Date(since).getTime() : null
  const elapsed = started && !Number.isNaN(started)
    ? Math.max(0, Math.floor((now - started) / 1000))
    : null

  // Stopped on a question is not progress, and must not be drawn as progress.
  if (waiting > 0) {
    return (
      <div className="space-y-3" role="status" aria-live="polite">
        <div className="flex items-center gap-2">
          <ShieldQuestion size={14} className="text-[var(--color-warning)]" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm text-[var(--color-text-primary)]">
            {label} has stopped to ask you something.
          </p>
          {elapsed != null && (
            <span className="font-mono text-xs tabular-nums text-[var(--color-text-quaternary)]">
              {clock(elapsed)}
            </span>
          )}
        </div>
        <p className="text-sm leading-relaxed text-[var(--color-text-secondary)]">
          {waiting === 1 ? 'One request is' : `${waiting} requests are`} waiting in
          {' '}<strong className="font-semibold text-[var(--color-text-primary)]">Approvals</strong>, below.
          Nothing else happens until {waiting === 1 ? 'it is' : 'they are'} answered.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-3" role="status" aria-live="polite">
      <div className="flex items-center gap-2">
        <Loader2 size={14} className="animate-spin text-[var(--color-accent-text)]" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-sm text-[var(--color-text-secondary)]">
          {label} is running.
        </p>
        {elapsed != null && (
          <span className="font-mono text-xs tabular-nums text-[var(--color-text-quaternary)]">
            {clock(elapsed)}
          </span>
        )}
      </div>

      <div className="fcb-progress" aria-hidden="true" />

      <p className="truncate font-mono text-xs text-[var(--color-text-quaternary)]">
        {lastLine ? `› ${lastLine}` : 'Waiting for the first line of output…'}
      </p>
    </div>
  )
}

const PHASE_ICON = {
  done: Check,
  running: CircleDot,
  awaiting_user: Clock,
  blocked: CircleSlash,
}

/**
 * A question the build has stopped to ask.
 *
 * Rendered in the terminal stream as well as on its own tab, from one
 * definition, because two copies of a control that grants permission is two
 * chances for them to drift into offering different things.
 */
/**
 * The next step, when Build knows it exactly.
 *
 * A blocked run used to say "everything it built is still there, ask for the
 * next change" over an empty box — and somebody reasonably pasted that sentence
 * back in as their instruction, which is not one, so the model talked and wrote
 * nothing.
 *
 * Build already knew the answer: six package names the import check read out of
 * the source, and the dev script the startability check read out of
 * package.json. That is written to blockers.json as data rather than prose, and
 * offered here as a message that can be sent as it stands.
 *
 * Only what a deterministic check found is ever offered. A proposed next step
 * that is sometimes invented is worse than an empty box, because then the real
 * ones stop being read.
 */
function NextStep({ runId, onSend }) {
  const [blockers, setBlockers] = useState(null)

  useEffect(() => {
    let alive = true
    buildApi.getArtifact(runId, '.flow/build/blockers.json')
      .then((res) => {
        if (!alive) return
        const raw = typeof res?.content === 'string' ? JSON.parse(res.content) : res?.content
        setBlockers(raw ?? null)
      })
      // No file means no machine-readable blockers, which is a normal state
      // and not worth a message of its own.
      .catch(() => { if (alive) setBlockers(null) })
    return () => { alive = false }
  }, [runId])

  const suggestion = blockers?.suggestedFix
  if (!suggestion) return null

  const missing = blockers?.imports?.missing ?? []

  return (
    <div className="rounded-xl border border-[var(--color-accent-border)] bg-[var(--color-accent-bg)] p-4">
      <p className="text-sm font-semibold text-[var(--color-text-primary)]">What needs to happen next</p>

      {missing.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {missing.map((m) => (
            <li key={m.pkg} className="font-mono text-xs text-[var(--color-text-secondary)]">
              {m.pkg} <span className="text-[var(--color-text-quaternary)]">— imported by {m.file}, never declared</span>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 whitespace-pre-wrap text-xs leading-relaxed text-[var(--color-text-secondary)]">
        {suggestion}
      </p>

      <div className="mt-3">
        <Button variant="accent" size="lg" onClick={() => onSend(suggestion)}>
          <Sparkles size={14} aria-hidden="true" /> Send this to Iterate
        </Button>
      </div>
    </div>
  )
}

function ApprovalCard({ approval, busy, onDecide }) {
  return (
    <li className="rounded-lg border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-3">
      <p className="font-mono text-xs text-[var(--color-text-primary)] break-all">{approval.action}</p>
      <p className="mt-1 text-xs text-[var(--color-text-tertiary)] leading-relaxed">{approval.reason}</p>
      <p className="mt-1 text-xs text-[var(--color-text-quaternary)]">{when(approval.createdAt)}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Button variant="primary" disabled={busy} onClick={() => onDecide('allowed_once')}>Allow once</Button>
        <Button disabled={busy} onClick={() => onDecide('allowed_project')}>Allow for project</Button>
        <Button variant="danger" disabled={busy} onClick={() => onDecide('denied')}>Deny</Button>
      </div>
    </li>
  )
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
              {/* The running phase is the one thing on the strip that is still
                  changing, so it is the one thing that moves. */}
              {Icon
                ? <Icon size={11} className={node.status === 'running' ? 'animate-pulse' : ''} aria-hidden="true" />
                : <span className="w-3" aria-hidden="true" />}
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

/**
 * The build's name, editable in place.
 *
 * It was showing the first sentence of the concept, so a run was called
 * "a booking tool." — which is not a name, and is not findable in a list of
 * twelve. The name belongs to the person, not to the request.
 */
function RunTitle({ projectId, name, onRenamed }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)

  useEffect(() => { setDraft(name) }, [name])

  const commit = async () => {
    setEditing(false)
    const next = draft.trim()
    if (!next || next === name) { setDraft(name); return }
    try {
      await buildApi.renameProject(projectId, next)
      onRenamed(next)
    } catch {
      setDraft(name) // the rename did not happen, so the title should not claim it did
    }
  }

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void commit()
          if (e.key === 'Escape') { setDraft(name); setEditing(false) }
        }}
        aria-label="Build name"
        className="glass-input min-w-0 flex-1 text-2xl font-semibold tracking-tight"
      />
    )
  }

  return (
    <button
      onClick={() => setEditing(true)}
      className="group flex min-w-0 flex-1 items-center gap-1.5 text-left"
      aria-label={`Rename this build, currently ${name}`}
    >
      <span className="min-w-0 truncate text-2xl font-semibold tracking-tight text-[var(--color-text-primary)]">
        {name}
      </span>
      <Pencil
        size={13}
        className="shrink-0 text-[var(--color-text-quaternary)] opacity-0 transition-opacity group-hover:opacity-100"
        aria-hidden="true"
      />
    </button>
  )
}

export default function RunView({ runId }) {
  const [state, setState] = useState(null)
  const [error, setError] = useState(null)
  /*
   * ── Two streams, because they answer two questions ──────────────────────
   *
   * They used to be one. `log.line` carries what a phase *says* it is doing,
   * and it was the only thing the terminal showed — so the panel read as a
   * tidy row of ticks while four installs were failing underneath it. The
   * narration said the dependencies were installed and nothing could
   * contradict it, because the part that knew had nowhere to speak.
   *
   * `output` is what commands actually printed, and nothing else goes in it.
   * `activity` is the record of what happened and when: a command starting,
   * a question waiting, a failure, a cancellation, a block.
   */
  const [output, setOutput] = useState([])
  const [activity, setActivity] = useState([])
  const [panelTab, setPanelTab] = useState('output')
  const [sideTab, setSideTab] = useState('files')
  const [pendingPrompt, setPendingPrompt] = useState(null)

  /*
   * Which side panel opens on arrival.
   *
   * A run that is working is one you watch — the files appearing are the
   * interesting thing. A run that has stopped, finished or been cancelled is
   * one you continue by asking, and making someone find the conversation
   * behind a tab makes the dead end look deader than it is.
   *
   * Decided once, on first load, so it never overrules a tab the user picked.
   */
  const sideChosen = useRef(false)
  const runStatus = state?.run?.status
  useEffect(() => {
    if (sideChosen.current || !runStatus) return
    sideChosen.current = true
    if (runStatus === 'blocked' || runStatus === 'cancelled' || runStatus === 'done') setSideTab('chat')
  }, [runStatus])

  /** Show the conversation and put the cursor where the next sentence goes. */
  const openIterate = useCallback(() => {
    setSideTab('chat')
    // After the panel has rendered; focusing a box that is not there yet does
    // nothing and looks like the button is dead.
    setTimeout(() => document.getElementById('build-chat-input')?.focus(), 60)
  }, [])

  /*
   * A pending approval is the build asking a question and stopping until it is
   * answered. It used to sit behind an unselected tab, so the run looked like
   * it was working while it was in fact waiting on the person watching it —
   * which was answered for a while by yanking that tab to the front. It now
   * renders in the terminal stream instead, where the watching happens, so
   * nothing needs to be yanked anywhere.
   */
  const waiting = state?.approvals?.length ?? 0


  /*
   * The workspace is a workspace, not a document.
   *
   * Left to grow, the columns push the page past the bottom of the window and
   * the thing you type into ends up below the fold — you scroll the whole page
   * to reach a composer that should always have been in front of you. So the
   * row takes exactly what the window has left and each column scrolls inside
   * itself.
   *
   * Measured rather than guessed: what sits above it is a page header, a run
   * header and a phase strip, any of which wraps at a narrow width. A constant
   * would be right at one size and wrong at every other.
   */
  const workspaceRef = useRef(null)
  const [workspaceH, setWorkspaceH] = useState(null)
  // `ready` is in the deps because the measured element renders after this
  // component's early return: on the very first pass the ref is still null, and
  // an effect with empty deps would never look again.
  const ready = state != null
  useLayoutEffect(() => {
    const el = workspaceRef.current
    if (!el) return undefined
    // The bottom that matters is the app's own scrolling region, not the
    // window: FlowAgent's shell puts the page inside one, with a footer below
    // it. Measuring against the window put the last inch of the workspace
    // behind that footer.
    const scrollHost = () => {
      let node = el.parentElement
      while (node) {
        const overflow = getComputedStyle(node).overflowY
        if (overflow === 'auto' || overflow === 'scroll') return node
        node = node.parentElement
      }
      return null
    }
    const measure = () => {
      const { top } = el.getBoundingClientRect()
      const host = scrollHost()
      const bottom = host ? host.getBoundingClientRect().bottom : window.innerHeight
      // 24px is the page's own bottom padding.
      const next = Math.max(MIN_WORKSPACE_H, Math.round(bottom - top - 24))
      // A tolerance, because this reads a box whose height it also sets:
      // the header above can wrap, which moves `top` and corrects the height,
      // which changes the page height again. Converging, but it should settle
      // rather than chase a sub-pixel.
      setWorkspaceH((prev) => (prev != null && Math.abs(prev - next) < 2 ? prev : next))
    }
    measure()
    window.addEventListener('resize', measure)

    // The shell's scrolling region, for window and chrome changes; and the run
    // view itself, for the header and phase strip growing a line.
    const observer = new ResizeObserver(measure)
    const host = scrollHost()
    if (host) observer.observe(host)
    if (el.parentElement) observer.observe(el.parentElement)

    return () => { window.removeEventListener('resize', measure); observer.disconnect() }
  }, [ready])
  const [busy, setBusy] = useState(false)
  const [checkpoint, setCheckpoint] = useState({ status: 'idle' })
  const [openFile, setOpenFile] = useState(null)
  const [mainTab, setMainTab] = useState('work')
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
        /*
         * ── Closing a stream that opened after we stopped caring ──────────
         *
         * `abort` used to be assigned only once this await resolved, so a
         * cleanup running in the gap found it null, set `cancelled`, and left
         * the connection to open unattended with nothing holding a handle to
         * close it. React's StrictMode unmounts and remounts every component
         * in development, which puts a cleanup in that gap on every mount.
         *
         * What that cost is not established. It was written up here as the
         * cause of a hang on "Reading your builds…", and the measurement
         * disagreed: two connections to the daemon, seven to the dev server,
         * nothing near a limit, and the list loaded normally after a hard
         * reload. The hang was something else — most likely stale module
         * state after a hot reload — and is not evidence for this.
         *
         * The fix stands on its own: a stream nobody can close is a leak
         * whether or not it is the leak that was being looked for.
         */
        const stop = await subscribeToRun(runId, (event) => {
          if (cancelled) return

          // Command output, and only command output.
          if (event.type === 'command.output') {
            setOutput((prev) => [
              ...prev.slice(-MAX_LOG_LINES),
              { stream: event.stream, text: event.chunk, at: event.at },
            ])
            return
          }

          const entry = activityEntryFor(event)
          if (entry) {
            setActivity((prev) => [...prev.slice(-MAX_LOG_LINES), entry])
            // A command finishing changes the run record too, but reloading on
            // every line of output would be a request per line.
            if (event.type !== 'log.line' && event.type !== 'command.started') void reload()
            return
          }

          if (event.type === 'snapshot') {
            setState((prev) => ({ ...(prev ?? {}), run: event.run, nodes: event.nodes, approvals: event.approvals }))
            return
          }
          void reload()
        }, (e) => { if (!cancelled) setError(e) })

        if (cancelled) { stop?.(); return }
        abort = stop
      } catch (e) {
        if (!cancelled) setError(e)
      }
    })()
    return () => { cancelled = true; abort?.() }
  }, [runId, reload])

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [output])

  const run = state?.run
  const nodes = state?.nodes ?? []
  const approvals = state?.approvals ?? []


  const artifacts = state?.artifacts ?? []
  const blocks = state?.blocks ?? []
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


  return (
    <div className="flex flex-col gap-3">
      {/* ── Toolbar ──────────────────────────────────────────────────── */}
      {/*
        The same header every other project page in FlowAgent uses: the name is
        the title and is editable, the line under it says what this is, and the
        folder is stated in full. A build is a project like a report is, and it
        was the only one wearing a different hat — its own name sat at 13px
        under a heading that said "Build", which is the section, not the thing.

        The way back is above this, in BuildPage, as "All builds".
      */}
      <header className="mb-5 mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="group flex items-center gap-2">
            <RunTitle
              projectId={run.projectId}
              name={state.projectName ?? run.input?.concept?.slice(0, 60) ?? 'Build'}
              onRenamed={(name) => { setState((prev) => ({ ...prev, projectName: name })); void reload() }}
            />
          </h1>

          <p className="mt-1 text-xs text-[var(--color-text-tertiary)]">
            {PHASE_LABEL[run.currentPhase] ?? run.currentPhase} · {run.status} ·
            {' '}nothing leaves this machine
          </p>

          {state.workspacePath && (
            <p
              className="mt-1 select-text break-all font-mono text-xs text-[var(--color-text-quaternary)]"
              title="The workspace this build writes into"
            >
              {state.workspacePath}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {run.status === 'running' && (
            <Button variant="danger" onClick={() => decide(() => buildApi.cancel(runId))} disabled={busy}>
              <Ban size={12} aria-hidden="true" /> Cancel
            </Button>
          )}
        </div>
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

      {/* ── Side | work ──────────────────────────────────────────────── */}
      <div
        ref={workspaceRef}
        className="fcb-workspace grid gap-3 lg:grid-cols-[20rem_minmax(0,1fr)]"
        // The one inline style Build allows itself: a measured value, carried
        // into the stylesheet as a custom property.
        style={workspaceH ? { '--pane-h': `${workspaceH}px` } : undefined}
      >
        {/*
          The files and the conversation share one column behind a tab.
          They are both things you consult while the work happens, they are
          never both needed at once, and a column each left the page with five
          panels and a file tree stretched to twice the height of its own list.
        */}
        <div className="flex min-h-0 min-w-0 flex-col gap-2">
          <Tabs
            label="Side panel"
            value={sideTab}
            onChange={setSideTab}
            tabs={[
              { id: 'files', label: 'Workspace', icon: FolderTree },
              { id: 'chat', label: 'Iterate', icon: Sparkles },
            ]}
          />
          <div className="min-h-0 flex-1">
            {sideTab === 'files'
              ? (
                // Auto height, capped by the column: the list ends where the
                // list ends, and scrolls only once it outgrows the space.
                <aside className="glass-panel max-h-full overflow-y-auto rounded-xl" aria-label="Workspace files">
                  <Explorer artifacts={artifacts} nodes={nodes} selected={openFile} onSelect={setOpenFile} />
                </aside>
              )
              : <ChatPanel
                    runId={runId}
                    onChanged={reload}
                    prompt={pendingPrompt}
                    onPromptUsed={() => setPendingPrompt(null)}
                  />}
          </div>
        </div>

        <main className="flex min-w-0 flex-col gap-4">
          <Tabs
            label="Workspace view"
            value={mainTab}
            onChange={setMainTab}
            tabs={[
              { id: 'work', label: 'Work', icon: FileCode2 },
              { id: 'preview', label: 'Preview', icon: Monitor },
            ]}
          />

          {/* Hugs its content, so the terminal sits directly under the work —
              and shrinks with a scrollbar rather than pushing it off the end. */}
          <div className="min-h-0 space-y-3 overflow-y-auto">
          {mainTab === 'preview' && <PreviewPanel runId={runId} />}

          {mainTab === 'work' && waitingOn && (
            <NeedsYou
              phase={waitingOn}
              node={nodes.find((n) => n.phase === waitingOn)}
              hasData={checkpoint.status === 'ready'}
            />
          )}

          {mainTab === 'work' && waitingOn && checkpoint.status === 'loading' && <Busy label="Reading what it produced…" />}

          {/*
            The file is missing rather than unreadable in the common case: a run
            parked by an older build of FlowAgent, before this phase had a
            handler. Running the phase is the whole fix, so the button is here
            rather than somewhere the user has to go looking for it.
          */}
          {mainTab === 'work' && waitingOn && checkpoint.status === 'error' && (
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

          {mainTab === 'work' && waitingOn === 'gate0' && checkpoint.status === 'ready' && (
            <GateHaltCard
              gate={checkpoint.data}
              busy={busy}
              onDecide={(d) => decide(() => buildApi.gateDecision(runId, d))}
            />
          )}

          {mainTab === 'work' && waitingOn === 'design' && checkpoint.status === 'ready' && (
            <DirectionPicker
              directions={checkpoint.data.directions ?? []}
              busy={busy}
              onDecide={(d) => decide(() => buildApi.directionDecision(runId, d))}
            />
          )}

          {mainTab === 'work' && waitingOn === 'critique' && checkpoint.status === 'ready' && (
            <ScreenshotReview
              critique={checkpoint.data}
              busy={busy}
              onDecide={(d) => decide(() => buildApi.critiqueDecision(runId, d))}
            />
          )}

          {mainTab === 'work' && waitingOn && !CHECKPOINT_FILE[waitingOn] && (
            <Panel title={`${PHASE_LABEL[waitingOn] ?? waitingOn} is not built yet`}>
              <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
                Everything up to here is done. This phase arrives in a later version of FlowAgent — the
                run is parked rather than failed, and its record is intact.
              </p>
            </Panel>
          )}

          {mainTab === 'work' && (run.status === 'blocked' || run.status === 'cancelled') && (
            <Panel
              title={run.status === 'cancelled'
                ? 'Stopped'
                : `${PHASE_LABEL[run.currentPhase] ?? run.currentPhase} could not finish`}
            >
              <p className="mb-3 text-sm text-[var(--color-text-secondary)] leading-relaxed">
                {run.status === 'cancelled'
                  ? 'You stopped this run. The workspace is intact.'
                  : run.error ?? 'No reason was recorded.'}
              </p>
              {/*
                Iterating comes first, and re-running second, because that is
                the order they are worth trying. A phase that stopped will
                usually stop the same way again — the model that could not do
                it is the same model — while the workspace it left behind is
                real and can be taken forward a step at a time.
              */}
              <p className="mb-3 text-sm leading-relaxed text-[var(--color-text-secondary)]">
                Everything it built is still there, and the next change is made in the same workspace under
                the same approvals.
              </p>

              <div className="mb-3">
                <NextStep runId={runId} onSend={(text) => { setSideTab('chat'); setPendingPrompt(text) }} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="accent" size="lg" onClick={openIterate}>
                  <Sparkles size={14} aria-hidden="true" /> Pick it up in Iterate
                </Button>
                <Button onClick={() => decide(() => buildApi.rerunPhase(runId, run.currentPhase))} disabled={busy}>
                  <RotateCw size={12} aria-hidden="true" /> Try this phase again
                </Button>
              </div>
            </Panel>
          )}

          {mainTab === 'work' && run.status === 'running' && (
            <Panel title="Working">
              <RunningNow
                label={PHASE_LABEL[run.currentPhase] ?? run.currentPhase}
                since={nodes.find((n) => n.phase === run.currentPhase)?.startedAt}
                lastLine={activity[activity.length - 1]?.text}
                waiting={waiting}
              />
            </Panel>
          )}

          {mainTab === 'work' && run.status === 'done' && (
            <DoneReport report={nodes.find((n) => n.phase === 'done')?.evidence.join('\n') ?? 'Build complete.'} />
          )}

          {mainTab === 'work' && openFile && (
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
          </div>

          {/* ── Terminal ───────────────────────────────────────────────── */}
          <section
            className="fcb-terminal glass-panel flex flex-1 flex-col overflow-hidden rounded-xl"
            aria-label="Build output"
          >
            <Tabs
              label="Output panels"
              value={panelTab}
              onChange={setPanelTab}
              className="border-b border-[var(--color-border-subtle)] px-2 py-1.5"
              tabs={[
                { id: 'output', label: 'Terminal', icon: Terminal },
                { id: 'activity', label: 'Activity', icon: Activity },
                {
                  id: 'approvals',
                  label: 'Approvals',
                  icon: ShieldQuestion,
                  badge: { count: approvals.length, attention: true },
                },
              ]}
            />

        {/*
          ── The terminal shows what commands printed, and nothing else ─────

          It used to show the phase narration instead, which is how it came to
          read as a tidy row of ticks while four installs were failing: the
          model said the dependencies were installed, and the output that would
          have contradicted it went nowhere. What a command said is now the
          only thing in here.
        */}
        {panelTab === 'output' && (
          <div
            ref={logRef}
            className="min-h-0 flex-1 overflow-y-auto bg-[var(--terminal-bg)] p-3 font-mono text-xs leading-relaxed"
            role="log"
            aria-live="polite"
            aria-label="Command output"
          >
            {output.length === 0 && approvals.length === 0
              ? (
                <p className="text-[var(--color-text-quaternary)]">
                  No commands have run yet. What they print appears here; what the build is doing is on Activity.
                </p>
              )
              : output.map((line, i) => (
                <p
                  key={`${line.at}-${i}`}
                  className={`break-words whitespace-pre-wrap ${
                    line.stream === 'stderr'
                      ? 'text-[var(--color-danger)]'
                      : 'text-[var(--terminal-fg)]'
                  }`}
                >
                  {line.text}
                </p>
              ))}

            {/*
              The question goes where the work is being watched.
              A pending approval is the most recent thing that happened and the
              reason nothing after it has, so the foot of the stream is where it
              belongs chronologically as well as practically — it is also where
              the log has just scrolled to.
            */}
            {approvals.length > 0 && (
              <ul className="mt-3 space-y-2 font-sans">
                {approvals.map((a) => (
                  <ApprovalCard
                    key={a.id}
                    approval={a}
                    busy={busy}
                    onDecide={(choice) => decide(() => buildApi.decideApproval(a.id, choice))}
                  />
                ))}
              </ul>
            )}
          </div>
        )}

        {panelTab === 'activity' && (
          <div
            className="min-h-0 flex-1 overflow-y-auto bg-[var(--terminal-bg)] p-3 text-xs leading-relaxed"
            role="log"
            aria-live="polite"
            aria-label="Build activity"
          >
            {blocks.length > 0 && <BlockedReport blocks={blocks} />}

            {activity.length === 0
              ? <p className="text-[var(--color-text-quaternary)]">Nothing yet. What the build does appears here as it happens.</p>
              : (
                <ol className="space-y-1">
                  {activity.map((entry, i) => (
                    <li key={`${entry.key}-${i}`} className={ACTIVITY_TONE[entry.tone] ?? ACTIVITY_TONE.muted}>
                      <span className="font-mono break-words">{entry.text}</span>
                      {entry.note && (
                        <span className="ml-2 text-[var(--color-text-quaternary)]">— {entry.note}</span>
                      )}
                    </li>
                  ))}
                </ol>
              )}
          </div>
        )}

        {panelTab === 'approvals' && (
          <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--terminal-bg)] p-3">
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
                    <ApprovalCard
                      key={a.id}
                      approval={a}
                      busy={busy}
                      onDecide={(choice) => decide(() => buildApi.decideApproval(a.id, choice))}
                    />
                  ))}
                </ul>
              )}
          </div>
        )}
          </section>
        </main>
      </div>
    </div>
  )
}

// src/agent-watch/landscape/AgentWatchLandscape.jsx
//
// One screen: every agent, what it is doing, what it is waiting on, and what
// just happened.
//
// ── The rule the whole page is built around ──────────────────────────────────
//
// Nothing here animates, glows or advances unless a stored record says it is
// happening. A packet moves only when a plan step finished and the next one
// started. A tool chip lights only while a run that declared it is open. A
// beacon exists only while a pending ApprovalRequest does. An operations
// landscape full of motion is easy to build and tells the user nothing — worse,
// it tells them something false.
//
// ── Two layers, and which one is in charge ───────────────────────────────────
//
// The cards are HTML laid out by CSS Grid. The platforms and handoff routes are
// an SVG underneath, drawn at the positions the cards actually landed on —
// measured after layout, never predicted. Grid decides; the SVG follows.
//
// That order matters. A scaled SVG holding everything shrank the labels to
// nothing in a narrow column; computing pixel positions myself fixed the text
// but rested on a card height I had guessed too small, which would have put a
// tall card on the row below it. Letting the browser place the cards removes
// the assumption entirely — and measuring the result means the drawn scene and
// the real scene cannot disagree.
//
// ── Progressive disclosure instead of tabs ───────────────────────────────────
//
// Agents, tools, activity, approvals and learning all live on this surface.
// Depth comes from drawers opened on demand, and the deep data (audit trails,
// full run history, task timelines) is fetched only when a drawer opens — so
// the landscape stays cheap no matter how much history accumulates.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Crosshair, Loader2, MessageSquare, Pause, Play, Plus, RefreshCw, X } from 'lucide-react'
import {
  WORKSPACES, byId, columnsFor, CARD_W, COL_STEP_Y,
  GRID_GAP_X, GRID_GAP_Y, STATUS, TOOL_ACCESS, isBlueprint, PLATFORM_DROP, ago, collapseRuns,
} from './layout.js'
import AgentBot, { AgentAvatar } from '../AgentBot.jsx'
import UseCasesTab from './UseCasesTab.jsx'
import { OutcomesTab, ProductivityTab } from './ScoreboardTabs.jsx'

const TABS = [
  { key: 'watch', label: 'Agent Watch' },
  { key: 'use-cases', label: 'Use cases' },
  { key: 'outcomes', label: 'Complete vs Block' },
  { key: 'productivity', label: 'Productivity' },
]
import HistoryView from './HistoryView.jsx'
import Workspace from './Workspace.jsx'
import Modal from './Modal.jsx'
import NewWork from './NewWork.jsx'
import AskPanel from './AskPanel.jsx'
import PoschiUpload from './PoschiUpload.jsx'
import {
  getOsLandscape, getOsAgent, getOsTask, getOsTools,
  resolveApproval, advanceOsTask, retryOsTask, cancelOsTask,
  pauseOsDriver, resumeOsDriver,
} from '../../lib/daemon/osApi.js'
import { usePrefersReducedMotion, usePausedSvgTimeline } from './useReducedMotion.js'
import '../agentBot.css'
import './landscape.css'

const POLL_MS = 6_000

/** How long a manual refresh spins for, at minimum. The fetch itself is local
 *  and usually finishes inside 20ms, which is below the threshold at which a
 *  person sees anything happen at all — so without a floor the button still
 *  reads as dead however correctly it worked. */
const MIN_SPIN_MS = 450

/** Size of the isometric plate under a bot. Purely the floor — it carries no
 *  text, so it is free to be wider than the card. */
const PLATE_W = 132
const PLATE_H = 48

const HEALTH = {
  healthy: { color: '#34d399', label: 'System healthy' },
  warning: { color: '#fbbf24', label: 'Needs attention' },
  error:   { color: '#fb7185', label: 'Errors present' },
  unknown: { color: '#94a3b8', label: 'Nothing has run' },
}

// ── Scene layers ─────────────────────────────────────────────────────────────

/** The floor a bot stands on. A blueprint workspace gets a dashed, unpowered
 *  plate — visibly a plan rather than a place. */
function Platform({ cx, cy, accent, blueprint, dimmed }) {
  const pts = `${cx},${cy - PLATE_H / 2} ${cx + PLATE_W / 2},${cy} ${cx},${cy + PLATE_H / 2} ${cx - PLATE_W / 2},${cy}`
  return (
    <g opacity={dimmed ? 0.3 : 1} style={{ transition: 'opacity 240ms ease' }}>
      <polygon
        points={pts}
        fill={blueprint ? 'rgba(148,163,184,0.04)' : `${accent}12`}
        stroke={blueprint ? 'rgba(148,163,184,0.3)' : `${accent}55`}
        strokeWidth="1.2"
        strokeDasharray={blueprint ? '5 4' : undefined}
      />
      {!blueprint && <polygon points={pts} fill="none" stroke={accent} strokeOpacity="0.14" strokeWidth="4" />}
    </g>
  )
}

/**
 * A route between two workspaces.
 *
 * One route per agent pair. When several tasks share it the count is written
 * once, in text; it is never expressed by drawing the line again, because a
 * line drawn five times is five times darker and reads as five times busier for
 * a reason the runtime never said.
 *
 * Inactive routes sit at low opacity so a full board does not become a web of
 * lines. The packet exists only while `active`, which the server sets from the
 * upstream step being complete and the downstream one running — not from two
 * agents merely appearing in the same plan.
 */
function HandoffPath({ edge, from, to, onOpen, dimmed }) {
  if (!from || !to) return null

  const accent = byId[edge.fromAgentId]?.accent ?? '#94a3b8'
  const x1 = from.x, y1 = from.y
  const x2 = to.x,   y2 = to.y
  const mx = (x1 + x2) / 2
  // Bowed clear of the floor so the route reads as an arc over the scene rather
  // than a chord through whatever workspace sits between its ends.
  const my = (y1 + y2) / 2 - Math.max(40, Math.abs(x2 - x1) * 0.16)
  const d = `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`
  const shared = edge.taskIds.length

  return (
    <g opacity={dimmed ? 0.12 : 1} style={{ transition: 'opacity 240ms ease' }}>
      <path
        d={d} fill="none" stroke={accent}
        strokeOpacity={edge.active ? 0.7 : 0.14}
        strokeWidth={edge.active ? 2 : 1.1}
        strokeDasharray={edge.active ? undefined : '4 5'}
        style={{ cursor: 'pointer', pointerEvents: 'stroke' }}
        onClick={(e) => { e.stopPropagation(); onOpen(edge.primaryTaskId) }}
      >
        <title>
          {`${edge.label}: ${edge.fromAgentId} → ${edge.toAgentId}`}
          {shared > 1 ? ` · ${shared} tasks` : ` · ${edge.primaryTaskTitle}`}
          {edge.active ? ' · handing over now' : ''}
        </title>
      </path>
      {edge.active && (
        <circle r="4" fill={accent}>
          <animateMotion dur="2.4s" repeatCount="indefinite" path={d} />
        </circle>
      )}
      {/* Named when it is moving, or when enough tasks share it that the route
          is worth naming at rest. */}
      {(edge.active || shared > 1) && (
        <text
          fontSize="9.5" fill={accent} fillOpacity={edge.active ? 0.95 : 0.5}
          textAnchor="middle" x={mx} y={my + 12} style={{ pointerEvents: 'none' }}
        >
          {edge.label}{shared > 1 ? ` ×${shared}` : ''}
        </text>
      )}
    </g>
  )
}

// ── Drawer shell ─────────────────────────────────────────────────────────────

/**
 * The detail dialog.
 *
 * A centred modal rather than the side panel this used to be. The panel was
 * 430px against a full-width scene, so agent names, run summaries and status
 * sentences — the content people actually open it to read — got the narrowest
 * column on the page.
 *
 * Being modal brings obligations a side panel did not have. A scrim that
 * dismisses on click and an Escape key are what make "this has taken over the
 * screen" acceptable; without them the only way out is a 17px button.
 */
/**
 * @param avatar Optional face for the thing this drawer is about.
 *
 * A slot rather than something the drawer derives, because most of what opens
 * one is not an agent — a tool, an approval, an orchestrator report. Putting a
 * face on those would say an agent is the subject when the subject is a
 * decision or a piece of equipment, which is the same borrowed-identity mistake
 * `portraitFor` refuses by returning null.
 */
function Drawer({ title, subtitle, avatar, onClose, children }) {
  return (
    <Modal label={title} onClose={onClose}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-start gap-3 min-w-0">
          {avatar}
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-white/90">{title}</h2>
            {subtitle && <p className="text-[11.5px] text-white/45 mt-0.5">{subtitle}</p>}
          </div>
        </div>
        <button onClick={onClose} className="text-white/40 hover:text-white p-1" aria-label="Close">
          <X size={17} />
        </button>
      </div>
      {children}
    </Modal>
  )
}

function Section({ title, children }) {
  return (
    <section className="mb-3.5">
      <h3 className="text-[10px] uppercase tracking-wide text-white/35 mb-1.5">{title}</h3>
      {children}
    </section>
  )
}

const Row = ({ k, v, tone }) => (
  <div className="flex items-start justify-between gap-3 py-[3px]">
    <span className="text-[11px] text-white/45">{k}</span>
    <span className="text-[11px] text-right" style={{ color: tone ?? 'rgba(255,255,255,0.78)' }}>{v}</span>
  </div>
)

/**
 * The Orchestrator's report on a blocked task.
 *
 * Ordered the way the question gets asked: what stopped, where it actually
 * broke, the chain that got there, and what would move it. The chain is shown
 * in full rather than summarised — the whole reason this exists is that the
 * interesting row is not the last one, and a summary would pick a row for you.
 */
function ReportDrawer({ report, onClose, onOpenTask, onOpenAgent }) {
  const brokeElsewhere = report.origin && report.origin.agentId !== report.stoppedAt?.agentId

  return (
    <Drawer
      title="Orchestrator report"
      subtitle={report.taskTitle}
      onClose={onClose}
    >
      <p className="text-[12px] text-white/80 leading-relaxed mb-3.5">{report.headline}</p>

      <Section title="Assessment">
        <Row k="Stopped at" v={report.stoppedAt?.agentName ?? 'nothing ran'} />
        <Row
          k="Broke at"
          v={brokeElsewhere ? report.origin.agentName : 'same agent'}
          tone={brokeElsewhere ? '#fbbf24' : undefined}
        />
        {report.origin?.shortfall && (
          <Row k="Short of" v={report.origin.shortfall.kind.replace(/_/g, ' ')} />
        )}
        <Row
          k="Retrying helps"
          v={report.selfClearing === null ? 'unknown' : report.selfClearing ? 'possibly' : 'no'}
          tone={report.selfClearing === false ? '#fb7185' : undefined}
        />
      </Section>

      <Section title={`The chain · ${report.chain.length} agent${report.chain.length === 1 ? '' : 's'}`}>
        {report.chain.map((link) => {
          const isOrigin = link.agentId === report.origin?.agentId && link.shortfall
          return (
            <button
              key={link.agentId}
              onClick={() => onOpenAgent(link.agentId)}
              className="w-full text-left rounded-md px-2 py-1.5 mb-1 border hover:bg-white/[0.04] transition-colors"
              style={{
                borderColor: isOrigin ? 'rgba(251,191,36,0.45)' : 'var(--color-bg-glass-strong)',
                background: isOrigin ? 'rgba(251,191,36,0.06)' : 'transparent',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] text-white/85">{link.agentName}</span>
                <span
                  className="text-[9.5px] font-semibold flex-shrink-0"
                  style={{ color: link.status === 'blocked' ? '#fb923c' : 'rgba(255,255,255,0.4)' }}
                >
                  {link.status}
                </span>
              </div>
              <p className="text-[10.5px] text-white/50 mt-0.5">{link.summary}</p>
              {/* A run that COMPLETED and still ran short is the whole point —
                  without this row it reads as a success and the chain looks
                  like it broke at the end. */}
              {link.shortfall && (
                <div className="mt-1 text-[10px] leading-snug">
                  <div className="text-white/60">
                    <span className="text-white/35">had </span>{link.shortfall.had}
                  </div>
                  <div className="text-white/60">
                    <span className="text-white/35">needed </span>{link.shortfall.needed}
                  </div>
                </div>
              )}
            </button>
          )
        })}
      </Section>

      {report.nextAction && (
        <Section title="Recommendation">
          <p className="text-[11.5px] text-white/75 leading-relaxed">{report.nextAction}</p>
          {report.selfClearing === false && (
            <p className="text-[10.5px] text-white/40 mt-1.5">
              Nothing upstream re-runs between attempts, so retrying this produces the same result.
            </p>
          )}
        </Section>
      )}

      <button
        onClick={() => onOpenTask(report.taskId)}
        className="landscape-btn w-full justify-center mt-1"
      >
        Open the task
      </button>
    </Drawer>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

/**
 * How tall the scene's CONTENT is.
 *
 * Measured from the cells rather than from `scrollHeight`, and the difference
 * is a bug rather than a preference. The floor-and-routes SVG is absolutely
 * positioned inside this element, so its own height counts toward the
 * element's `scrollHeight` — which is the number that was being used to size
 * it. The SVG propped open the very box it measured, so the height could grow
 * and never shrink: one narrow render laid the grid out in a single tall
 * column, the SVG was sized to that, and it held the scene at 2231px
 * afterwards while the real content was 980px. The page showed a screen and a
 * half of empty floor and no way to get rid of it.
 *
 * The cells are the content. Nothing here reads a value the SVG can affect.
 */
export function sceneHeight(root, base) {
  const cells = root.querySelectorAll('.landscape-cell')
  if (cells.length === 0) return 0
  let bottom = 0
  for (const c of cells) bottom = Math.max(bottom, c.getBoundingClientRect().bottom - base.top)
  const padBottom = parseFloat(getComputedStyle(root).paddingBottom) || 0
  return Math.ceil(bottom + padBottom)
}

export default function AgentWatchLandscape() {
  const [view, setView] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [busy, setBusy] = useState(false)

  const [historyOpen, setHistoryOpen] = useState(false)
  const [tab, setTab] = useState('watch')
  const [openAgent, setOpenAgent] = useState(null)
  const [openTask, setOpenTask] = useState(null)
  const [openApproval, setOpenApproval] = useState(null)
  const [openTool, setOpenTool] = useState(null)
  const [openReport, setOpenReport] = useState(false)
  const [composing, setComposing] = useState(false)
  const [asking, setAsking] = useState(false)
  const [focusActive, setFocusActive] = useState(false)
  /** The last report headline that was shown, so the bubble animates in when
   *  the Orchestrator says something NEW rather than on every poll. */
  const seenReport = useRef(null)

  const stageRef = useRef(null)
  const sceneRef = useRef(null)
  const svgRef = useRef(null)
  /** One DOM node per workspace, so the platforms and routes can be drawn where
   *  the cards actually are rather than where arithmetic predicted. */
  const botRefs = useRef({})
  const [stageW, setStageW] = useState(0)
  const [scene, setScene] = useState({ w: 0, h: 0, centres: {} })

  const reducedMotion = usePrefersReducedMotion()
  // The scene's motion is SMIL, so stopping it is a timeline call, not a
  // stylesheet rule.
  usePausedSvgTimeline(svgRef, reducedMotion, [!!view])

  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => setStageW(el.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const load = useCallback(async () => {
    try {
      setView(await getOsLandscape())
      setError(null)
    } catch (e) {
      // Never blanked to an empty scene. A failed fetch says nothing about what
      // the runtime contains, and an empty landscape would claim it does.
      setError(e?.message ?? String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  /**
   * Refresh, by hand.
   *
   * The button used to call `load` directly and looked broken, because it was
   * silent in both directions. `loading` is set to false after the first fetch
   * and never set back to true, so the spinner could not spin; and the
   * background poll means the data was already current, so nothing on screen
   * changed either. Clicking it did fetch — it just had no way of saying so.
   *
   * The floor matters as much as the flag. A local fetch returns in about
   * 20ms, and a spinner shown for 20ms is not visible to a person: it would
   * still read as a dead button. So the spin is held long enough to be seen,
   * which is honest here — the work did happen, this only makes it perceptible.
   */
  const refresh = useCallback(async () => {
    setRefreshing(true)
    const started = Date.now()
    await load()
    const remaining = MIN_SPIN_MS - (Date.now() - started)
    if (remaining > 0) await new Promise((r) => setTimeout(r, remaining))
    setRefreshing(false)
  }, [load])

  useEffect(() => {
    load()
    const t = setInterval(load, POLL_MS)
    return () => clearInterval(t)
  }, [load])

  const act = async (fn) => {
    setBusy(true)
    try { await fn(); await load() }
    catch (e) { setError(e?.message ?? String(e)) }
    finally { setBusy(false) }
  }

  /**
   * Reports the user has waved away, by the line they were shown.
   *
   * Keyed on the headline rather than on a task id, because a report is about a
   * situation and the situation is what changed. A different headline is a
   * different thing to be told, so it comes back; the same one does not, until
   * the blockage clears and returns.
   *
   * Session-scoped on purpose. Dismissing is "not now", and "not now" should
   * not outlive the session and quietly hide a block that has been standing for
   * a week.
   */
  const [dismissedReports, setDismissedReports] = useState(() => new Set())

  const dismissReport = useCallback((r) => {
    setDismissedReports((prev) => new Set(prev).add(r.full?.headline ?? r.headline))
  }, [])

  /**
   * Set aside a task that will not clear on its own.
   *
   * Cancelled through the daemon rather than hidden here: the reason is
   * recorded, the task keeps its history, and the board stops presenting
   * abandoned work as current. Hiding it client-side would leave the agent
   * reading "blocked" to everything except this one browser.
   */
  const dismissTask = useCallback((task) => {
    return act(() => cancelOsTask(
      task.id,
      'Set aside from the live board: blocked, and no attempt would change the answer.',
    ))
  }, [])

  const agents = view?.agents ?? []

  // Only the agents the runtime actually reports get a place. A workspace drawn
  // for an agent the daemon has never heard of would be pure decoration.
  const placed = useMemo(
    () => WORKSPACES.map((spec) => ({ spec, agent: agents.find((a) => a.id === spec.id) }))
      .filter((w) => w.agent),
    [agents],
  )

  const cols = useMemo(() => columnsFor(stageW || CARD_W), [stageW])

  /**
   * Where each bot ended up, in scene coordinates.
   *
   * Measured after CSS Grid has placed the cards. Predicting these was the bug
   * the grid rewrite removed — a position I calculate can be wrong about the
   * page, but a position I read off the page cannot be.
   */
  useLayoutEffect(() => {
    const root = sceneRef.current
    if (!root) return
    const base = root.getBoundingClientRect()
    const centres = {}
    for (const [id, node] of Object.entries(botRefs.current)) {
      if (!node || !node.isConnected) continue
      const b = node.getBoundingClientRect()
      centres[id] = { x: b.left - base.left + b.width / 2, y: b.top - base.top + b.height / 2 }
    }
    setScene({ w: root.clientWidth, h: sceneHeight(root, base), centres })
    // Re-measured whenever anything that can move a card changes. `view` is in
    // here because a card's height follows its content: a task arriving gives an
    // agent a progress bar and pushes its whole column down.
  }, [stageW, cols, placed.length, view])

  /**
   * The one task each agent's card speaks for.
   *
   * An agent can have several open tasks — Research currently has four, all
   * blocked on the same thing. Taking whichever the store returned last would
   * make the card's reason change between polls for no reason the user could
   * see, so the choice is explicit: the agent's own current task if it has
   * one, otherwise the first, which is stable for a stable list.
   */
  const taskByAgent = useMemo(() => {
    const m = {}
    const currentOf = {}
    for (const a of agents) if (a.currentTaskId) currentOf[a.id] = a.currentTaskId
    for (const t of view?.activeTasks ?? []) {
      const id = t.assignedAgentId
      if (!id) continue
      if (!m[id] || currentOf[id] === t.id) m[id] = t
    }
    return m
  }, [view, agents])

  const approvalsByAgent = useMemo(() => {
    const m = {}
    for (const a of view?.approvals ?? []) (m[a.requestedByAgentId] ??= []).push(a)
    return m
  }, [view])

  /**
   * Which workspaces are in play — Focus dims the rest rather than hiding them,
   * so the map stays recognisable.
   *
   * A stalled agent is deliberately NOT in play, and leaving it in was the bug
   * that made Focus actively misleading: every other workspace dropped to 0.3
   * and the single thing left at full brightness was the one agent that had
   * stopped for good. "Show me what is live" was highlighting the opposite.
   *
   * Blocked-but-resumable stays in. A search waiting out a CAPTCHA is genuinely
   * still in play, and it is the thing you would want Focus to keep.
   */
  const activeIds = useMemo(() => new Set(
    agents
      .filter((a) => ['working', 'waiting_for_approval', 'blocked', 'error'].includes(a.status))
      .filter((a) => !taskByAgent[a.id]?.stalled)
      .map((a) => a.id),
  ), [agents, taskByAgent])

  const health = HEALTH[view?.system?.health?.state ?? 'unknown']
  const sys = view?.system

  /**
   * What the Orchestrator currently has to say, or null when it has nothing.
   *
   * Null is the common case and the important one. A bubble that is always
   * there is scenery, and scenery is what the eye learns to skip — so this is
   * rendered only when the runtime actually reported a blockage, and it
   * disappears the moment the task moves.
   */
  const orchestratorReport = useMemo(() => {
    const b = sys?.blockage
    if (!b) return null
    // Where it broke, when that is somewhere other than where it stopped.
    // Otherwise the headline names the one agent involved, which the card
    // already says — and repeating it in a bubble adds nothing.
    const elsewhere = b.origin && b.origin.agentId !== b.stoppedAt?.agentId
    return {
      label: elsewhere ? 'Blocked upstream' : 'Blocked',
      headline: elsewhere
        ? `${b.stoppedAt?.agentName} stopped — ${b.origin.agentName} is where it broke.`
        : (b.stoppedAt?.summary ?? b.headline),
      tone: b.selfClearing === false ? '#fb7185' : '#fbbf24',
      isNew: seenReport.current !== b.headline,
      full: b,
    }
  }, [sys?.blockage])

  // Dismissal is applied after the memo rather than inside it, so the report is
  // still computed and still returns the moment its headline changes.
  const visibleReport = orchestratorReport && !dismissedReports.has(orchestratorReport.full.headline)
    ? orchestratorReport
    : null

  useEffect(() => {
    if (orchestratorReport) seenReport.current = orchestratorReport.full.headline
  }, [orchestratorReport])

  return (
    <div className="p-5 space-y-3">
      {/* ── Command bar ── */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-white/92">FlowAgent Live Operations</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-[11.5px]">
            <span className="inline-flex items-center gap-1.5" style={{ color: health.color }}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: health.color }} />
              {health.label}
            </span>
            {sys?.activeGoal && (
              <span className="text-white/50">Goal: <span className="text-white/75">{sys.activeGoal.title}</span></span>
            )}
            <span className="text-white/50">{sys?.activeTaskCount ?? 0} active</span>
            {sys?.pendingApprovalCount > 0 && (
              <span style={{ color: '#fbbf24' }}>{sys.pendingApprovalCount} need you</span>
            )}
            {sys?.blockedCount > 0 && <span style={{ color: '#fb923c' }}>{sys.blockedCount} blocked</span>}
            {/* Held for a decision, not stuck. Shown in the quieter colour
                because nothing is retrying and no agent is waiting on it — but
                shown, because it is work that will sit there until answered.
                Folded into "blocked" it kept the board amber indefinitely. */}
            {sys?.setAsideCount > 0 && (
              <span
                style={{ color: 'rgba(255,255,255,0.45)' }}
                title="Blocked in a way no retry can change — each one is waiting on your decision"
              >
                {sys.setAsideCount} need{sys.setAsideCount === 1 ? 's' : ''} a decision
              </span>
            )}
            {sys?.learningEventCount > 0 && (
              <span
                style={{ color: '#34d399' }}
                title={`Learning records across all agents in the last ${sys?.learningWindowHours ?? 24} hours`}
              >
                {sys.learningEventCount} learned in {sys?.learningWindowHours ?? 24}h
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* The only control on this page that starts something. Everything
              else watches, and until this existed there was no way to direct
              the runtime from the UI at all. */}
          <button onClick={() => setAsking(true)} className="landscape-btn">
            <MessageSquare size={12} /> Ask
          </button>
          <button
            onClick={() => setComposing(true)}
            className="landscape-btn"
            style={{ borderColor: 'rgba(45,212,191,0.45)', color: '#2dd4bf' }}
          >
            <Plus size={12} /> New work
          </button>
          <button
            onClick={() => setFocusActive((v) => !v)}
            className="landscape-btn"
            style={focusActive ? { borderColor: 'rgba(45,212,191,0.5)', color: '#2dd4bf' } : undefined}
            aria-pressed={focusActive}
          >
            <Crosshair size={12} /> Focus active
          </button>
          <button aria-label="Play"
            onClick={() => act(sys?.driver?.paused ? resumeOsDriver : pauseOsDriver)}
            className="landscape-btn"
            disabled={busy || !view}
          >
            {sys?.driver?.paused ? <Play size={12} /> : <Pause size={12} />}
            {sys?.driver?.paused ? 'Resume all' : 'Pause all'}
          </button>
          <button onClick={refresh} className="landscape-btn" disabled={refreshing}>
            <RefreshCw size={12} className={loading || refreshing ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </header>

      {/* ── Tabs ──
          The landscape stays first and stays the default: it is the only view
          that shows what is happening now, and the other three are about what
          already happened or what you could ask for. */}
      <nav className="flex items-center gap-1 -mt-1" role="tablist" aria-label="Agent views">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className="text-[11.5px] px-2.5 py-1 rounded-t border-b-2 transition-colors"
            style={tab === t.key
              ? { borderColor: '#2dd4bf', color: 'rgba(255,255,255,0.9)' }
              : { borderColor: 'transparent', color: 'rgba(255,255,255,0.45)' }}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {error && (
        <div className="rounded-xl border p-3 flex items-start gap-2.5"
          style={{ borderColor: 'rgba(245,158,11,0.35)', background: 'rgba(245,158,11,0.08)' }}>
          <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" style={{ color: '#f59e0b' }} />
          <div className="text-[11.5px] text-white/70">
            Cannot reach the runtime — {error}. The landscape below is the last state it reported,
            not an empty system.
          </div>
        </div>
      )}

      {sys?.nextAction && (
        <div className="rounded-lg border px-3 py-2 text-[12px] text-white/80"
          style={{ borderColor: 'var(--color-bg-glass-strong)', background: 'rgba(255,255,255,0.02)' }}>
          <span className="text-white/40 mr-2">Next</span>{sys.nextAction.action}
        </div>
      )}

      {tab !== 'watch' && (
        <div className="rounded-xl border p-4" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
          {tab === 'use-cases' && <UseCasesTab agents={agents} onOpenTask={setOpenTask} />}
          {tab === 'outcomes' && <OutcomesTab />}
          {tab === 'productivity' && <ProductivityTab />}
        </div>
      )}

      <div className="landscape-grid" hidden={tab !== 'watch'}>
        {/* ── The landscape ── */}
        <div
          ref={stageRef}
          className="landscape-stage"
          onClick={() => { setOpenAgent(null); setOpenTask(null) }}
        >
          {loading && !view && (
            <div className="absolute inset-0 grid place-items-center text-[12px] text-white/40">
              <span className="inline-flex items-center gap-2">
                <Loader2 size={14} className="animate-spin" /> Reading the runtime…
              </span>
            </div>
          )}

          {view && (
            <div
              ref={sceneRef}
              className="landscape-scene"
              // The gaps come from the same constants `columnsFor` uses. Left
              // in the stylesheet they were a second source of truth, and a
              // column count computed from a gap the CSS no longer used would
              // be wrong in exactly the way this rewrite exists to prevent.
              style={{
                '--landscape-cols': cols,
                '--landscape-gap-x': `${GRID_GAP_X}px`,
                '--landscape-gap-y': `${GRID_GAP_Y}px`,
                '--landscape-min-col': `${CARD_W}px`,
              }}
            >
              {/* Floor and routes, sized 1:1 to the scene so nothing is scaled,
                  and drawn only once the cards have been measured. */}
              {scene.w > 0 && (
                <svg
                  ref={svgRef}
                  width={scene.w} height={scene.h}
                  viewBox={`0 0 ${scene.w} ${scene.h}`}
                  className="landscape-scene-svg"
                  aria-hidden="true"
                >
                  {placed.map(({ spec, agent }) => {
                    const p = scene.centres[spec.id]
                    if (!p) return null
                    return (
                      <Platform
                        key={spec.id}
                        // The floor goes where the feet are, and that offset is
                        // derived in layout.js from the figure's own height —
                        // the two cannot drift apart into someone standing on air.
                        cx={p.x} cy={p.y + PLATFORM_DROP}
                        accent={spec.accent}
                        blueprint={isBlueprint(agent)}
                        dimmed={focusActive && !activeIds.has(agent.id)}
                      />
                    )
                  })}
                  <g style={{ pointerEvents: 'auto' }}>
                    {(view.handoffs ?? []).map((e, i) => (
                      <HandoffPath
                        key={`${e.fromAgentId}-${e.toAgentId}-${e.label}-${i}`}
                        edge={e}
                        from={scene.centres[e.fromAgentId]}
                        to={scene.centres[e.toAgentId]}
                        onOpen={setOpenTask}
                        dimmed={focusActive && !e.active}
                      />
                    ))}
                  </g>
                </svg>
              )}

              {/* The cards. Grid places them; nothing here may position them. */}
              {placed.map(({ spec, agent }, i) => (
                <div
                  key={spec.id}
                  className="landscape-cell"
                  // A per-column step, never a per-row one: it moves a whole
                  // column together, so it cannot change the gap between any
                  // two cards. That is what makes the isometric descent safe.
                  style={{ transform: `translateY(${(i % cols) * COL_STEP_Y}px)` }}
                >
                  <Workspace
                    spec={spec}
                    agent={agent}
                    task={taskByAgent[agent.id]}
                    approvals={approvalsByAgent[agent.id] ?? []}
                    botRef={(node) => { botRefs.current[spec.id] = node }}
                    // The Orchestrator speaks for the system, so its bubble is
                    // the one that carries a report about another agent's work.
                    report={agent.id === 'flow-orchestrator' ? visibleReport : null}
                    learningWindowHours={sys?.learningWindowHours ?? 24}
                    // The runtime's clock, not the browser's: every age on the
                    // card is computed from a timestamp the daemon wrote.
                    now={view.now}
                    onDismissTask={dismissTask}
                    onDismissReport={dismissReport}
                    onOpenAgent={setOpenAgent}
                    onOpenApproval={setOpenApproval}
                    onOpenTool={setOpenTool}
                    onOpenReport={() => setOpenReport(true)}
                    focused={openAgent === agent.id}
                    dimmed={focusActive && !activeIds.has(agent.id)}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── Live activity rail ── */}
        <aside className="landscape-rail" aria-label="Live activity">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[10px] uppercase tracking-wide text-white/40">Live now</h2>
            <span className="flex items-center gap-2">
              {view && <span className="text-[10px] text-white/25">{view.activity.length}</span>}
              {/* The rail holds the most recent 40. This is the rest of it. */}
              <button
                onClick={() => setHistoryOpen(true)}
                className="text-[10px] text-white/45 hover:text-white/85 underline underline-offset-2"
              >
                View history
              </button>
            </span>
          </div>
          {!view?.activity?.length ? (
            <p className="text-[11.5px] text-white/35 py-6 text-center">Nothing has happened yet.</p>
          ) : (
            <div className="landscape-rail-items">
              {view.activity.slice(0, 30).map((e) => {
                const accent = byId[e.actorId]?.accent ?? 'rgba(255,255,255,0.35)'
                const tone = e.kind === 'failure' ? '#fb7185' : e.kind === 'learning' ? '#34d399' : accent
                return (
                  <button
                    key={e.id}
                    onClick={() => (e.taskId ? setOpenTask(e.taskId) : setOpenAgent(e.actorId))}
                    className="w-full text-left py-1.5 px-1.5 rounded hover:bg-white/[0.04] transition-colors border-b"
                    style={{ borderColor: 'var(--color-bg-glass-strong)' }}
                  >
                    <div className="flex items-start gap-2.5">
                      {/* The face says WHO. The badge says what kind of event,
                          and only for the two kinds that are not ordinary — a
                          badge on every row would teach the eye to skip it.
                          An actor with no portrait gets a neutral mark rather
                          than somebody else's face. */}
                      <span className="relative flex-shrink-0">
                        <AgentAvatar actorId={e.actorId} agents={view.agents} size={40} />
                        {e.kind !== 'normal' && (
                          <span
                            title={e.kind === 'failure' ? 'Something failed' : 'Something was learned'}
                            className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full grid place-items-center text-[8px] font-bold"
                            style={{
                              background: 'rgba(6,9,18,0.95)',
                              border: `1.4px solid ${tone}`,
                              color: tone,
                            }}
                          >
                            {e.kind === 'failure' ? '✕' : '+'}
                          </span>
                        )}
                      </span>
                      <div className="min-w-0 pt-0.5">
                        <div className="text-[11px] text-white/80 leading-snug landscape-clamp-2">{e.title}</div>
                        <div className="text-[9.5px] text-white/30 mt-0.5">
                          {byId[e.actorId] ? e.actorId : e.actorType} · {ago(e.createdAt, view.now)}
                        </div>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </aside>
      </div>

      {/* ── Drawers ── */}
      {asking && <AskPanel onClose={() => setAsking(false)} onOpenTask={setOpenTask} />}
      {composing && (
        <NewWork
          onClose={() => setComposing(false)}
          // Straight to the new task's own drawer: the work exists now, and
          // the most useful next thing is seeing what the Orchestrator planned.
          onCreated={(task) => { load(); if (task?.id) setOpenTask(task.id) }}
        />
      )}
      {historyOpen && (
        <HistoryView
          onClose={() => setHistoryOpen(false)}
          onOpenTask={setOpenTask}
          agents={view?.agents ?? []}
          now={view?.now}
        />
      )}
      {openAgent && (
        <AgentDrawer agentId={openAgent} landscape={view} onClose={() => setOpenAgent(null)} onOpenTask={setOpenTask} />
      )}
      {openTask && (
        <TaskDrawer
          taskId={openTask}
          agents={agents}
          onClose={() => setOpenTask(null)}
          onAct={act}
          busy={busy}
        />
      )}
      {openApproval && view && (
        <ApprovalDrawer
          approval={view.approvals.find((a) => a.id === openApproval)}
          agents={agents}
          onClose={() => setOpenApproval(null)}
          onDecide={async (decision) => {
            await act(() => resolveApproval(openApproval, decision))
            setOpenApproval(null)
          }}
          busy={busy}
        />
      )}
      {openTool && <ToolDrawer toolId={openTool} onClose={() => setOpenTool(null)} now={view?.now} />}
      {openReport && orchestratorReport && (
        <ReportDrawer
          report={orchestratorReport.full}
          onClose={() => setOpenReport(false)}
          onOpenTask={(id) => { setOpenReport(false); setOpenTask(id) }}
          onOpenAgent={(id) => { setOpenReport(false); setOpenAgent(id) }}
        />
      )}
    </div>
  )
}

// ── Agent drawer ─────────────────────────────────────────────────────────────

function AgentDrawer({ agentId, landscape, onClose, onOpenTask }) {
  const [detail, setDetail] = useState(null)
  const summary = landscape?.agents.find((a) => a.id === agentId)
  const spec = byId[agentId]

  // Deep data only when the drawer opens.
  useEffect(() => {
    let alive = true
    getOsAgent(agentId).then((d) => { if (alive) setDetail(d) }).catch(() => {})
    return () => { alive = false }
  }, [agentId])

  if (!summary) return null
  const status = STATUS[summary.status] ?? STATUS.available

  return (
    <Drawer
      title={summary.name}
      subtitle={`${spec?.workspace ?? summary.category} · ${spec?.role ?? summary.description}`}
      // The same face the board and the feed use, so opening a card confirms
      // which agent you clicked rather than asking you to match the name. It
      // carries the status ring with it, which means the portrait and the
      // "Available" line below cannot disagree — both read `summary.status`.
      avatar={<AgentBot agent={summary} size={46} compact />}
      onClose={onClose}
    >
      <div className="flex items-center gap-2 mb-3">
        <span style={{ color: status.color }} className="text-[11.5px] font-medium">
          {status.mark} {status.label}
        </span>
        <span className="text-[10px] px-1.5 py-0.5 rounded-full border text-white/55"
          style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
          {summary.maturity}
        </span>
      </div>

      {isBlueprint(summary) && (
        <p className="text-[11.5px] text-white/55 mb-3 p-2 rounded border"
          style={{ borderColor: 'rgba(148,163,184,0.3)' }}>
          {summary.statusMessage
            ?? 'Declared in the architecture; no implementation is registered, so no work is routed here.'}
        </p>
      )}

      {/* The Poschi agent is the one with a door of its own. Its intended input
          arrives by email, and that path is dead whenever the Google grant is —
          which can be for months without anything saying so. The reports exist
          either way, so the agent that reads them accepts one by hand. */}
      {agentId === 'poschi-intelligence' && (
        <Section title="Give it a report">
          <PoschiUpload onImported={(res) => { if (res?.task?.id) onOpenTask(res.task.id) }} />
        </Section>
      )}

      {summary.currentTaskId && (
        <Section title="Working on">
          <button onClick={() => onOpenTask(summary.currentTaskId)}
            className="text-left text-[12px] text-white/80 hover:text-white">
            {summary.currentTaskTitle}
          </button>
          {summary.currentStep && (
            <div className="text-[11px] text-white/45 mt-1">
              Step {summary.currentStep.order} of {summary.currentStep.total} — {summary.currentStep.objective}
            </div>
          )}
          {summary.currentGoalTitle && (
            <div className="text-[10.5px] text-white/35 mt-0.5">for: {summary.currentGoalTitle}</div>
          )}
        </Section>
      )}

      <Section title="Authority">
        <Row k="Permission level" v={summary.requiredPermissionLevel.replace(/_/g, ' ')} />
        <Row k="Can read" v={summary.readableScopes.join(', ') || 'nothing declared'} />
        <Row
          k="Can write"
          v={summary.writableScopes.join(', ') || 'nothing — it cannot change anything'}
          tone={summary.writableScopes.length ? undefined : '#34d399'}
        />
      </Section>

      {summary.capabilities?.length > 0 && (
        <Section title="Capabilities">
          {summary.capabilities.map((c) => <div key={c} className="text-[11px] text-white/65">· {c}</div>)}
        </Section>
      )}

      <Section title="Tools">
        {summary.tools.length === 0
          ? <p className="text-[11px] text-white/35">No tools available to this agent.</p>
          : summary.tools.map((t) => {
              const tone = TOOL_ACCESS[t.access] ?? TOOL_ACCESS.unavailable
              return (
                <div key={t.toolId} className="flex items-center justify-between gap-3 py-[3px]">
                  <span className="text-[11px] text-white/70">{t.label}</span>
                  <span className="text-[10px]" style={{ color: tone.color }}>
                    {t.inUse ? 'in use now' : tone.label}
                  </span>
                </div>
              )
            })}
      </Section>

      <Section title="Recent runs">
        {!detail ? (
          <p className="text-[11px] text-white/30">Loading…</p>
        ) : detail.recentRuns?.length ? (
          /* Folded, so a retried refusal reads as one outcome asked repeatedly
             rather than as many different failures. */
          collapseRuns(detail.recentRuns).slice(0, 8).map((r) => (
            <div key={r.id} className="py-1 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-white/70 truncate">{r.line}</span>
                <span className="text-[10px] flex-shrink-0" style={{
                  color: r.status === 'completed' ? '#34d399'
                    : r.status === 'failed' ? '#fb7185'
                    : r.status === 'blocked' ? '#fb923c' : '#94a3b8',
                }}>{r.status}</span>
              </div>
              {r.count > 1 && (
                <div className="text-[10px] text-white/35">
                  {`the same outcome ${r.count} times`}
                  {r.oldestAt && r.newestAt && r.oldestAt !== r.newestAt
                    ? `, ${ago(r.newestAt, landscape?.now)} back to ${ago(r.oldestAt, landscape?.now)}`
                    : ''}
                </div>
              )}
              {r.error && <div className="text-[10px]" style={{ color: '#fca5a5' }}>{r.error}</div>}
            </div>
          ))
        ) : (
          <p className="text-[11px] text-white/35">This agent has not run yet.</p>
        )}
      </Section>
    </Drawer>
  )
}

// ── Task flow drawer ─────────────────────────────────────────────────────────

/**
 * What Flow Inbox found, when the task was a mailbox lookup.
 *
 * ── The summary has to look different from the facts ─────────────────────────
 *
 * Sender, subject and date are read off the message and are exactly right. The
 * summary is written by a model and can be wrong about what the mail said. Set
 * in the same type at the same weight they read as equally settled, so the
 * summary is indented under its own attribution naming the model, and the
 * heading says it out loud.
 *
 * ── A missing summary says why ───────────────────────────────────────────────
 *
 * `unavailable` (no model) and `not_read` (past the cap, or nothing readable)
 * are drawn as the sentences they are, never as an empty line. A row that just
 * stops looks like an empty email.
 */
function MailFindings({ outputs }) {
  const threads = Array.isArray(outputs?.threads) ? outputs.threads : []
  if (!threads.length || !threads.some((t) => t?.summary)) return null

  const written = threads.filter((t) => t.summary?.state === 'written')
  const model = written[0]?.summary?.model

  return (
    <Section title={`Mail · ${threads.length}${written.length ? ` · ${written.length} summarised` : ''}`}>
      {model && (
        <p className="text-[9.5px] text-white/35 mb-1.5">
          Sender, subject and date are read from the message. Summaries are written by {model} and can be wrong.
        </p>
      )}
      {threads.map((t, i) => (
        <div
          key={t.threadId ?? i}
          className="py-1.5 border-b last:border-0"
          style={{ borderColor: 'var(--color-bg-glass-strong)' }}
        >
          <div className="text-[11px] text-white/80 leading-snug">{t.subject || '(no subject)'}</div>
          <div className="text-[9.5px] text-white/35 mt-0.5">
            {t.from || 'unknown sender'}{t.date ? ` · ${t.date}` : ''}
          </div>
          {t.summary?.state === 'written' ? (
            <p
              className="text-[10.5px] text-white/60 leading-snug mt-1 pl-2 border-l"
              style={{ borderColor: 'rgba(251,113,133,0.4)' }}
            >
              {t.summary.text}
            </p>
          ) : (
            <p className="text-[9.5px] text-white/30 mt-1 pl-2">
              {t.summary?.reason ?? 'No summary.'}
            </p>
          )}
        </div>
      ))}
    </Section>
  )
}

function TaskDrawer({ taskId, agents, onClose, onAct, busy }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    let alive = true
    getOsTask(taskId).then((x) => { if (alive) setD(x) }).catch(() => {})
    return () => { alive = false }
  }, [taskId])

  if (!d) {
    return <Drawer title="Task" onClose={onClose}><p className="text-[11px] text-white/30">Loading…</p></Drawer>
  }
  const t = d.task

  return (
    <Drawer
      title={t.title}
      subtitle={t.objective}
      // Whoever is holding the task. `AgentAvatar` falls back to the FlowAgent
      // mark for a scheduler or the system rather than borrowing a face, so an
      // unassigned task never appears to have an agent on it.
      avatar={t.assignedAgentId
        ? <AgentAvatar actorId={t.assignedAgentId} agents={agents} size={46} />
        : null}
      onClose={onClose}
    >
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-white/45 mb-3">
        <span>{t.status.replace(/_/g, ' ')}</span>
        {t.assignedAgentId && <span>{t.assignedAgentId}</span>}
        {t.attempts > 0 && <span>attempt {t.attempts}</span>}
      </div>

      {t.statusMessage && (
        <p className="text-[11.5px] mb-3 p-2 rounded border"
          style={{
            borderColor: 'var(--color-bg-glass-strong)',
            color: ['blocked', 'failed'].includes(t.status) ? '#fca5a5' : 'rgba(255,255,255,0.65)',
          }}>
          {t.statusMessage}
        </p>
      )}

      {d.plan && (
        <Section title="Plan">
          <p className="text-[11px] text-white/45 mb-2">{d.plan.expectedOutcome}</p>
          {d.plan.steps.map((s) => (
            <div key={s.id} className="flex items-start gap-2 py-[3px]">
              <span className="text-[10px] text-white/30 w-4 pt-0.5">{s.order}.</span>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-white/75">{s.objective}</div>
                <div className="text-[9.5px] text-white/35">
                  {s.status}{s.assignedAgentId ? ` · ${s.assignedAgentId}` : ''}
                </div>
                {s.resultSummary && <div className="text-[10px] text-white/50 mt-0.5">{s.resultSummary}</div>}
              </div>
            </div>
          ))}
        </Section>
      )}

      <MailFindings outputs={t.outputs} />

      {d.evidence?.length > 0 && (
        <Section title={`Evidence · ${d.evidence.length}`}>
          {d.evidence.slice(0, 6).map((e) => (
            <div key={e.id} className="py-1 border-b last:border-0" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
              <div className="text-[11px] text-white/70">{e.claim}</div>
              <div className="text-[9.5px] text-white/30">{e.stance} · reliability {e.reliability}</div>
            </div>
          ))}
        </Section>
      )}

      <div className="flex gap-1.5 mt-3">
        {['queued', 'running', 'planning'].includes(t.status) && (
          <button className="landscape-btn" disabled={busy} onClick={() => onAct(() => advanceOsTask(t.id))}>
            Advance
          </button>
        )}
        {t.status === 'failed' && (
          <button className="landscape-btn" disabled={busy} onClick={() => onAct(() => retryOsTask(t.id))}>
            Retry
          </button>
        )}
      </div>
    </Drawer>
  )
}

// ── Approval drawer ──────────────────────────────────────────────────────────

function ApprovalDrawer({ approval, agents, onClose, onDecide, busy }) {
  if (!approval) return null
  return (
    <Drawer
      title={approval.title}
      subtitle={`Requested by ${approval.requestedByAgentId}`}
      // Who is asking, shown rather than only named. This is the one dialog
      // where the answer changes what the system does next, and an approval
      // that cannot say plainly who wants it trains you to click yes.
      avatar={<AgentAvatar actorId={approval.requestedByAgentId} agents={agents} size={46} />}
      onClose={onClose}
    >
      <p className="text-[12px] text-white/70 mb-3">{approval.description}</p>

      {/* A prompt that cannot say why it is being shown trains the user to
          click yes. */}
      <p className="text-[11px] text-white/55 mb-3 border-l-2 pl-2" style={{ borderColor: 'rgba(251,191,36,0.5)' }}>
        {approval.reasonRequired}
      </p>

      <Section title="If you approve">
        <p className="text-[11px] text-white/65">{approval.expectedOutcome ?? 'The task continues.'}</p>
      </Section>

      {approval.risks?.length > 0 && (
        <Section title="Risks">
          {approval.risks.map((r, i) => <div key={i} className="text-[11px] text-white/55">· {r}</div>)}
        </Section>
      )}

      <details className="mb-3">
        <summary className="text-[10.5px] text-white/40 cursor-pointer hover:text-white/70">
          Exactly what will happen
        </summary>
        <pre className="text-[10px] text-white/50 mt-1.5 overflow-x-auto p-2 rounded" style={{ background: 'rgba(0,0,0,0.3)' }}>
          {JSON.stringify(approval.proposedAction, null, 2)}
        </pre>
      </details>

      <div className="flex gap-2">
        <button disabled={busy} onClick={() => onDecide('approved')}
          className="text-[11.5px] px-3 py-1.5 rounded border font-medium disabled:opacity-40"
          style={{ borderColor: 'rgba(52,211,153,0.45)', color: '#34d399', background: 'rgba(52,211,153,0.08)' }}>
          Approve
        </button>
        <button disabled={busy} onClick={() => onDecide('denied')}
          className="text-[11.5px] px-3 py-1.5 rounded border font-medium disabled:opacity-40"
          style={{ borderColor: 'var(--color-bg-glass-strong)', color: 'rgba(255,255,255,0.6)' }}>
          Decline
        </button>
      </div>
    </Drawer>
  )
}

// ── Tool drawer ──────────────────────────────────────────────────────────────

function ToolDrawer({ toolId, onClose, now }) {
  const [tools, setTools] = useState(null)
  useEffect(() => {
    let alive = true
    getOsTools().then((t) => { if (alive) setTools(t) }).catch(() => {})
    return () => { alive = false }
  }, [toolId])

  const tool = tools?.find((t) => t.id === toolId)
  if (!tools) {
    return <Drawer title="Tool" onClose={onClose}><p className="text-[11px] text-white/30">Loading…</p></Drawer>
  }
  if (!tool) {
    return <Drawer title="Tool" onClose={onClose}><p className="text-[11px] text-white/40">No such tool.</p></Drawer>
  }

  return (
    <Drawer title={tool.name} subtitle={tool.description} onClose={onClose}>
      <Section title="State">
        <Row k="Status" v={tool.status.replace(/_/g, ' ')} />
        <Row k="Last used" v={tool.lastUsedAt ? ago(tool.lastUsedAt, now) : 'never'} />
        {tool.lastCheckedAt && <Row k="Last checked" v={ago(tool.lastCheckedAt, now)} />}
        {tool.lastError && <Row k="Last error" v={tool.lastError} tone="#fca5a5" />}
      </Section>
      <Section title="Available to">
        <p className="text-[11px] text-white/65">
          {tool.agentsWithAccess?.length ? tool.agentsWithAccess.join(', ') : 'no agent'}
        </p>
      </Section>
      <Section title="Actions">
        <p className="text-[11px] text-white/65">{tool.supportedActions.join(', ') || 'none'}</p>
        {tool.requiresUserApprovalFor?.length > 0 && (
          <p className="text-[10.5px] mt-1" style={{ color: '#fbbf24' }}>
            Needs approval: {tool.requiresUserApprovalFor.join(', ')}
          </p>
        )}
      </Section>
    </Drawer>
  )
}

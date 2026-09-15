// src/agent-watch/landscape/layout.js
//
// Where each agent stands, and the vocabulary the scene speaks.
//
// ── Why the browser lays this out, not arithmetic ────────────────────────────
//
// Two earlier attempts failed in instructive ways.
//
// The first projected workspaces onto an isometric grid and let the browser
// scale one big SVG to the stage width. The labels scaled with it: a scene wide
// enough to separate nine workspaces, squeezed into a 570px column, rendered
// 12px text at 7px and put the cards on top of each other. Spacing them further
// apart only traded overlap for illegibility.
//
// The second computed pixel positions here and placed cards absolutely. That
// fixed the text size, and I checked 68,000 pairs of positions for overlap and
// found none — but the check assumed a card height I had guessed rather than
// measured. Real cards run 182-205px against an assumed 166, and at two columns
// the half-column stagger is narrower than a card, so a tall card would have
// landed on the row below. The arithmetic was sound; its input was wrong.
//
// So the cards are laid out by CSS Grid, which cannot overlap them whatever
// they contain — no height assumption to get wrong. The isometric read comes
// from diamond platforms and a per-column vertical step, and a per-column step
// is safe by construction: it moves a whole column together, so it changes no
// gap between any two cards.
//
// Route endpoints are then measured from the laid-out DOM rather than predicted,
// so the drawn scene and the real scene cannot disagree.

/** Minimum card width. The column count is derived from it, so a card can never
 *  be squeezed below the width its text was designed for. */
export const CARD_W = 172

/** Gap between grid tracks, and the vertical step applied per column to give
 *  the scene its isometric descent. */
export const GRID_GAP_X = 20
export const GRID_GAP_Y = 26
export const COL_STEP_Y = 26

const PAD_X = 16

/**
 * Where the agent stands, and where its floor goes.
 *
 * These three belong together because they are one fact — the height of the
 * figure's feet — and the two halves that need it live in different files. The
 * workspace renders the portrait; the scene draws the platform from the
 * measured centre of the box the workspace put it in. Kept apart, the figure
 * ends up hovering over its own floor or sunk through it, and nothing in either
 * file would look wrong.
 */
export const PORTRAIT_H = 78

/** Room kept under the feet for the platform's front half, so the card that
 *  follows does not cover it. */
const PLATFORM_CLEARANCE = 18

export const BOT_BOX_H = PORTRAIT_H + PLATFORM_CLEARANCE

/** Drop from the measured centre of the bot box to the platform's centre.
 *  Derived, never chosen: the floor goes where the feet are. */
export const PLATFORM_DROP = PORTRAIT_H - BOT_BOX_H / 2

/**
 * How many columns fit a container of this width.
 *
 * Capped at three: beyond that the routes between workspaces cross far enough
 * to stop being readable, which is the thing they exist to be.
 */
export function columnsFor(width) {
  const usable = Math.max(width - PAD_X * 2, CARD_W)
  return Math.max(1, Math.min(3, Math.floor((usable + GRID_GAP_X) / (CARD_W + GRID_GAP_X))))
}

/** The roster, in draw order. Index decides placement; the grid decides where
 *  that index lands, so the reading order is stable at every width — the user's
 *  mental map of where Research sits has to survive a resize. */
export const WORKSPACES = [
  {
    id: 'flow-watch',
    workspace: 'Watchtower',
    role: 'Detects meaningful signals, changes, and issues',
    accent: '#c084fc',
  },
  {
    id: 'flow-orchestrator',
    workspace: 'Command Tower',
    role: 'Plans, routes, and coordinates FlowAgent work',
    accent: '#2dd4bf',
  },
  {
    id: 'flow-research',
    workspace: 'Research Studio',
    role: 'Finds, compares, and verifies evidence',
    accent: '#38bdf8',
  },
  {
    id: 'venture-flow',
    workspace: 'Innovation Lab',
    role: 'Turns real problems into testable opportunities',
    accent: '#a78bfa',
  },
  {
    id: 'flow-critic',
    workspace: 'Review Chamber',
    role: 'Challenges evidence, assumptions, and risks',
    accent: '#fbbf24',
  },
  {
    id: 'flow-lab',
    workspace: 'Experiment Workshop',
    role: 'Designs and evaluates measurable experiments',
    accent: '#f472b6',
  },
  {
    id: 'poschi-intelligence',
    workspace: 'Poschi Desk',
    role: 'Reads verified Poschi reports. Cannot send anything',
    accent: '#f59e0b',
  },
  {
    id: 'flow-money',
    workspace: 'Finance Desk',
    role: 'Analyses financial goals, tradeoffs, and scenarios',
    accent: '#34d399',
  },
  {
    id: 'flow-trade',
    workspace: 'Market Terminal',
    role: 'Evaluates paper-trade strategies, context, and risk',
    accent: '#22d3ee',
  },
  {
    id: 'operations',
    workspace: 'Operations Hub',
    role: 'Organises tasks, projects, workflows, and execution',
    accent: '#818cf8',
  },
  {
    id: 'flow-inbox',
    workspace: 'Mail Room',
    // Says what it cannot do, like the Poschi Desk above. For an agent that
    // reaches the most personal thing here, the limit is the part worth
    // reading at a glance.
    role: 'Reads your mailbox with your approval. Never sends',
    accent: '#fb7185',
  },
]

export const byId = Object.fromEntries(WORKSPACES.map((w) => [w.id, w]))

// ── Status and maturity vocabulary ───────────────────────────────────────────
//
// Each carries a word as well as a colour, because status must never be
// communicated by colour alone.

export const STATUS = {
  working:              { label: 'Working',         color: '#38bdf8', mark: '▶' },
  available:            { label: 'Available',       color: '#94a3b8', mark: '•' },
  waiting_for_approval: { label: 'Waiting for you', color: '#fbbf24', mark: '!' },
  blocked:              { label: 'Blocked',         color: '#fb923c', mark: '⊘' },
  error:                { label: 'Error',           color: '#fb7185', mark: '✕' },
  disabled:             { label: 'Disabled',        color: '#64748b', mark: '–' },
}

export const MATURITY = {
  planned:    { label: 'Planned',    color: '#94a3b8', note: 'Declared, not built' },
  prototype:  { label: 'Prototype',  color: '#a78bfa', note: 'Works in limited paths' },
  active:     { label: 'Active',     color: '#38bdf8', note: 'Supports real tasks' },
  validated:  { label: 'Validated',  color: '#34d399', note: 'Tested and stable' },
  restricted: { label: 'Restricted', color: '#fbbf24', note: 'Strict safety controls' },
  deprecated: { label: 'Deprecated', color: '#64748b', note: 'No new work' },
}

export const TOOL_ACCESS = {
  connected:           { label: 'Connected',        color: '#34d399' },
  available:           { label: 'Available',        color: '#7dd3fc' },
  requires_permission: { label: 'Needs permission', color: '#fbbf24' },
  unavailable:         { label: 'Unavailable',      color: '#64748b' },
}

/** A short glyph per tool, so a tool row reads without a legend. */
export const TOOL_GLYPH = {
  web_research:   '🔎',
  knowledge_base: '📚',
  context_graph:  '🕸',
  task_system:    '✅',
  alpaca_paper:   '🛡',
}

/**
 * Whether a workspace should be drawn as unbuilt.
 *
 * Keyed on the implementation, not the label: an agent with no capability
 * registered is a blueprint whatever its definition claims, and this is the one
 * place the scene decides that.
 */
export function isBlueprint(agent) {
  return agent.maturity === 'planned' || !agent.hasImplementation
}

/**
 * How long ago something happened, against the runtime's clock.
 *
 * `now` is the server's timestamp rather than the browser's, and passing it is
 * not optional politeness: these ages are computed from timestamps the daemon
 * wrote, and a laptop whose clock is a few minutes out renders "3m ago" for
 * something that just happened — or a negative interval, which floors to
 * "just now" and hides the disagreement entirely.
 *
 * Returns an em dash for a missing timestamp rather than a number. A caller
 * with something better to say about an absence should test for it and say so;
 * this must never turn "no record" into "just now".
 */
export function ago(iso, now) {
  if (!iso) return '—'
  const ms = (now ? Date.parse(now) : Date.now()) - Date.parse(iso)
  if (!Number.isFinite(ms)) return '—'
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24)
  return d > 0 ? `${d}d ago` : h > 0 ? `${h}h ago` : m > 0 ? `${m}m ago` : 'just now'
}

/**
 * Runs, with consecutive repeats folded into one row.
 *
 * A retried block produces the identical run over and over, and the drawer
 * showed the last eight of them as eight separate lines. Flow Lab's read as
 * eight copies of "the hypothesis is not testable" — which looks like an agent
 * failing eight different times, and is actually one refusal asked again on a
 * timer. The reasonable conclusion from that screen was that the agent was
 * useless; the true one was that it had answered once and been asked 49 times.
 *
 * Only CONSECUTIVE identical outcomes fold. Two separate stretches of the same
 * failure with something else between them are two facts, and merging them
 * would hide that it recurred. Identity is the whole outcome — status, summary
 * and error — so a run that differs in any of them starts a new row.
 */
export function collapseRuns(runs) {
  const out = []
  for (const run of runs ?? []) {
    const line = run.outputSummary ?? run.inputSummary ?? run.id
    const prev = out[out.length - 1]
    if (prev && prev.status === run.status && prev.line === line && prev.error === run.error) {
      prev.count += 1
      // Runs arrive newest first, so each further match is older than the last.
      prev.oldestAt = run.startedAt ?? prev.oldestAt
      continue
    }
    out.push({
      id: run.id,
      line,
      status: run.status,
      error: run.error,
      count: 1,
      newestAt: run.startedAt,
      oldestAt: run.startedAt,
    })
  }
  return out
}

/**
 * When this agent last did anything, as a phrase the card can print.
 *
 * Three cases, and they must not collapse into each other:
 *
 *   working    — active NOW. A duration would be stale the moment it rendered,
 *                and "2h ago" beside a running agent reads as though it stopped.
 *   never run  — no run has ever been recorded. This is not the same as having
 *                run a very long time ago, and rendering it as a large age
 *                would invent a history the agent does not have.
 *   otherwise  — the age of the most recent run.
 *
 * The timestamp is when the activity STARTED, not when it ended — the registry
 * takes the later of a run's start and an emitted event — so the title says so.
 * "2h ago" next to a finished agent is naturally read as "finished 2h ago",
 * which is a different claim and one nothing here records.
 */
export function lastActive(agent, now) {
  if (agent?.status === 'working') {
    return { text: 'active now', known: true, title: 'This agent has work open right now.' }
  }
  if (!agent?.lastActivityAt) {
    return {
      text: 'never run',
      known: false,
      title: 'This agent has never run and has never recorded anything.',
    }
  }
  const age = ago(agent.lastActivityAt, now)
  return {
    text: age,
    known: true,
    title: `Last active ${age} (${agent.lastActivityAt}) — the most recent of its runs and the `
      + 'events it recorded. That is when the activity began, not when it finished.',
  }
}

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
    // Renamed from "Research Studio". The old name and role described a
    // literature desk, and the board read as though its job were to fetch
    // sources — which is how its examples ended up being about one product's
    // customers rather than about any of the owner's goals.
    workspace: 'Opportunity & Learning Studio',
    role: 'Finds income opportunities, product and system improvements, and evidence',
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

// ── What you can actually ask each agent ─────────────────────────────────────
//
// Eleven agents, and nothing on the board says what to type to reach any of
// them. The card lists capabilities in the system's own words — "task health",
// "mailbox_lookup" — which name the machinery rather than the request.
//
// Every line below was written against the agent's own `canHandle` regex in the
// daemon, so each one routes to the agent it is listed under. That is the whole
// value: a suggestion that gets handed to a different agent is worse than no
// suggestion, because it teaches you the board is wrong about itself. If a
// routing rule changes, these have to change with it.
//
// ── Why each one carries its `type` ─────────────────────────────────────────
//
// The first version inferred the task type from the wording, the way the New
// Work form does, and that broke the guarantee above on the very first row.
// "Monitor whether anything has gone quiet this week" is filed under Flow Watch
// and matched the `whether` rule, so it ran as a venture evaluation — whose
// plan template assigns every step to Research, Venture, Critic and Lab. The
// phrase reached Flow Watch's routing rule and the plan sent the work
// elsewhere, which is exactly the failure the list exists to avoid.
//
// So `lookup` is the default: it has no plan template, which leaves the
// orchestrator to pick an agent by `canHandle` — the rule these phrases were
// written against. A multi-step type is named only where the chain IS the
// point, and there the steps' own `preferredAgentId`s are what route the work.
//
// `planned` agents get intentions rather than examples, and the tab says so —
// offering a phrase that reaches nothing is the same failure in a quieter form.
const lookup = (text, goal) => ({ text, type: 'lookup', ...(goal ? { goal } : {}) })

/** Plan-backed, so the template's `preferredAgentId` routes the work rather
 *  than the wording — see the note above Flow Research's list. */
const research = (text, goal) => ({ text, type: 'research_question', ...(goal ? { goal } : {}) })

/**
 * The goal a piece of work is for.
 *
 * Flow Research serves five of these and the others one or two, so a flat list
 * of phrases reads as one undifferentiated job. Naming the goal on the row is
 * what stops "find me opportunities" from meaning everything and therefore
 * nothing — and it is the same vocabulary the Orchestrator should be attaching
 * work to.
 */
export const GOAL_CATEGORIES = [
  'Income', 'Product', 'Flow Trade', 'Knowledge', 'Agents',
  'Wealth', 'Operations', 'Venture', 'Poschi',
]

export const USE_CASES = {
  'flow-watch': [
    lookup('Check what needs attention right now'),
    lookup('Monitor whether anything has gone quiet this week'),
    lookup('Watch for failures across the scheduled work'),
  ],
  // ── Flow Research is not the Poschi research agent ────────────────────────
  //
  // The first version of this list was every example about salons, providers
  // and booking software — one product's customers. That quietly redefined a
  // cross-domain agent as a domain one, and the board would have taught it:
  // the examples are where someone learns what an agent is FOR.
  //
  // Grouped by goal, because Flow Research serves five of them and a flat list
  // reads as one. Poschi Intelligence remains the only Poschi-specific agent;
  // Flow Research helps it only when the Orchestrator asks a cross-domain
  // question, and does not take over its business-intelligence role.
  // ── Why every one of these is `research_question` and not `lookup` ────────
  //
  // A lookup has no plan, so the orchestrator picks the agent by `canHandle` —
  // and these phrases are full of other agents' trigger words by necessity.
  // "Worth VALIDATING this month" belongs to Flow Lab's rule; "OPPORTUNITIES"
  // belongs to Venture Flow's; "paper-TRADE evidence" to Flow Trade's. That is
  // not a naming accident, it is what cross-domain research work sounds like:
  // it names the domain it is researching.
  //
  // `research_question` has a plan template whose steps both name
  // flow-research, so the plan routes the work and the wording cannot steal it.
  // The alternative — rewording every line to dodge nine other regexes — would
  // have produced stilted prompts nobody would type, which defeats their second
  // job as examples.
  'flow-research': [
    research('Find practical revenue opportunities that fit my existing products and skills', 'Income'),
    research('Find buyers already paying for a workflow FlowAgent could improve', 'Income'),
    research('Compare credible ways to monetize one of my current applications', 'Income'),
    research('Identify a small product or automation worth validating this month', 'Income'),

    research('Identify the highest-leverage FlowAgent improvement from recent task outcomes', 'Product'),
    research('Find where agent tasks fail, stall, repeat work, or need manual correction', 'Product'),
    research('Compare agent-system patterns that would improve reliability', 'Product'),

    // Research about trading, which is not the same as changing how it trades.
    // Flow Trade keeps its own risk and execution boundaries; nothing here can
    // reach them, and the card says so.
    research('Identify strategies that lack adequate out-of-sample paper-trade evidence', 'Flow Trade'),
    research('Find the market regimes where current strategies underperform', 'Flow Trade'),
    research('Compare methods for evaluating expectancy and avoiding overfitting', 'Flow Trade'),

    research('Audit the knowledge base for gaps, staleness, contradictions and duplicates', 'Knowledge'),
    research('Find reusable lessons from completed tasks, decisions and experiments', 'Knowledge'),
    research('Find recommendations that were made but never had an outcome recorded', 'Knowledge'),

    research('Investigate recurring agent failure modes from recent agent runs', 'Agents'),
    research('Compare agent recommendations against what actually happened', 'Agents'),
  ],
  'venture-flow': [
    // The only place the four-agent chain is genuinely wanted.
    { text: 'Is there a viable income opportunity in the tools I already own', type: 'venture_opportunity_evaluation' },
    { text: 'Frame the opportunity behind a workflow people pay to avoid doing', type: 'venture_opportunity_evaluation' },
    lookup('Turn this into a testable hypothesis: small teams will pay to automate reporting'),
  ],
  'flow-critic': [
    lookup('Challenge the willingness-to-pay evidence behind this opportunity'),
    lookup('Review this hypothesis for weak assumptions and missing evidence'),
    lookup('Assess quality of the sources gathered on this question'),
  ],
  'flow-lab': [
    lookup('Design a low-cost demand test for this opportunity'),
    lookup('Design an experiment to validate this before any engineering work'),
    lookup('Measure whether this change actually improved the outcome'),
  ],
  'poschi-intelligence': [
    lookup('Analyse the latest Poschi report'),
    lookup('What does the Poschi data say about provider activation'),
    lookup('Read the Poschi weekly and tell me what changed'),
  ],
  'flow-trade': [
    lookup('Show the trading scorecard and expectancy by regime'),
    lookup('Which trading setups are actually validated'),
    lookup('What is the drawdown on the current strategies'),
  ],
  operations: [
    lookup('Check whether any scheduled job has failed this week'),
    lookup('Is anything overdue in the task system'),
    lookup('Report on the health of my scheduled workflows'),
  ],
  'flow-inbox': [
    { text: 'See if I got any emails from hello@deeperlearning.producthunt.com', type: 'mailbox_lookup' },
    { text: 'Summarise the mail from my accountant this week', type: 'mailbox_lookup' },
    // "Did anything arrive about the invoice" was here and reached Flow Inbox
    // only through the `mailbox_lookup` type. Typed into New Work it names no
    // mailbox and goes to web research — so as a line to copy it taught the
    // wrong lesson. These are examples as much as buttons.
    { text: 'Did any mail arrive about the invoice', type: 'mailbox_lookup' },
  ],
  // Coordinates rather than executes: its `canHandle` returns false for
  // everything, so listing phrases that "reach" it would be inventing a door.
  'flow-orchestrator': [],
  // Declared in the architecture, not built. Intentions, clearly labelled.
  'flow-money': [],
}

export function useCasesFor(agentId) {
  return USE_CASES[agentId] ?? []
}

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

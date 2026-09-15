// src/agent-watch/AgentBot.jsx
//
// The agent itself — a portrait standing on its platform — and a progress bar
// above it while it works.
//
// ── The portrait is the status indicator, not a decoration ───────────────────
//
// It replaced a drawn robot, and the swap is only safe if every distinction the
// robot carried survives it. The robot said things with its own body: a planned
// agent had a dark visor and no eyes, an errored one had flat lines instead of
// dots, a working one moved, a stalled one lost its glow. A photograph cannot
// change its face, so each of those moved to a layer around the portrait:
//
//   not built   — drained of colour and dimmed, and given no status pip at all.
//                 An agent that does not exist has no status to report, and a
//                 dot saying "idle" would be inventing one. Nothing else on the
//                 page is desaturated, so this reads as unbuilt at a glance.
//   error       — a ✕ pip. A shape, not a red tint, so it survives colour
//                 blindness; tinting a face red would also read as a mood
//                 rather than a fault.
//   waiting     — a ! pip.
//   blocked     — a ⊘ pip.
//   working     — the portrait breathes, and the ambient glow is on.
//   idle        — lit and still, with a • pip.
//   stalled     — keeps its status pip and colour, loses the glow. The glow is
//                 the part that reads as "there is energy in this right now",
//                 and a stalled agent has none. It must NOT become the unbuilt
//                 treatment: this agent is built and could work.
//
// Motion is reinforcement only, and is suppressed under prefers-reduced-motion;
// the pip, the colour and the card's own words all still carry the state.
//
// ── The progress bar ─────────────────────────────────────────────────────────
//
// This is where the honesty question actually bites. A task that is running but
// not reporting progress has `progress === undefined`, which is not zero — zero
// claims no progress has been made, when the truth is that nobody is counting.
// So an undetermined bar sweeps instead of filling, and says "working" rather
// than "0%".

import { portraitFor } from './agents/index.js'

const PALETTE = {
  orchestrator: { base: '#a78bfa', glow: 'rgba(167,139,250,0.55)' },
  domain:       { base: '#38bdf8', glow: 'rgba(56,189,248,0.55)' },
  learning:     { base: '#34d399', glow: 'rgba(52,211,153,0.55)' },
  proactive:    { base: '#fbbf24', glow: 'rgba(251,191,36,0.55)' },
}

const DORMANT = { base: '#4b5563', glow: 'rgba(75,85,99,0.0)' }
const ERROR   = { base: '#fb7185', glow: 'rgba(251,113,133,0.55)' }
const WAITING = { base: '#fbbf24', glow: 'rgba(251,191,36,0.5)' }

/** One place that decides how a bot looks, so the card and the bot can never
 *  disagree about what an agent is doing. */
function appearance({ status, hasImplementation, maturity }) {
  if (maturity === 'planned' || !hasImplementation) {
    return { ...DORMANT, mood: 'dormant' }
  }
  if (status === 'error')                return { ...ERROR,   mood: 'error' }
  if (status === 'waiting_for_approval') return { ...WAITING, mood: 'waiting' }
  if (status === 'blocked')              return { base: '#fb923c', glow: 'rgba(251,146,60,0.45)', mood: 'blocked' }
  if (status === 'disabled')             return { ...DORMANT, mood: 'dormant' }
  return { mood: status === 'working' ? 'working' : 'idle' }
}

/**
 * The pip on the portrait's shoulder, per mood.
 *
 * A glyph as well as a colour, so status never rests on hue alone. `dormant` is
 * deliberately absent rather than grey: an agent that has not been built is not
 * reporting a status, and the honest drawing of "no status" is no pip.
 */
const PIP = {
  working: { mark: '▶', label: 'Working' },
  idle:    { mark: '•', label: 'Idle' },
  waiting: { mark: '!', label: 'Waiting for you' },
  blocked: { mark: '⊘', label: 'Blocked' },
  error:   { mark: '✕', label: 'Error' },
  dormant: null,
}

const initialsOf = (name) => String(name ?? '?')
  .split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'

/**
 * @param size     Height of the portrait in pixels. The figure is bottom-aligned
 *                 in a box of this height, so its feet land on the platform the
 *                 scene draws under it — the box is measured, the platform is
 *                 drawn from that measurement, and neither guesses.
 * @param stalled  The agent's work has stopped and nothing will restart it
 *                 without a person.
 */
export default function AgentBot({ agent, size = 56, compact = false, stalled = false }) {
  const category = PALETTE[agent.category] ?? PALETTE.domain
  const look = appearance(agent)
  const base = look.base ?? category.base
  const glow = look.glow ?? category.glow

  const working = look.mood === 'working'
  const dormant = look.mood === 'dormant'
  /** Radiating. An unbuilt agent never is, and a stalled one has stopped. */
  const lit = !dormant && !stalled
  const pip = PIP[look.mood]
  const portrait = portraitFor(agent.id)

  const vars = { '--agent-accent': base, '--agent-glow': glow }

  // At list size a whole figure collapses into mush, so the compact form is the
  // head in a ring: the crop keeps the one part that identifies the agent, and
  // the ring carries the colour. It has no room for a glyph, which is why it is
  // only ever used beside the actor's name in text.
  if (compact) {
    return (
      <span
        className="agent-bot agent-bot-compact"
        data-mood={look.mood}
        style={{ ...vars, width: size, height: size }}
        aria-hidden="true"
      >
        {portrait
          ? <img className="agent-bot-portrait" src={portrait} alt="" draggable="false" />
          : <span className="agent-bot-anon" style={{ fontSize: Math.round(size * 0.4) }}>
              {initialsOf(agent.name)}
            </span>}
      </span>
    )
  }

  const pipSize = Math.max(14, Math.min(20, Math.round(size * 0.26)))

  return (
    <span
      className={`agent-bot agent-bot-full${working ? ' agent-bot-working' : ''}`}
      data-mood={look.mood}
      style={{ ...vars, width: size, height: size }}
      aria-hidden="true"
    >
      {lit && <span className="agent-bot-halo" />}
      <span className="agent-bot-contact" />
      <span className="agent-bot-body">
        {portrait
          ? <img className="agent-bot-portrait" src={portrait} alt="" draggable="false" />
          : <span className="agent-bot-anon" style={{ fontSize: Math.round(size * 0.3) }}>
              {initialsOf(agent.name)}
            </span>}
      </span>
      {pip && (
        <span
          className="agent-bot-pip"
          data-mark={pip.mark}
          style={{ width: pipSize, height: pipSize, fontSize: Math.round(pipSize * 0.6) }}
        >
          {pip.mark}
        </span>
      )}
    </span>
  )
}


/**
 * The portrait for whoever caused something, wherever an actor is named.
 *
 * Falls back to a neutral mark when the actor is not a registered agent — the
 * user, the system, the scheduler. Giving those a face would say an agent did
 * something a person did, which is the sort of small untruth that makes a whole
 * activity feed untrustworthy.
 */
export function AgentAvatar({ actorId, agents, size = 22, title }) {
  const agent = agents?.find?.((a) => a.id === actorId)
  if (agent) {
    return (
      <span title={title ?? agent.name} style={{ display: 'inline-flex' }}>
        <AgentBot agent={agent} size={size} compact />
      </span>
    )
  }
  // A person is not FlowAgent. The bolt means "the system did this", so an
  // action somebody took keeps a human mark — putting the product's own logo on
  // it would quietly reassign authorship, which is the kind of small untruth an
  // activity feed cannot afford.
  const human = actorId === 'user'
  return (
    <span
      title={title ?? (human ? 'You' : `FlowAgent · ${actorId || 'system'}`)}
      className="grid place-items-center rounded-full flex-shrink-0"
      style={{
        width: size, height: size,
        background: human ? 'rgba(167,139,250,0.16)' : 'rgba(134,59,255,0.12)',
        border: `1px solid ${human ? 'rgba(167,139,250,0.4)' : 'rgba(134,59,255,0.35)'}`,
        fontSize: Math.round(size * 0.42),
        color: human ? '#a78bfa' : undefined,
      }}
    >
      {human ? 'You'.charAt(0) : <FlowAgentBolt size={Math.round(size * 0.46)} />}
    </span>
  )
}

/** The FlowAgent mark, for anything the system itself did — a schedule firing,
 *  an internal service, the orchestrator's own bookkeeping. */
export function FlowAgentBolt({ size = 18 }) {
  return (
    <svg
      width={size} height={Math.round((size * 46) / 48)} viewBox="0 0 48 46"
      fill="none" aria-hidden="true" style={{ display: 'block' }}
    >
      <path
        fill="#863bff"
        d="M25.946 44.938c-.664.845-2.021.375-2.021-.698V33.937a2.26 2.26 0 0 0-2.262-2.262H10.287c-.92
           0-1.456-1.04-.92-1.788l7.48-10.471c1.07-1.497 0-3.578-1.842-3.578H1.237c-.92 0-1.456-1.04-.92-1.788L10.013.474c.214-.297.556-.474.92-.474h28.894c.92
           0 1.456 1.04.92 1.788l-7.48 10.471c-1.07 1.498 0 3.579 1.842 3.579h11.377c.943 0 1.473 1.088.89 1.83L25.947 44.94z"
      />
    </svg>
  )
}

/**
 * The bar that appears above a working bot.
 *
 * Three states, and the middle one is the reason this is not a one-liner:
 *
 *   determinate   — the task reported a number; fill to it
 *   indeterminate — the task is running and reporting nothing; sweep, and say
 *                   "working" rather than "0%"
 *   step-derived  — no task-level number, but the plan knows which step of how
 *                   many, which is a real fraction and better than nothing
 */
export function progressReading(agent) {
  // An agent with no task in hand has no progress to report — and an empty bar
  // would claim it had made none.
  if (!agent.currentTaskId && agent.status !== 'working') return null

  const explicit = typeof agent.currentTaskProgress === 'number'
    ? Math.max(0, Math.min(1, agent.currentTaskProgress))
    : null

  const step = agent.currentStep
  // Steps completed, not steps started: being on step 2 of 4 means one is done.
  const fromStep = step && step.total > 0 ? (step.order - 1) / step.total : null

  const value = explicit ?? fromStep
  return {
    value,
    label: explicit != null
      ? `${Math.round(explicit * 100)}%`
      : step
        ? `step ${step.order} of ${step.total}`
        : 'working',
    // What the bar is measuring, so it can never be read as pure progress when
    // the work is in fact halted at that point.
    caption: step?.objective ?? agent.currentTaskTitle ?? 'Working',
    tone: PALETTE[agent.category]?.base ?? '#38bdf8',
  }
}

export function AgentProgress({ agent }) {
  if (agent.status !== 'working') return null
  const reading = progressReading(agent)
  if (!reading) return null
  const { value, label, tone, caption } = reading

  return (
    <div className="w-full mb-1.5" aria-label={`Progress: ${label}`}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[9.5px] text-white/45 truncate pr-2">{caption}</span>
        <span className="text-[9.5px] tabular-nums flex-shrink-0" style={{ color: tone }}>{label}</span>
      </div>
      <div
        className="h-[3px] rounded-full overflow-hidden relative"
        style={{ background: 'rgba(255,255,255,0.08)' }}
        role="progressbar"
        aria-valuenow={value != null ? Math.round(value * 100) : undefined}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        {value != null ? (
          <div
            className="h-full rounded-full transition-[width] duration-700 ease-out"
            style={{ width: `${Math.max(2, value * 100)}%`, background: tone, boxShadow: `0 0 8px ${tone}` }}
          />
        ) : (
          // Sweeps rather than fills. Claiming a percentage we do not have
          // would be inventing a number.
          <div
            className="agent-progress-sweep h-full rounded-full"
            style={{ background: `linear-gradient(90deg, transparent, ${tone}, transparent)` }}
          />
        )}
      </div>
    </div>
  )
}

// src/agent-watch/AgentBot.jsx
//
// A small robot per agent, and a progress bar above it while it works.
//
// The bot is not decoration — it is the status indicator, so its appearance has
// to be driven entirely by real state and has to keep the distinctions the rest
// of the page keeps:
//
//   A `planned` agent is powered down: dark visor, no eyes, no glow, antenna
//   dark. It is not a broken bot, it is an unbuilt one, and it must not read as
//   an idle bot that could pick up work.
//
//   A working bot is lit and moving. An errored one is red and its eye is a
//   flat line. Idle sits between: lit but still.
//
// The progress bar is where the honesty question actually bites. A task that is
// running but not reporting progress has `progress === undefined`, which is not
// zero — zero claims no progress has been made, when the truth is that nobody
// is counting. So an undetermined bar sweeps instead of filling, and says
// "working" rather than "0%".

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
 * @param stalled  The agent's work has stopped and nothing will restart it
 *                 without a person. Distinct from `dormant`: this bot is built
 *                 and could work, it just has nothing live in front of it. So
 *                 it keeps its status colour — hiding "blocked" would be worse
 *                 than any of this — and loses the ambient glow, which is the
 *                 part that reads as "there is energy in this thing right now".
 */
export default function AgentBot({ agent, size = 56, compact = false, stalled = false }) {
  const category = PALETTE[agent.category] ?? PALETTE.domain
  const look = appearance(agent)
  const base = look.base ?? category.base
  const glow = look.glow ?? category.glow

  const working = look.mood === 'working'
  const dormant = look.mood === 'dormant'
  /** Radiating. A dormant bot never is, and a stalled one has stopped. */
  const lit = !dormant && !stalled
  // Ids must be unique per rendered instance, not per agent: the same agent
  // appears in a list and in its own card, and duplicate gradient ids make the
  // second one inherit the first's fill.
  const id = `bot-${agent.id}-${compact ? 'c' : 'f'}`

  // At list size the body, arms and contact shadow collapse into mush. The
  // compact form drops them and keeps what actually carries the state: colour,
  // visor, eyes and the antenna light.
  if (compact) {
    return (
      <svg
        width={size} height={size} viewBox="0 0 40 40"
        aria-hidden="true" style={{ overflow: 'visible', display: 'block', flexShrink: 0 }}
        className={working ? 'agent-bot-working' : undefined}
      >
        <defs>
          <linearGradient id={`${id}-body`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity={dormant ? 0.10 : 0.30} />
            <stop offset="45%" stopColor={base} stopOpacity={dormant ? 0.26 : 0.8} />
            <stop offset="100%" stopColor="#000000" stopOpacity={0.4} />
          </linearGradient>
        </defs>
        <g className="agent-bot-body">
          <circle cx="20" cy="5" r="2" fill={dormant ? '#374151' : base}>
            {working && <animate attributeName="opacity" values="1;0.3;1" dur="1.4s" repeatCount="indefinite" />}
          </circle>
          <line x1="20" y1="8" x2="20" y2="11" stroke={base} strokeWidth="1.6" strokeOpacity={dormant ? 0.35 : 0.8} strokeLinecap="round" />
          <rect x="5" y="11" width="30" height="24" rx="8" fill={`url(#${id}-body)`} stroke={base} strokeOpacity={dormant ? 0.28 : 0.55} strokeWidth="1.2" />
          <rect x="10" y="16" width="20" height="12" rx="5" fill="#05070f" fillOpacity="0.95" />
          {!dormant && look.mood !== 'error' && (
            <>
              <circle cx="16" cy="22" r="2.4" fill={base}>
                {working && <animate attributeName="r" values="2.4;1;2.4" dur="2.6s" repeatCount="indefinite" />}
              </circle>
              <circle cx="24" cy="22" r="2.4" fill={base}>
                {working && <animate attributeName="r" values="2.4;1;2.4" dur="2.6s" repeatCount="indefinite" />}
              </circle>
            </>
          )}
          {look.mood === 'error' && (
            <>
              <line x1="13" y1="22" x2="18.5" y2="22" stroke={base} strokeWidth="2.4" strokeLinecap="round" />
              <line x1="21.5" y1="22" x2="27" y2="22" stroke={base} strokeWidth="2.4" strokeLinecap="round" />
            </>
          )}
        </g>
      </svg>
    )
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      style={{ overflow: 'visible', display: 'block' }}
      className={working ? 'agent-bot-working' : undefined}
    >
      <defs>
        {/* Top-lit body gradient — the main source of the dimensional read. */}
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%"   stopColor="#ffffff" stopOpacity={dormant ? 0.10 : 0.30} />
          <stop offset="42%"  stopColor={base}    stopOpacity={dormant ? 0.26 : 0.78} />
          <stop offset="100%" stopColor="#000000" stopOpacity={0.42} />
        </linearGradient>

        {/* Visor: dark glass with a light sheen at the top edge. */}
        <linearGradient id={`${id}-visor`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%"   stopColor="#ffffff" stopOpacity={dormant ? 0.06 : 0.20} />
          <stop offset="35%"  stopColor="#05070f" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#05070f" stopOpacity="1" />
        </linearGradient>

        <radialGradient id={`${id}-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%"   stopColor={base} stopOpacity={lit ? 0.5 : 0} />
          <stop offset="100%" stopColor={base} stopOpacity="0" />
        </radialGradient>

        <linearGradient id={`${id}-shadow`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%"   stopColor="#000" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#000" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Ambient glow. Absent entirely when dormant — an unbuilt agent should
          not appear to be radiating anything — and absent when stalled, where
          it is the single thing that made a stopped agent read as a busy one. */}
      {lit && <circle cx="32" cy="30" r="26" fill={`url(#${id}-glow)`} />}

      {/* Contact shadow. Grounds the bot so it reads as an object on a surface
          rather than a flat sticker. */}
      <ellipse cx="32" cy="57" rx="15" ry="3.2" fill={`url(#${id}-shadow)`} />

      <g className="agent-bot-body">
        {/* Antenna */}
        <line x1="32" y1="10" x2="32" y2="4" stroke={base} strokeWidth="1.6" strokeOpacity={dormant ? 0.35 : 0.8} strokeLinecap="round" />
        <circle cx="32" cy="3" r="2.4" fill={dormant ? '#374151' : base}>
          {working && (
            <animate attributeName="opacity" values="1;0.35;1" dur="1.4s" repeatCount="indefinite" />
          )}
        </circle>

        {/* Head */}
        <rect x="14" y="10" width="36" height="28" rx="9" fill={`url(#${id}-body)`} stroke={base} strokeOpacity={dormant ? 0.28 : 0.55} strokeWidth="1" />
        {/* Specular highlight along the top-left, which is what sells the
            curvature more than the gradient alone. */}
        <path d="M19 15 Q22 12 28 11.4" stroke="#fff" strokeOpacity={dormant ? 0.10 : 0.32} strokeWidth="1.6" fill="none" strokeLinecap="round" />

        {/* Visor */}
        <rect x="19" y="16" width="26" height="14" rx="6" fill={`url(#${id}-visor)`} />

        {/* Eyes. A dormant bot has none — the visor is simply dark. An errored
            one has flat lines rather than dots, which reads as "wrong" without
            needing colour alone to carry it (and so survives colour-blindness). */}
        {!dormant && look.mood !== 'error' && (
          <>
            <circle cx="26.5" cy="23" r="2.6" fill={base}>
              {working && <animate attributeName="r" values="2.6;1.1;2.6" dur="2.6s" repeatCount="indefinite" />}
            </circle>
            <circle cx="37.5" cy="23" r="2.6" fill={base}>
              {working && <animate attributeName="r" values="2.6;1.1;2.6" dur="2.6s" repeatCount="indefinite" />}
            </circle>
          </>
        )}
        {look.mood === 'error' && (
          <>
            <line x1="23.5" y1="23" x2="29.5" y2="23" stroke={base} strokeWidth="2.4" strokeLinecap="round" />
            <line x1="34.5" y1="23" x2="40.5" y2="23" stroke={base} strokeWidth="2.4" strokeLinecap="round" />
          </>
        )}

        {/* Body */}
        <rect x="21" y="39" width="22" height="14" rx="5" fill={`url(#${id}-body)`} stroke={base} strokeOpacity={dormant ? 0.25 : 0.45} strokeWidth="1" />
        {/* Chest light — the clearest single "is it on" signal. */}
        <circle cx="32" cy="46" r="2.2" fill={dormant ? '#374151' : base} fillOpacity={dormant ? 1 : 0.95}>
          {working && <animate attributeName="fillOpacity" values="0.95;0.3;0.95" dur="1.8s" repeatCount="indefinite" />}
        </circle>

        {/* Arms */}
        <rect x="11" y="40" width="7" height="4" rx="2" fill={base} fillOpacity={dormant ? 0.2 : 0.55} />
        <rect x="46" y="40" width="7" height="4" rx="2" fill={base} fillOpacity={dormant ? 0.2 : 0.55} />
      </g>
    </svg>
  )
}


/**
 * The bot for whoever caused something, wherever an actor is named.
 *
 * Falls back to a neutral mark when the actor is not a registered agent — the
 * user, the system, the scheduler. Giving those a robot would say an agent did
 * something a person did, which is the sort of small untruth that makes a
 * whole activity feed untrustworthy.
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
  const human = actorId === 'user'
  return (
    <span
      title={title ?? (human ? 'You' : actorId || 'system')}
      className="grid place-items-center rounded-full flex-shrink-0"
      style={{
        width: size, height: size,
        background: human ? 'rgba(167,139,250,0.16)' : 'rgba(255,255,255,0.06)',
        border: `1px solid ${human ? 'rgba(167,139,250,0.4)' : 'rgba(255,255,255,0.12)'}`,
        fontSize: Math.round(size * 0.42),
        color: human ? '#a78bfa' : 'rgba(255,255,255,0.45)',
      }}
    >
      {human ? 'You'.charAt(0) : '·'}
    </span>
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

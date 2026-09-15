// src/agent-watch/landscape/Workspace.jsx
//
// One agent's place in the landscape: the bot, a progress bar above it while it
// has work, and a card underneath saying what is happening.
//
// ── Everything here is a claim about the runtime ─────────────────────────────
//
// The bot's appearance is decided by AgentBot from the agent's real maturity,
// implementation and status — an unbuilt agent is drawn powered down, not
// styled differently. The progress bar reads from real plan steps and refuses
// to show a number nobody counted. The tool chips show the Tool Registry's own
// state. The approval badge exists only while a pending ApprovalRequest does.
//
// ── Nothing here may size itself ─────────────────────────────────────────────
//
// The workspace fills its grid cell and takes its height from its content. It
// must never set its own width or push past its cell: CSS Grid is what
// guarantees two cards cannot overlap, and a `min-width` or an unwrapped long
// string is exactly how a card escapes its track and breaks that guarantee.
// Every string below is clamped or truncated for that reason.

import AgentBot, { progressReading } from '../AgentBot.jsx'
import {
  STATUS, MATURITY, TOOL_ACCESS, TOOL_GLYPH, isBlueprint, BOT_BOX_H, PORTRAIT_H, lastActive,
} from './layout.js'

/**
 * The bar above a working bot.
 *
 * Three states, and the middle one is why this is not a one-liner: a task that
 * is running and reporting nothing has no percentage, so the bar sweeps and
 * says "working" instead of filling to 0% and claiming nothing has happened.
 */
function ProgressBar({ reading, halted }) {
  const { value, label, tone, caption } = reading
  return (
    <div className="w-full px-0.5" aria-label={`Progress: ${label}`}>
      <div className="flex items-center justify-between gap-2 mb-[3px]">
        <span className="text-[9px] text-white/40 truncate">{caption}</span>
        <span className="text-[9px] tabular-nums flex-shrink-0" style={{ color: tone }}>{label}</span>
      </div>
      <div
        className="h-[3px] rounded-full overflow-hidden relative"
        style={{ background: 'rgba(255,255,255,0.09)' }}
        role="progressbar"
        aria-valuenow={value != null ? Math.round(value * 100) : undefined}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        {value != null ? (
          <div
            className="h-full rounded-full transition-[width] duration-700 ease-out"
            style={{
              width: `${Math.max(2, value * 100)}%`,
              background: tone,
              // A halted bar must not pulse like a moving one. The fill still
              // shows how far the work got; the glow is what says "and it is
              // still going", so it comes off when it isn't.
              boxShadow: halted ? 'none' : `0 0 8px ${tone}`,
              opacity: halted ? 0.55 : 1,
            }}
          />
        ) : halted ? (
          // Nothing is moving, so nothing sweeps. An empty track under a
          // "blocked" label is the truth: no measurement, and no motion either.
          <div className="h-full rounded-full" style={{ width: '100%', background: 'rgba(255,255,255,0.06)' }} />
        ) : (
          <div
            className="agent-progress-sweep h-full rounded-full"
            style={{ background: `linear-gradient(90deg, transparent, ${tone}, transparent)` }}
          />
        )}
      </div>
    </div>
  )
}

export default function Workspace({
  spec, agent, task, approvals, botRef, report,
  onOpenAgent, onOpenApproval, onOpenTool, onOpenReport, onDismissTask, onDismissReport,
  focused, dimmed, learningWindowHours = 24, now,
}) {
  const blueprint = isBlueprint(agent)
  const status = STATUS[agent.status] ?? STATUS.available
  const maturity = MATURITY[agent.maturity] ?? MATURITY.planned
  const accent = blueprint ? '#64748b' : spec.accent

  const needsApproval = approvals.length > 0
  const halted = agent.status === 'blocked' || agent.status === 'waiting_for_approval'
    || agent.status === 'error'

  /**
   * Blocked with nothing left to resume.
   *
   * `halted` covers everything that has stopped, including the kinds that start
   * again on their own — a search waiting out a CAPTCHA is genuinely paused
   * part-way through, and its bar is still measuring something real. This is
   * the narrower case the runtime reports as `stalled`: no attempt will change
   * the outcome until a person acts, so there is no work in flight to draw.
   */
  const stalled = Boolean(task?.stalled)

  /**
   * Out of automatic attempts.
   *
   * Deliberately not the same thing as `stalled`. A stalled task cannot
   * succeed however many times it is run; this one has simply had every go the
   * driver is going to give it, and might well succeed if a person asks again.
   * Collapsing them would put "this will not clear on its own" over work that
   * might, which is the more damaging of the two errors — it tells you to give
   * up on something that was only ever paused.
   *
   * `&& !stalled` because a task can be both, and the stalled banner says more:
   * it names a reason, where this one only reports a count.
   */
  const exhausted = Boolean(task?.retriesExhausted) && !stalled

  /** When this agent last did anything. Computed against the runtime's clock,
   *  not the browser's — see `ago` in layout.js. */
  const age = lastActive(agent, now)

  /** The one line under the status. `known` is false when the runtime recorded
   *  no reason, so the card can say that instead of filling the gap. */
  const detail = (() => {
    if (blueprint) {
      return { known: true, text: agent.statusMessage ?? 'Declared in the architecture; not built.' }
    }
    const said = agent.currentStep?.objective
      ?? agent.currentTaskTitle
      ?? agent.lastError
      ?? task?.statusMessage
    if (said) return { known: true, text: said }
    if (halted) return { known: false, text: `${status.label} — no reason recorded.` }
    return { known: true, text: spec.role }
  })()

  // Plan steps are a real fraction even when the task itself reports no
  // number, so the bar prefers the agent's own reading and falls back to them.
  //
  // A stalled agent gets none of it. A bar reading "step 3 of 4" over work that
  // will never reach step 4 is a claim about the future, and the honest way to
  // draw an agent with nothing in flight is the way it looks before it starts.
  const reading = blueprint || stalled || exhausted ? null : (
    progressReading(agent)
    ?? (task && task.stepsTotal > 0
      ? {
          value: task.progress,
          label: `${task.stepsDone} of ${task.stepsTotal} steps`,
          caption: task.title,
          tone: accent,
        }
      : null)
  )

  return (
    <div
      className="landscape-workspace"
      style={{ opacity: dimmed ? 0.32 : 1 }}
      role="button"
      tabIndex={0}
      aria-label={`${agent.name}. ${maturity.label}. ${status.label}. ${agent.currentTaskTitle ?? 'No current task'}`}
      onClick={(e) => { e.stopPropagation(); onOpenAgent(agent.id) }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenAgent(agent.id) }
      }}
    >
      {/* ── Progress, above the bot ── */}
      <div style={{ height: 26 }} className="flex items-end">
        {reading && <ProgressBar reading={reading} halted={halted} />}
      </div>

      {/* ── The agent, with whatever is demanding attention pinned to it ──
          The figure is anchored to the TOP of this box, not stretched through
          it: the slack underneath is where the platform's front half is drawn,
          and the scene locates the platform from this box's measured centre. */}
      <div ref={botRef} className="relative flex justify-center items-start" style={{ height: BOT_BOX_H }}>
        <AgentBot agent={agent} size={PORTRAIT_H} stalled={stalled} />

        {/* The report, spoken by the agent making it. Clicking opens the whole
            thing — the bubble carries only the one line that decides whether
            you want to. */}
        {report && (
          <div className="landscape-bubble-wrap">
            <button
              className={`landscape-bubble ${report.isNew ? 'landscape-bubble-new' : ''}`}
              style={{
                borderColor: report.tone,
                color: report.tone,
                background: 'rgba(9,12,20,0.94)',
              }}
              onClick={(e) => { e.stopPropagation(); onOpenReport?.() }}
              aria-label={`${agent.name} has a report: ${report.headline}. Open it.`}
            >
              <span className="block text-[8.5px] uppercase tracking-wide opacity-70 mb-[2px]">
                {report.label}
              </span>
              <span className="block text-white/85 landscape-clamp-2">{report.headline}</span>
            </button>
            {/* The bubble is a notification, not the state itself, so dismissing
                it changes nothing about the task — and it comes back the moment
                the orchestrator reports something different. */}
            {onDismissReport && (
              <button
                onClick={(e) => { e.stopPropagation(); onDismissReport(report) }}
                className="landscape-bubble-close"
                aria-label="Dismiss this report. It returns if the situation changes."
                title="Dismiss. It returns if the situation changes."
              >
                ×
              </button>
            )}
          </div>
        )}

        {needsApproval && (
          <button
            onClick={(e) => { e.stopPropagation(); onOpenApproval(approvals[0].id) }}
            className="landscape-beacon"
            style={{ borderColor: '#fbbf24', color: '#fbbf24', background: 'rgba(251,191,36,0.14)' }}
            aria-label={`${approvals.length} approval${approvals.length > 1 ? 's' : ''} waiting from ${agent.name}`}
          >
            {approvals.length > 1 ? approvals.length : '!'}
          </button>
        )}
        {agent.recentLearningCount > 0 && (
          <span
            className="landscape-marker"
            style={{ borderColor: '#34d399', color: '#34d399', background: 'rgba(52,211,153,0.14)' }}
            /* The window is named, not implied. "Recent" read as a time window
               while the number was actually taken from the last 60 events
               system-wide, so it moved when other agents got busy and meant
               nothing a reader could act on. */
            title={`${agent.recentLearningCount} learning record${agent.recentLearningCount === 1 ? '' : 's'}`
              + ` in the last ${learningWindowHours} hours — evidence, outcomes, lessons and graph updates`
              + ` this agent contributed`}
          >
            {agent.recentLearningCount}
          </span>
        )}
      </div>

      {/* ── The card ── */}
      <div
        className="landscape-card"
        style={{
          borderColor: focused ? accent : blueprint ? 'rgba(148,163,184,0.25)' : `${accent}3d`,
          boxShadow: focused ? `0 0 0 1px ${accent}` : undefined,
        }}
      >
        <div className="flex items-baseline justify-between gap-1.5">
          <span className="text-[12px] font-semibold text-white/92 truncate">{agent.name}</span>
          <span
            title={maturity.note}
            className="text-[8px] font-semibold rounded-full px-1.5 py-px flex-shrink-0 border"
            style={{ color: maturity.color, borderColor: `${maturity.color}55` }}
          >
            {maturity.label}
          </span>
        </div>

        {/* Status, as a word and a mark — never colour alone. The age sits at
            the far end of the same line: status says what the agent is doing,
            and this says when it last did anything, which is the pair a reader
            needs to tell a busy board from a stopped one.

            "never run" is deliberately a phrase rather than a dash. An agent
            that has never started is not an agent whose age is unknown, and a
            large number would invent a history it does not have. */}
        <div className="flex items-baseline justify-between gap-1.5 mt-1">
          <span className="flex items-center gap-1 min-w-0">
            <span className="text-[9.5px] font-bold flex-shrink-0" style={{ color: status.color }}>
              {status.mark}
            </span>
            <span className="text-[10px] font-semibold truncate" style={{ color: status.color }}>
              {status.label}
            </span>
          </span>
          <span
            title={age.title}
            className="text-[9px] tabular-nums flex-shrink-0"
            style={{ color: age.known ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.3)' }}
          >
            {age.text}
          </span>
        </div>

        {/* What it is doing, or plainly that it is not. Two lines, clamped —
            an unbounded line is how a card grows into its neighbour.

            A halted agent must never fall back to its job description: an
            agent reading "Blocked" above "Finds, compares and verifies
            evidence" looks like it is doing exactly that. The reason lives on
            the task, not the agent, so that is where this reads it — and when
            nothing recorded one, it says so rather than filling the space. */}
        <p
          className="text-[9.5px] mt-1 landscape-clamp-2"
          style={{ color: halted && !detail.known ? 'rgba(252,165,165,0.75)' : 'rgba(255,255,255,0.55)' }}
        >
          {detail.text}
        </p>

        {agent.currentGoalTitle && (
          <p className="text-[9px] text-white/32 mt-0.5 truncate">for: {agent.currentGoalTitle}</p>
        )}

        {/* ── Setting a dead-ended task aside ──
            Only for `stalled`: a block that clears itself will, and offering to
            dismiss it would invite the user to cancel work that was about to
            continue. A stalled one never will — no attempt changes the answer —
            so it sits on the board reading "Blocked" forever, and the agent
            reads blocked with it long after it has moved on to other work.

            Cancels the task rather than hiding the banner. The reason is
            recorded and the task keeps its history: this is "I have seen this
            and I am not acting on it", not "this never happened". */}
        {/* ── Out of automatic attempts ──
            The card has to say this, or a task the driver has quietly stopped
            driving looks exactly like one still waiting out its backoff — the
            same "Blocked", the same everything, forever. The count is shown
            rather than the word alone so the claim can be checked.

            No "try again" offered: the cap is a hard ceiling that the retry
            path enforces too, so a button here would be one that refuses. The
            honest thing is to say it has stopped and leave setting it aside to
            the stalled case below. */}
        {exhausted && task?.id && (
          <p className="mt-1.5 text-[9px] leading-snug" style={{ color: 'rgba(255,255,255,0.45)' }}>
            {/* "7 of 2" is two true numbers arranged into nonsense, and it was on
                the live page the moment the cap shipped — tasks that ran up a
                count under the old ceiling are over the new one on day one. A
                reader sees a broken counter rather than a stopped task, so the
                over-ceiling case says what actually happened instead of forcing
                it into a ratio that cannot hold. */}
            {task.attempts > task.maxAttempts
              ? `Stopped after ${task.attempts} attempts, over the current limit of ${task.maxAttempts}.`
              : `Stopped after ${task.attempts} of ${task.maxAttempts} attempts.`}
            {' '}It will not run again.
          </p>
        )}

        {stalled && task?.id && onDismissTask && (
          <button
            onClick={(e) => { e.stopPropagation(); onDismissTask(task) }}
            className="mt-1.5 w-full text-[9px] leading-none rounded px-1.5 py-[4px] border transition-colors"
            style={{ borderColor: 'rgba(148,163,184,0.3)', color: 'rgba(255,255,255,0.5)' }}
            title={`Set aside "${task.title}". It stays in history as cancelled, with the reason recorded.`}
          >
            Set aside — this will not clear on its own
          </button>
        )}

        {agent.tools.length > 0 && (
          <div className="flex gap-1 mt-1.5 flex-wrap">
            {agent.tools.map((t) => {
              const tone = TOOL_ACCESS[t.access] ?? TOOL_ACCESS.unavailable
              return (
                <button
                  key={t.toolId}
                  onClick={(e) => { e.stopPropagation(); onOpenTool(t.toolId) }}
                  title={`${t.label} — ${tone.label}${t.inUse ? ' · in use now' : ''}${t.error ? ` · ${t.error}` : ''}`}
                  className="text-[9px] leading-none rounded px-1 py-[3px] border"
                  style={{
                    borderColor: `${tone.color}${t.inUse ? 'aa' : '33'}`,
                    background: t.inUse ? `${tone.color}22` : 'transparent',
                    opacity: t.access === 'unavailable' ? 0.45 : 1,
                  }}
                >
                  {TOOL_GLYPH[t.toolId] ?? '🔧'}
                  {t.inUse && <span style={{ color: tone.color, marginLeft: 2 }}>●</span>}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

// Which search engines are answering, on the System page.
//
// ── Why this is here and not in the search settings ─────────────────────────
//
// Because of when it is wanted. Nobody opens search settings to find out why a
// reading list came back empty — they look at the page that says whether things
// are working, which is this one. The engines are a subsystem like the
// scheduler and the database, and they are the subsystem most likely to be the
// answer.
//
// ── What it deliberately does not offer ─────────────────────────────────────
//
// A restart button, unless restarting would actually help. `docker restart
// searxng` clears the instance's own suspensions and does nothing about a
// CAPTCHA except make us ask again sooner and earn the suspension back. A
// button that is right half the time teaches the wrong reflex, so the panel
// says which half it is in and gives the command only then.

import { useEffect, useState } from 'react'
import { Search, RotateCcw, Clock } from 'lucide-react'
import { fetchEngineHealth } from '../lib/search/searxngHealth.js'
import { benched, clearBenches } from '../lib/search/politeness.js'

const TONE = {
  ok:            { dot: '#34d399', text: 'rgba(255,255,255,0.45)' },
  rate_limited:  { dot: '#fbbf24', text: '#fbbf24' },
  captcha:       { dot: '#fb923c', text: '#fb923c' },
  access_denied: { dot: '#94a3b8', text: 'rgba(255,255,255,0.4)' },
  timeout:       { dot: '#94a3b8', text: 'rgba(255,255,255,0.4)' },
  error:         { dot: '#94a3b8', text: 'rgba(255,255,255,0.4)' },
}

/**
 * The groups, worst first.
 *
 * `access_denied` is last and worded differently on purpose: those engines do
 * not refuse us today and work tomorrow, they refuse this class of client as a
 * matter of policy. Listing them beside a CAPTCHA implies a wait that will
 * never end. They are a setting to change once, not a status to watch, and
 * saying so is the only way the panel stops reporting them for ever.
 */
/**
 * ── Why every group carries an action, including the ones where it is "none" ─
 *
 * A panel that describes a problem and stops leaves the reader to invent the
 * fix, and the invented fix for "search is broken" is to retry — which is the
 * one thing that makes a rate limit and a CAPTCHA worse.
 *
 * So "nothing, and here is why nothing is right" is written out as an action
 * rather than left as an absence. It is the correct answer for a challenge, and
 * it is the answer somebody will not arrive at on their own.
 *
 * `action` takes the summary because the right advice for one group depends on
 * another: restarting the container clears a rate limit instantly, and doing it
 * while an engine is challenging us only makes FlowAgent ask that engine again
 * sooner and earn the suspension back.
 */
export const GROUPS = [
  {
    states: ['captcha'],
    title: 'Challenging us',
    tone: TONE.captcha,
    detail: 'These are asking our IP to prove it is a person.',
    action: () => ({
      text: 'Nothing — and retrying is what makes it last longer. FlowAgent has already '
        + 'stopped asking. The challenge expires on its own.',
    }),
  },
  {
    states: ['rate_limited'],
    title: 'Rate limited',
    tone: TONE.rate_limited,
    clock: true,
    detail: 'Asked too often, so your own instance has stopped asking for now.',
    action: (s) => (s?.challengedCount > 0
      ? {
        text: 'Wait it out. Restarting would clear these, but it would also send FlowAgent '
          + 'straight back at the engines that are challenging us, which is how the '
          + 'suspension is earned back.',
      }
      : {
        text: 'These are your own instance\'s suspensions, not refusals from the engines. '
          + 'Restarting clears them now instead of waiting.',
        command: 'docker restart searxng',
      }),
  },
  {
    states: ['timeout', 'error'],
    title: 'Not responding',
    tone: TONE.timeout,
    detail: 'Slow, unreachable, or answering with something unreadable — not refusing.',
    action: () => ({
      text: 'Nothing, unless it persists. An engine that stays here for days has usually '
        + 'changed its API, and the fix is a SearXNG update rather than anything here.',
    }),
  },
  {
    states: ['access_denied'],
    title: 'Will not serve this client',
    tone: TONE.access_denied,
    detail: 'Not a temporary block — these refuse this kind of client as a matter of policy.',
    // ── Nothing for you to do, because FlowAgent already does it ─────────────
    //
    // This said "Preferences → Engines", which does not work and is worth
    // recording as a wrong answer rather than quietly replacing. SearXNG's
    // preferences page stores its choices in a cookie belonging to the browser
    // that set them. FlowAgent's searches go through the Vite proxy and the
    // daemon, neither of which carries that cookie, so toggling an engine there
    // changes what you see on the SearXNG page and nothing at all about what
    // FlowAgent asks.
    //
    // The place that would work for every caller is the instance's mounted
    // `settings.yml`. But asking somebody to edit a YAML file and restart a
    // container, to stop three engines that were never going to answer, is a
    // chore invented by this panel. FlowAgent leaves them out of the request
    // instead — see `usableEngines` in `lib/search/searxngHealth.js`.
    action: () => ({
      text: 'Nothing — FlowAgent has already stopped including these in its searches. '
        + 'They are listed so the count above is not a mystery.',
    }),
  },
]

const REFRESH_MS = 30_000

/** "3 min" reads better than "180 s" and is no less true at this precision. */
function forHowLong(seconds) {
  if (!seconds) return null
  if (seconds < 90) return `${seconds}s`
  return `${Math.round(seconds / 60)} min`
}

export default function SearchHealthPanel() {
  const [state, setState] = useState(null)
  const [paused, setPaused] = useState([])

  useEffect(() => {
    const ctrl = new AbortController()
    let timer

    const read = async () => {
      const next = await fetchEngineHealth(ctrl.signal)
      if (ctrl.signal.aborted) return
      setState(next)
      // FlowAgent's own benches, which are a different list from the
      // instance's: these are sources FlowAgent has stopped asking, and they
      // expire by themselves. Read here so both appear in one place, because
      // "why is search quiet" has two possible answers and looking in two
      // places for them is how one gets missed.
      setPaused(benched())
      timer = setTimeout(read, REFRESH_MS)
    }
    read()

    return () => { ctrl.abort(); clearTimeout(timer) }
  }, [])

  const rows = state?.rows ?? []
  const s = state?.summary
  const down = rows.filter((r) => r.state !== 'ok')

  return (
    <div
      className="glass-panel overflow-hidden border-white/[0.09]"
      style={{
        background: 'linear-gradient(160deg, rgb(13, 15, 28) 0%, rgb(7, 9, 15) 100%)',
        boxShadow: '0 10px 28px rgba(0,0,0,0.38), 0 3px 8px rgba(0,0,0,0.22), inset 0 1px 0 var(--color-border-subtle)',
      }}
    >
      <div className="px-5 py-2.5 border-b border-[color:var(--color-border-subtle)] flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--color-text-tertiary)]">
          Search engines
        </p>
        {s && (
          <span className="text-[10px] text-[color:var(--color-text-tertiary)]">
            {s.answering} of {s.total} answering
          </span>
        )}
      </div>

      <div className="p-3 space-y-2">
        {state && !state.ok && (
          <p className="text-[11.5px] leading-relaxed text-white/45 px-1 py-1.5">
            {state.reason ?? 'The instance did not answer.'}
          </p>
        )}

        {state?.ok && down.length === 0 && (
          <p className="text-[11.5px] leading-relaxed text-white/45 px-1 py-1.5">
            Every engine is answering. A quiet search result is a quiet subject, not a blocked one.
          </p>
        )}

        {/* ── Grouped by what is wrong, not one card per engine ────────────
            Twelve cards repeating the same sentence is a wall, and a wall is
            read as decoration. Every engine in a group has the same cause, the
            same thing to do about it and the same timer, so the explanation is
            written once and the engines are named beside it.

            The countdown appears on the rate-limited group and nowhere else.
            Every suspension has a timer, including the ones on engines serving
            a CAPTCHA or refusing this client outright — but printing it there
            reads as "fixed in three minutes", when what happens in three
            minutes is that the instance asks and is refused again. For a rate
            limit the timer really is the whole answer. */}
        {GROUPS.map(({ states, title, detail, tone, clock, action }) => {
          const rows = down.filter((r) => states.includes(r.state))
          if (rows.length === 0) return null
          const clears = clock
            ? forHowLong(Math.max(0, ...rows.map((r) => r.suspendedSeconds || 0)))
            : null
          const advice = action?.(s)
          return (
            <div
              key={title}
              className="rounded-xl border border-white/[0.06] px-3 py-2.5"
              style={{ background: 'rgba(255,255,255,0.02)' }}
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                    style={{ background: tone.dot }}
                  />
                  <span
                    className="text-[10.5px] uppercase tracking-wide"
                    style={{ color: tone.text }}
                  >
                    {title}
                  </span>
                </span>
                {clears && (
                  <span className="flex items-center gap-1 text-[10px] text-white/30 flex-shrink-0">
                    <Clock size={9} /> lifts in ~{clears}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-[11.5px] leading-snug text-white/60">
                {rows.map((r) => r.engine).join(', ')}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-white/30">{detail}</p>

              {advice && (
                <div className="mt-2.5 border-t border-white/[0.06] pt-2">
                  <p className="text-[9.5px] font-semibold uppercase tracking-wider text-white/25">
                    Recommended
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/45">{advice.text}</p>
                  {advice.command && (
                    <code className="mt-1.5 block rounded-lg bg-black/40 px-2.5 py-1.5
                      text-[10.5px] text-amber-200/75">
                      {advice.command}
                    </code>
                  )}
                </div>
              )}
            </div>
          )
        })}

        {paused.length > 0 && (
          <div className="rounded-xl border border-white/[0.06] px-3 py-2.5"
            style={{ background: 'rgba(255,255,255,0.02)' }}>
            <p className="text-[10px] uppercase tracking-wide text-white/30 mb-1.5">
              Paused by FlowAgent
            </p>
            {paused.map((b) => (
              <p key={b.source} className="text-[11px] leading-relaxed text-white/45">
                <span className="text-white/65">{b.source}</span> — {b.reason}
              </p>
            ))}
            <button
              type="button"
              onClick={() => { clearBenches(); setPaused(benched()) }}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-white/10
                px-2.5 py-1 text-[11px] text-white/60 transition-colors hover:border-white/20
                hover:text-white/85"
            >
              <RotateCcw size={11} /> Try them again now
            </button>
          </div>
        )}

        {!state && (
          <p className="flex items-center gap-2 text-[11.5px] text-white/30 px-1 py-1.5">
            <Search size={11} /> Reading the instance…
          </p>
        )}
      </div>
    </div>
  )
}

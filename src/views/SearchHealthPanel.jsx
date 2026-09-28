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
const GROUPS = [
  {
    states: ['captcha'],
    title: 'Challenging us',
    tone: TONE.captcha,
    detail: 'These are asking our IP to prove it is a person. Only time clears it.',
  },
  {
    states: ['rate_limited'],
    title: 'Rate limited',
    tone: TONE.rate_limited,
    clock: true,
    detail: 'Asked too often, so your own instance has stopped asking for now.',
  },
  {
    states: ['timeout', 'error'],
    title: 'Not responding',
    tone: TONE.timeout,
    detail: 'Slow, unreachable, or answering with something unreadable — not refusing.',
  },
  {
    states: ['access_denied'],
    title: 'Will not serve this client',
    tone: TONE.access_denied,
    detail: 'Not a temporary block. Switch these off in SearXNG and they stop making '
      + 'the lane look dead.',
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
        {GROUPS.map(({ states, title, detail, tone, clock }) => {
          const rows = down.filter((r) => states.includes(r.state))
          if (rows.length === 0) return null
          const clears = clock
            ? forHowLong(Math.max(0, ...rows.map((r) => r.suspendedSeconds || 0)))
            : null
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
            </div>
          )
        })}

        {/* The command, only when it would do something. */}
        {s?.restartWouldHelp && (
          <div
            className="rounded-xl border border-amber-400/20 px-3 py-2.5"
            style={{ background: 'rgba(251,191,36,0.05)' }}
          >
            <p className="text-[11.5px] leading-relaxed text-white/55">
              These are suspensions your own instance applied, not refusals from the engines.
              Restarting clears them now rather than waiting
              {s.clearsInSeconds ? ` about ${forHowLong(s.clearsInSeconds)}` : ''}.
            </p>
            <code className="mt-2 block rounded-lg bg-black/40 px-2.5 py-1.5 text-[11px] text-amber-200/80">
              docker restart searxng
            </code>
          </div>
        )}

        {/* And the honest opposite, so the absence of the button is explained
            rather than just being an absence. */}
        {s && s.challengedCount > 0 && (
          <p className="text-[11px] leading-relaxed text-white/30 px-1">
            Restarting will not help while an engine is challenging us — it only makes FlowAgent
            ask again sooner, which is how the suspension is earned back.
          </p>
        )}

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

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

        {/* Only what is wrong. A list of everything that works is a list nobody
            reads, and it would bury the two lines that matter. */}
        {down.map((r) => {
          const tone = TONE[r.state] ?? TONE.error
          // ── The countdown only for the case it actually answers ───────────
          //
          // Every suspension has a timer, including the ones on engines that
          // are serving a CAPTCHA or refusing this client outright. Printing it
          // for those reads as "fixed in three minutes" when what happens in
          // three minutes is that the instance asks and is refused again.
          //
          // For a rate limit the timer is the whole answer: nothing is wrong
          // beyond having asked too often, and when it lifts the engine works.
          // So it is shown there and nowhere else — matching `clearsInSeconds`
          // in the summary, which counts the same engines.
          const clears = r.state === 'rate_limited' ? forHowLong(r.suspendedSeconds) : null
          return (
            <div
              key={r.engine}
              className="rounded-xl border border-white/[0.06] px-3 py-2.5"
              style={{ background: 'rgba(255,255,255,0.02)' }}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                    style={{ background: tone.dot }}
                  />
                  <span className="text-[12px] text-white/70 truncate">{r.engine}</span>
                </span>
                <span
                  className="text-[10.5px] uppercase tracking-wide flex-shrink-0"
                  style={{ color: tone.text }}
                >
                  {r.label}
                </span>
              </div>
              {r.detail && (
                <p className="mt-1 text-[11px] leading-relaxed text-white/35">{r.detail}</p>
              )}
              {clears && (
                <p className="mt-1 flex items-center gap-1 text-[10.5px] text-white/30">
                  <Clock size={9} /> The instance lifts this in about {clears}
                </p>
              )}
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

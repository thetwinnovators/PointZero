// src/venture-flow/IntentDiscoveryView.jsx
//
// Card rendering for the Intent-Driven Discovery tab.
//
// The document is one continuous markdown stream, which reads as an
// undifferentiated wall. Each exercise is parsed into its own shape and drawn
// as discrete cards so the eye can find the boundaries: rungs on the ladder,
// one card per anti-goal paired with its guardrail, one card per futures
// branch with its causal chain indented inside it, and the verdict split from
// the reframed request it produces.
//
// Every renderer falls back to plain markdown when parsing fails, so a
// hand-edited document is never hidden.

import ChatMessage from '../components/chat/ChatMessage.jsx'
import {
  parseLadder, parseAntiGoalCards, parseAntiGoalExercise, parseFuturesExercise, parseVerdict,
  ladderIssues, descentIssues, breachedAntiGoals,
} from './intentDiscovery.js'

const ACCENT = {
  ladder:    '#818cf8',
  antigoals: '#fb7185',
  futures:   '#38bdf8',
  verdict:   '#34d399',
}

/** Plain text from a markdown fragment. These cards render into styled
 *  elements rather than through a markdown renderer, so emphasis markers would
 *  otherwise print as literal asterisks. */
const plain = (s) => String(s ?? '')
  .replace(/\*\*(.+?)\*\*/g, '$1')
  .replace(/(^|\s)\*(\S[^*]*?)\*(?=\s|$)/g, '$1$2')
  .replace(/`(.+?)`/g, '$1')
  .trim()

/** Section shell — number chip, title, caption, accent spine. */
function Exercise({ n, title, caption, accent, children }) {
  return (
    <section
      className="glass-panel overflow-hidden"
      style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)', borderLeft: `2px solid ${accent}` }}
    >
      <header className="px-5 pt-4 pb-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
        <div className="flex items-baseline gap-2">
          <span
            className="flex-shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold font-mono"
            style={{ background: `${accent}22`, color: accent }}
          >
            {n}
          </span>
          <h3 className="text-[13px] font-semibold text-white/85">{title}</h3>
        </div>
        <p className="text-[10px] text-white/25 italic mt-1">{caption}</p>
      </header>
      <div className="p-5">{children}</div>
    </section>
  )
}

/** Small labelled block used inside the exercise cards. */
function Field({ label, children, tone }) {
  return (
    <div>
      <div className="text-[9px] font-semibold uppercase tracking-[0.09em] mb-1.5" style={{ color: tone ?? 'rgba(255,255,255,0.28)' }}>
        {label}
      </div>
      {children}
    </div>
  )
}

function Fallback({ body }) {
  return <div className="dark-prose"><ChatMessage content={body} /></div>
}

// ── 1. Intent ladder ────────────────────────────────────────────────────────

/** A ladder block. `direction` only changes the emphasis: climbing up
 *  highlights the strategic top, climbing down highlights the observable
 *  bottom, because that is the rung each half of the exercise is arguing for. */
function Rungs({ rungs, direction = 'up' }) {
  if (!rungs.length) return null
  const top     = Math.max(...rungs.map((r) => r.level))
  const bottom  = Math.min(...rungs.map((r) => r.level))
  const focus   = direction === 'up' ? top : bottom
  return (
    <div className="space-y-1.5">
      {rungs.map((r) => {
        const lead = r.level === focus
        return (
          <div
            key={`${direction}-${r.level}`}
            className="flex items-start gap-3 rounded-lg px-3 py-2.5"
            style={{
              background: lead ? 'rgba(129,140,248,0.10)' : 'rgba(255,255,255,0.03)',
              border: `1px solid ${lead ? 'rgba(129,140,248,0.28)' : 'rgba(255,255,255,0.06)'}`,
              marginLeft: `${(direction === 'up' ? top - r.level : r.level - bottom) * 12}px`,
            }}
          >
            <span
              className="flex-shrink-0 font-mono text-[10px] font-bold rounded px-1.5 py-0.5"
              style={{
                background: lead ? 'rgba(129,140,248,0.20)' : 'rgba(255,255,255,0.05)',
                color: lead ? '#a5b4fc' : 'rgba(255,255,255,0.4)',
              }}
            >
              L{r.level}
            </span>
            <div className="min-w-0">
              {r.tag && <div className="text-[9px] uppercase tracking-wider text-white/25 mb-0.5">{r.tag}</div>}
              <div className="text-[12px] leading-relaxed" style={{ color: lead ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.62)' }}>
                {r.text}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** Genuine success vs merely shipping, side by side — the contrast is the
 *  measure, so splitting the columns is what makes it readable. */
function MeasureCard({ m, n }) {
  return (
    <article className="rounded-lg overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
      <div className="px-4 py-2.5 flex items-baseline gap-2" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
        <span className="font-mono text-[10px] text-white/25">{String(n).padStart(2, '0')}</span>
        <h5 className="text-[12px] font-semibold text-white/75">{plain(m.title)}</h5>
      </div>
      <div className="grid sm:grid-cols-2">
        <div className="px-4 py-3" style={{ background: 'rgba(52,211,153,0.04)' }}>
          <div className="text-[9px] font-semibold uppercase tracking-[0.09em] text-emerald-300/50 mb-1.5">Genuine success</div>
          <ul className="space-y-1">
            {m.genuine.map((b, i) => (
              <li key={i} className="text-[11px] leading-relaxed text-white/60 flex gap-1.5">
                <span className="text-emerald-300/40 flex-shrink-0">✓</span>{b}
              </li>
            ))}
          </ul>
        </div>
        <div className="px-4 py-3" style={{ background: 'rgba(251,146,60,0.04)', borderLeft: '1px solid rgba(255,255,255,0.05)' }}>
          <div className="text-[9px] font-semibold uppercase tracking-[0.09em] text-orange-300/50 mb-1.5">Merely shipping</div>
          <ul className="space-y-1">
            {m.merely.map((b, i) => (
              <li key={i} className="text-[11px] leading-relaxed text-white/50 flex gap-1.5">
                <span className="text-orange-300/40 flex-shrink-0">○</span>{b}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </article>
  )
}

function LadderCard({ body }) {
  const d = parseLadder(body)
  if (!d) return <Fallback body={body} />
  return (
    <div className="space-y-4">
      {d.rungs.length > 0 && (
        <Field label="Climbing up — why does the request matter?">
          <Rungs rungs={d.rungs} direction="up" />
        </Field>
      )}

      {d.topRung && (
        <Field label="Choosing the correct top rung">
          <div className="dark-prose text-[12px]"><ChatMessage content={d.topRung} /></div>
        </Field>
      )}

      {d.down.length > 0 && (
        <Field label="Climbing down — how would we know it happened?">
          <Rungs rungs={d.down} direction="down" />
          {descentIssues(d).map((iss, i) => (
            <div
              key={i}
              className="mt-2 rounded-lg px-3 py-2.5 flex items-start gap-2.5"
              style={{ background: 'rgba(251,146,60,0.07)', border: '1px solid rgba(251,146,60,0.22)' }}
            >
              <span className="flex-shrink-0 text-[11px] mt-px" aria-hidden="true">⚠</span>
              <div className="min-w-0">
                <div className="text-[9px] font-semibold uppercase tracking-[0.09em] mb-1" style={{ color: 'rgba(253,186,116,0.6)' }}>
                  Framework check failed — regenerate this exercise
                </div>
                <p className="text-[11.5px] leading-relaxed text-white/60">{iss.text}</p>
              </div>
            </div>
          ))}
        </Field>
      )}

      {d.coreIntent && (() => {
        const issues = ladderIssues(d)
        const broken = issues.some((i) => i.severity === 'error')
        return (
          <div>
            <div
              className="rounded-lg px-4 py-3"
              style={{
                background: broken ? 'rgba(251,146,60,0.07)' : 'rgba(129,140,248,0.08)',
                border: `1px solid ${broken ? 'rgba(251,146,60,0.28)' : 'rgba(129,140,248,0.25)'}`,
              }}
            >
              <Field
                label="Core intent — solution-neutral"
                tone={broken ? 'rgba(253,186,116,0.7)' : 'rgba(165,180,252,0.6)'}
              >
                <p className="text-[13px] leading-relaxed text-white/85">{plain(d.coreIntent)}</p>
                {d.intentRationale && (
                  <div className="dark-prose text-[11.5px] mt-2 pt-2" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
                    <ChatMessage content={d.intentRationale} />
                  </div>
                )}
              </Field>
            </div>
            {/* The local model can violate the framework here — copying a rung, or
                writing product vocabulary. Say so rather than presenting a broken
                ladder as sound. */}
            {issues.map((iss, i) => (
              <div
                key={i}
                className="mt-2 rounded-lg px-3 py-2.5 flex items-start gap-2.5"
                style={{
                  background: iss.severity === 'error' ? 'rgba(251,146,60,0.07)' : 'rgba(255,255,255,0.025)',
                  border: `1px solid ${iss.severity === 'error' ? 'rgba(251,146,60,0.22)' : 'rgba(255,255,255,0.07)'}`,
                }}
              >
                <span className="flex-shrink-0 text-[11px] mt-px" aria-hidden="true">
                  {iss.severity === 'error' ? '⚠' : '·'}
                </span>
                <div className="min-w-0">
                  <div className="text-[9px] font-semibold uppercase tracking-[0.09em] mb-1" style={{ color: 'rgba(253,186,116,0.6)' }}>
                    Framework check failed — regenerate this exercise
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-white/60">{iss.text}</p>
                </div>
              </div>
            ))}
          </div>
        )
      })()}

      {d.measures.length > 0 && (
        <Field label={`Outcome measures — what success actually looks like (${d.measures.length})`}>
          <div className="space-y-2.5">
            {d.measures.map((m, i) => <MeasureCard key={i} m={m} n={i + 1} />)}
          </div>
        </Field>
      )}

      {/* Older documents wrote outcome measures as flat bullets. */}
      {d.measures.length === 0 && d.outcomeMeasures.length > 0 && (
        <Field label="Outcome measures">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {d.outcomeMeasures.map((m, i) => (
              <div key={i} className="rounded-lg px-3 py-2.5" style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div className="text-[10px] font-mono text-white/25 mb-1">{String(i + 1).padStart(2, '0')}</div>
                <div className="text-[11.5px] leading-relaxed text-white/65">{m}</div>
              </div>
            ))}
          </div>
        </Field>
      )}

      {d.fit && (
        <Field label="Intent fit assessment">
          <div className="dark-prose text-[12px]"><ChatMessage content={d.fit} /></div>
        </Field>
      )}

      {d.summary && (
        <div className="rounded-lg px-4 py-3" style={{ background: 'rgba(129,140,248,0.06)', border: '1px solid rgba(129,140,248,0.20)' }}>
          <Field label="In one line" tone="rgba(165,180,252,0.55)">
            <div className="dark-prose text-[12.5px]"><ChatMessage content={d.summary} /></div>
          </Field>
        </div>
      )}
    </div>
  )
}

// ── 2. Anti-goals and guardrails ────────────────────────────────────────────

/** Mechanism / trigger / verification, the three things that make a guardrail
 *  executable rather than aspirational. Stacked label/value rows, since this
 *  sits inside the narrow right-hand column of the pair. */
function SpecRow({ spec }) {
  const cells = [
    ['Mechanism',   spec.mechanism],
    ['Trigger',     spec.trigger],
    ['Verified by', spec.verification],
  ].filter(([, v]) => v)
  if (!cells.length) return null
  return (
    <dl className="mt-2.5 space-y-1.5 pt-2.5" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
      {cells.map(([label, v]) => (
        <div key={label} className="flex gap-2">
          <dt className="flex-shrink-0 text-[8.5px] font-semibold uppercase tracking-[0.09em] text-white/25 pt-0.5" style={{ width: 62 }}>{label}</dt>
          <dd className="text-[11px] leading-relaxed text-white/55 min-w-0">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function AntiGoalCards({ body }) {
  const ex = parseAntiGoalExercise(body)

  // Older documents: plain table plus a note, no identifiers or specifications.
  if (!ex) {
    const rows = parseAntiGoalCards(body)
    if (!rows) return <Fallback body={body} />
    return (
      <div className="space-y-3">
        {rows.map((r, i) => (
          <article key={i} className="rounded-lg overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
            <div className="grid md:grid-cols-2">
              <div className="px-4 py-3.5" style={{ background: 'rgba(251,113,133,0.06)', borderRight: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="flex-shrink-0 rounded font-mono text-[10px] font-bold px-1.5 py-0.5" style={{ background: 'rgba(251,113,133,0.18)', color: '#fda4af' }}>
                    AG-{r.n || i + 1}
                  </span>
                  <span className="text-[9px] font-semibold uppercase tracking-[0.09em] text-rose-300/45">Must not happen</span>
                </div>
                <p className="text-[11.5px] leading-relaxed text-white/70">{plain(r.antiGoal)}</p>
              </div>
              <div className="px-4 py-3.5">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="flex-shrink-0 rounded font-mono text-[10px] font-bold px-1.5 py-0.5" style={{ background: 'rgba(52,211,153,0.15)', color: '#6ee7b7' }}>
                    G-{r.n || i + 1}
                  </span>
                  <span className="text-[9px] font-semibold uppercase tracking-[0.09em] text-emerald-300/45">Guardrail</span>
                </div>
                <p className="text-[11.5px] leading-relaxed text-white/65">{plain(r.guardrail)}</p>
              </div>
            </div>
            {r.note && (
              <div className="px-4 py-3" style={{ borderTop: '1px solid rgba(255,255,255,0.06)', background: 'rgba(255,255,255,0.012)' }}>
                <p className="text-[11px] leading-relaxed text-white/40">{plain(r.note)}</p>
              </div>
            )}
          </article>
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {ex.context && (
        <div className="rounded-lg px-4 py-3" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
          <Field label="What these defend">
            <div className="dark-prose text-[12px]"><ChatMessage content={ex.context} /></div>
          </Field>
        </div>
      )}

      {/* The shortcut and the control that stops it sit side by side — the
          pairing IS the exercise, so they read as one statement rather than
          two separate facts. Stacks below md. */}
      <div className="space-y-3">
        {ex.cards.map((c) => (
          <article key={c.agId} className="rounded-lg overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
            <div className="grid md:grid-cols-2">
              {/* Left — what must not happen */}
              <div
                className="px-4 py-3.5"
                style={{ background: 'rgba(251,113,133,0.06)', borderRight: '1px solid rgba(255,255,255,0.07)' }}
              >
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="flex-shrink-0 rounded font-mono text-[10px] font-bold px-1.5 py-0.5" style={{ background: 'rgba(251,113,133,0.18)', color: '#fda4af' }}>
                    {c.agId}
                  </span>
                  <span className="text-[9px] font-semibold uppercase tracking-[0.09em] text-rose-300/45">Must not happen</span>
                </div>
                {c.antiTitle && <h5 className="text-[12.5px] font-semibold text-white/85 mb-1">{plain(c.antiTitle)}</h5>}
                <p className="text-[11.5px] leading-relaxed text-white/65">{plain(c.antiGoal)}</p>
              </div>

              {/* Right — the control that holds the line */}
              <div className="px-4 py-3.5">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="flex-shrink-0 rounded font-mono text-[10px] font-bold px-1.5 py-0.5" style={{ background: 'rgba(52,211,153,0.15)', color: '#6ee7b7' }}>
                    {c.gId}
                  </span>
                  <span className="text-[9px] font-semibold uppercase tracking-[0.09em] text-emerald-300/45">Guardrail</span>
                </div>
                {c.guardTitle && <h5 className="text-[12px] font-semibold text-emerald-200/80 mb-1">{plain(c.guardTitle)}</h5>}
                <p className="text-[11.5px] leading-relaxed text-white/65">{plain(c.guardrail)}</p>
                {c.spec && <SpecRow spec={c.spec} />}
              </div>
            </div>

            {/* Full width beneath the pair: what it blocks, and why it tempts */}
            {(c.rationale || c.prevents) && (
              <div className="px-4 py-3" style={{ borderTop: '1px solid rgba(255,255,255,0.06)', background: 'rgba(255,255,255,0.012)' }}>
                {c.prevents && (
                  <p className="text-[11.5px] leading-relaxed text-white/60 mb-2">
                    <span className="text-emerald-300/60 font-semibold">{c.gId} prevents </span>{c.prevents}
                  </p>
                )}
                {c.rationale && (
                  <details>
                    <summary className="text-[10px] font-semibold uppercase tracking-[0.09em] text-white/25 cursor-pointer select-none hover:text-white/45 transition-colors">
                      Why this is tempting
                    </summary>
                    <div className="dark-prose text-[11.5px] mt-2"><ChatMessage content={c.rationale} /></div>
                  </details>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  )
}

// ── 3. Futures wheel ────────────────────────────────────────────────────────

/** One second-order branch and everything it leads to. A branch whose
 *  third-order consequence names an anti-goal is a claimed guardrail breach,
 *  so it is marked rather than left buried in the prose. */
function Branch({ s }) {
  const breaches = breachedAntiGoals(`${s.second} ${s.thirds.join(' ')}`)
  const breach = breaches.length > 0
  return (
    <div
      className="mt-2 pl-3"
      style={{ borderLeft: `1px solid ${breach ? 'rgba(251,146,60,0.35)' : 'rgba(56,189,248,0.20)'}` }}
    >
      <div className="flex items-start gap-2">
        <span className="flex-shrink-0 rounded font-mono text-[9px] font-bold px-1.5 py-0.5" style={{ background: 'rgba(255,255,255,0.05)', color: 'rgba(255,255,255,0.45)' }}>2nd</span>
        <p className="text-[11.5px] leading-relaxed text-white/62">{plain(s.second)}</p>
      </div>
      {s.thirds.map((t, k) => (
        <div key={k} className="mt-1.5 ml-3 pl-3" style={{ borderLeft: '1px solid rgba(255,255,255,0.07)' }}>
          <div className="flex items-start gap-2">
            <span className="flex-shrink-0 rounded font-mono text-[9px] font-bold px-1.5 py-0.5" style={{ background: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.32)' }}>3rd</span>
            <p className="text-[11px] leading-relaxed text-white/48">{plain(t)}</p>
          </div>
        </div>
      ))}
      {breach && (
        <div className="mt-1.5 ml-3 flex items-center gap-1.5">
          <span className="text-[10px]" aria-hidden="true">⚠</span>
          <span className="text-[10px] font-semibold" style={{ color: 'rgba(253,186,116,0.85)' }}>
            Breaches {breaches.join(', ')}
          </span>
        </div>
      )}
    </div>
  )
}

function FuturesCards({ body }) {
  const d = parseFuturesExercise(body)
  if (!d) return <Fallback body={body} />

  return (
    <div className="space-y-4">
      {d.central && (
        <div className="rounded-lg px-4 py-3" style={{ background: 'rgba(56,189,248,0.07)', border: '1px solid rgba(56,189,248,0.22)' }}>
          <Field label="Central change" tone="rgba(125,211,252,0.6)">
            <p className="text-[12.5px] leading-relaxed text-white/85">{plain(d.central)}</p>
            {d.centralNote && <p className="text-[11px] leading-relaxed text-white/40 mt-1.5">{plain(d.centralNote)}</p>}
          </Field>
        </div>
      )}

      {d.effects.length > 0 && (
        <Field label={d.legacy ? 'Consequence branches' : `First-order effects (${d.effects.length})`}>
          <div className="grid gap-3 lg:grid-cols-2">
            {d.effects.map((e, i) => (
              <article key={i} className="rounded-lg overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
                {e.title && (
                  <div className="px-4 py-2.5" style={{ background: 'rgba(56,189,248,0.05)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-[10px] text-sky-300/50">{String(i + 1).padStart(2, '0')}</span>
                      <h5 className="text-[12px] font-semibold text-white/80">{plain(e.title)}</h5>
                    </div>
                    {e.intro && <p className="text-[10.5px] leading-relaxed text-white/35 mt-1">{plain(e.intro)}</p>}
                  </div>
                )}
                <div className="p-4">
                  {e.branches.map((b, j) => (
                    <div key={j} className={j > 0 ? 'mt-3 pt-3' : ''} style={j > 0 ? { borderTop: '1px solid rgba(255,255,255,0.05)' } : undefined}>
                      <div className="flex items-start gap-2">
                        <span className="flex-shrink-0 rounded font-mono text-[9px] font-bold px-1.5 py-0.5" style={{ background: 'rgba(56,189,248,0.18)', color: '#7dd3fc' }}>1st</span>
                        <p className="text-[12px] leading-relaxed text-white/80">{plain(b.first)}</p>
                      </div>
                      {b.seconds.map((s, k) => <Branch key={k} s={s} />)}
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </Field>
      )}

      {d.blindSpots.length > 0 && (
        <Field label={`Blind spots surfaced (${d.blindSpots.length})`} tone="rgba(251,191,36,0.55)">
          <div className="grid gap-2 lg:grid-cols-2">
            {d.blindSpots.map((b, i) => {
              const breaches = breachedAntiGoals(b)
              return (
                <div key={i} className="rounded-lg px-3 py-2.5 flex items-start gap-2.5" style={{ background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.20)' }}>
                  <span className="flex-shrink-0 text-[11px] mt-px" aria-hidden="true">⚠</span>
                  <div className="min-w-0">
                    <p className="text-[11.5px] leading-relaxed text-white/70">{plain(b)}</p>
                    {breaches.length > 0 && (
                      <div className="text-[10px] font-semibold mt-1" style={{ color: 'rgba(253,186,116,0.85)' }}>
                        Connects to {breaches.join(', ')}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </Field>
      )}

      {d.summary && (
        <div className="rounded-lg px-4 py-3" style={{ background: 'rgba(56,189,248,0.05)', border: '1px solid rgba(56,189,248,0.18)' }}>
          <Field label="What the change actually is" tone="rgba(125,211,252,0.6)">
            <div className="dark-prose text-[12px]"><ChatMessage content={d.summary} /></div>
          </Field>
        </div>
      )}
    </div>
  )
}

// ── 4. Verdict ──────────────────────────────────────────────────────────────

function VerdictCard({ body }) {
  const d = parseVerdict(body)
  if (!d) return <Fallback body={body} />
  return (
    <div className="space-y-3">
      {/* The decision leads — it is the one line someone acts on. */}
      {d.decisionLine && (
        <div className="rounded-lg px-4 py-3.5" style={{ background: 'rgba(52,211,153,0.10)', border: '1px solid rgba(52,211,153,0.35)' }}>
          <Field label="Decision" tone="rgba(110,231,183,0.7)">
            <p className="text-[14px] font-semibold leading-relaxed text-white/90">{plain(d.decisionLine)}</p>
            {d.decisionNote && (
              <p className="text-[11.5px] leading-relaxed text-white/55 mt-1.5">{plain(d.decisionNote)}</p>
            )}
          </Field>
        </div>
      )}

      {d.prose && (
        <div className="rounded-lg px-4 py-3" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
          <Field label="Position">
            <div className="dark-prose text-[12.5px]"><ChatMessage content={d.prose} /></div>
          </Field>
        </div>
      )}

      {d.reframed && (
        <div className="rounded-lg px-4 py-3.5" style={{ background: 'rgba(52,211,153,0.08)', border: '1px solid rgba(52,211,153,0.28)' }}>
          <Field label="Reframed request — what the Venture flow scopes" tone="rgba(110,231,183,0.65)">
            <p className="text-[13px] leading-relaxed text-white/85">{plain(d.reframed)}</p>
          </Field>
        </div>
      )}

      {(d.why || d.conditions.length > 0) && (
        <div className="rounded-lg px-4 py-3" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
          <Field label="Why this is the correct verdict">
            {d.why && <div className="dark-prose text-[12px]"><ChatMessage content={d.why} /></div>}
            {d.conditions.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2 mt-2.5">
                {d.conditions.map((c, i) => {
                  const m = plain(c).match(/^([^:]{2,40}):\s*(.+)$/)
                  return (
                    <div key={i} className="rounded-md px-3 py-2" style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.06)' }}>
                      {m ? (
                        <>
                          <div className="text-[9px] font-semibold uppercase tracking-[0.09em] text-emerald-300/50 mb-0.5">{m[1].trim()}</div>
                          <p className="text-[11px] leading-relaxed text-white/60">{m[2].trim()}</p>
                        </>
                      ) : (
                        <p className="text-[11px] leading-relaxed text-white/60">{plain(c)}</p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </Field>
        </div>
      )}
    </div>
  )
}

// ── Public ──────────────────────────────────────────────────────────────────

const RENDERERS = {
  ladder:    LadderCard,
  antigoals: AntiGoalCards,
  futures:   FuturesCards,
  verdict:   VerdictCard,
}

export function DiscoveryExercise({ section }) {
  const Body = RENDERERS[section.id] ?? (({ body }) => <Fallback body={body} />)
  return (
    <Exercise n={section.n} title={section.title} caption={section.caption} accent={ACCENT[section.id] ?? '#818cf8'}>
      <Body body={section.body} />
    </Exercise>
  )
}

/** Framing cards: the request restated, what was inferred, what is unknown. */
export function DiscoveryFraming({ sections }) {
  if (!sections.length) return null
  const TONE = {
    request:     { accent: 'rgba(255,255,255,0.18)', label: 'As stated' },
    assumptions: { accent: 'rgba(251,191,36,0.35)',  label: 'Inferred, not verified' },
    questions:   { accent: 'rgba(56,189,248,0.35)',  label: 'Still unknown' },
  }
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      {sections.map((s) => (
        <div
          key={s.id}
          className="glass-panel p-4"
          style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)', borderTop: `2px solid ${TONE[s.id]?.accent ?? 'rgba(255,255,255,0.15)'}` }}
        >
          <div className="flex items-baseline justify-between gap-2 mb-2">
            <h4 className="text-[11px] font-semibold text-white/70">{s.title}</h4>
            <span className="text-[9px] uppercase tracking-wider text-white/20">{TONE[s.id]?.label}</span>
          </div>
          <div className="dark-prose text-[11.5px]"><ChatMessage content={s.body} /></div>
        </div>
      ))}
    </div>
  )
}

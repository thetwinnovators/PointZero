// src/pointzero/views/IntentDiscoveryView.jsx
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

import { createContext, useContext } from 'react'
import { AlertTriangle, Check, Circle, Quote, Lightbulb, HelpCircle } from 'lucide-react'
import Button from '../design/components/Button.jsx'
import { PointIcon } from '../design/components/Logo.jsx'
import ChatMessage from '../ui/Markdown.jsx'
import CopyButton from '../ui/CopyButton.jsx'
import {
  parseLadder, parseAntiGoalCards, parseAntiGoalExercise, parseFuturesExercise, parseVerdict,
  ladderIssues, descentIssues, breachedAntiGoals,
} from '../core/intentDiscovery.js'

/** Plain text from a markdown fragment. These cards render into styled
 *  elements rather than through a markdown renderer, so emphasis markers would
 *  otherwise print as literal asterisks. */
const plain = (s) => String(s ?? '')
  .replace(/\*\*(.+?)\*\*/g, '$1')
  .replace(/(^|\s)\*(\S[^*]*?)\*(?=\s|$)/g, '$1$2')
  .replace(/`(.+?)`/g, '$1')
  .trim()

/** Section shell — number, title, caption. */
function Exercise({ n, title, caption, children }) {
  return (
    <section className="overflow-hidden rounded-xl bg-page shadow-card">
      <header className="border-b border-line px-5 pb-3 pt-4">
        <div className="flex items-baseline gap-2">
          <span className="flex-shrink-0 rounded-pill bg-primary-tint px-1.5 py-0.5 text-caption font-medium tabular-nums text-ink">
            {n}
          </span>
          <h3 className="text-body font-semibold text-ink">{title}</h3>
        </div>
        <p className="mt-1 text-caption font-normal text-ink-soft">{caption}</p>
      </header>
      <div className="p-5">{children}</div>
    </section>
  )
}

/** Small labelled block used inside the exercise cards. */
function Field({ label, children }) {
  return (
    <div>
      <div className="mb-1.5 text-caption font-medium text-ink">{label}</div>
      {children}
    </div>
  )
}

function Prose({ content, className = '' }) {
  return <div className={`text-body text-ink ${className}`}><ChatMessage content={content} /></div>
}

function Fallback({ body }) {
  return <Prose content={body} />
}

/**
 * Discovery again, for a failed framework check (user, 2026-12-08: never a
 * dead end). DiscoveryExercise provides it; null where nothing can run it.
 */
const Regenerate = createContext(null)

/** A framework-check warning, with an icon so it never relies on colour. */
function Issue({ text, error = true }) {
  const regen = useContext(Regenerate)
  return (
    <div className={`mt-2 flex items-start gap-2.5 rounded-md border px-3 py-2.5 ${error ? 'border-drop-accent bg-drop-tint' : 'border-line bg-subtle'}`}>
      {error
        ? <AlertTriangle size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-drop-accent" aria-hidden="true" />
        : <Circle size={14} strokeWidth={1.5} className="mt-px flex-shrink-0" aria-hidden="true" />}
      <div className="min-w-0">
        <div className="mb-1 text-caption font-medium text-ink">
          {error ? 'Framework check failed: run discovery again to redo this exercise' : 'Framework note'}
        </div>
        <p className="text-caption font-normal text-ink-soft">{text}</p>
        {error && regen?.run && (
          <Button pzId="define.intent.regenerate" variant="agent" size="sm" icon={PointIcon} className="mt-2" disabled={regen.disabled} onClick={regen.run}>Run discovery again</Button>
        )}
      </div>
    </div>
  )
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
            className={`flex items-start gap-3 rounded-md border px-3 py-2.5 ${lead ? 'border-primary bg-primary-tint' : 'border-line bg-page'}`}
            style={{ marginLeft: `${(direction === 'up' ? top - r.level : r.level - bottom) * 12}px` }}
          >
            <span className={`flex-shrink-0 rounded-pill px-2 py-0.5 text-caption tabular-nums text-ink ${lead ? 'bg-page font-semibold' : 'bg-subtle font-medium'}`}>
              L{r.level}
            </span>
            <div className="min-w-0">
              {r.tag && <div className="mb-0.5 text-caption font-normal text-ink-soft">{r.tag}</div>}
              <div className={`text-body text-ink ${lead ? 'font-medium' : 'font-normal'}`}>{r.text}</div>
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
    <article className="overflow-hidden rounded-xl bg-page shadow-card">
      <div className="flex items-baseline gap-2 border-b border-line px-4 py-2.5">
        <span className="text-caption font-normal tabular-nums text-ink-soft">{String(n).padStart(2, '0')}</span>
        <h5 className="text-body font-semibold text-ink">{plain(m.title)}</h5>
      </div>
      <div className="grid sm:grid-cols-2">
        <div className="bg-build-tint px-4 py-3">
          <div className="mb-1.5 text-caption font-medium text-ink">Genuine success</div>
          <ul className="space-y-1">
            {m.genuine.map((b, i) => (
              <li key={i} className="flex gap-1.5 text-caption font-normal text-ink-soft">
                <Check size={12} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-build" aria-hidden="true" />{b}
              </li>
            ))}
          </ul>
        </div>
        <div className="border-t border-line bg-park-tint px-4 py-3 sm:border-l sm:border-t-0">
          <div className="mb-1.5 text-caption font-medium text-ink">Merely shipping</div>
          <ul className="space-y-1">
            {m.merely.map((b, i) => (
              <li key={i} className="flex gap-1.5 text-caption font-normal text-ink-soft">
                <Circle size={12} strokeWidth={1.5} className="mt-0.5 flex-shrink-0" aria-hidden="true" />{b}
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
          <Prose content={d.topRung} />
        </Field>
      )}

      {d.down.length > 0 && (
        <Field label="Climbing down — how would we know it happened?">
          <Rungs rungs={d.down} direction="down" />
          {descentIssues(d).map((iss, i) => <Issue key={i} text={iss.text} />)}
        </Field>
      )}

      {d.coreIntent && (() => {
        const issues = ladderIssues(d)
        const broken = issues.some((i) => i.severity === 'error')
        return (
          <div>
            <div className={`rounded-md border px-4 py-3 ${broken ? 'border-drop-accent bg-drop-tint' : 'border-primary bg-primary-tint'}`}>
              <Field label="Core intent — solution-neutral">
                <p className="text-body font-medium text-ink">{plain(d.coreIntent)}</p>
                {d.intentRationale && (
                  <div className="mt-2 border-t border-line pt-2">
                    <Prose content={d.intentRationale} className="text-caption" />
                  </div>
                )}
              </Field>
            </div>
            {/* The local model can violate the framework here — copying a rung, or
                writing product vocabulary. Say so rather than presenting a broken
                ladder as sound. */}
            {issues.map((iss, i) => <Issue key={i} text={iss.text} error={iss.severity === 'error'} />)}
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
              <div key={i} className="rounded-md border border-line bg-subtle px-3 py-2.5">
                <div className="mb-1 text-caption font-normal tabular-nums text-ink-soft">{String(i + 1).padStart(2, '0')}</div>
                <div className="text-caption font-normal text-ink-soft">{m}</div>
              </div>
            ))}
          </div>
        </Field>
      )}

      {d.fit && (
        <Field label="Intent fit assessment">
          <Prose content={d.fit} />
        </Field>
      )}

      {d.summary && (
        <div className="rounded-md border border-primary-soft bg-primary-tint px-4 py-3">
          <Field label="In one line">
            <Prose content={d.summary} />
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
    <dl className="mt-2.5 space-y-1.5 border-t border-line pt-2.5">
      {cells.map(([label, v]) => (
        <div key={label} className="flex gap-2">
          <dt className="w-20 flex-shrink-0 text-caption font-medium text-ink">{label}</dt>
          <dd className="min-w-0 text-caption font-normal text-ink-soft">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** One half of an anti-goal / guardrail pair. */
function PairHalf({ id, label, tint, children }) {
  return (
    <div className={`px-4 py-3.5 ${tint}`}>
      <div className="mb-1.5 flex items-center gap-2">
        <span className="flex-shrink-0 rounded-pill border border-line bg-page px-1.5 py-0.5 text-caption font-medium tabular-nums text-ink">{id}</span>
        <span className="text-caption font-medium text-ink">{label}</span>
      </div>
      {children}
    </div>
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
          <article key={i} className="overflow-hidden rounded-xl bg-page shadow-card">
            <div className="grid md:grid-cols-2">
              <PairHalf id={`AG-${r.n || i + 1}`} label="Must not happen" tint="bg-drop-tint/35">
                <p className="text-caption font-normal text-ink-soft">{plain(r.antiGoal)}</p>
              </PairHalf>
              <PairHalf id={`G-${r.n || i + 1}`} label="Guardrail" tint="bg-build-tint">
                <p className="text-caption font-normal text-ink-soft">{plain(r.guardrail)}</p>
              </PairHalf>
            </div>
            {r.note && (
              <div className="border-t border-line bg-subtle px-4 py-3">
                <p className="text-caption font-normal text-ink-soft">{plain(r.note)}</p>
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
        <div className="rounded-md border border-line bg-subtle px-4 py-3">
          <Field label="What these defend">
            <Prose content={ex.context} />
          </Field>
        </div>
      )}

      {/* The shortcut and the control that stops it sit side by side — the
          pairing IS the exercise, so they read as one statement rather than
          two separate facts. Stacks below md. */}
      <div className="space-y-3">
        {ex.cards.map((c) => (
          <article key={c.agId} className="overflow-hidden rounded-xl bg-page shadow-card">
            <div className="grid md:grid-cols-2">
              {/* Left — what must not happen */}
              <PairHalf id={c.agId} label="Must not happen" tint="bg-drop-tint/35">
                {c.antiTitle && <h5 className="mb-1 text-body font-semibold text-ink">{plain(c.antiTitle)}</h5>}
                <p className="text-caption font-normal text-ink-soft">{plain(c.antiGoal)}</p>
              </PairHalf>

              {/* Right — the control that holds the line */}
              <PairHalf id={c.gId} label="Guardrail" tint="bg-build-tint">
                {c.guardTitle && <h5 className="mb-1 text-body font-semibold text-ink">{plain(c.guardTitle)}</h5>}
                <p className="text-caption font-normal text-ink-soft">{plain(c.guardrail)}</p>
                {c.spec && <SpecRow spec={c.spec} />}
              </PairHalf>
            </div>

            {/* Full width beneath the pair: what it blocks, and why it tempts */}
            {(c.rationale || c.prevents) && (
              <div className="border-t border-line bg-subtle px-4 py-3">
                {c.prevents && (
                  <p className="mb-2 text-caption font-normal text-ink-soft">
                    <span className="font-semibold">{c.gId} prevents </span>{c.prevents}
                  </p>
                )}
                {c.rationale && (
                  <details>
                    <summary
                      data-pz-id="define.discovery.tempting"
                      data-pz-entity-id={c.agId}
                      className="cursor-pointer select-none text-caption font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      Why this is tempting
                    </summary>
                    <Prose content={c.rationale} className="mt-2 text-caption" />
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
    <div className={`mt-2 ${breach ? 'rounded-sm border border-drop-accent bg-drop-tint px-3 py-2' : 'border-l border-line pl-3'}`}>
      <div className="flex items-start gap-2">
        <span className="flex-shrink-0 rounded-pill bg-subtle px-1.5 py-0.5 text-caption font-medium text-ink">2nd</span>
        <p className="text-caption font-normal text-ink-soft">{plain(s.second)}</p>
      </div>
      {s.thirds.map((t, k) => (
        <div key={k} className="ml-3 mt-1.5 border-l border-line pl-3">
          <div className="flex items-start gap-2">
            <span className="flex-shrink-0 rounded-pill bg-subtle px-1.5 py-0.5 text-caption font-medium text-ink">3rd</span>
            <p className="text-caption font-normal text-ink-soft">{plain(t)}</p>
          </div>
        </div>
      ))}
      {breach && (
        <div className="ml-3 mt-1.5 flex items-center gap-1.5">
          <AlertTriangle size={12} strokeWidth={1.5} className="text-drop-accent" aria-hidden="true" />
          <span className="text-caption font-semibold text-ink">Breaches {breaches.join(', ')}</span>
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
        <div className="rounded-md border border-validate-accent bg-validate-tint px-4 py-3">
          <Field label="Central change">
            <p className="text-body font-medium text-ink">{plain(d.central)}</p>
            {d.centralNote && <p className="mt-1.5 text-caption font-normal text-ink-soft">{plain(d.centralNote)}</p>}
          </Field>
        </div>
      )}

      {d.effects.length > 0 && (
        <Field label={d.legacy ? 'Consequence branches' : `First-order effects (${d.effects.length})`}>
          <div className="grid gap-3 lg:grid-cols-2">
            {d.effects.map((e, i) => (
              <article key={i} className="overflow-hidden rounded-xl bg-page shadow-card">
                {e.title && (
                  <div className="border-b border-line bg-validate-tint px-4 py-2.5">
                    <div className="flex items-baseline gap-2">
                      <span className="text-caption font-normal tabular-nums text-ink-soft">{String(i + 1).padStart(2, '0')}</span>
                      <h5 className="text-body font-semibold text-ink">{plain(e.title)}</h5>
                    </div>
                    {e.intro && <p className="mt-1 text-caption font-normal text-ink-soft">{plain(e.intro)}</p>}
                  </div>
                )}
                <div className="p-4">
                  {e.branches.map((b, j) => (
                    <div key={j} className={j > 0 ? 'mt-3 border-t border-line pt-3' : ''}>
                      <div className="flex items-start gap-2">
                        <span className="flex-shrink-0 rounded-pill bg-validate-tint px-1.5 py-0.5 text-caption font-medium text-ink">1st</span>
                        <p className="text-body font-normal text-ink">{plain(b.first)}</p>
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
        <Field label={`Blind spots surfaced (${d.blindSpots.length})`}>
          <div className="grid gap-2 lg:grid-cols-2">
            {d.blindSpots.map((b, i) => {
              const breaches = breachedAntiGoals(b)
              return (
                <div key={i} className="flex items-start gap-2.5 rounded-md border border-park-accent bg-park-tint px-3 py-2.5">
                  <AlertTriangle size={14} strokeWidth={1.5} className="mt-px flex-shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-caption font-normal text-ink-soft">{plain(b)}</p>
                    {breaches.length > 0 && (
                      <div className="mt-1 text-caption font-semibold text-ink">Connects to {breaches.join(', ')}</div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </Field>
      )}

      {d.summary && (
        <div className="rounded-md border border-line bg-validate-tint px-4 py-3">
          <Field label="What the change actually is">
            <Prose content={d.summary} />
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
        <div className="rounded-md border border-build-accent bg-build-tint px-4 py-3.5">
          <Field label="Decision">
            <p className="text-h3 text-heading">{plain(d.decisionLine)}</p>
            {d.decisionNote && (
              <p className="mt-1.5 text-body font-normal text-ink">{plain(d.decisionNote)}</p>
            )}
          </Field>
        </div>
      )}

      {d.prose && (
        <div className="rounded-md border border-line bg-subtle px-4 py-3">
          <Field label="Position">
            <Prose content={d.prose} />
          </Field>
        </div>
      )}

      {d.reframed && (
        <div className="rounded-md border border-build-accent bg-build-tint px-4 py-3.5">
          <Field label="Reframed request — what the project scopes">
            <p className="text-body font-medium text-ink">{plain(d.reframed)}</p>
          </Field>
        </div>
      )}

      {(d.why || d.conditions.length > 0) && (
        <div className="rounded-md border border-line bg-subtle px-4 py-3">
          <Field label="Why this is the correct verdict">
            {d.why && <Prose content={d.why} />}
            {d.conditions.length > 0 && (
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {d.conditions.map((c, i) => {
                  const m = plain(c).match(/^([^:]{2,40}):\s*(.+)$/)
                  return (
                    <div key={i} className="rounded-md border border-line bg-page px-3 py-2">
                      {m ? (
                        <>
                          <div className="mb-0.5 text-caption font-medium text-ink">{m[1].trim()}</div>
                          <p className="text-caption font-normal text-ink-soft">{m[2].trim()}</p>
                        </>
                      ) : (
                        <p className="text-caption font-normal text-ink-soft">{plain(c)}</p>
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

export function DiscoveryExercise({ section, onRegenerate = null, regenerateDisabled = false }) {
  const Body = RENDERERS[section.id] ?? Fallback
  return (
    <Regenerate.Provider value={onRegenerate ? { run: onRegenerate, disabled: regenerateDisabled } : null}>
      <Exercise n={section.n} title={section.title} caption={section.caption} >
        <Body body={section.body} />
      </Exercise>
    </Regenerate.Provider>
  )
}

/** Framing cards: the request restated, what was inferred, what is unknown. */
export function DiscoveryFraming({ sections }) {
  if (!sections.length) return null
  // An icon on each card says what it holds (user, 2026-12-04).
  const TONE = {
    request:     { accent: 'border-t-ink-muted',       label: 'As stated',              icon: Quote,      ink: 'text-ink-soft' },
    assumptions: { accent: 'border-t-park-accent',     label: 'Inferred, not verified', icon: Lightbulb,  ink: 'text-ink-soft' },
    questions:   { accent: 'border-t-validate-accent', label: 'Still unknown',          icon: HelpCircle, ink: 'text-validate' },
  }
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      {sections.map((s) => {
        const Icon = TONE[s.id]?.icon
        return (
        <div key={s.id} data-pz-copy className={`rounded-md border border-t-2 border-line bg-page p-4 ${TONE[s.id]?.accent ?? ''}`}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-body font-semibold text-ink">
              {Icon && <Icon size={18} strokeWidth={1.5} className={`shrink-0 self-center ${TONE[s.id].ink}`} aria-hidden="true" />}
              {s.title}
            </h4>
            <span className="ml-auto text-caption font-normal text-ink-soft">{TONE[s.id]?.label}</span>
            <CopyButton pzId="define.intent.copy" label={`Copy ${s.title}`} text={`${s.title}\n\n${s.body}`} />
          </div>
          <Prose content={s.body} className="text-caption" />
        </div>
        )
      })}
    </div>
  )
}

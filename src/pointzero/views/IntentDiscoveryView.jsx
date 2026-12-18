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

import { StepNumber } from '../design/components/StepNumber.jsx'
import { createContext, useContext } from 'react'
import { AlertTriangle, Check, Circle, Quote, Lightbulb, HelpCircle, X, ShieldCheck } from 'lucide-react'
import Button from '../design/components/Button.jsx'
import { PointIcon } from '../design/components/Logo.jsx'
import { Card } from '../design/components/Misc.jsx'
import { Chip } from '../design/components/Badge.jsx'
import { Tag } from '../design/components/Tag.jsx'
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
function Exercise({ title, children }) {
  // Open, not boxed (user, 2026-12-10: redesign of the old layout): the tab
  // names the exercise and the row above it carries the caption and Edit.
  return <section aria-label={title} className="flex flex-col gap-4">{children}</section>
}

/** Small labelled block used inside the exercise cards. */
function Field({ label, children }) {
  return (
    <div>
      <div className="mb-2 text-body font-semibold text-heading">{label}</div>
      {children}
    </div>
  )
}

/** The model's "> " quote markers, which would otherwise show as a stray ">" in the prose. */
const unquote = (t) => String(t ?? '').replace(/^\s*>\s?/gm, '')

/** Prose the model wrapped in a plain code fence reads as prose, not as a grey code block (user, 2026-12-10: "too dark"). */
const unfence = (t) => String(t ?? '').replace(/^```(?:text|plain|markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/gm, '$1')

function Prose({ content, className = '' }) {
  return <div className={`text-body text-ink ${className}`}><ChatMessage content={unfence(content)} /></div>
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
    <Card as="article" className="overflow-hidden">
      <div className="flex items-baseline gap-2 border-b border-line px-4 py-2.5">
        <StepNumber n={n} size="md" />
        <h5 className="text-body font-semibold text-ink">{plain(m.title)}</h5>
      </div>
      <div className="grid pg-sm:grid-cols-2">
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
        <div className="border-t border-line bg-park-tint px-4 py-3 pg-sm:border-l pg-sm:border-t-0">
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
    </Card>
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
          <div className="grid gap-2 pg-sm:grid-cols-2 pg-lg:grid-cols-3">
            {d.outcomeMeasures.map((m, i) => (
              <div key={i} className="rounded-card bg-primary-tint/50 px-3 py-2.5">
                <StepNumber n={i + 1} size="md" className="mb-1 block" />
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
    <dl className="mt-2 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-t border-line-field pt-3">
      {cells.map(([label, v]) => (
        <div key={label} className="contents">
          <dt className="text-caption font-normal text-ink-soft">{label}</dt>
          <dd className="min-w-0 text-caption font-normal text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** One half of an anti-goal / guardrail pair. */
// White halves split by a rule, the icon carrying the meaning (user,
// 2026-12-10: redesign; the tinted halves read as the older layout).
function PairHalf({ id, label, kind, children }) {
  const Icon = kind === 'guard' ? ShieldCheck : X
  return (
    <div className="flex flex-col gap-1.5 px-5 py-4">
      <div className="flex items-center gap-2">
        <Tag className="flex-shrink-0 tabular-nums">{id}</Tag>
        <span className="flex items-center gap-1.5 text-caption font-normal text-ink-soft">
          <Icon size={14} strokeWidth={1.5} className={kind === 'guard' ? 'text-build-accent' : 'text-drop-accent'} aria-hidden="true" />
          {label}
        </span>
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
          <Card as="article" key={i} radius="card" className="overflow-hidden border border-line-field">
            <div className="grid pg-md:grid-cols-2 pg-md:divide-x pg-md:divide-line-field">
              <PairHalf id={`AG-${r.n || i + 1}`} label="Must not happen" kind="anti">
                <p className="text-body text-ink">{plain(r.antiGoal)}</p>
              </PairHalf>
              <PairHalf id={`G-${r.n || i + 1}`} label="Guardrail" kind="guard">
                <p className="text-body text-ink">{plain(r.guardrail)}</p>
              </PairHalf>
            </div>
            {r.note && (
              <div className="border-t border-line-field bg-page px-5 py-3">
                <p className="text-caption font-normal text-ink-soft">{plain(r.note)}</p>
              </div>
            )}
          </Card>
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {ex.context && (
        <div className="rounded-card bg-primary-tint/50 px-4 py-3">
          <Field label="What these defend">
            <Prose content={unquote(ex.context)} />
          </Field>
        </div>
      )}

      {/* The shortcut and the control that stops it sit side by side — the
          pairing IS the exercise, so they read as one statement rather than
          two separate facts. Stacks below md. */}
      <div className="space-y-3">
        {ex.cards.map((c) => (
          <Card as="article" key={c.agId} radius="card" className="overflow-hidden border border-line-field transition-shadow duration-200 ease-out-soft hover:shadow-raised">
            <div className="grid pg-md:grid-cols-2 pg-md:divide-x pg-md:divide-line-field">
              {/* Left — what must not happen */}
              <PairHalf id={c.agId} label="Must not happen" kind="anti">
                {c.antiTitle && <h5 className="text-body font-semibold text-heading">{plain(c.antiTitle)}</h5>}
                <p className="text-body text-ink">{plain(c.antiGoal)}</p>
              </PairHalf>

              {/* Right — the control that holds the line */}
              <PairHalf id={c.gId} label="Guardrail" kind="guard">
                {c.guardTitle && <h5 className="text-body font-semibold text-heading">{plain(c.guardTitle)}</h5>}
                <p className="text-body text-ink">{plain(c.guardrail)}</p>
                {c.spec && <SpecRow spec={c.spec} />}
              </PairHalf>
            </div>

            {/* Full width beneath the pair: what it blocks, and why it tempts */}
            {(c.rationale || c.prevents) && (
              <div className="border-t border-line-field bg-page px-5 py-3">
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
          </Card>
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
    <div className={`mt-3 ${breach ? 'rounded-card bg-drop-tint/60 px-3 py-2' : 'border-l border-line pl-3'}`}>
      <div className="flex items-start gap-2">
        <Chip className="flex-shrink-0">2nd</Chip>
        <p className="text-body font-normal text-ink">{plain(s.second)}</p>
      </div>
      {s.thirds.map((t, k) => (
        <div key={k} className="ml-3 mt-2 border-l border-line pl-3">
          <div className="flex items-start gap-2">
            <Chip className="flex-shrink-0">3rd</Chip>
            <p className="text-body font-normal text-ink-soft">{plain(t)}</p>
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

// The prompt's own wording, copied by the model instead of an explanation: never shown as content.
const TEMPLATE_INTRO = /^\s*\[?one sentence of plain explanation\.?\]?\s*$/i

// Very light brand tints, 8 px corners, no outlines, a soft lift on hover (user, 2026-12-10).
function FuturesCards({ body }) {
  const d = parseFuturesExercise(body)
  if (!d) return <Fallback body={body} />

  return (
    <div className="space-y-4">
      {d.central && (
        <div className="rounded-card bg-primary-tint/60 px-4 py-3">
          <Field label="Central change">
            <p className="max-w-[72ch] text-lead text-heading">{plain(d.central)}</p>
            {d.centralNote && <p className="mt-2 max-w-[72ch] text-body font-normal text-ink-soft">{plain(d.centralNote)}</p>}
          </Field>
        </div>
      )}

      {d.effects.length > 0 && (
        <Field label={d.legacy ? 'Consequence branches' : `First-order effects (${d.effects.length})`}>
          <div className="grid gap-3 pg-lg:grid-cols-2">
            {d.effects.map((e, i) => (
              <Card as="article" key={i} radius="card" className="overflow-hidden transition-shadow duration-200 ease-out-soft hover:shadow-raised">
                {e.title && (
                  <div className="bg-primary-tint/50 px-4 py-2.5">
                    <div className="flex items-baseline gap-2">
                      <StepNumber n={i + 1} size="md" />
                      <h5 className="text-lead text-heading">{plain(e.title)}</h5>
                    </div>
                    {e.intro && !TEMPLATE_INTRO.test(e.intro) && <p className="mt-1 text-body font-normal text-ink-soft">{plain(e.intro)}</p>}
                  </div>
                )}
                <div className="px-4 pb-4 pt-3">
                  {e.branches.map((b, j) => (
                    <div key={j} className={j > 0 ? 'mt-3 border-t border-line pt-3' : ''}>
                      <div className="flex items-start gap-2">
                        <Chip tone="validate" className="flex-shrink-0">1st</Chip>
                        <p className="text-body font-semibold text-ink">{plain(b.first)}</p>
                      </div>
                      {b.seconds.map((s, k) => <Branch key={k} s={s} />)}
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </Field>
      )}

      {d.blindSpots.length > 0 && (
        <Field label={`Blind spots surfaced (${d.blindSpots.length})`}>
          <div className="grid gap-2 pg-lg:grid-cols-2">
            {d.blindSpots.map((b, i) => {
              const breaches = breachedAntiGoals(b)
              return (
                <div key={i} className="flex items-start gap-2.5 rounded-card bg-park-tint/70 px-3 py-2.5 transition-shadow duration-200 ease-out-soft hover:shadow-raised">
                  <AlertTriangle size={16} strokeWidth={1.5} className="mt-1 flex-shrink-0 text-ink-soft" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-body font-normal text-ink">{plain(b)}</p>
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
        <div className="rounded-card bg-primary-tint/50 px-4 py-3">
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
        <div className="rounded-card bg-build-tint/60 px-4 py-3.5">
          <Field label="Decision">
            <p className="text-h3 text-heading">{plain(d.decisionLine)}</p>
            {d.decisionNote && (
              <p className="mt-1.5 text-body font-normal text-ink">{plain(d.decisionNote)}</p>
            )}
          </Field>
        </div>
      )}

      {d.prose && (
        <div className="rounded-card bg-primary-tint/50 px-4 py-3">
          <Field label="Position">
            <Prose content={unquote(d.prose)} />
          </Field>
        </div>
      )}

      {d.reframed && (
        <div className="rounded-card bg-build-tint/60 px-4 py-3.5">
          <Field label="Reframed request: what the project scopes">
            <p className="text-body font-medium text-ink">{plain(d.reframed)}</p>
          </Field>
        </div>
      )}

      {(d.why || d.conditions.length > 0) && (
        <div className="rounded-card bg-primary-tint/50 px-4 py-3">
          <Field label="Why this is the correct verdict">
            {d.why && <Prose content={d.why} />}
            {d.conditions.length > 0 && (
              <div className="mt-2.5 grid gap-2 pg-sm:grid-cols-2">
                {d.conditions.map((c, i) => {
                  const m = plain(c).match(/^([^:]{2,40}):\s*(.+)$/)
                  return (
                    <Card key={i} radius="card" className="px-3 py-2">
                      {m ? (
                        <>
                          <div className="mb-0.5 text-caption font-medium text-ink">{m[1].trim()}</div>
                          <p className="text-caption font-normal text-ink-soft">{m[2].trim()}</p>
                        </>
                      ) : (
                        <p className="text-caption font-normal text-ink-soft">{plain(c)}</p>
                      )}
                    </Card>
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
    request:     { label: 'As stated',              icon: Quote,      ink: 'text-ink-soft' },
    assumptions: { label: 'Inferred, not verified', icon: Lightbulb,  ink: 'text-ink-soft' },
    questions:   { label: 'Still unknown',          icon: HelpCircle, ink: 'text-validate' },
  }
  return (
    <div className="grid gap-3 pg-lg:grid-cols-3">
      {sections.map((s) => {
        const Icon = TONE[s.id]?.icon
        return (
        <Card key={s.id} data-pz-copy radius="card" className="flex flex-col border border-line px-5 py-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-body font-semibold text-ink">
              {Icon && <Icon size={18} strokeWidth={1.5} className={`shrink-0 self-center ${TONE[s.id].ink}`} aria-hidden="true" />}
              {s.title}
            </h4>
            <span className="ml-auto text-caption font-normal text-ink-soft">{TONE[s.id]?.label}</span>
            <CopyButton pzId="define.intent.copy" label={`Copy ${s.title}`} text={`${s.title}\n\n${s.body}`} />
          </div>
          <Prose content={unfence(unquote(s.body))} />
        </Card>
        )
      })}
    </div>
  )
}

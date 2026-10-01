/**
 * The four places a run stops and asks (spec §9, centre column).
 *
 * Each is a decision, not a notification, so each renders the evidence the
 * decision needs beside the choice: Gate 0 shows its scores and its critique,
 * the direction picker shows a live specimen rather than a description, and the
 * screenshot review shows the images and the scores against their floors.
 *
 * "Proceed as-is" and "Accept" are first-class buttons rather than small print.
 * The gate exists to give the user a chance to aim higher, not to overrule them.
 */

import { useState } from 'react'
import { Check, RefreshCw, ArrowRight } from 'lucide-react'
import { Panel, Button, SectionLabel } from './shared.jsx'
import '../specimen.css'

const DIMENSION_LABEL = {
  distinctiveness: 'Distinctiveness',
  interaction: 'Interaction depth',
  states: 'State robustness',
  system: 'System integrity',
  architecture: 'Architectural substance',
}

export function GateHaltCard({ gate, onDecide, busy }) {
  const [chosen, setChosen] = useState([])
  const [redirect, setRedirect] = useState('')

  const toggle = (name) =>
    setChosen((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]))

  return (
    <Panel title={`Gate 0 — halted at ${gate.total}/10`}>
      <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed mb-4">
        Build judged that this would come out generic, and stopped before writing anything.
        You can take one of its suggestions, give it a different direction, or tell it to go ahead anyway.
      </p>

      <SectionLabel>Scores</SectionLabel>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 mb-5 sm:grid-cols-3">
        {Object.entries(gate.scores ?? {}).map(([key, value]) => (
          <div key={key} className="flex items-baseline justify-between gap-2">
            <dt className="text-xs text-[var(--color-text-tertiary)] truncate">{DIMENSION_LABEL[key] ?? key}</dt>
            <dd className={`font-mono text-xs ${value === 0 ? 'text-[var(--color-danger)]' : 'text-[var(--color-text-secondary)]'}`}>
              {value}/2
            </dd>
          </div>
        ))}
      </dl>

      <SectionLabel>Why it would fall flat</SectionLabel>
      <ul className="mb-5 space-y-1.5">
        {(gate.critique ?? []).map((line) => (
          <li key={line} className="text-sm text-[var(--color-text-secondary)] leading-relaxed">{line}</li>
        ))}
      </ul>

      {(gate.upgrades ?? []).length > 0 && (
        <>
          <SectionLabel>Suggestions — pick any, they combine</SectionLabel>
          <div className="mb-5 space-y-2">
            {gate.upgrades.map((u) => {
              const on = chosen.includes(u.name)
              return (
                <button
                  key={u.name}
                  onClick={() => toggle(u.name)}
                  aria-pressed={on}
                  className={`w-full rounded-lg border p-3 text-left transition-colors
                    ${on
                      ? 'border-[var(--color-accent-border)] bg-[var(--color-accent-bg)]'
                      : 'border-[var(--color-border-subtle)] hover:border-[var(--color-border-default)]'}`}
                >
                  <div className="flex items-start gap-2">
                    <span className={`mt-0.5 shrink-0 ${on ? 'text-[var(--color-accent-text)]' : 'text-[var(--color-text-quaternary)]'}`}>
                      <Check size={13} aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-[var(--color-text-primary)]">
                        {u.name} <span className="font-normal text-[var(--color-text-quaternary)]">· {u.cost} effort</span>
                      </span>
                      <span className="block text-xs text-[var(--color-text-tertiary)] mt-0.5 leading-relaxed">{u.what}</span>
                      <span className="block text-xs text-[var(--color-text-quaternary)] mt-1 leading-relaxed">{u.why}</span>
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </>
      )}

      <label className="block mb-5">
        <span className="block text-xs font-semibold text-[var(--color-text-tertiary)] mb-2">
          Or describe a different direction
        </span>
        <textarea
          value={redirect}
          onChange={(e) => setRedirect(e.target.value)}
          rows={2}
          className="glass-input w-full text-sm"
          placeholder="What it should be instead"
        />
      </label>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={busy || (chosen.length === 0 && !redirect.trim())}
          onClick={() => (redirect.trim()
            ? onDecide({ choice: 'redirect', text: redirect.trim() })
            : onDecide({ choice: 'upgrades', upgrades: chosen }))}
        >
          {redirect.trim() ? 'Use my direction' : `Take ${chosen.length || 'these'} suggestion${chosen.length === 1 ? '' : 's'}`}
        </Button>
        <Button disabled={busy} onClick={() => onDecide({ choice: 'proceed' })}>
          Proceed as-is
        </Button>
      </div>
    </Panel>
  )
}

/**
 * A specimen, not a description (spec §4.2).
 *
 * The direction's compiled values are applied to a sample of the real screen —
 * a headline, a data row, a button, an input, an empty state — through custom
 * properties set on the card. Setting a custom property from a runtime value is
 * the one inline style the token rules allow, and it is exactly this case.
 */
/**
 * Density, as the spacing it actually means.
 *
 * It was a word in a list beside the picture, so a compact direction and a
 * spacious one looked the same and the difference was something you had to
 * take on trust. These are the same steps the daemon compiles tokens from, so
 * the specimen shows what the built project will do.
 */
const DENSITY_SPACING = {
  compact: { pad: 10, g1: 2, g2: 4, g3: 8 },
  comfortable: { pad: 16, g1: 4, g2: 8, g3: 12 },
  spacious: { pad: 24, g1: 6, g2: 12, g3: 20 },
}

function Specimen({ direction }) {
  const p = direction.palette
  const space = DENSITY_SPACING[direction.layout?.density] ?? DENSITY_SPACING.comfortable

  /*
   * The proposed type scale, applied rather than described.
   *
   * `basePx` and `ratio` were in every direction and used by nothing here, so
   * a direction proposing 17px at 1.33 rendered identically to one proposing
   * 14px at 1.2 — and the panel claimed they differed in type.
   */
  const base = Number(direction.type?.basePx) || 16
  const ratio = Number(direction.type?.ratio) || 1.25
  // Two steps up for a heading, which is what the compiled scale does.
  const title = Math.round(base * ratio * ratio)

  return (
    <div
      className="rounded-lg border border-[var(--color-border-subtle)] overflow-hidden"
      style={{
        '--sp-surface': p.surface,
        '--sp-text': p.text,
        '--sp-accent': p.accent,
        '--sp-font': direction.type?.sans,
        '--sp-radius': `${direction.radiusPx ?? 8}px`,
        '--sp-pad': `${space.pad}px`,
        '--sp-gap-1': `${space.g1}px`,
        '--sp-gap-2': `${space.g2}px`,
        '--sp-gap-3': `${space.g3}px`,
        '--sp-base': `${base}px`,
        '--sp-small': `${Math.max(11, Math.round(base * 0.82))}px`,
        '--sp-title': `${title}px`,
        '--sp-align': direction.layout?.alignment?.toLowerCase().includes('cent') ? 'center' : 'left',
      }}
    >
      <div className="specimen">
        <p className="specimen-title">{direction.name}</p>
        <p className="specimen-sub">{direction.concept}</p>

        <div className="specimen-row">
          <span>Thursday &middot; 18:30 induction</span>
          <span className="font-semibold">2 places</span>
        </div>

        <div className="specimen-actions">
          <span className="specimen-button">Book it</span>
          <span className="specimen-input">Search sessions</span>
        </div>

        <p className="specimen-empty">Nothing booked yet &mdash; pick a session above.</p>
      </div>
    </div>
  )
}

export function DirectionPicker({ directions, onDecide, busy }) {
  return (
    <Panel
      title="Three directions"
      action={(
        <Button onClick={() => onDecide({ choice: 'regenerate' })} disabled={busy}>
          <RefreshCw size={12} aria-hidden="true" /> Three more
        </Button>
      )}
    >
      {/*
        ── Say what is shown, not what is hoped for ──────────────────────────

        This read "They differ in layout, density, type and signature — not
        just colour", beside three specimens that could render none of those
        four. Three directions in the same font on the same white arrived
        looking identical, and the sentence above them insisted otherwise.

        The specimen now applies density, the type scale and alignment, and
        the layout is shown as the wireframe rather than claimed. So the copy
        describes what is on the screen.
      */}
      <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed mb-4">
        Each specimen uses its own colours, typeface, type scale, spacing and corners, on the same
        sample screen — so what you see is what that direction would build. The plan underneath
        each one is its proposed layout.
      </p>

      <div className="grid gap-4 lg:grid-cols-3">
        {directions.map((d) => (
          <div key={d.id} className="flex flex-col gap-2">
            <Specimen direction={d} />

            {/*
              The wireframe, which is the layout difference the specimen
              cannot render. Shown rather than summarised: two of these side by
              side say "one has a sidebar and one does not" without anybody
              having to be told.
            */}
            {d.layout?.wireframe && (
              <div className="rounded-lg border border-[var(--color-border-subtle)]
                bg-[var(--color-bg-glass)] p-2">
                <pre className="specimen-wireframe">{d.layout.wireframe}</pre>
              </div>
            )}

            <dl className="text-xs space-y-0.5 px-0.5">
              <div className="flex gap-2">
                <dt className="text-[var(--color-text-quaternary)] w-16 shrink-0">Signature</dt>
                <dd className="text-[var(--color-text-secondary)]">{d.signature?.what}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-[var(--color-text-quaternary)] w-16 shrink-0">Layout</dt>
                <dd className="text-[var(--color-text-secondary)]">{d.layout?.concept} · {d.layout?.density}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-[var(--color-text-quaternary)] w-16 shrink-0">Type</dt>
                <dd className="text-[var(--color-text-secondary)]">
                  {d.type?.sans} · {d.type?.basePx}px / {d.type?.ratio}
                </dd>
              </div>
            </dl>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => onDecide({ choice: 'pick', directionId: d.id })}
            >
              Build with {d.name} <ArrowRight size={12} aria-hidden="true" />
            </Button>
          </div>
        ))}
      </div>
    </Panel>
  )
}

const CRITERION_LABEL = {
  distinctiveness: 'Distinctiveness', hierarchy: 'Hierarchy & focus', typography: 'Typography',
  color: 'Colour & contrast', spacing: 'Spacing & alignment', directionFidelity: 'Direction fidelity',
  copy: 'Copy quality', responsiveness: 'Responsiveness', stateDesign: 'State design',
}
const FLOORS = {
  distinctiveness: 4, hierarchy: 4, typography: 4, color: 3, spacing: 4,
  directionFidelity: 4, copy: 3, responsiveness: 4, stateDesign: 3,
}

export function ScreenshotReview({ critique, onDecide, busy }) {
  const [direction, setDirection] = useState('')
  const final = critique?.final
  const outcome = critique?.outcome
  const rounds = critique?.rounds ?? []

  return (
    <Panel title={`Design review — ${outcome?.total ?? '—'}/45`}>
      <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed mb-4">
        {rounds.length} iteration{rounds.length === 1 ? '' : 's'} did not reach the bar. {outcome?.reason}.
        Look at the screenshots and decide.
      </p>

      <SectionLabel>Scores against their floors</SectionLabel>
      <ul className="mb-5 space-y-1">
        {Object.entries(final?.scores ?? {}).map(([key, value]) => {
          const floor = FLOORS[key] ?? 3
          const under = value < floor
          return (
            <li key={key} className="flex items-center gap-3 text-xs">
              <span className="w-36 shrink-0 text-[var(--color-text-tertiary)]">{CRITERION_LABEL[key] ?? key}</span>
              <span className="flex-1 h-1 rounded-full bg-[var(--color-surface-inset)] overflow-hidden">
                <span
                  className={`score-bar ${under ? 'bg-[var(--color-danger)]' : 'bg-[var(--color-success)]'}`}
                  style={{ '--score-pct': `${(value / 5) * 100}%` }}
                />
              </span>
              <span className={`font-mono w-14 text-right ${under ? 'text-[var(--color-danger)]' : 'text-[var(--color-text-secondary)]'}`}>
                {value}/5{under ? '' : ' '}
              </span>
              <span className="w-16 text-[var(--color-text-quaternary)]">floor {floor}</span>
            </li>
          )
        })}
      </ul>

      {(final?.issues ?? []).length > 0 && (
        <>
          <SectionLabel>What it found</SectionLabel>
          <ul className="mb-5 space-y-2">
            {final.issues.slice(0, 6).map((issue, i) => (
              <li key={`${issue.region}-${i}`} className="text-xs leading-relaxed">
                <span className="text-[var(--color-text-secondary)] font-semibold">{issue.region}</span>
                <span className="text-[var(--color-text-quaternary)]">
                  {issue.breakpoint ? ` · ${issue.breakpoint}px` : ''}
                </span>
                <span className="block text-[var(--color-text-tertiary)]">{issue.problem}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <label className="block mb-4">
        <span className="block text-xs font-semibold text-[var(--color-text-tertiary)] mb-2">
          Give it a direction (optional)
        </span>
        <textarea
          value={direction}
          onChange={(e) => setDirection(e.target.value)}
          rows={2}
          className="glass-input w-full text-sm"
          placeholder="What to change"
        />
      </label>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => (direction.trim()
            ? onDecide({ choice: 'direction', text: direction.trim() })
            : onDecide({ choice: 'continue' }))}
        >
          {direction.trim() ? 'Iterate with my direction' : 'Keep iterating'}
        </Button>
        <Button disabled={busy} onClick={() => onDecide({ choice: 'accept' })}>
          Accept it
        </Button>
      </div>
    </Panel>
  )
}

export function DoneReport({ report }) {
  return (
    <Panel title="Build complete">
      <pre className="text-xs leading-relaxed text-[var(--color-text-secondary)] whitespace-pre-wrap font-mono">
        {report}
      </pre>
    </Panel>
  )
}

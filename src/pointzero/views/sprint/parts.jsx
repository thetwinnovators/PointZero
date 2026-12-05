// src/pointzero/views/sprint/parts.jsx — pieces the four phases share.

import { PointIcon } from '../../design/components/Logo.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { OriginChip, AIContent } from '../../design/components/Origin.jsx'
import { useId, useRef, useState } from 'react'
import CopyButton from '../../ui/CopyButton.jsx'
import {
  Square, CheckCircle2, CircleDot, AlertTriangle, Lock, Circle, ExternalLink,
  Leaf, Clock, CalendarX, HelpCircle, ChevronDown, ChevronRight, Pencil, Check,
} from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import ChatMessage from '../../ui/Markdown.jsx'
import DictateButton from '../../ui/DictateButton.jsx'
import { questionBlocks } from '../../core/answerBlocks.js'
import { classifyFreshness } from '../../core/freshness.js'
import { safeExternalUrl, hostOf } from '../../ui/safeUrl.js'

/** A titled section of a phase. */
export function Section({ title, icon: Icon, actions, children, description, id }) {
  const body = useRef(null)
  return (
    // Panel and tray (user, 2026-12-05: more polish, lighter outlines): a white
    // panel with a hairline; the title sits in the panel with no rule under it;
    // the content is a tinted tray inset by 8 px, with no outline.
    <section id={id} className="scroll-mt-20 rounded-xl border border-line bg-page p-2" aria-labelledby={id ? `${id}-h` : undefined}>
      <header className="flex flex-wrap items-center gap-3 px-4 pb-3 pt-2">
        <h2 id={id ? `${id}-h` : undefined} className="flex items-center gap-2 text-h3 text-heading">
          {Icon && <Icon size={18} strokeWidth={1.5} className="text-primary" aria-hidden="true" />}
          {title}
        </h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {actions}
          {/* Quick copy (user, 2026-12-04): the section's text, as shown. */}
          <CopyButton pzId="sprint.section.copy" label={`Copy ${typeof title === 'string' ? title : 'this section'}`}
            target={body} />
        </div>
      </header>
      <div ref={body} className="flex flex-col gap-5 rounded-lg bg-tray px-5 py-5">
        {description && <p className="max-w-[80ch] text-body text-ink">{description}</p>}
        {children}
      </div>
    </section>
  )
}

/**
 * A part inside a Section (user, 2026-12-02: Define's questions and answers
 * share one card): a smaller heading row with its own actions, no card.
 */
export function SubBlock({ title, icon: Icon, actions, children, description, pzId }) {
  return (
    <div className="flex flex-col gap-4" data-pz-id={pzId}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center gap-3">
          {title && (
            <h3 className="flex items-center gap-2 text-body font-semibold text-ink">
              {Icon && <Icon size={16} strokeWidth={1.5} className="text-primary" aria-hidden="true" />}
              {title}
            </h3>
          )}
          {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {description && <p className="text-body text-ink">{description}</p>}
      {children}
    </div>
  )
}

/**
 * A text field the model can fill (streamed) and the person can edit. Shows
 * Generate/Stop, a plain textarea, and a formatted preview once there is
 * text. `generateLabel` names the outcome ("Generate questions").
 * `previewOpen` sets whether the formatted view starts open (default open);
 * `previewColumns` lays a numbered list in it out in two columns on wide screens.
 * `bare` renders it as a SubBlock inside another Section instead of its own card.
 * `readFirst` (user, 2026-12-03): once there is text it is shown formatted,
 * one question per cell in two columns, with no text box; Edit opens the
 * text box and Done editing closes it. Empty, it is a text box to write in.
 * `summary`: with readFirst, a line shown instead of the text, when the text
 * is already shown elsewhere on the page (the questions, under their answers).
 */
// Row by row (1 2 / 3 4), like the interview answers below the questions; the
// list's own vertical spacing is swapped for the grid's gap so rows line up.
const TWO_COLUMNS = 'md:[&_ol]:grid md:[&_ol]:max-w-none md:[&_ol]:grid-cols-2 md:[&_ol]:gap-x-10 md:[&_ol]:gap-y-3 md:[&_ol]:space-y-0 md:[&_ol>li]:m-0'

/**
 * A GeneratedField's buttons: who wrote it, Edit (read-first only) and
 * Generate/Regenerate. Exported so a card can put them in its own title bar
 * (user, 2026-12-03) with the field `headless` and `editing` passed down.
 */
export function GeneratedActions({ pzId, value, origin, generating, disabled, onGenerate, generateLabel, regenerateLabel = 'Regenerate', editLabel = 'Edit', readFirst = false, editing = false, onEditing, extraActions = null }) {
  const has = typeof value === 'string' && value.trim().length > 0
  return (
    <>
      {!generating && <OriginChip origin={origin} />}
      {extraActions}
      {readFirst && has && !generating && (
        <Button pzId="sprint.generated.edit" data-pz-entity-id={pzId} variant="secondary" size="sm" icon={editing ? Check : Pencil} onClick={() => onEditing(!editing)} aria-expanded={editing}>
          {editing ? 'Done editing' : editLabel}
        </Button>
      )}
      {!generating && (
        <Button pzId={pzId} variant="secondary" size="sm" icon={PointIcon} onClick={onGenerate} disabled={disabled}>
          {has ? regenerateLabel : generateLabel}
        </Button>
      )}
    </>
  )
}

export function GeneratedField({
  pzId, title, icon, description, value, onChange, onGenerate, onStop,
  generating, busyText, generateLabel, regenerateLabel = 'Regenerate', editLabel = 'Edit', placeholder, disabled, rows = 8, extraActions, reviewTarget = null, badge = null, origin = null, previewOpen = true, previewColumns = false, bare = false, readFirst = false, summary = null,
  headless = false, editing: editingProp, onEditing, readAsDocument = false,
}) {
  const id = useId()
  const [preview, setPreview] = useState(previewOpen)
  const [editingOwn, setEditingOwn] = useState(false)
  // `editing` and `onEditing` from outside when the buttons sit in the card's title bar (headless).
  const editing = editingProp ?? editingOwn
  const setEditing = onEditing ?? setEditingOwn
  const has = typeof value === 'string' && value.trim().length > 0
  const reading = readFirst && has && !editing && !generating
  const blocks = reading ? questionBlocks(value) : []
  const Wrap = bare ? SubBlock : Section
  return (
    <Wrap
      title={headless ? null : title}
      icon={icon}
      description={headless ? null : description}
      actions={headless ? null : (
        <GeneratedActions pzId={pzId} value={value} origin={origin} generating={generating} disabled={disabled} onGenerate={onGenerate}
          generateLabel={generateLabel} regenerateLabel={regenerateLabel} editLabel={editLabel}
          // A document's edit icon is on the document; the header keeps Done editing while the text box is open.
          readFirst={readFirst && (!readAsDocument || editing)}
          editing={editing} onEditing={setEditing} extraActions={extraActions} />
      )}
    >
      <label htmlFor={id} className="sr-only">{title}</label>
      <AIContent origin={generating ? null : origin} className="flex flex-col gap-4">
      {reading && readAsDocument ? (
        // Shown once (user, 2026-12-03: "the result appears in 3 different formats"):
        // the page lays the result out below, so here only a line, with an edit
        // icon that opens the text box.
        <div className="flex items-center gap-2" data-pz-review-target={reviewTarget ?? undefined}>
          <p data-pz-id="sprint.generated.text" data-pz-entity-id={pzId} className="flex-1 text-body text-ink">{summary ?? 'Done. The result is laid out below.'}</p>
          <Button pzId="sprint.generated.edit" data-pz-entity-id={pzId} variant="tertiary" size="icon" icon={Pencil}
            aria-label={`Edit the text of ${title}`} title="Edit the text" onClick={() => setEditing(true)} />
        </div>
      ) : reading && summary ? (
        // Shown once (user, 2026-12-03): the text is already on the page below, so only a line about it here,
        // plain, with no box around it (user, 2026-12-03).
        <p data-pz-id="sprint.generated.text" data-pz-entity-id={pzId} data-pz-review-target={reviewTarget ?? undefined}
          className="text-body text-ink">{summary}</p>
      ) : reading ? (
        // Read first: the answers formatted, one question per cell, two columns on wide screens, row by row (1 2 / 3 4).
        <div data-pz-id="sprint.generated.text" data-pz-entity-id={pzId} data-pz-review-target={reviewTarget ?? undefined}
          className={`grid gap-4 ${blocks.length > 1 ? 'md:grid-cols-2' : previewColumns ? TWO_COLUMNS : ''}`}>
          {blocks.map((b, i) => (
            <div key={i} className="min-w-0 rounded-md border border-line bg-page px-5 py-4 [&_p]:max-w-none [&_ul]:max-w-none">
              <ChatMessage content={b} />
            </div>
          ))}
        </div>
      ) : (
      // Dictate inside the box, as on every long box (user, 2026-12-04).
      <div className="relative">
      <textarea
        id={id}
        data-pz-id="sprint.generated.text"
        data-pz-entity-id={pzId}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        disabled={generating || disabled}
        rows={has ? Math.max(rows, Math.min(30, value.split('\n').length + 1)) : 4}
        placeholder={placeholder}
        className="w-full resize-y rounded-md border border-ink-muted bg-page px-4 py-3 pb-12 text-body text-ink disabled:bg-subtle"
      />
        <span className="absolute bottom-2 right-5 rounded-md bg-page">
          <DictateButton pzId="field.dictate" entityId={pzId} name="Dictate into this text" disabled={generating || disabled}
            onText={(t) => onChange((value ?? '').trim() ? `${value.trimEnd()} ${t}` : t)} />
        </span>
      </div>
      )}
      {badge}
      {/* While the model writes: progress where the text arrives, kept in view (user, 2026-12-02). */}
      {generating && (
        <Generating label={busyText} follow={value} lines={has ? 0 : 3}
          action={<Button pzId="sprint.generated.stop" data-pz-entity-id={pzId} variant="destructive" size="sm" icon={Square} onClick={onStop}>Stop</Button>} />
      )}
      {has && !generating && !readFirst && (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            data-pz-id="sprint.generated.preview"
            data-pz-entity-id={pzId}
            onClick={() => setPreview((v) => !v)}
            aria-expanded={preview}
            className="inline-flex items-center gap-1 self-start text-caption text-primary"
          >
            {preview ? <ChevronDown size={14} strokeWidth={1.5} aria-hidden="true" /> : <ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" />}
            Formatted view
          </button>
          {preview && <div className={`rounded-md border border-line bg-page px-6 py-5 ${previewColumns ? TWO_COLUMNS : ''}`} data-pz-review-target={reviewTarget ?? undefined}><ChatMessage content={value} /></div>}
        </div>
      )}
      </AIContent>
    </Wrap>
  )
}

// A locked phase cannot be opened until what it waits for is done (user,
// 2026-12-03: Decide after the answers, Build after a verdict), so the lock
// means what it shows; the line under its name says what it waits for.
const STEP_ICON = { done: CheckCircle2, current: CircleDot, attention: AlertTriangle, open: Circle, locked: Lock }
const STEP_WORD = { done: 'Done', current: 'In progress', attention: 'Needs attention', open: 'To do', locked: 'Locked' }

/**
 * The four-phase stepper (PRD §6.1, FR-1). Each step is a tab: a connected
 * strip on the header's bottom edge, where the selected tab opens into the
 * page below it (same grey, no line between them), with a teal bar on top.
 */
export function Stepper({ phases, states, current, onSelect, extra }) {
  return (
    <nav aria-label="Project phases">
      <ol role="tablist" className="-mb-px flex gap-1 overflow-x-auto [scrollbar-width:none]">
        {phases.map((p, i) => {
          const s = states[p.id]
          const Icon = STEP_ICON[s.state]
          const on = current === p.id
          const shut = s.state === 'locked' && !on
          return (
            <li key={p.id} className="flex min-w-[11rem] flex-1">
              <button
                type="button"
                role="tab"
                aria-selected={on}
                aria-current={on ? 'step' : undefined}
                data-pz-id="sprint.stepper.phase"
                data-pz-entity-id={p.id}
                aria-disabled={shut || undefined}
                onClick={() => { if (!shut) onSelect(p.id) }}
                className={`group relative flex w-full flex-col gap-0.5 overflow-hidden rounded-none border px-3 pb-2.5 pt-2 text-left transition-[background-color,border-color,color] duration-200 ease-out-soft before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:transition-colors before:duration-200 ${on ? 'border-line border-b-canvas bg-canvas before:bg-primary' : shut ? 'cursor-not-allowed border-transparent border-b-line before:bg-transparent' : 'border-transparent border-b-line before:bg-transparent hover:bg-canvas hover:before:bg-primary-soft'}`}
              >
                {/* Titles semibold; the number and icon sit on the first line when a title wraps (user, 2026-12-04). */}
                <span className="flex items-start gap-2 text-body font-semibold text-ink">
                  <span className={`font-data text-caption font-normal leading-6 ${on ? 'text-primary' : 'text-ink-soft'}`}>{String(i + 1).padStart(2, '0')}</span>
                  <span className="min-w-0">{p.label}</span>
                  {/* 20 px at a heavier stroke so the state reads at a glance (user, 2026-12-04: "make the icon legible and clear"). */}
                  <Icon size={20} strokeWidth={2.25} className={`ml-auto mt-0.5 shrink-0 ${s.state === 'attention' ? 'text-drop-accent' : s.state === 'done' ? 'text-build' : 'text-ink'}`} aria-hidden="true" />
                  <span className="sr-only">({STEP_WORD[s.state]})</span>
                </span>
                {/* Teammates on this phase, beside its note (team simulation, user, 2026-12-04). */}
                <span className="flex items-center justify-between gap-2">
                  <span className="text-caption font-normal text-ink-soft">{s.note}</span>
                  {extra?.(p.id)}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

const FRESHNESS = {
  fresh: { label: 'Fresh', icon: Leaf, cls: 'bg-build-tint text-build border-build-accent' },
  aging: { label: 'Aging', icon: Clock, cls: 'bg-park-tint text-ink border-park-accent' },
  stale: { label: 'Stale', icon: CalendarX, cls: 'bg-drop-tint text-ink border-drop-accent' },
  undated: { label: 'Undated', icon: HelpCircle, cls: 'bg-subtle text-ink border-line' },
}

export function FreshnessBadge({ freshness }) {
  const f = FRESHNESS[freshness] ?? FRESHNESS.undated
  const Icon = f.icon
  return (
    <span className={`inline-flex h-6 items-center gap-1 rounded-pill border px-2 text-caption ${f.cls}`}>
      <Icon size={12} strokeWidth={1.5} aria-hidden="true" />{f.label}
    </span>
  )
}

/** Source chip (research update §3.7): domain, date, freshness badge, and an "open source" link. */
export function SourceChip({ evidence, now, thresholds }) {
  const fresh = classifyFreshness(evidence.publishedDate, now, thresholds)
  const date = evidence.publishedDate ? String(evidence.publishedDate).slice(0, 10) : 'no date'
  const how = evidence.dateStatus === 'inferred' ? ' (read from the page)' : ''
  // Only http(s) sources become links (ui/safeUrl.js).
  const href = safeExternalUrl(evidence.url)
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          data-pz-id="decide.evidence.open-source"
          data-pz-entity-id={evidence.id}
          className="inline-flex items-center gap-1 text-caption text-primary underline underline-offset-2"
        >
          {evidence.domain || hostOf(href)}
          <ExternalLink size={12} strokeWidth={1.5} aria-hidden="true" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ) : evidence.url ? <span className="text-caption font-normal text-ink-soft">{evidence.domain || 'Source link not shown: not a web address'}</span> : null}
      <span className="text-caption font-normal text-ink-soft tabular-nums">{date}{how}</span>
      <FreshnessBadge freshness={fresh} />
    </span>
  )
}

const BANDS = [
  { from: 0, to: 45, label: 'Drop', cls: 'bg-drop-tint' },
  { from: 45, to: 55, label: 'Park', cls: 'bg-park-tint' },
  { from: 55, to: 70, label: 'Validate', cls: 'bg-validate-tint' },
  { from: 70, to: 100, label: 'Build', cls: 'bg-build-tint' },
]

/** The 0–100 score on the verdict bands, with the number written out. */
export function ScoreGauge({ score }) {
  const s = Math.max(0, Math.min(100, Number(score) || 0))
  const band = BANDS.find((b) => Math.round(s) < b.to) ?? BANDS.at(-1)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline gap-1" data-numeric>
        <span className="font-heading text-display text-heading" data-pz-role="score">{Math.round(s)}</span>
        <span className="text-body text-ink">/ 100</span>
      </div>
      <div className="relative" role="img" aria-label={`Score ${Math.round(s)} of 100. Bands: drop under 45, park 45 to 54, validate 55 to 69, build 70 and over.`}>
        <div className="flex h-3 overflow-hidden rounded-xs border border-line">
          {BANDS.map((b) => <div key={b.label} className={b.cls} style={{ width: `${b.to - b.from}%` }} />)}
        </div>
        <div className="absolute -top-1 h-5 w-0.5 bg-ink" style={{ left: `calc(${s}% - 1px)` }} aria-hidden="true" />
        {/* The band edges as numbers (they fit at any width; band names did not). */}
        <div className="relative mt-1 h-4 font-data text-caption font-normal text-ink-soft" aria-hidden="true">
          {BANDS.slice(1).map((b) => <span key={b.label} className="absolute -translate-x-1/2" style={{ left: `${b.from}%` }}>{b.from}</span>)}
        </div>
      </div>
      <p className="text-caption font-normal text-ink-soft">
        In the <span className="font-medium">{band.label}</span> band ({band.from}–{band.to === 100 ? 100 : band.to - 1}).
      </p>
    </div>
  )
}

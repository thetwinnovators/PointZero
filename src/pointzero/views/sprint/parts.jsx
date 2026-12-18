// src/pointzero/views/sprint/parts.jsx — pieces the four phases share.

import PageAgentProvider from './PageAgent.jsx'
import { PageEyebrowContext } from '../../design/components/pageAgent.js'
import PhaseHeader from './PhaseHeader.jsx'
import { TextArea } from '../../design/components/Field.jsx'
import { StepNumber } from '../../design/components/StepNumber.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { OriginChip, AIContent } from '../../design/components/Origin.jsx'
import { useContext, useId, useRef, useState } from 'react'
import { usePageWidth } from '../../ui/fullBleed.js'
import { SectionLook } from './sectionLook.js'
import CopyButton from '../../ui/CopyButton.jsx'
import TrayPanel, { TrayCard } from '../../design/components/TrayPanel.jsx'

import {
  Square, CheckCircle2, CircleDot, AlertTriangle, Lock, Circle,
  Leaf, Clock, CalendarX, HelpCircle, ChevronDown, ChevronRight, Pencil, Check, Loader2, Info,
} from 'lucide-react'
import { useGeneratingTabs } from './useGeneratingTabs.js'
import Button from '../../design/components/Button.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { TextLink } from '../../design/components/TextLink.jsx'
import ChatMessage from '../../ui/Markdown.jsx'
import { splitTopic } from '../../core/interviewAnswers.js'
import { useImprove } from '../../ui/ImproveWithZero.jsx'
import DictateButton from '../../ui/DictateButton.jsx'
import { questionBlocks } from '../../core/answerBlocks.js'
import { classifyFreshness } from '../../core/freshness.js'
import { safeExternalUrl, hostOf } from '../../ui/safeUrl.js'
import { showToast } from '../../ui/toastStore.js'

/**
 * How Sections look on a page. 'panel' (Problem definition, user, 2026-12-06 mockup): a
 * white panel, its title with the pills and actions on the header, then a grey
 * tray of white cards. With `cards` the children are the cards (TrayCard);
 * otherwise the content sits on one card.
 */
/** A titled section of a phase. */
export function Section({ title, icon: Icon, actions, children, description, id, cards = false }) {
  const body = useRef(null)
  const look = useContext(SectionLook)
  if (look === 'panel') {
    return (
      <TrayPanel id={id} title={title} icon={Icon} trayRef={body} className="scroll-mt-[var(--pz-sprint-top,8rem)]"
        actions={<>{actions}<CopyButton pzId="sprint.section.copy" label={`Copy ${typeof title === 'string' ? title : 'this section'}`} target={body} /></>}>
        {/* Sections inside this one keep the open look. */}
        <SectionLook.Provider value="open">
            {cards ? (
              <>
                {description && <TrayCard><p className="max-w-[80ch] text-body text-ink">{description}</p></TrayCard>}
                {children}
              </>
            ) : (
              <TrayCard>
                {description && <p className="max-w-[80ch] text-body text-ink">{description}</p>}
                {children}
              </TrayCard>
            )}
        </SectionLook.Provider>
      </TrayPanel>
    )
  }
  return (
    // Open on the canvas, not boxed: a heading row over the content, sections
    // parted by a hairline; the white cards inside are the objects (user,
    // 2026-12-05: "it shouldn't feel like a wireframe", "reimagine the design").
    <section id={id} className={`scroll-mt-[var(--pz-sprint-top,8rem)] ${title || Icon ? 'border-t border-line pt-8 first:border-t-0 first:pt-0' : ''}`} aria-labelledby={id ? `${id}-h` : undefined}>
      <header className="flex min-h-8 flex-wrap items-center gap-3">
        {/* No heading when the page title above is this section's (asPage). */}
        {(title || Icon) && (
          <h2 id={id ? `${id}-h` : undefined} className="flex items-center gap-2 text-h3 text-heading">
            {Icon && <Icon size={18} strokeWidth={1.5} className="text-primary" aria-hidden="true" />}
            {title}
          </h2>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {actions}
          {/* Quick copy (user, 2026-12-04): the section's text, as shown. */}
          <CopyButton pzId="sprint.section.copy" label={`Copy ${typeof title === 'string' ? title : 'this section'}`}
            target={body} />
        </div>
      </header>
      <div ref={body} className="flex flex-col gap-5 pt-5">
        {description && <p className="max-w-[80ch] text-body text-ink">{description}</p>}
        {children}
      </div>
    </section>
  )
}

/**
 * A part inside a Section (user, 2026-12-02: Problem definition's questions and answers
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
const TWO_COLUMNS = 'pg-md:[&_ol]:grid pg-md:[&_ol]:max-w-none pg-md:[&_ol]:grid-cols-2 pg-md:[&_ol]:gap-x-10 pg-md:[&_ol]:gap-y-3 pg-md:[&_ol]:space-y-0 pg-md:[&_ol>li]:m-0'

/**
 * A GeneratedField's buttons: who wrote it, Edit (read-first only) and
 * Generate/Regenerate. Exported so a card can put them in its own title bar
 * (user, 2026-12-03) with the field `headless` and `editing` passed down.
 */
// Regenerate names what it redoes (user, 2026-12-09: "Regenerate questions"): it sits in the
// page's .0 list beside other actions, where a bare Regenerate says nothing.
const againOf = (generateLabel) => (/^Generate /.test(generateLabel ?? '') ? generateLabel.replace(/^Generate (the )?/, 'Regenerate ') : 'Regenerate')

export function GeneratedActions({ pzId, value, origin, generating, disabled, onGenerate, generateLabel, regenerateLabel = againOf(generateLabel), editLabel = 'Edit', readFirst = false, editing = false, onEditing, extraActions = null, showOrigin = true }) {
  const has = typeof value === 'string' && value.trim().length > 0
  return (
    <>
      {/* Off when each card carries its own badge (user, 2026-12-09). */}
      {!generating && showOrigin && <OriginChip origin={origin} />}
      {extraActions}
      {readFirst && has && !generating && (
        <Button pzId="sprint.generated.edit" data-pz-entity-id={pzId} variant="secondary" size="sm" icon={editing ? Check : Pencil} onClick={() => onEditing(!editing)} aria-expanded={editing}>
          {editing ? 'Done editing' : editLabel}
        </Button>
      )}
      {!generating && (
        // .0's generate buttons: the teal-to-magenta fill (user, 2026-12-07).
        <Button pzId={pzId} variant="agent" size="sm" icon={PointIcon} onClick={onGenerate} disabled={disabled}>
          {has ? regenerateLabel : generateLabel}
        </Button>
      )}
    </>
  )
}

export function GeneratedField({
  pzId, title, icon, description, value, onChange, onGenerate, onStop,
  generating, busyText, generateLabel, regenerateLabel = againOf(generateLabel), editLabel = 'Edit', placeholder, disabled, rows = 8, extraActions, reviewTarget = null, badge = null, origin = null, previewOpen = true, previewColumns = false, bare = false, readFirst = false, summary = null, hint = null,
  headless = false, editing: editingProp, onEditing, readAsDocument = false, formatted = false, questions = null, questionsOrigin = null,
  asPage = false,
}) {
  const id = useId()
  const [preview, setPreview] = useState(previewOpen)
  // One card's answer open to edit (user, 2026-12-09: "separate cards should have their own edit").
  const [cardEdit, setCardEdit] = useState(null)
  const [editingOwn, setEditingOwn] = useState(false)
  // `editing` and `onEditing` from outside when the buttons sit in the card's title bar (headless).
  const editing = editingProp ?? editingOwn
  const setEditing = onEditing ?? setEditingOwn
  const has = typeof value === 'string' && value.trim().length > 0
  const reading = readFirst && has && !editing && !generating
  const blocks = reading ? questionBlocks(value) : []
  // A note .0 put above the first answer ("> Drafted by .0 …") is a line over
  // the cards, not a card of its own (user, 2026-12-10). It stays in the text.
  const QNUM = /^\s*\**\s*Q\d+\s*[:.)]/i
  const leadNote = questions && blocks.length > 1 && !QNUM.test(blocks[0]) && blocks.slice(1).some((b) => QNUM.test(b))
    ? blocks[0].replace(/^\s*>\s?/gm, '').trim() : null
  // `formatted` (user, 2026-12-06): the text box only while the model writes or you edit; otherwise the formatted text.
  const showFormatted = formatted && has && !editing && !generating
  // Improve with .0 beside Dictate (user, 2026-12-10): a draft under the box, applied only when you choose.
  const improve = useImprove({ value, label: typeof title === 'string' ? title : '', entityId: pzId, disabled: generating || disabled, onApply: (t) => onChange(t) })
  const Wrap = bare ? SubBlock : Section
  // A sub-tab that is only this field (user, 2026-12-09: "consolidate the title header"):
  // its title and description are the page's title, the panel keeps only its buttons.
  const head = asPage ? <PhaseHeader level={3} title={title} description={description} /> : null
  return (
    <>
    {head}
    <Wrap
      title={headless || asPage ? null : title}
      icon={asPage ? null : icon}
      description={headless || asPage ? null : description}
      actions={headless ? null : (
        <GeneratedActions pzId={pzId} value={value} origin={origin} generating={generating} disabled={disabled} onGenerate={onGenerate}
          generateLabel={generateLabel} regenerateLabel={regenerateLabel} editLabel={editLabel}
          // A document's edit icon is on the document; the header keeps Done editing while the text box is open.
          readFirst={(readFirst && (!readAsDocument || editing)) || formatted}
          editing={editing} onEditing={setEditing} extraActions={extraActions}
          // The answers' cards carry the badge themselves, beside each answer.
          showOrigin={!(reading && questions && !summary && !readAsDocument)} />
      )}
    >
      <label htmlFor={id} className="sr-only">{title}</label>
      <AIContent origin={generating ? null : origin} className="flex flex-col gap-4">
      {showFormatted ? (
        <div data-pz-id="sprint.generated.text" data-pz-entity-id={pzId} data-pz-review-target={reviewTarget ?? undefined}
          className={`rounded-md border border-line bg-page px-10 py-8 ${previewColumns ? TWO_COLUMNS : ''}`}>
          <ChatMessage content={value} document />
        </div>
      ) : reading && readAsDocument ? (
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
        <>
        {leadNote && (
          <p data-pz-id="sprint.generated.note" data-pz-entity-id={pzId} className="flex items-start gap-2 text-body font-normal text-ink-soft">
            <Info size={16} strokeWidth={1.5} className="mt-1 shrink-0" aria-hidden="true" />{leadNote}
          </p>
        )}
        <div data-pz-id="sprint.generated.text" data-pz-entity-id={pzId} data-pz-review-target={reviewTarget ?? undefined}
          // Each answer its own white container on the grey tray, as in the shared project container (user, 2026-12-09).
          className={`grid gap-3 rounded-xs bg-tray p-3 ${blocks.length > 1 ? 'pg-md:grid-cols-2 pg-2xl:grid-cols-3' : previewColumns ? TWO_COLUMNS : ''}`}>
          {blocks.map((b, i) => {
            if (i === 0 && leadNote) return null
            // The question on top, bigger and bold, then the answer (user, 2026-12-07).
            const m = questions ? /^\s*\**\s*Q(\d+)\s*[:.)]\s*\**\s*/i.exec(b) : null
            const q = m ? questions.find((x) => x.n === Number(m[1])) : null
            const { topic, question } = q ? splitTopic(q.text) : {}
            return (
              <TrayCard key={i} className="min-w-0 gap-3! px-6! py-5! [&_p]:max-w-none [&_ul]:max-w-none [&_li]:text-ink/80 [&_p]:text-ink/80 [&_p>strong:only-child]:text-lead [&_p>strong:only-child]:text-title [&_li>strong]:text-heading">
                {q && (
                  <div className="flex flex-col gap-1">
                    {/* Who wrote the question, beside it (user, 2026-12-09). */}
                    <div className="flex items-start gap-2">
                      <p className="flex flex-1 items-baseline gap-2 text-body font-normal text-ink">
                        <StepNumber n={q.n} />
                        {topic && <span>{topic}:</span>}
                      </p>
                      <OriginChip origin={questionsOrigin} />
                    </div>
                    <h4 className="text-lead font-bold text-heading">{question}</h4>
                  </div>
                )}
                {/* And who wrote the answer, beside it, with this card's own Edit. */}
                <div className="flex flex-col gap-2">
                  <div className="flex min-h-8 items-center gap-2">
                    <OriginChip origin={origin} />
                    {!generating && (cardEdit === i ? (
                      <Button pzId="sprint.generated.card.done" data-pz-entity-id={`${pzId}:${i}`} variant="secondary" size="sm" icon={Check} className="ml-auto" onClick={() => setCardEdit(null)}>Done</Button>
                    ) : (
                      <Button pzId="sprint.generated.card.edit" data-pz-entity-id={`${pzId}:${i}`} variant="tertiary" size="sm" icon={Pencil} className="ml-auto"
                        aria-label={`Edit the answer to question ${q ? q.n : i + 1}`} onClick={() => setCardEdit(i)}>Edit</Button>
                    ))}
                  </div>
                  {cardEdit === i ? (
                    <TextArea pzId="sprint.generated.card.text" data-pz-entity-id={`${pzId}:${i}`} label="The answer" rows={8}
                      value={q ? b.slice(m[0].length) : b}
                      // Only this card's text changes; the others stay as they are.
                      onChange={(e) => onChange(blocks.map((x, j) => (j === i ? `${q ? m[0] : ''}${e.target.value}` : x)).join('\n\n'))} />
                  ) : <ChatMessage content={q ? b.slice(m[0].length) : b} />}
                </div>
              </TrayCard>
            )
          })}
        </div>
        </>
      ) : (
      // Dictate inside the box, as on every long box (user, 2026-12-04).
      <>
      <div className="relative">
      <textarea
        id={id}
        data-pz-id="sprint.generated.text"
        data-pz-entity-id={pzId}
        value={value ?? ''}
        // Typing into an empty formatted box is editing: without this, the first letter switched to the read view and the box closed under you (2026-12-10).
        onChange={(e) => { if (formatted && !editing) setEditing(true); onChange(e.target.value) }}
        disabled={generating || disabled}
        rows={has ? Math.max(rows, Math.min(30, value.split('\n').length + 1)) : 4}
        placeholder={placeholder}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="w-full resize-y rounded-md border border-ink-muted bg-page px-4 py-3 pb-12 text-body text-ink disabled:bg-subtle"
      />
        <span className="absolute bottom-2 right-5 flex items-center gap-1 rounded-md bg-page">
          {improve.button}
          <DictateButton pzId="field.dictate" entityId={pzId} name="Dictate into this text" disabled={generating || disabled}
            onText={(t) => onChange((value ?? '').trim() ? `${value.trimEnd()} ${t}` : t)} />
        </span>
      </div>
      {/* How to write in the box (user, 2026-12-10: "let users know how to format their question"). */}
      {hint && <p id={`${id}-hint`} data-pz-id="sprint.generated.hint" data-pz-entity-id={pzId} className="mt-1.5 text-caption font-normal text-ink-soft">{hint}</p>}
      {improve.panel}
      </>
      )}
      {badge}
      {/* While the model writes: progress where the text arrives, kept in view (user, 2026-12-02). */}
      {generating && (
        <Generating label={busyText} follow={value} lines={has ? 0 : 3}
          action={<Button pzId="sprint.generated.stop" data-pz-entity-id={pzId} variant="destructive" size="sm" icon={Square} onClick={onStop}>Stop</Button>} />
      )}
      {has && !generating && !readFirst && !showFormatted && (
        <div className="flex flex-col gap-3">
          <Button
            pzId="sprint.generated.preview"
            variant="inline"
            data-pz-entity-id={pzId}
            onClick={() => setPreview((v) => !v)}
            aria-expanded={preview}
            icon={preview ? ChevronDown : ChevronRight}
            className="self-start"
          >
            Formatted view
          </Button>
          {preview && <div className={`rounded-md border border-line bg-page ${formatted ? 'px-10 py-8' : 'px-6 py-5'} ${previewColumns ? TWO_COLUMNS : ''}`} data-pz-review-target={reviewTarget ?? undefined}><ChatMessage content={value} document={formatted} /></div>}
        </div>
      )}
      </AIContent>
    </Wrap>
    </>
  )
}

// A locked phase cannot be opened until what it waits for is done (user,
// 2026-12-03: Decide after the answers, Build after a verdict), so the lock
// means what it shows; the line under its name says what it waits for.
const STEP_ICON = { done: CheckCircle2, current: CircleDot, attention: AlertTriangle, open: Circle, locked: Lock }
const STEP_WORD = { done: 'Done', current: 'In progress', attention: 'Needs attention', open: 'To do', locked: 'Locked' }

/**
 * The phases as tabs along the bottom of the project header (user,
 * 2026-12-05, mockup): the state icon and the name; the current tab has a
 * magenta bar on top and opens onto the page below. The phase's note is in
 * the tab's tooltip and read out with it. A locked tab is never a dead end
 * (user, 2026-12-08): selecting it says why it is locked and opens the phase
 * before it that is open, where the work it waits for is done.
 */
export function PhaseTabs({ phases, states, current, onSelect, extra, busy = [] }) {
  // A spinner on a phase that is generating (user, 2026-12-09): one whose
  // analysis stage is running (busy), or the open one while its page is.
  const generating = useGeneratingTabs()
  const blockerOf = (i) => phases.slice(0, i).reverse().find((x) => states[x.id]?.state !== 'locked') ?? null
  const openBlocker = (p, i) => {
    const b = blockerOf(i)
    showToast({ severity: 'info', title: `${p.label} is locked`, body: b ? `${states[p.id].note}. Opened ${b.label}, the open step before it.` : `${states[p.id].note}.`, durationMs: 6000 })
    if (b && b.id !== current) onSelect(b.id)
  }
  return (
    <nav aria-label="Project phases" className="flex justify-center">
      {/* The light version of the dark section tabs (user, 2026-12-07: light teal, the active tab dark like the section tabs, with white text), wrapping so it stays inside the project header. */}
      <ol role="tablist" className="flex w-full flex-wrap gap-1 rounded-xs bg-primary-tint p-1">
        {phases.map((p, i) => {
          const s = states[p.id]
          const on = current === p.id
          const spin = busy.includes(p.id) || (on && generating.page)
          const Icon = spin ? Loader2 : STEP_ICON[s.state]
          const shut = s.state === 'locked' && !on
          const blocker = shut ? blockerOf(i) : null
          return (
            <li key={p.id} className="flex flex-1">
              <button
                type="button"
                role="tab"
                aria-selected={on}
                aria-current={on ? 'step' : undefined}
                data-pz-id="sprint.stepper.phase"
                data-pz-entity-id={p.id}
                title={blocker ? `${s.note}. Select to open ${blocker.label}.` : s.note}
                onClick={() => { if (shut) openBlocker(p, i); else onSelect(p.id) }}
                className={`inline-flex h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xs px-4 text-caption font-semibold transition-[background-color,color] duration-200 ease-out-soft ${on ? 'bg-bar text-page' : shut ? 'text-ink-muted hover:bg-page' : 'text-ink hover:bg-page hover:text-heading'}`}
              >
                {/* A done step's check is bright teal while it is the active, dark step (user, 2026-12-09); 4.6:1 on the bar. */}
                <Icon size={16} strokeWidth={2} data-pz-tab-busy={spin ? '' : undefined} className={`${spin ? 'animate-spin motion-reduce:animate-none ' : ''}${on ? (s.state === 'done' && !spin ? 'text-title' : 'text-page') : spin ? 'text-primary' : s.state === 'done' ? 'text-build' : shut ? 'text-ink-muted' : 'text-ink-soft'}`} aria-hidden="true" />
                {p.label}
                <span className="sr-only">({spin ? 'Generating. ' : ''}{STEP_WORD[s.state]}: {s.note}{blocker ? `. Opens ${blocker.label}` : ''})</span>
                {extra?.(p.id)}
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/**
 * The project's body under its header: the work, full width on the canvas.
 * With a rail (no longer used by the project pages) it sits on the left.
 */
export function WorkspaceBody({ rail = null, regionRef, regionLabel, eyebrow = null, children: content }) {
  // One .0 button per page (user, 2026-12-09): PageAgent.jsx. The stage's name
  // sits above the page title (PhaseHeader.jsx).
  const children = <PageEyebrowContext.Provider value={eyebrow}><PageAgentProvider>{content}</PageAgentProvider></PageEyebrowContext.Provider>
  // Full-width blocks (the Business Model Canvas, journey maps) span this column,
  // not the whole page, so they never run under the rail (user, 2026-12-09).
  usePageWidth(regionRef)
  if (!rail) {
    return (
      <div ref={regionRef} role="region" data-pz-bar-span="" className="pz-bare w-full min-w-0 px-10 py-8 outline-none" aria-label={regionLabel}>
        {children}
      </div>
    )
  }
  return (
    <div className="grid w-full pz-rail:min-h-[calc(100vh-var(--pz-sprint-top,8rem))] pz-rail:grid-cols-[19rem_minmax(0,1fr)]">
      <aside className="bg-bar px-10 pt-3 text-page pz-rail:px-0 pz-rail:pt-0">
        <div className="pz-rail:sticky pz-rail:top-[calc(var(--pz-sprint-top,8rem)-1rem)] pz-rail:max-h-[calc(100vh-var(--pz-sprint-top,8rem))] pz-rail:overflow-y-auto pz-rail:px-4 pz-rail:py-6">
          {rail}
        </div>
      </aside>
      {/* A column as tall as the window, so a page's action bar (StickyActionBar full) sits at its
          foot even when the page is short (user, 2026-12-09: "why is this sitting on the middle of the page?"). */}
      <div ref={regionRef} role="region" data-pz-bar-span="" className="pz-phase flex w-full min-w-0 flex-col px-10 py-8 outline-none" aria-label={regionLabel}>
        {children}
      </div>
    </div>
  )
}

const FRESHNESS = {
  fresh: { label: 'Fresh', icon: Leaf, tone: 'build' },
  aging: { label: 'Aging', icon: Clock, tone: 'park' },
  stale: { label: 'Stale', icon: CalendarX, tone: 'drop' },
  undated: { label: 'Undated', icon: HelpCircle, tone: 'neutral' },
}

export function FreshnessBadge({ freshness }) {
  const f = FRESHNESS[freshness] ?? FRESHNESS.undated
  return <Chip icon={f.icon} tone={f.tone}>{f.label}</Chip>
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
        <TextLink pzId="decide.evidence.open-source" href={href} data-pz-entity-id={evidence.id}>
          {evidence.domain || hostOf(href)}
        </TextLink>
      ) : evidence.url ? <span className="text-caption font-normal text-ink-soft">{evidence.domain || 'Source link not shown: not a web address'}</span> : null}
      <span className="text-caption font-normal text-ink-soft tabular-nums">{date}{how}</span>
      <FreshnessBadge freshness={fresh} />
    </span>
  )
}

const BANDS = [
  { from: 0, to: 45, label: 'Drop', cls: 'bg-drop-accent/35' },
  { from: 45, to: 55, label: 'Park', cls: 'bg-park-accent/70' },
  { from: 55, to: 70, label: 'Validate', cls: 'bg-validate-accent/45' },
  { from: 70, to: 100, label: 'Build', cls: 'bg-build-accent/45' },
]

const bandOf = (score) => BANDS.find((b) => Math.round(score) < b.to) ?? BANDS.at(-1)

// Half-circle geometry: 0 on the left, 100 on the right.
const G = { cx: 160, cy: 150, r: 115 }
const gxy = (v, r = G.r) => { const a = Math.PI - (Math.PI * v) / 100; return [G.cx + Math.cos(a) * r, G.cy - Math.sin(a) * r] }

/** One line from the centre to a score on the arc. */
function Needle({ value, className, dashed }) {
  const [x, y] = gxy(value, G.r - 8)
  return <line x1={G.cx} y1={G.cy} x2={x} y2={y} strokeWidth="3" strokeLinecap="round" strokeDasharray={dashed ? '5 4' : undefined} className={className} />
}

/**
 * The 0–100 score as a half-circle gauge, like a credit score (user,
 * 2026-12-08), in the brand gradient with breaks at the band edges 45, 55 and
 * 70. The number and the band are written out, never colour alone. `tried`
 * (Try other scores, not saved) adds a dashed .0 needle. `compact` (a stage card)
 * leaves out the tick labels, which crowd a small arc; the number and band stay.
 */
// `model`: the model-only score, drawn as a dashed needle and named under the
// number when checked evidence moved the score (user, 2026-12-10).
export function ScoreGauge({ score, tried = null, compact = false, note = null, model = null }) {
  const gid = `pz-gauge-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const s = Math.max(0, Math.min(100, Number(score) || 0))
  const t = tried == null ? null : Math.max(0, Math.min(100, Number(tried)))
  const band = bandOf(s)
  const toBuild = 70 - Math.round(s)
  const m = model == null || !Number.isFinite(Number(model)) || Math.round(Number(model)) === Math.round(s) ? null : Math.max(0, Math.min(100, Number(model)))
  const [x0, y0] = gxy(0), [x1, y1] = gxy(100)
  const arc = (
      <svg viewBox="0 0 320 172" className="w-full" role="img" aria-label={`Score ${Math.round(s)} of 100${m != null ? `; the model only, ${Math.round(m)}` : ''}${t != null && t !== s ? `; your try ${Math.round(t)}` : ''}. Bands: drop under 45, park 45 to 54, validate 55 to 69, build 70 and over.`}>
        <defs>
          <linearGradient id={gid} gradientUnits="userSpaceOnUse" x1={x0} y1="0" x2={x1} y2="0">
            <stop offset="0" style={{ stopColor: 'var(--color-copilot)' }} />
            <stop offset="1" style={{ stopColor: 'var(--color-primary)' }} />
          </linearGradient>
        </defs>
        <path d={`M${x0} ${y0} A${G.r} ${G.r} 0 0 1 ${x1} ${y1}`} fill="none" strokeWidth="20" style={{ stroke: `url(#${gid})` }} />
        {BANDS.slice(1).map((b) => { const [ax, ay] = gxy(b.from, G.r - 12), [bx, by] = gxy(b.from, G.r + 12); return <line key={b.label} x1={ax} y1={ay} x2={bx} y2={by} strokeWidth="3" className="stroke-page" /> })}
        {m != null && <Needle value={m} dashed className="stroke-ink-soft" />}
        {t != null && Math.round(t) !== Math.round(s) && <Needle value={t} dashed className="stroke-copilot" />}
        <Needle value={s} className="stroke-heading" />
        <circle cx={G.cx} cy={G.cy} r="6" className="fill-heading" />
      </svg>
  )
  // Compact: one row, a small arc beside the number (user, 2026-12-09: "compact
  // this score graph", the Decision card on the overview).
  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="w-24 shrink-0">{arc}</div>
        <div className="flex min-w-[9rem] flex-1 flex-col">
          <p className="flex items-baseline gap-1.5 whitespace-nowrap" data-numeric>
            <span className="font-heading text-h1 text-heading" data-pz-role="score">{Math.round(s)}</span>
            <span className="text-caption font-normal text-ink-soft">out of 100</span>
          </p>
          <p className="text-caption font-normal text-ink">
            <span className="font-semibold">{band.label}</span> band{toBuild > 0 ? `, ${toBuild} below Build` : ''}
          </p>
          {m != null && <p className="text-caption font-normal text-ink-soft">With checked evidence; model only {Math.round(m)}</p>}
          {note && <p className="text-caption font-normal text-ink-soft">{note}</p>}
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative w-full max-w-80">
      {arc}
      {[0, ...BANDS.slice(1).map((b) => b.from), 100].map((v) => {
        const [x, y] = gxy(v, G.r + 20)
        return <span key={v} aria-hidden="true" className="absolute -translate-x-1/2 -translate-y-1/2 font-data text-caption text-ink-soft" style={{ left: `${(x / 320) * 100}%`, top: `${(y / 172) * 100}%` }}>{v}</span>
      })}
      </div>
      <p className="-mt-3 flex items-baseline gap-1.5" data-numeric>
        <span className="font-heading text-display text-heading" data-pz-role="score">{Math.round(s)}</span>
        <span className="text-caption font-normal text-ink-soft">out of 100</span>
      </p>
      <p className="text-center text-body text-ink">
        In the <span className="font-semibold">{band.label}</span> band{toBuild > 0 ? `, ${toBuild} below Build` : ''}
      </p>
      {m != null && (
        <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-caption font-normal text-ink-soft" data-pz-role="model-score">
          <span className="inline-flex items-center gap-2"><span className="w-5 border-t-2 border-heading" aria-hidden="true" />With your checked evidence, {Math.round(s)}</span>
          <span className="inline-flex items-center gap-2"><span className="w-5 border-t-2 border-dashed border-ink-soft" aria-hidden="true" />Model only, {Math.round(m)}</span>
        </p>
      )}
    </div>
  )
}

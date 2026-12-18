// src/pointzero/views/path/OutputsPanel.jsx — Outputs (One Start,
// Curated Path update CP-13 and CP-14; phase P4).
//
// Always in the project header: what the path makes, by stage, and where each
// output stands (not started, in progress, done, needs review, stale), with
// Show me, Regenerate and Keep as it is. The same view adds or removes outputs
// mid-project with a tick on each card (user, 2026-12-09: "combine these
// view"); the full path editor (order, depth, templates) is one click from it.
// Changing the path never deletes anything: what an output made stays on the
// project; only new steps start as "not started".
//
// Statuses come from outputState.js (code); this file only shows them.

import { createElement, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { EDIT_PATH_EVENT, CLOSE_PATH_EVENT } from './editPath.js'
import { Layers, CheckCircle2, Circle, Loader2, ClipboardCheck, AlertTriangle, CircleDashed, Info, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { Card } from '../../design/components/Misc.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import PathScreen from './PathScreen.jsx'
import { outputRows, outputCounts, planOf, selectionOf, changePath, keepAsIs, derivedSelection, STATUS } from '../../core/outputState.js'
import { partLabel } from '../../core/navigation.js'
import { outputIcon } from './outputIcons.js'
import { recommend } from '../../core/questionnaire.js'
import { Checkbox } from '../../design/components/Field.jsx'
import { CATALOG, GROUPS, outputOf } from '../../core/outputs.js'
import { Tooltip } from '../../design/components/Tooltip.jsx'
import { STAGES, stageOfPhase } from '../../core/stages.js'
import { OUTPUT_HOME } from '../../core/navigation.js'
import { STAGE_ICON } from '../project/stageIcons.js'
import { addOutput, buildPath, removalEffect, removeOutput } from '../../core/pathBuilder.js'


// Each status: an icon and a word on a tinted pill, so done, stale and not
// started tell apart at a glance, never by colour alone. No coloured edge on
// the card (user, 2026-12-09).
const MARK = {
  'not-started': { icon: Circle, cls: 'text-ink-soft', tone: 'neutral' },
  'in-progress': { icon: Loader2, cls: 'text-primary animate-spin', tone: 'primary' },
  done: { icon: CheckCircle2, cls: 'text-build', tone: 'build' },
  'needs-review': { icon: ClipboardCheck, cls: 'text-park-accent', tone: 'park' },
  stale: { icon: AlertTriangle, cls: 'text-copilot', tone: 'copilot' },   // magenta (user, 2026-12-10)
  skipped: { icon: CircleDashed, cls: 'text-ink-soft', tone: 'neutral' },
}
const ORDER = ['stale', 'needs-review', 'in-progress', 'not-started', 'done']

/** The status as an icon and a word on a tinted pill. The icon goes in the
 *  chip's children so it keeps its colour, and the spinner keeps spinning. */
function StatusMark({ status, label }) {
  const m = MARK[status] ?? MARK['not-started']
  const Icon = m.icon
  return (
    <Chip tone={m.tone} className="shrink-0">
      <Icon size={13} strokeWidth={2} className={m.cls} aria-hidden="true" />
      {label ?? STATUS[status]?.label ?? status}
    </Chip>
  )
}

const PHASE_NAME = {
  frame: 'Define', business: 'Business context', research: 'CX research', define: 'Problem definition', ideate: 'Ideate',
  validate: 'Hypotheses & validation plan', decide: 'Decide', build: 'Build',
}

/**
 * Where an output is, tab and sub-tab, so it can be found (user, 2026-12-09:
 * "make sure all of the links are working and the outputs are discoverable").
 */
function placeName(row) {
  const phase = PHASE_NAME[row.home] ?? row.home
  const part = partLabel(row.home, row.part)
  return part ? `${phase}, ${part}` : phase
}

function Row({ row, output, step, checked, onToggle, onShow, onStart, onKeep }) {
  const saved = !!row
  const key = saved ? row.key : output.key
  const name = saved ? row.name : output.name
  const ready = saved || output.ready !== false
  const mark = saved ? (row.skip ? 'skipped' : row.status) : null
  const info = outputOf(key)
  const about = info?.description ? `${info.description}${info.goodFor ? ` Good for: ${info.goodFor.replace(/^./, (c) => c.toLowerCase())}` : ''}` : null
  // One short line at most: why it is stale, that it comes off or goes on at save, or that it is not built yet.
  const note = saved
    ? (!checked ? 'Comes off when you save; what it made stays.'
      : !row.home ? (row.kind === 'new' ? 'PointZero does not make this yet.' : 'Not shown for this kind of project yet.')
      : row.status === 'stale' ? (row.note ?? '').replace(/\s*Regenerate\?$/, '') : null)
    : !ready ? 'Not built yet' : step ? (step.autoAdded ? 'Added at save; another output needs it' : 'Added when you save') : null
  return (
    // Tick, name, status, then where it is; nothing else (no .0 actions, no downloads).
    <li data-pz-id="outputs.row" data-output={key} data-status={mark ?? (checked ? 'adding' : 'off')}
      className={`flex h-full min-h-24 min-w-0 flex-col justify-between gap-4 rounded-card border px-4 py-4 transition-colors duration-150 ease-out-soft ${!ready ? 'border-line bg-subtle' : checked ? (saved ? 'border-line bg-page' : 'border-primary bg-primary-tint') : 'border-line bg-page hover:border-ink-muted'}`}>
      <div className="flex min-w-0 items-start justify-between gap-2">
      <Checkbox size="sm" pzId="outputs.side.toggle" data-pz-entity-id={key} checked={checked} disabled={!ready}
        onChange={(e) => onToggle(key, e.target.checked)} className="min-w-0 [&_label]:min-w-0 [&_label]:font-semibold [&_label]:text-heading"
        label={(
          <span className="flex min-w-0 items-center gap-1.5" title={name}>
            {createElement(outputIcon(key), { size: 16, strokeWidth: 1.5, 'aria-hidden': 'true', className: 'shrink-0 text-primary' })}
            <span className="truncate">{name}</span>
          </span>
        )} />
      {/* What the output is, from the catalog (user, 2026-12-10: "an info icon that will explain in a tooltip what each output type is"). */}
      {about && (
        <Tooltip text={about} placement="bottom-end">
          <Button pzId="outputs.info" data-pz-entity-id={key} variant="quiet" size="xs" icon={Info}
            aria-label={`What ${name} is`} className="-mr-1 -mt-0.5 w-6 shrink-0 px-0!" />
        </Tooltip>
      )}
      </div>
      {/* Every card the same two rows (user, 2026-12-09: "make all of the cards uniformed"), at most four a row so
          each is wide enough for its name, status and links with room between them ("make the card wider"). */}
      <div className="flex min-h-6 items-center justify-between gap-3">
      <span className="flex min-w-0" title={note ?? undefined}>
        {saved && !checked ? <Chip tone="neutral" className="shrink-0">Comes off at save</Chip>
          : mark ? (row.skip ? <StatusMark status="skipped" label="Skipped" /> : <StatusMark status={mark} />)
          : <Chip tone={!ready ? 'neutral' : checked ? 'primary' : 'neutral'} className="shrink-0">{!ready ? 'Not built yet' : checked ? 'Added at save' : 'Not on the path'}</Chip>}
      </span>
      {note && <span className="sr-only">{note}</span>}
      <span className="flex shrink-0 items-center gap-x-4">
        {saved && row.home && checked && (<>
          {row.status === 'not-started' && !row.skip ? (
            // Not started: Start opens the phase that makes it (user, 2026-12-06).
            <Button pzId="outputs.start" data-pz-entity-id={key} variant="inline" className="text-caption"
              onClick={() => (onStart ? onStart(row) : onShow(row.home, row.part))} title={`Opens ${placeName(row)}, where it is made`}
              aria-label={`Start: ${placeName(row)}`}>Start</Button>
          ) : (
            <Button pzId="outputs.show" data-pz-entity-id={key} variant="inline" className="text-caption" onClick={() => onShow(row.home, row.part)}
              title={`Opens ${placeName(row)}`} aria-label={`Show me: ${placeName(row)}`}>Show me</Button>
          )}
          {row.status === 'stale' && (
            <Button pzId="outputs.keep" data-pz-entity-id={key} variant="inline" className="text-caption" onClick={() => onKeep(key)}
              aria-label="Keep it as it is" title="Keep it as it is: no longer marked stale">Keep</Button>
          )}
        </>)}
      </span>
      </div>
    </li>
  )
}

const sameKeys = (a, b) => {
  const k = (list) => list.map((x) => (typeof x === 'string' ? x : x?.key)).sort().join()
  return k(a) === k(b)
}

// The stage an output appears in: its home tab's stage, else its group's.
const GROUP_STAGE = { situation: 'brief', people: 'discovery', solution: 'ideation', decide: 'decision', handoff: 'build' }
const stageOfOutput = (o) => stageOfPhase(OUTPUT_HOME[o.key]?.[0])?.key ?? GROUP_STAGE[o.group] ?? 'build'

/**
 * Outputs, one view (user, 2026-12-09: "combine these view"): every output
 * under the stage it appears in. One on the path is a full card with its
 * status, actions and downloads, and a tick to take it off; one not on the
 * path is a small card to tick on. Ticks wait for Save the path, so nothing
 * changes by accident; taking off one that others need says what else goes
 * and asks first. What an output already made always stays on the project.
 */
function OutputsView({ item, s, rows, said, focus, onSave, onMore, cardProps, slot = null, onBar = null }) {
  const plan = planOf(item)
  const env = { running: s.running, generating: s.generating }
  const counts = outputCounts(item, env)
  const start = useMemo(() => selectionOf(item), [item])
  const [selection, setSelection] = useState(start)
  const [confirm, setConfirm] = useState(null) // { key, text }
  const lead = useRef(null)
  const opts = { order: plan.order ?? [], settings: plan.settings ?? {} }
  const path = buildPath(selection, { ...opts, item })
  const inPath = new Map(path.steps.map((st) => [st.key, st]))
  // Chosen or needed: an output this kind of project cannot make yet stays ticked while it is chosen.
  const chosen = new Set(selection.map((x) => (typeof x === 'string' ? x : x?.key)))
  const onPath = (key) => inPath.has(key) || chosen.has(key)
  const changed = !sameKeys(start, selection)
  // Save or undo sit in the modal's footer once something is ticked or unticked (user, 2026-12-10).
  const bar = changed || !!confirm
  useEffect(() => { onBar?.(bar) }, [bar, onBar])
  useEffect(() => () => onBar?.(false), [onBar])

  useEffect(() => {
    if (!focus) return undefined
    // The next frame: the dialog takes the focus itself when it opens.
    const t = requestAnimationFrame(() => {
      const el = focus.key
        ? document.querySelector(`[data-pz-id="outputs.side.toggle"][data-pz-entity-id="${CSS.escape(focus.key)}"]`)
        : lead.current
      if (!el) return
      el.scrollIntoView?.({ block: 'nearest' })
      el.focus()
    })
    return () => cancelAnimationFrame(t)
  }, [focus])

  function toggle(key, on) {
    setConfirm(null)
    if (on) { setSelection(addOutput(selection, key)); return }
    const e = removalEffect(selection, key)
    if (e.confirm) setConfirm({ key, text: e.text })
    else setSelection(removeOutput(selection, key))
  }

  // Every output in the catalog, and any on the path the catalog no longer lists.
  const outputs = [...CATALOG.filter((o) => GROUPS.some((g) => g.key === o.group)),
    ...rows.filter((r) => !CATALOG.some((o) => o.key === r.key)).map((r) => ({ key: r.key, name: r.name }))]
  const saved = new Map(rows.map((r) => [r.key, r]))
  return (
    <section aria-label="Outputs by stage" data-pz-id="outputs.side" className="flex min-h-full flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          {/* A count per status, in the cards' colours. */}
          <ul aria-label="Outputs by status" className="flex flex-wrap gap-2">
            {ORDER.map((st) => {
              const n = rows.filter((r) => !r.skip && r.status === st).length
              return n ? <li key={st}><StatusMark status={st} label={`${STATUS[st]?.label ?? st}: ${n}`} /></li> : null
            })}
          </ul>
          <Button pzId="outputs.edit" variant="inline" className="ml-auto text-caption" onClick={onMore}>Order, depth and templates</Button>
        </div>
        <p ref={lead} tabIndex={-1} className="text-caption font-normal text-ink-soft outline-none">
          {counts.done} of {counts.total} done{counts.review ? `, ${counts.review} to review` : ''}. {plan.derived ? 'This project was started before paths, so PointZero worked this path out from what it holds.' : `Path version ${plan.version}.`} Tick an output to add it to the path, untick it to take it off; nothing changes until you save.
        </p>
        {said && <p role="status" className="text-caption text-ink-soft">{said}</p>}
      </div>

      {/* A row per stage, its name on the left and its cards in a grid, so the whole path fits
          the dialog (user, 2026-12-09: "fit everything within the view port"). */}
      <div className="flex flex-col gap-4">
        {STAGES.map((st) => {
          const outs = outputs.filter((o) => stageOfOutput(o) === st.key)
          if (!outs.length) return null
          const Icon = STAGE_ICON[st.key]
          // Saved outputs first, in path order; then the rest, to tick on.
          const ordered = [...rows.filter((r) => outs.some((o) => o.key === r.key)).map((r) => ({ key: r.key, row: r })),
            ...outs.filter((o) => !saved.has(o.key)).map((o) => ({ key: o.key, output: o }))]
          const on = outs.filter((o) => onPath(o.key)).length
          return (
            <section key={st.key} data-pz-id="outputs.side.stage" data-pz-entity-id={st.key} aria-labelledby={`outputs-stage-${st.key}`}
              className="grid items-start gap-x-5 gap-y-2 border-t border-line pt-4 first:border-t-0 first:pt-0 pg-md:grid-cols-[8.5rem_minmax(0,1fr)]">
              <div className="flex flex-col gap-0.5 pt-1">
                <h3 id={`outputs-stage-${st.key}`} className="flex items-center gap-1.5 text-body font-semibold text-title">
                  {Icon && <Icon size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />}
                  {st.label}
                </h3>
                <span className="text-caption font-normal text-ink-soft">{on} of {outs.length} on the path</span>
              </div>
              <ol className="grid auto-rows-fr grid-cols-1 gap-3 pg-sm:grid-cols-2 pg-lg:grid-cols-3 pg-xl:grid-cols-4 pg-2xl:grid-cols-5">
                {ordered.map((x) => (
                  <Row key={x.key} row={x.row} output={x.output} step={inPath.get(x.key)}
                    checked={x.row ? onPath(x.key) : !!inPath.get(x.key)} onToggle={toggle} {...cardProps} />
                ))}
              </ol>
            </section>
          )
        })}
      </div>

      {bar && slot && createPortal(
        // Only once something is ticked or unticked: save or undo, in the modal's footer.
        <div className="flex w-full flex-col gap-3">
          {confirm && (
            <Card role="alert" radius="card" className="flex flex-col gap-2 p-3">
              <p className="text-caption text-ink">{confirm.text}</p>
              <div className="flex flex-wrap gap-2">
                <Button pzId="outputs.side.confirm" size="sm" variant="secondary"
                  onClick={() => { setSelection(removeOutput(selection, confirm.key, { confirmed: true })); setConfirm(null) }}>Remove them</Button>
                <Button pzId="outputs.side.keep" size="sm" variant="tertiary" onClick={() => setConfirm(null)}>Keep them</Button>
              </div>
            </Card>
          )}
          {changed && (
            <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
              <span className="mr-auto text-caption font-normal text-ink-soft">{path.totals.steps} {path.totals.steps === 1 ? 'step' : 'steps'}, about {path.totals.minutes} minutes once saved.</span>
              <Button pzId="outputs.side.reset" variant="inline" className="text-caption" onClick={() => { setSelection(start); setConfirm(null) }}>Undo these changes</Button>
              <Button pzId="outputs.side.save" variant="primary" size="sm" disabled={!selection.length}
                onClick={() => onSave(selection, opts)}>Save the path</Button>
            </div>
          )}
        </div>,
        slot,
      )}
    </section>
  )
}

/** The path editor inside the panel: the same Your path screen as at the start. */
function EditPath({ item, onSave, onCancel, slot = null }) {
  const plan = planOf(item)
  const [selection, setSelection] = useState(() => selectionOf(item))
  const [order, setOrder] = useState(() => plan.order ?? [])
  const [settings, setSettings] = useState(() => plan.settings ?? {})
  const recommended = useMemo(() => (item.intakeAnswers && Object.keys(item.intakeAnswers).length
    ? recommend(item.intakeAnswers)
    : { outputs: derivedSelection(item), from: 'what this project holds' }), [item])
  return (
    <div>
      <PathScreen selection={selection} onSelection={setSelection} order={order} onOrder={setOrder} settings={settings} onSettings={setSettings}
        recommended={recommended} item={item} actionsSlot={slot}
        context={{ statement: item.problemStatement ?? '', answers: item.intakeAnswers ?? {}, item }}
        actions={(
          <>
            <Button pzId="outputs.edit.cancel" variant="tertiary" onClick={onCancel}>Cancel</Button>
            <Button pzId="outputs.edit.save" variant="primary" disabled={!selection.length} onClick={() => onSave(selection, { order, settings })}>Save the path</Button>
          </>
        )} />
    </div>
  )
}

/**
 * The header button and the panel. `s` is the project's useSprint; `onShow`
 * opens a phase; `onRegenerate(stageKey)` re-runs one analysis stage (idea
 * projects only).
 */
// `button={false}`: only the panel, opened by openEditPath() (the project overview's Add to path).
export default function OutputsPanel({ s, onShow, onStart = null, button = true }) {
  const { item } = s
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [said, setSaid] = useState(null)
  const [focusSide, setFocusSide] = useState(null) // { key? }: what to focus when Outputs opens
  // The modal's footer: the path editor's buttons, or Save the path once a tick changes (user, 2026-12-10).
  const [slot, setSlot] = useState(null)
  const [bar, setBar] = useState(false)
  const openEditor = useMemo(() => () => { setSaid(null); setEditing(true) }, [])
  const env = { running: s.running, generating: s.generating }
  const rows = outputRows(item, env)
  const counts = outputCounts(item, env)
  const plan = planOf(item)
  // "Not in your path" elsewhere in the project opens Outputs, ready to tick (editPath.js).
  useEffect(() => {
    const show = () => { setSaid(null); setOpen(true); setEditing(false); setFocusSide({}) }
    window.addEventListener(EDIT_PATH_EVENT, show)
    return () => window.removeEventListener(EDIT_PATH_EVENT, show)
  }, [])

  async function save(selection, opts) {
    const r = changePath(s.latest.current ?? item, selection, opts)
    await s.save(r.item)
    const bits = [
      r.newSteps.length && `Added ${r.newSteps.length === 1 ? 'one step' : `${r.newSteps.length} steps`}, not started yet.`,
      r.kept.length && `Back on the path with what it already made: ${r.kept.length}.`,
      r.removed.length && `Removed ${r.removed.length === 1 ? 'one output' : `${r.removed.length} outputs`} from the path; what ${r.removed.length === 1 ? 'it' : 'they'} made is kept.`,
    ].filter(Boolean)
    setSaid(bits.length ? `Path saved (version ${r.item.pathPlan.version}). ${bits.join(' ')}` : 'Path saved. Nothing changed in the steps.')
    setEditing(false)
  }
  const close = () => { setOpen(false); setEditing(false); setSaid(null); setFocusSide(null) }
  // .0 resuming closes the panel; a path you are still editing stays open for you to save.
  useEffect(() => {
    const shut = () => { if (!editing) { setOpen(false); setSaid(null); setFocusSide(null) } }
    window.addEventListener(CLOSE_PATH_EVENT, shut)
    return () => window.removeEventListener(CLOSE_PATH_EVENT, shut)
  }, [editing])
  return (
    <>
      {button && <Button pzId="sprint.outputs" variant="secondary" size="sm" icon={Layers} aria-haspopup="dialog" onClick={() => setOpen(true)}
        title={counts.stale ? `${counts.stale} ${counts.stale === 1 ? 'output is' : 'outputs are'} stale: made before something it depends on changed` : undefined}>
        {/* "9/14 done" on the button (user, 2026-12-08); screen readers hear "9 of 14 done". */}
        Outputs: <span aria-hidden="true">{counts.done}/{counts.total} done</span><span className="sr-only">{counts.done} of {counts.total} done</span>{counts.review ? `, ${counts.review} to review` : ''}
        {/* A stale output is flagged on the button itself (user, 2026-12-06). */}
        {counts.stale > 0 && (
          // The anchor stays on a wrapper, since Chip takes no pzId.
          <span data-pz-id="sprint.outputs.stale" className="-mr-1 inline-flex">
            <Chip tone="copilot">
              <AlertTriangle size={13} strokeWidth={2} className="text-copilot" aria-hidden="true" />
              {counts.stale} stale
            </Chip>
          </span>
        )}
      </Button>}
      <Dialog open={open} onClose={close} pzId="outputs.panel" width="max-w-[1520px]" height="h-[92vh]" surface="bg-canvas" title={editing ? 'Edit your path' : 'Outputs'}
        description={editing
          ? 'Add or remove outputs. What is already made stays on the project; only new steps start from the beginning.'
          : 'What your path makes, by the stage each output appears in, and where each one stands. Statuses are worked out by PointZero from the project.'}
        close={<Button pzId="outputs.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}
        footer={editing || bar ? <div ref={setSlot} className="contents" /> : null}>
        {editing ? (
          <EditPath item={item} slot={slot} onCancel={() => setEditing(false)} onSave={save} />
        ) : (
          // One view: status, actions and the path's ticks together (user, 2026-12-09: "combine these view").
          <OutputsView key={plan.version ?? 'derived'} item={item} s={s} rows={rows} said={said} focus={focusSide}
            slot={slot} onBar={setBar} onSave={save} onMore={openEditor}
            cardProps={{
              onShow: (phase, part) => { close(); onShow(phase, part) },
              onStart: onStart ? (row) => { close(); onStart(row) } : null,
              onKeep: (key) => s.save(keepAsIs(s.latest.current ?? item, key)),
            }} />
        )}
      </Dialog>
    </>
  )
}

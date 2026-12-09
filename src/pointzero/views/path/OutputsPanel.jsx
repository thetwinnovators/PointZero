// src/pointzero/views/path/OutputsPanel.jsx — Outputs (One Start,
// Curated Path update CP-13 and CP-14; phase P4).
//
// Always in the project header: what the path makes and where each output
// stands (not started, in progress, done, needs review, stale), with Show me,
// Regenerate and Keep as it is. A fixed panel on the left adds or removes
// outputs mid-project (user, 2026-12-09: not a separate page); the full path
// editor (order, depth, templates) is one click from it. Changing the path never deletes anything: what an output made
// stays on the project; only new steps start as "not started".
//
// Statuses come from outputState.js (code); this file only shows them.

import { createElement, useEffect, useMemo, useRef, useState } from 'react'
import { EDIT_PATH_EVENT } from './editPath.js'
import { Layers, CheckCircle2, Circle, Loader2, ClipboardCheck, AlertTriangle, CircleDashed, Play, ShieldCheck, X } from 'lucide-react'
import { PointIcon } from '../../design/components/Logo.jsx'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { Card } from '../../design/components/Misc.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { Checkbox } from '../../design/components/Field.jsx'
import PathScreen from './PathScreen.jsx'
import DownloadArtifact from './DownloadArtifact.jsx'
import { outputRows, outputCounts, planOf, selectionOf, changePath, keepAsIs, derivedSelection, STATUS } from '../../core/outputState.js'
import { partLabel } from '../../core/navigation.js'
import { outputIcon } from './outputIcons.js'
import { recommend } from '../../core/questionnaire.js'
import { CATALOG, GROUPS } from '../../core/outputs.js'
import { addOutput, buildPath, removalEffect, removeOutput } from '../../core/pathBuilder.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import { SECTIONS } from '../../core/discovery.js'
import { draftSection } from '../client/draftSection.js'
import { draftFromFrame } from '../client/draftHypotheses.js'
import { showToast } from '../../ui/toastStore.js'

// The client sections a stale card can draft again (user, 2026-12-06: "Add a rerun button to the stale cards").
// A journey needs its persona, so it is drafted again in Problem definition, Pain points.
const RERUN = { canvas: 'canvas', operations: 'operations', stakeholders: 'stakeholders', intents: 'intents', valueProp: 'valueProp', personas: 'personas', 'personas.empathy': 'personas', heuristics: 'heuristics', questions: 'questions', hypotheses: 'hypotheses' }

// Each status: an icon and a word on a tinted pill, so done, stale and not
// started tell apart at a glance, never by colour alone. No coloured edge on
// the card (user, 2026-12-09).
const MARK = {
  'not-started': { icon: Circle, cls: 'text-ink-soft', tone: 'neutral' },
  'in-progress': { icon: Loader2, cls: 'text-primary animate-spin', tone: 'primary' },
  done: { icon: CheckCircle2, cls: 'text-build', tone: 'build' },
  'needs-review': { icon: ClipboardCheck, cls: 'text-park-accent', tone: 'park' },
  stale: { icon: AlertTriangle, cls: 'text-drop-accent', tone: 'drop' },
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
  frame: 'Define', business: 'Business context', research: 'Research', define: 'Problem definition', ideate: 'Ideate',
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

function Row({ item, row, client, busy, onShow, onStart, onRegenerate, onKeep, onRerun, onEditPath }) {
  const stageOut = row.kind === 'stage'
  const canRegenerate = !!onRegenerate && stageOut && row.home && (row.status === 'stale' || row.status === 'done') && !busy
  const mark = row.skip ? 'skipped' : row.status
  const canRerun = !!onRerun && client && row.status === 'stale' && !!RERUN[row.ref]
  // One note line at most, the same place on every card (user, 2026-12-09: "make the cards uniformed").
  const note = !row.home
    ? (row.kind === 'new' ? 'PointZero does not make this output yet.' : client ? 'Client projects do not show this output yet; idea projects do.' : 'Idea projects do not show this output yet; client projects do.')
    : row.note ?? (row.autoAdded && row.reason ? `Added for you: ${row.reason}` : null)
  return (
    // Every card the same: name and status, one note, then its actions and
    // downloads along the bottom (user, 2026-12-09).
    <Card as="li" radius="xs" data-pz-id="outputs.row" data-output={row.key} data-status={mark}
      className="flex h-full flex-col gap-3 px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        {/* The output's icon, as on the path (user, 2026-12-09: "add icon to the card that best represent the output"). */}
        <span className="flex min-w-0 items-start gap-2.5">
          {createElement(outputIcon(row.key), { size: 20, strokeWidth: 1.5, 'aria-hidden': 'true', className: 'mt-0.5 shrink-0 text-primary' })}
          <span className="text-body font-semibold text-heading">{row.name}</span>
        </span>
        {row.skip ? <StatusMark status="skipped" label="Skipped for now" /> : <StatusMark status={row.status} />}
      </div>
      {note && <p className="line-clamp-2 text-caption font-normal text-ink-soft" title={note}>{note}</p>}
      <div className="mt-auto flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {row.home ? (
            row.status === 'not-started' && !row.skip ? (
              // Not started: Start opens the phase that makes it (user, 2026-12-06).
              <Button pzId="outputs.start" data-pz-entity-id={row.key} size="sm" variant="secondary" icon={Play} onClick={() => (onStart ? onStart(row) : onShow(row.home, row.part))}
                title={`Opens ${placeName(row)}, where it is made`}>
                Start: {placeName(row)}
              </Button>
            ) : (
              <Button pzId="outputs.show" data-pz-entity-id={row.key} variant="inline" className="text-caption" onClick={() => onShow(row.home, row.part)}>
                Show me: {placeName(row)}
              </Button>
            )
          ) : (
            // Never a dead end (user, 2026-12-08): the panel on the left takes it off the path.
            onEditPath && <Button pzId="outputs.row.edit-path" data-pz-entity-id={row.key} variant="inline" className="text-caption" onClick={() => onEditPath(row.key)}>Take it off the path</Button>
          )}
          {canRerun && (
            <Button pzId="outputs.rerun" data-pz-entity-id={row.key} size="sm" variant="agent" icon={PointIcon} disabled={busy}
              aria-label={`Draft ${row.name} from Define again`} title="Draft it again from what the project holds now; new drafts wait for your review" onClick={() => onRerun(row)}>
              Draft from Define
            </Button>
          )}
          {canRegenerate && (
            <Button pzId="outputs.regenerate" data-pz-entity-id={row.key} size="sm" variant="agent" icon={ShieldCheck}
              title="Your protected data is kept: anything you wrote, edited, validated or sourced stays as it is"
              aria-label={`Regenerate ${row.name}`} onClick={() => onRegenerate(row.ref)}>
              Regenerate
            </Button>
          )}
          {row.status === 'stale' && (
            <Button pzId="outputs.keep" data-pz-entity-id={row.key} size="sm" variant="tertiary" onClick={() => onKeep(row.key)}>
              Keep it as it is
            </Button>
          )}
        </div>
        <DownloadArtifact item={item} outputKey={row.key} name={row.name} />
      </div>
    </Card>
  )
}

const sameKeys = (a, b) => {
  const k = (list) => list.map((x) => (typeof x === 'string' ? x : x?.key)).sort().join()
  return k(a) === k(b)
}

/**
 * The fixed panel on the left of Outputs: every output, ticked when it is on
 * the path (user, 2026-12-09). Ticks wait for Save the path, so nothing
 * changes by accident; taking off one that others need says what else goes
 * and asks first. What an output already made always stays on the project.
 */
function PathSide({ item, onSave, onMore, focus }) {
  const plan = planOf(item)
  const start = useMemo(() => selectionOf(item), [item])
  const [selection, setSelection] = useState(start)
  const [confirm, setConfirm] = useState(null) // { key, text }
  const heading = useRef(null)
  const opts = { order: plan.order ?? [], settings: plan.settings ?? {} }
  const path = buildPath(selection, { ...opts, item })
  const inPath = new Map(path.steps.map((st) => [st.key, st]))
  const changed = !sameKeys(start, selection)

  useEffect(() => {
    if (!focus) return undefined
    // The next frame: the dialog takes the focus itself when it opens.
    const t = requestAnimationFrame(() => {
      const el = focus.key
        ? document.querySelector(`[data-pz-id="outputs.side.toggle"][data-pz-entity-id="${CSS.escape(focus.key)}"]`)
        : heading.current
      // Hidden on a narrow screen: the full editor is the way in there.
      if (!el || window.matchMedia?.('(min-width: 768px)')?.matches === false) { onMore(); return }
      el.scrollIntoView?.({ block: 'nearest' })
      el.focus()
    })
    return () => cancelAnimationFrame(t)
  }, [focus, onMore])

  function toggle(key, on) {
    setConfirm(null)
    if (on) { setSelection(addOutput(selection, key)); return }
    const e = removalEffect(selection, key)
    if (e.confirm) setConfirm({ key, text: e.text })
    else setSelection(removeOutput(selection, key))
  }

  return (
    <section aria-labelledby="outputs-side-h" data-pz-id="outputs.side" className="flex min-h-full flex-col gap-4 px-2 pt-4">
      <div className="flex flex-col gap-1 px-3">
        <h3 ref={heading} id="outputs-side-h" tabIndex={-1} className="text-body font-semibold text-heading outline-none">Add or remove outputs</h3>
        <p className="text-caption font-normal text-ink-soft">{path.totals.steps} {path.totals.steps === 1 ? 'step' : 'steps'}, about {path.totals.minutes} minutes. What is already made stays on the project.</p>
      </div>
      {GROUPS.map((g) => {
        const outs = CATALOG.filter((o) => o.group === g.key)
        if (!outs.length) return null
        return (
          <fieldset key={g.key} className="flex flex-col gap-0.5">
            <legend className="px-3 pb-1 text-caption font-semibold text-ink-soft">{g.title}</legend>
            {outs.map((o) => {
              const step = inPath.get(o.key)
              const ready = o.ready !== false
              return (
                <Checkbox key={o.key} size="sm" pzId="outputs.side.toggle" data-pz-entity-id={o.key} checked={!!step} disabled={!ready}
                  onChange={(e) => toggle(o.key, e.target.checked)} label={o.name}
                  description={!ready ? 'Not built yet' : step?.autoAdded ? 'Added: another output needs it' : null}
                  className="rounded-sm px-3 py-1.5 hover:bg-subtle" />
              )
            })}
          </fieldset>
        )
      })}
      {confirm && (
        <Card role="alert" radius="xs" className="mx-3 flex flex-col gap-2 p-3">
          <p className="text-caption text-ink">{confirm.text}</p>
          <div className="flex flex-wrap gap-2">
            <Button pzId="outputs.side.confirm" size="sm" variant="secondary"
              onClick={() => { setSelection(removeOutput(selection, confirm.key, { confirmed: true })); setConfirm(null) }}>Remove them</Button>
            <Button pzId="outputs.side.keep" size="sm" variant="tertiary" onClick={() => setConfirm(null)}>Keep them</Button>
          </div>
        </Card>
      )}
      <div className="sticky bottom-0 -mx-2 mt-auto flex flex-col items-start gap-2 rounded-b-md border-t border-line bg-page px-5 py-4">
        <Button pzId="outputs.side.save" variant="primary" size="sm" disabled={!changed || !selection.length}
          onClick={() => onSave(selection, opts)}>Save the path</Button>
        {changed && <Button pzId="outputs.side.reset" variant="inline" className="text-caption" onClick={() => { setSelection(start); setConfirm(null) }}>Undo these changes</Button>}
        <Button pzId="outputs.edit" variant="inline" className="text-caption" onClick={onMore}>Order, depth and templates</Button>
      </div>
    </section>
  )
}

/** The path editor inside the panel: the same Your path screen as at the start. */
function EditPath({ item, onSave, onCancel }) {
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
        recommended={recommended} item={item}
        context={{ statement: item.problemStatement ?? '', answers: item.intakeAnswers ?? {}, item }}
        actions={(
          <>
            <Button pzId="outputs.edit.cancel" variant="secondary" onClick={onCancel}>Cancel</Button>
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
export default function OutputsPanel({ s, onShow, onStart = null, onRegenerate = null, button = true }) {
  const { item } = s
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [said, setSaid] = useState(null)
  const [focusSide, setFocusSide] = useState(null) // { key? }: focus the panel on the left
  const openEditor = useMemo(() => () => { setSaid(null); setEditing(true) }, [])
  const env = { running: s.running, generating: s.generating }
  const rows = outputRows(item, env)
  const counts = outputCounts(item, env)
  const client = isClientProject(item)
  const plan = planOf(item)
  // "Not in your path" elsewhere in the project opens Outputs with the panel on the left (editPath.js).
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
  const [rerunning, setRerunning] = useState(null)
  // Draft a stale client output again, in its phase. What you accepted stays; the new drafts wait for review.
  async function rerun(row) {
    const sec = RERUN[row.ref]
    close()
    if (row.home) onShow(row.home, row.part)
    setRerunning(row.key)
    showToast({ severity: 'info', title: `Drafting ${row.name} again`, body: 'Agent .0 is drafting it again from what the project holds now.', durationMs: 4000 })
    try {
      const r = sec === 'hypotheses' ? await draftFromFrame(s) : await draftSection(s, sec)
      if (r.stopped) return
      if (r.problem && !r.added?.length && !/nothing usable|nothing new|no new/i.test(r.problem)) showToast({ severity: 'error', title: `Nothing new for ${row.name}`, body: r.problem, durationMs: 8000 })
      // Nothing new from the model: what is there is up to date, so the card is no longer stale (user, 2026-12-07).
      else if (!r.added?.length) {
        await s.save(keepAsIs(s.latest.current, row.key))
        showToast({ severity: 'success', title: `${row.name} is up to date`, body: 'Agent .0 found nothing new to add, so it is no longer marked stale.', durationMs: 6000 })
      }
      else showToast({ severity: 'success', title: `${r.added.length} new ${r.added.length === 1 ? 'draft' : 'drafts'} for ${row.name}`, body: `Review them in ${SECTIONS[sec]?.title ?? 'the register'}. What you accepted before is kept.`, durationMs: 8000 })
    } finally {
      setRerunning(null)
    }
  }

  const summary = `${counts.done} of ${counts.total} done${counts.review ? `, ${counts.review} to review` : ''}`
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
            <Chip tone="drop">
              <AlertTriangle size={13} strokeWidth={2} className="text-drop-accent" aria-hidden="true" />
              {counts.stale} stale
            </Chip>
          </span>
        )}
      </Button>}
      <Dialog open={open} onClose={close} pzId="outputs.panel" width="max-w-[1240px]" height="h-[88vh]" surface="bg-canvas" sideClass="mb-6 ml-3 rounded-md bg-page pb-0! pl-0! pt-0! shadow-card" title={editing ? 'Edit your path' : 'Outputs'}
        sideWidth="w-72"
        side={editing ? null : <PathSide key={plan.version ?? 'derived'} item={item} onSave={save} onMore={openEditor} focus={focusSide} />}
        description={editing
          ? 'Add or remove outputs. What is already made stays on the project; only new steps start from the beginning.'
          : 'What your path makes, and where each output stands. Statuses are worked out by PointZero from the project.'}
        close={<Button pzId="outputs.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}>
        {editing ? (
          <EditPath item={item} onCancel={() => setEditing(false)} onSave={save} />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              {/* A count per status, in the cards' colours. */}
              <ul aria-label="Outputs by status" className="flex flex-wrap gap-2">
                {ORDER.map((st) => {
                  const n = rows.filter((r) => !r.skip && r.status === st).length
                  return n ? <li key={st}><StatusMark status={st} label={`${STATUS[st]?.label ?? st}: ${n}`} /></li> : null
                })}
              </ul>
              {/* No "Draft everything" button (user, 2026-12-07): each output has its tab, and Start opens it.
                  Adding or removing outputs is in the panel on the left; on a narrow screen, where it is hidden, this opens the editor. */}
              <Button pzId="outputs.edit.narrow" variant="secondary" size="sm" className="ml-auto md:hidden" onClick={openEditor}>Add or remove outputs</Button>
            </div>
            <p className="text-caption font-normal text-ink-soft">
              {summary}. {plan.derived ? 'This project was started before paths, so PointZero worked this path out from what it holds.' : `Path version ${plan.version}.`}
            </p>
            {said && <p role="status" className="text-caption text-ink-soft">{said}</p>}
            <ol className="grid auto-rows-fr grid-cols-1 gap-3 lg:grid-cols-2">
              {rows.map((r) => (
                <Row key={r.key} item={item} row={r} client={client} busy={s.running || !!s.generating || !!rerunning} onRerun={rerun}
                  onEditPath={(key) => { setSaid(null); setFocusSide({ key }) }}
                  onShow={(phase, part) => { close(); onShow(phase, part) }}
                  onStart={onStart ? (row) => { close(); onStart(row) } : null}
                  onRegenerate={onRegenerate ? (ref) => { close(); onRegenerate(ref) } : null}
                  onKeep={(key) => s.save(keepAsIs(s.latest.current ?? item, key))} />
              ))}
            </ol>
          </div>
        )}
      </Dialog>
    </>
  )
}

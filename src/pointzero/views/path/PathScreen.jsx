// src/pointzero/views/path/PathScreen.jsx — "Your path" and the output picker
// (One Start, Curated Path update §3.3, §3.4; CP-3, CP-4, CP-6, CP-7, CP-9,
// CP-11, CP-21; phase P3).
//
// Your path: the ordered steps the path builder computed (pathBuilder.js;
// code decides dependencies, order and estimates, never the model). Each
// step is one row: its name, time and what you get, in plain words. Change
// unfolds the rest: "Why this?", an example, depth (Quick, Standard, Deep),
// Skip for now, in a modal from each step's Change (user, 2026-12-03), and
// Remove (usability test 2026-12-03, F10: the page asked too much at once).
// Removing an output others need says what else goes and asks first.
// Everything not in the path is under "Also available", folded; outputs not
// built yet are listed there without an Add button.
//
// Edit path opens the picker: presets and "Recommend for me" at the top,
// search, and every catalog output as a card with a preview, its time, what
// it needs and what it is good for. A chosen card has a check and the word
// "Selected"; one added for another output says "In your path" and why.
//
// State lives with the caller: `selection` (the output keys you chose),
// `order` (your preferred order) and `settings` ({ key: { depth, skip } }).

import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bookmark, Check, MessageCircleQuestion, Plus, SearchX, X } from 'lucide-react'
import { EmptyState } from '../../design/components/Misc.jsx'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { AiPill } from '../../design/components/Origin.jsx'
import StickyActionBar from '../../ui/StickyActionBar.jsx'
import { outputIcon } from './outputIcons.js'
import { TextField } from '../../design/components/Field.jsx'
import { RadioCards } from '../../design/components/RadioGroup.jsx'
import { CATALOG, DEPTHS, GROUPS, PRESETS, outputOf, searchCatalog } from '../../core/outputs.js'
import { addOutput, buildPath, removalEffect, removeOutput, timeBox, TIME_BOXES } from '../../core/pathBuilder.js'
import { ExampleDialog, SampleView } from './OutputSample.jsx'
import { loadTemplates, saveTemplate, deleteTemplate, exportTemplates, importTemplates } from '../../core/pathTemplates.js'
import { askRecommend } from './askRecommend.js'

const VISIBLE = 8
// Time only: model runs are a cost for the person who runs the model, not something to decide on here (F10).
const minutesText = (t) => `about ${t.minutes} ${t.minutes === 1 ? 'minute' : 'minutes'}`
const LABEL = { ai: 'AI', hypothesis: 'Hypothesis' }
const keysOf = (list) => list.map((s) => (typeof s === 'string' ? s : s?.key))
const same = (a, b) => a.length === b.length && keysOf(a).sort().join() === keysOf(b).sort().join()

// `actionsSlot`: an element in a modal's footer; the actions row is drawn there (user, 2026-12-10).
export default function PathScreen({ selection, onSelection, order, onOrder, settings, onSettings, recommended, typeTag = null, actions = null, actionsSlot = null, item = null, box: initialBox = null, boxNote = null, timeAnswered = false, extra = null, context = null, ask = askRecommend, first = null, panels = false }) {
  const [view, setView] = useState('path')
  const [box, setBox] = useState(initialBox)
  const [example, setExample] = useState(null)
  const [confirm, setConfirm] = useState(null)   // { key, text }
  const [note, setNote] = useState(null)         // { text, undo }
  const path = useMemo(() => buildPath(selection, { order, settings, item }), [selection, order, settings, item])

  /** Remove `key` (and what needs it, after asking). */
  function remove(key) {
    const e = removalEffect(selection, key)
    if (e.confirm) { setConfirm({ key, text: e.text }); return }
    apply(removeOutput(selection, key), `Removed ${outputOf(key).name}.`)
  }
  function apply(next, text) {
    const before = selection
    onSelection(next)
    setNote(text ? { text, undo: () => { onSelection(before); setNote(null) } } : null)
  }
  const toggle = (key) => (path.steps.some((s) => s.key === key) ? remove(key) : apply(addOutput(selection, key), `Added ${outputOf(key).name}.`))
  const setFor = (key, patch) => onSettings({ ...settings, [key]: { ...settings[key], ...patch } })

  /** A template replaces the outputs, their order and depths; Undo puts back what you had (CP-18). */
  function useTemplate(t) {
    const before = { selection, order, settings }
    onSelection(t.selection.map((s) => ({ ...s })))
    onOrder([...t.order])
    onSettings({ ...t.settings })
    setNote({ text: `Your outputs now match your template “${t.name}”.`, undo: () => { onSelection(before.selection); onOrder(before.order); onSettings(before.settings); setNote(null) } })
  }

  /** Time-box mode (CP-20): the rule in pathBuilder.js decides what fits and says what was left out. */
  function chooseBox(minutes) {
    const before = { selection, settings, box }
    setBox(minutes)
    if (minutes == null) { setNote({ text: 'No time limit. Your steps are as you left them.', undo: null }); return }
    const r = timeBox(selection, minutes, { order, settings })
    onSelection(r.selection)
    onSettings(r.settings)
    setNote({ text: r.text, undo: () => { onSelection(before.selection); onSettings(before.settings); setBox(before.box); setNote(null) } })
  }

  return (
    <div data-pz-id="path.screen" className={`flex flex-col ${panels ? 'gap-10' : 'gap-5'}`}>
      <Section on={panels}>
      <div className="flex flex-col gap-1">
        <h2 className="text-h2 tracking-[-0.01em] text-heading">{view === 'path' ? 'Your path' : 'Choose your outputs'}</h2>
        <p className="text-body text-ink" aria-live="polite">
          {path.totals.steps + (first ? 1 : 0)} {path.totals.steps + (first ? 1 : 0) === 1 ? 'step' : 'steps'}{first ? `: ${first.short} first, then the outputs (${minutesText(path.totals)})` : `, ${minutesText(path.totals)}`}.{' '}
          {path.verdict ? 'Ends in a verdict computed by PointZero.' : 'No verdict: add the Idea scorecard and verdict if you want one.'}
        </p>
        {/* The verdict one click away (user, 2026-12-08: never a dead end). */}
        {!path.verdict && (
          <Button pzId="path.verdict.add" size="sm" variant="tertiary" icon={Plus} className="self-start" onClick={() => toggle('scorecard')}>Add the Idea scorecard and verdict</Button>
        )}
      </div>
      {typeTag}

      {view === 'path' && <TimeBoxChoice value={box} onChange={chooseBox} answered={timeAnswered} />}
      {boxNote && !note && <p role="status" className="text-caption text-ink-soft">{boxNote}</p>}

      {note && (
        <p role="status" className="flex flex-wrap items-center gap-2 text-caption text-ink-soft">
          {note.text}
          {note.undo && <Button pzId="path.undo" size="sm" variant="tertiary" onClick={note.undo}>Undo</Button>}
        </p>
      )}

      </Section>

      {view === 'path'
        ? <Section on={panels}>
            {first && <FirstStep first={first} />}
            <Steps path={path} onRemove={remove} onSet={setFor} onExample={setExample} offset={first ? 1 : 0} />
          </Section>
        : <Section on={panels}><Picker path={path} selection={selection} recommended={recommended} onToggle={toggle} onApply={apply} onExample={setExample}
            copilot={context ? <CopilotRecommend context={context} ask={ask} onApply={apply} /> : null}
            templates={<Templates selection={selection} order={order} settings={settings} onUse={useTemplate} />} /></Section>}

      {view === 'path' && path.alsoAvailable.length > 0 && <Section on={panels}><AlsoAvailable keys={path.alsoAvailable} onAdd={toggle} bare={panels} /></Section>}

      {/* On the start page the actions sit in the fixed bottom bar, as on the questions (user, 2026-12-03). */}
      {(() => {
        const row = (
          <div className={`flex flex-wrap items-center gap-3 ${actionsSlot ? 'w-full justify-end' : panels ? '' : 'border-t border-line pt-4'}`}>
            <Button pzId="path.edit" variant="secondary" className={actionsSlot ? 'mr-auto' : ''} onClick={() => setView(view === 'path' ? 'picker' : 'path')}>
              {view === 'path' ? 'Edit path' : 'Done: back to your path'}
            </Button>
            {actions}
          </div>
        )
        if (actionsSlot) return createPortal(row, actionsSlot)
        return panels ? <StickyActionBar>{row}</StickyActionBar> : row
      })()}
      {extra}

      {example && <ExampleDialog outputKey={example} onClose={() => setExample(null)} />}
      {confirm && (
        <Dialog open pzId="path.remove" title={`Remove ${outputOf(confirm.key).name}?`} description={confirm.text} onClose={() => setConfirm(null)}
          close={<Button pzId="path.remove.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={() => setConfirm(null)} />}
          footer={<>
            <Button pzId="path.remove.cancel" variant="tertiary" onClick={() => setConfirm(null)}>Keep them</Button>
            <Button pzId="path.remove.confirm" variant="primary" onClick={() => { apply(removeOutput(selection, confirm.key, { confirmed: true }), confirm.text.replace(/^Removing/, 'Removed').replace(/, which needs? it\.$/, '.')); setConfirm(null) }}>Remove them</Button>
          </>} />
      )}
    </div>
  )
}

/**
 * What happens first when you start, before any output: the discovery
 * questions for an idea, Define for a client. Shown as step 1 so the button
 * that starts the path does what the page says (usability test, 2026-12-03:
 * "I pressed Start this path and then it asked me to answer questions").
 */
function FirstStep({ first }) {
  return (
    <div data-pz-id="path.first" className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 rounded-md bg-page px-5 py-4">
      <MessageCircleQuestion size={20} strokeWidth={1.5} aria-hidden="true" className="mt-1 text-primary" />
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 className="pz-panel-heading text-h3 text-heading"><span className="sr-only">Step 1: </span>{first.name}</h3>
          <span className="text-caption text-ink-soft">{first.when}</span>
        </div>
        <p className="text-body text-ink">{first.text}</p>
        {/* What to expect, one line each (user, 2026-12-03). */}
        {first.expect?.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="text-body font-semibold text-heading">What to expect</p>
            <ol className="flex flex-col gap-1.5">
              {first.expect.map((line, i) => (
                <li key={line} className="flex items-start gap-2 text-body text-ink">
                  <span aria-hidden="true" className="w-4 shrink-0 font-semibold tabular-nums text-primary">{i + 1}</span>
                  <span>{line}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  )
}

function Steps({ path, onRemove, onSet, onExample, offset = 0 }) {
  const [all, setAll] = useState(false)
  // The step being changed, in a modal (user, 2026-12-03: no inline panel, no Move up or down).
  const [editing, setEditing] = useState(null)
  const shown = all ? path.steps : path.steps.slice(0, VISIBLE)
  const edit = path.steps.find((s) => s.key === editing) ?? null
  const done = () => setEditing(null)
  if (!path.steps.length) return <p className="text-body text-ink">Your path is empty. Use Edit path or Select additional outputs to add some.</p>
  return (
    <div className="flex flex-col gap-3">
      {/* Said plainly: these are what you get (user, 2026-12-03), as tiles. */}
      <div className="flex flex-col gap-1">
        <h3 className="pz-panel-heading text-h3 text-heading">The outputs you will get</h3>
        <p className="text-body text-ink">{path.steps.length === 1 ? 'One output, made' : `${path.steps.length} outputs, made in this order`} after step 1. Each opens in your project, where you check and edit it.</p>
        {/* A key for the tags on the tiles (user, 2026-12-04): AI says who writes an output, not who chose it. */}
        {(path.steps.some((s) => s.labels?.includes('ai')) || path.steps.some((s) => s.labels?.includes('hypothesis'))) && (
          <p data-pz-id="path.key" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body text-ink">
            {path.steps.some((s) => s.labels?.includes('ai')) && (
              <span className="inline-flex items-center gap-1.5"><span aria-hidden="true"><AiPill /></span><span><span className="sr-only">AI: </span>PointZero's AI writes it and you check it.</span></span>
            )}
            {path.steps.some((s) => s.labels?.includes('hypothesis')) && (
              <span className="inline-flex items-center gap-1.5"><span className="rounded-sm border border-line bg-subtle px-1.5 text-caption text-ink-soft">{LABEL.hypothesis}</span><span className="sr-only">: </span>A best guess until real people confirm it.</span>
            )}
          </p>
        )}
      </div>
      <ol data-pz-id="path.steps" className="grid gap-3 pg-sm:grid-cols-2 pg-lg:grid-cols-3">
        {shown.map((s) => (
          // Tiles at 35% white without an outline (user, 2026-12-03); a skipped step keeps its dashed edge.
          <li key={s.key} data-pz-id="path.step" data-step={s.key} className={`grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 rounded-md border px-5 py-4 transition-[background-color,border-color,box-shadow] duration-200 ease-out-soft hover:shadow-card ${s.skip ? 'border-dashed border-ink-muted bg-subtle hover:border-primary' : 'border-transparent bg-page hover:border-primary'}`}>
            {/* Hierarchy (user, 2026-12-03): the output's icon in its own column (in place
                of the number); the title with its labels at the right, the time, what it
                makes, and Change at the bottom of the card. */}
            {(() => { const Icon = outputIcon(s.key); return <Icon size={20} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 text-primary" /> })()}
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h3 className="text-body font-semibold text-heading"><span className="sr-only">Step {s.n + offset}: </span>{s.name}</h3>
                  <span className="text-caption text-ink-soft">{s.skip ? 'Skipped for now' : `about ${s.minutes} min`}</span>
                </div>
                {s.labels.length > 0 && (
                  <div className="flex shrink-0 flex-wrap justify-end gap-1 text-caption">
                    {/* AI: the one shared AI pill (user, 2026-12-03). */}
                    {s.labels.map((l) => l === 'ai'
                      ? <AiPill key={l} detail="The AI writes this output. Check it before you rely on it." />
                      : <span key={l} className="rounded-sm border border-line bg-subtle px-1.5 text-ink">{LABEL[l]}</span>)}
                  </div>
                )}
              </div>
              {/* Tile sizes (user, 2026-12-03): title 16 px, what it makes 14 px. */}
              <p className="text-caption font-normal text-ink-soft">{outputOf(s.key)?.description ?? s.why}</p>
              {s.autoAdded && <p className="text-caption text-ink-soft"><span className="font-semibold">Added for you:</span> {s.reason}</p>}
              {s.blockedBy.length > 0 && <p className="text-caption text-ink-soft">Needs {s.blockedBy.join(' and ')}, which you skipped; it will run on what exists.</p>}
              {s.warning && <p role="note" className="rounded-sm border border-park-accent bg-provisional-tint px-2 py-1 text-caption text-ink-soft">{s.warning}</p>}
              {!s.ready && <p role="note" className="rounded-sm border border-park-accent bg-provisional-tint px-2 py-1 text-caption text-ink-soft">Not built yet. It is listed so you can plan; it will not run yet.</p>}
              <Button pzId="path.step.change" data-pz-entity-id={s.key} size="sm" variant="tertiary" className="-ml-3 mt-auto self-start"
                aria-haspopup="dialog" aria-label={`Change: ${s.name}`} onClick={() => setEditing(s.key)}>
                Change
              </Button>
            </div>
          </li>
        ))}
      </ol>
      {path.steps.length > VISIBLE && (
        <Button pzId="path.steps.all" variant="tertiary" onClick={() => setAll((a) => !a)}>
          {all ? `Show the first ${VISIBLE} steps` : `Show all ${path.steps.length} steps`}
        </Button>
      )}
      {edit && (
        <Dialog open pzId="path.step.edit" title={edit.name} description={edit.skip ? 'Skipped for now' : `About ${edit.minutes} min`} onClose={done}
          close={<Button pzId="path.step.edit.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={done} />}
          // Its buttons in the footer, Done as the main one (user, 2026-12-10).
          footer={<>
            <Button pzId="path.step.skip" size="sm" variant="tertiary" aria-pressed={edit.skip} onClick={() => onSet(edit.key, { skip: !edit.skip })} aria-label={`${edit.skip ? 'Include' : 'Skip for now'}: ${edit.name}`}>{edit.skip ? 'Include again' : 'Skip for now'}</Button>
            <Button pzId="path.step.remove" size="sm" variant="tertiary" className="mr-auto" onClick={() => { done(); onRemove(edit.key) }} aria-label={`Remove: ${edit.name}`}>Remove</Button>
            <Button pzId="path.step.edit.done" variant="primary" onClick={done}>Done</Button>
          </>}>
          {/* The output's name as the title, and room between the parts (user, 2026-12-03). */}
          <div className="flex flex-col gap-8">
            <div className="flex flex-col gap-2">
              <p className="text-body font-semibold text-heading">Why this?</p>
              <p className="text-body text-ink">{edit.why}</p>
              <Button pzId="path.step.example" variant="inline" onClick={() => onExample(edit.key)} aria-label={`See an example: ${edit.name}`} className="self-start">See an example</Button>
            </div>
            <div className="flex flex-col gap-3">
              <DepthChoice output={edit.name} value={edit.depth} onChange={(d) => onSet(edit.key, { depth: d })} disabled={edit.skip} />
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}

/**
 * Everything not in your path, folded (F10: 18 items with Add buttons was too
 * much at once). Outputs not built yet are listed with Coming later in place of Add (user, 2026-12-03).
 */
/**
 * Each section of Your path on its own glass panel (user, 2026-12-03), on the
 * start page; elsewhere (the Edit path dialog) the sections just stack.
 */
function Section({ on, children }) {
  return on ? <section className="flex flex-col gap-5 pz-glass rounded-none px-5 py-4 pg-md:px-7 pg-md:py-5">{children}</section> : children
}

function AlsoAvailable({ keys, onAdd, bare = false }) {
  return (
    <section aria-labelledby="also-h" data-pz-id="path.also" className={`flex flex-col gap-2 ${bare ? '' : 'border-t border-line pt-4'}`}>
      {/* Always open (user, 2026-12-03): what you can add is never folded away. */}
      <h3 id="also-h" className="pz-panel-heading text-h3 text-heading">Select additional outputs<span className="ml-2 text-body font-normal text-ink">(Optional)</span></h3>
      <div className="flex flex-col gap-3">
          <ul className="grid gap-x-4 gap-y-1 pg-sm:grid-cols-2">
            {keys.map((k) => (
              <li key={k} className={`flex items-center justify-between gap-2 border-b border-line px-2 py-1 transition-colors duration-200 ease-out-soft ${outputOf(k).ready === false ? '' : 'hover:bg-primary-tint'}`}>
                <span className="text-body text-ink">{outputOf(k).name}</span>
                {/* Not built yet: "Coming later" where Add would be (user, 2026-12-03). */}
                {outputOf(k).ready === false
                  ? <span className="px-3 text-caption text-ink-soft">Coming later</span>
                  : <Button pzId="path.also.add" size="sm" variant="tertiary" onClick={() => onAdd(k)} aria-label={`Add ${outputOf(k).name}`}>Add</Button>}
              </li>
            ))}
          </ul>
      </div>
    </section>
  )
}

/**
 * "Ask Copilot to recommend" (CP-4): Copilot reads what you wrote and your
 * answers and proposes outputs; code checks them against the catalog and the
 * path builder adds what they need. It only fills the picker: you change it
 * or Undo, and nothing runs until you start (or Save the path).
 */
function CopilotRecommend({ context, ask, onApply }) {
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState(null)
  const ctrl = useRef(null)
  async function go() {
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    setBusy(true); setSaid(null)
    const r = await ask(context, { signal: c.signal })
    if (ctrl.current !== c) return
    setBusy(false)
    if (r?.stopped) { setSaid('Stopped. Your outputs are as they were.'); return }
    const names = r.outputs.map((k) => outputOf(k).name).join(', ')
    onApply([...r.outputs], r.by === 'copilot' ? `.0 suggests: ${names}. Why: ${r.why}` : `${r.note} ${r.why} Suggested: ${names}.`)
  }
  return (
    <div data-pz-id="path.copilot" className="flex flex-col gap-2 rounded-md border border-copilot bg-copilot-tint p-3">
      <p className="text-caption text-ink-soft">.0 reads what you wrote and your answers, on this computer, and fills in the outputs. You can change them or Undo before you start.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button pzId="path.copilot.recommend" size="sm" variant="agent" disabled={busy} onClick={go}>{busy ? '.0 is reading…' : 'Ask .0 to recommend'}</Button>
        {busy && <Button pzId="path.copilot.stop" size="sm" variant="tertiary" onClick={() => { ctrl.current?.abort(); ctrl.current = null; setBusy(false); setSaid('Stopped. Your outputs are as they were.') }}>Stop</Button>}
      </div>
      {said && <p role="status" className="text-caption text-ink-soft">{said}</p>}
    </div>
  )
}

/**
 * Your templates (CP-18): save the path you have as a template, use one as a
 * preset, delete one, and share them as a file. Kept in this browser.
 */
function Templates({ selection, order, settings, onUse }) {
  const [list, setList] = useState(() => loadTemplates())
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [said, setSaid] = useState(null)
  const [error, setError] = useState(null)
  const file = useRef(null)
  const refresh = () => setList(loadTemplates())

  function save() {
    const r = saveTemplate({ name, selection, order, settings })
    if (r.error) { setError(r.error); return }
    setError(null); setNaming(false); setName(''); refresh()
    setSaid(r.replaced ? `Template “${r.template.name}” updated.` : `Saved as “${r.template.name}”. It is listed here next time.`)
  }
  function download() {
    const url = URL.createObjectURL(new Blob([exportTemplates()], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url; a.download = 'pointzero-path-templates.json'
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    setSaid(`Exported ${list.length} ${list.length === 1 ? 'template' : 'templates'} to pointzero-path-templates.json.`)
  }
  async function upload(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    const r = importTemplates(await f.text())
    refresh()
    if (r.error) { setError(r.error); setSaid(null); return }
    setError(null)
    setSaid(`Imported ${r.added} ${r.added === 1 ? 'template' : 'templates'}${r.skipped ? `; ${r.skipped} skipped (a name you already use, or not valid)` : ''}.`)
  }

  const buttons = (
    <div className="flex flex-wrap gap-2">
      <Button pzId="path.template.save" size="sm" variant="secondary" disabled={!selection.length} onClick={() => { setSaid(null); setNaming(true) }}>Save this path as a template</Button>
      <Button pzId="path.template.export" size="sm" variant="tertiary" disabled={!list.length} onClick={download}>Export templates</Button>
      <Button pzId="path.template.import" size="sm" variant="tertiary" onClick={() => file.current?.click()}>Import templates</Button>
      <input ref={file} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={upload} data-pz-id="path.template.import" data-pz-entity-id="file" data-testid="template-file" />
    </div>
  )

  return (
    <section aria-labelledby="templates-h" data-pz-id="path.templates" className="flex flex-col gap-2">
      <h3 id="templates-h" className="pz-panel-heading text-h3 text-heading">Your templates</h3>
      <p className="text-caption text-ink-soft">Paths you saved. They hold outputs, order and depth, never project text, and stay in this browser.</p>
      {list.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {list.map((t) => {
            const on = same(selection, t.selection.map((s) => s.key))
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-2">
                <button type="button" data-pz-id="path.template.use" data-pz-entity-id={t.id} aria-pressed={on} onClick={() => onUse(t)}
                  className={`flex min-w-0 flex-1 items-start gap-3 rounded-md border px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${on ? 'border-2 border-primary bg-primary-tint' : 'border-line bg-page hover:border-primary'}`}>
                  <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border ${on ? 'border-primary bg-primary text-page' : 'border-ink-muted bg-page'}`}>{on && <Check size={14} strokeWidth={2} />}</span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-body font-semibold text-ink">{t.name}{on && <span className="ml-2 text-caption font-semibold text-primary">Selected</span>}</span>
                    <span className="text-caption text-ink-soft">{t.selection.map((s) => outputOf(s.key).name).join(', ')}</span>
                  </span>
                </button>
                <Button pzId="path.template.delete" data-pz-entity-id={t.id} size="sm" variant="tertiary" aria-label={`Delete template ${t.name}`}
                  onClick={() => { deleteTemplate(t.id); refresh(); setSaid(`Deleted “${t.name}”.`) }}>Delete</Button>
              </li>
            )
          })}
        </ul>
      ) : !naming && (
        // Never a dead end (user, 2026-12-09): the empty list offers the steps that fill it.
        <EmptyState icon={Bookmark} title="No templates yet" action={buttons}>
          Save the path you have as a template to reuse it on your next project, or import a file someone shared with you.
        </EmptyState>
      )}
      {naming ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[14rem] flex-1">
            <TextField pzId="path.template.name" label="Template name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Example: My client prep path" error={error ?? undefined} />
          </div>
          <Button pzId="path.template.save-confirm" size="sm" variant="secondary" onClick={save}>Save template</Button>
          <Button pzId="path.template.cancel" size="sm" variant="tertiary" onClick={() => { setNaming(false); setError(null) }}>Cancel</Button>
        </div>
      ) : list.length > 0 && buttons}
      {said && <p role="status" className="text-caption text-ink-soft">{said}</p>}
      {error && !naming && <p role="alert" className="text-caption text-ink-soft">{error}</p>}
    </section>
  )
}

/**
 * "How much time do you have?" A box picks the shortest useful path that fits (CP-20).
 * `answered`: you already said on the questions, so it shows your answer to change, not the question again.
 */
function TimeBoxChoice({ value, onChange, answered = false }) {
  const title = answered ? 'Your time (you can change it)' : 'How much time do you have?'
  // Entity ids are the minutes, or "none" for No limit, as before.
  const key = (v) => String(v ?? 'none')
  return (
    // The wrapper keeps the group's own anchor and the question beside the boxes.
    <div data-pz-id="path.timebox" className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span aria-hidden="true" className="text-body font-medium text-ink">{title}</span>
      <RadioCards pzId="path.timebox" legend={title} hideLegend look="compact" value={key(value)}
        onChange={(v) => onChange(TIME_BOXES.find((t) => key(t.value) === v)?.value ?? null)}
        options={TIME_BOXES.map((t) => {
          const on = value === t.value
          return { value: key(t.value), label: <span title={t.text}>{t.label}{on && <span className="ml-1.5 text-primary">Selected</span>}</span> }
        })} />
    </div>
  )
}

/**
 * Depth, one option a line with what it means (user, 2026-12-03): one choice
 * of three, so round radio marks, as on the start questions.
 */
function DepthChoice({ output, value, onChange, disabled }) {
  return (
    <div className="flex flex-col gap-2">
      <p aria-hidden="true" className="text-body font-semibold text-heading">Depth</p>
      {/* The wrapper keeps the group's own anchor; the cards stay one a line. */}
      <div data-pz-id="path.step.depth">
        <RadioCards pzId="path.step.depth" legend={`Depth: ${output}`} hideLegend columns={1}
          value={value} onChange={onChange} disabled={disabled}
          options={DEPTHS.map((d) => ({
            value: d.key,
            label: <>{d.label}{value === d.key && <span className="ml-2 text-caption font-semibold text-primary">Selected</span>}</>,
            description: d.text,
          }))} />
      </div>
    </div>
  )
}

function Picker({ path, selection, recommended, onToggle, onApply, onExample, templates = null, copilot = null }) {
  const [q, setQ] = useState('')
  const found = new Set(searchCatalog(q).map((o) => o.key))
  const inPath = new Map(path.steps.map((s) => [s.key, s]))
  const presets = [
    { key: 'recommend', name: 'Recommend for me', text: `From your answers: ${recommended.from}.`, outputs: recommended.outputs },
    ...PRESETS,
  ]
  return (
    <div data-pz-id="path.picker" className="flex flex-col gap-5">
      <section aria-labelledby="presets-h" className="flex flex-col gap-2">
        <h3 id="presets-h" className="pz-panel-heading text-h3 text-heading">Start from a preset</h3>
        <p className="text-caption text-ink-soft">A preset replaces your choice; you can change it after, and Undo puts back what you had.</p>
        <div className="grid gap-2 pg-sm:grid-cols-2">
          {presets.map((p) => {
            const on = same(selection, p.outputs)
            return (
              <button key={p.key} type="button" data-pz-id="path.preset" aria-pressed={on} onClick={() => onApply([...p.outputs], `Your outputs now match ${p.name}.`)}
                className={`flex items-start gap-3 rounded-md border px-3 py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${on ? 'border-2 border-primary bg-primary-tint' : 'border-line bg-page hover:border-primary'}`}>
                <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border ${on ? 'border-primary bg-primary text-page' : 'border-ink-muted bg-page'}`}>{on && <Check size={14} strokeWidth={2} />}</span>
                <span className="flex flex-col">
                  <span className="text-body font-semibold text-ink">{p.name}{on && <span className="ml-2 text-caption font-semibold text-primary">Selected</span>}</span>
                  <span className="text-caption text-ink-soft">{p.text}</span>
                </span>
              </button>
            )
          })}
        </div>
        {copilot}
      </section>

      {templates}

      <TextField pzId="path.picker.search" label="Search outputs" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Example: empathy, interview, verdict" hint={q ? `${found.size} of ${CATALOG.length} outputs match.` : undefined} />

      {q.trim() && found.size === 0 && (
        <EmptyState icon={SearchX} title="No outputs match"
          action={<Button pzId="path.picker.search.clear" variant="secondary" size="sm" icon={X} onClick={() => setQ('')}>Clear search</Button>}>
          No output name or description has “{q.trim()}” in it. Clear the search to see all {CATALOG.length} outputs, or try a shorter word.
        </EmptyState>
      )}

      {GROUPS.map((g) => {
        const items = CATALOG.filter((o) => o.group === g.key && found.has(o.key))
        if (!items.length) return null
        return (
          <section key={g.key} aria-labelledby={`grp-${g.key}`} className="flex flex-col gap-2">
            <h3 id={`grp-${g.key}`} className="pz-panel-heading text-h3 text-heading">{g.title}</h3>
            <ul className="grid gap-3 pg-sm:grid-cols-2">
              {items.map((o) => {
                const step = inPath.get(o.key)
                const chosen = keysOf(selection).includes(o.key)
                const on = !!step
                const state = chosen ? 'Selected' : step ? `In your path: ${step.reason}` : null
                return (
                  <li key={o.key} data-pz-id="path.output" data-output={o.key}
                    className={`flex flex-col gap-2 rounded-md border p-3 transition-[background-color,border-color,box-shadow] duration-200 ease-out-soft hover:shadow-card ${on ? 'border-2 border-primary bg-primary-tint' : 'border-transparent bg-page/35 hover:border-primary hover:bg-page/70'}`}>
                    <label className="flex cursor-pointer items-start gap-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
                      <input type="checkbox" checked={on} onChange={() => onToggle(o.key)} data-pz-id="path.output.toggle" data-pz-entity-id={o.key} className="sr-only" />
                      <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border ${on ? 'border-primary bg-primary text-page' : 'border-ink-muted bg-page'}`}>{on && <Check size={14} strokeWidth={2} />}</span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-body font-semibold text-ink">{o.name}</span>
                        {state && <span className="text-caption font-semibold text-primary">{state}</span>}
                        <span className="text-caption text-ink-soft">{o.description}</span>
                      </span>
                    </label>
                    <div aria-hidden="true" className="pointer-events-none rounded-sm border border-line bg-canvas p-2">
                      <SampleView outputKey={o.key} compact />
                    </div>
                    <p className="text-caption text-ink-soft"><span className="font-semibold">Good for:</span> {o.goodFor}</p>
                    <p className="text-caption text-ink-soft">
                      About {o.minutes} min{o.needs.length ? `. Needs: ${o.needs.map((n) => outputOf(n).name).join(', ')}` : '. Needs nothing first'}.
                      {o.ready === false && ' Coming later: listed so you can plan.'}
                    </p>
                    <Button pzId="path.output.example" size="sm" variant="tertiary" className="self-start" onClick={() => onExample(o.key)} aria-label={`See an example: ${o.name}`}>See an example</Button>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

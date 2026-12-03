// src/pointzero/views/path/PathScreen.jsx — "Your path" and the output picker
// (One Start, Curated Path update §3.3, §3.4; CP-3, CP-4, CP-6, CP-7, CP-9,
// CP-11, CP-21; phase P3).
//
// Your path: the ordered steps the path builder computed (pathBuilder.js;
// code decides dependencies, order and estimates, never the model), each
// with its time, "Why this?", why it was added, depth (Quick, Standard,
// Deep), Skip for now, Move up / Move down where nothing depends on the
// other, and Remove. Removing an output others need says what else goes and
// asks first. Everything not in the path is under "Also available".
//
// Edit path opens the picker: presets and "Recommend for me" at the top,
// search, and every catalog output as a card with a preview, its time, what
// it needs and what it is good for. A chosen card has a check and the word
// "Selected"; one added for another output says "In your path" and why.
//
// State lives with the caller: `selection` (the output keys you chose),
// `order` (your preferred order) and `settings` ({ key: { depth, skip } }).

import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Check, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { TextField } from '../../design/components/Field.jsx'
import { CATALOG, DEPTHS, GROUPS, PRESETS, outputOf, searchCatalog } from '../../core/outputs.js'
import { addOutput, buildPath, estimateText, moveStep, removalEffect, removeOutput } from '../../core/pathBuilder.js'
import { ExampleDialog, SampleView } from './OutputSample.jsx'

const VISIBLE = 8
const LABEL = { ai: 'AI', hypothesis: 'Hypothesis' }
const same = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join()

export default function PathScreen({ selection, onSelection, order, onOrder, settings, onSettings, recommended, typeTag = null, actions = null, item = null }) {
  const [view, setView] = useState('path')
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

  return (
    <div data-pz-id="path.screen" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-h2 tracking-[-0.01em] text-ink">{view === 'path' ? 'Your path' : 'Choose your outputs'}</h2>
        <p className="text-body text-ink" aria-live="polite">
          {path.totals.steps} {path.totals.steps === 1 ? 'step' : 'steps'}, {estimateText(path.totals)}.{' '}
          {path.verdict ? 'Ends in a verdict computed by PointZero.' : 'No verdict: add the Idea scorecard and verdict if you want one.'}
        </p>
      </div>
      {typeTag}

      {note && (
        <p role="status" className="flex flex-wrap items-center gap-2 text-caption text-ink">
          {note.text}
          {note.undo && <Button pzId="path.undo" size="sm" variant="tertiary" onClick={note.undo}>Undo</Button>}
        </p>
      )}

      {view === 'path'
        ? <Steps path={path} onRemove={remove} onSet={setFor} order={order} onOrder={onOrder} onExample={setExample} />
        : <Picker path={path} selection={selection} recommended={recommended} onToggle={toggle} onApply={apply} onExample={setExample} />}

      {view === 'path' && path.alsoAvailable.length > 0 && (
        <section aria-labelledby="also-h" data-pz-id="path.also" className="flex flex-col gap-2 border-t border-line pt-4">
          <h3 id="also-h" className="text-h3 font-semibold text-ink">Also available</h3>
          <p className="text-caption text-ink">Everything else PointZero can make. Nothing is hidden; add any of them.</p>
          <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            {path.alsoAvailable.map((k) => (
              <li key={k} className="flex items-center justify-between gap-2 border-b border-line py-1">
                <span className="text-body text-ink">{outputOf(k).name}{outputOf(k).ready === false && <span className="text-caption"> (coming later)</span>}</span>
                <Button pzId="path.also.add" size="sm" variant="tertiary" onClick={() => toggle(k)} aria-label={`Add ${outputOf(k).name}`}>Add</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <Button pzId="path.edit" variant="secondary" onClick={() => setView(view === 'path' ? 'picker' : 'path')}>
          {view === 'path' ? 'Edit path' : 'Done: back to your path'}
        </Button>
        {actions}
      </div>

      {example && <ExampleDialog outputKey={example} onClose={() => setExample(null)} />}
      {confirm && (
        <Dialog open pzId="path.remove" title={`Remove ${outputOf(confirm.key).name}?`} description={confirm.text} onClose={() => setConfirm(null)}
          close={<Button pzId="path.remove.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={() => setConfirm(null)} />}>
          <div className="flex flex-wrap justify-end gap-3">
            <Button pzId="path.remove.cancel" variant="tertiary" onClick={() => setConfirm(null)}>Keep them</Button>
            <Button pzId="path.remove.confirm" variant="primary" onClick={() => { apply(removeOutput(selection, confirm.key, { confirmed: true }), confirm.text.replace(/^Removing/, 'Removed').replace(/, which needs? it\.$/, '.')); setConfirm(null) }}>Remove them</Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

function Steps({ path, onRemove, onSet, onOrder, onExample }) {
  const [all, setAll] = useState(false)
  const [moveError, setMoveError] = useState(null)   // { key, text }
  const shown = all ? path.steps : path.steps.slice(0, VISIBLE)
  const move = (key, by) => {
    const m = moveStep(path, key, by)
    if (m.error) setMoveError({ key, text: m.error })
    else { setMoveError(null); onOrder(m.order) }
  }
  if (!path.steps.length) return <p className="text-body text-ink">Your path is empty. Use Edit path or Also available to add outputs.</p>
  return (
    <div className="flex flex-col gap-3">
      <ol data-pz-id="path.steps" className="flex flex-col gap-3">
        {shown.map((s, i) => (
          <li key={s.key} data-pz-id="path.step" data-step={s.key} className={`flex flex-col gap-2 rounded-md border px-4 py-3 ${s.skip ? 'border-dashed border-ink-muted bg-subtle' : 'border-line bg-page'}`}>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-brand text-h3 font-semibold tabular-nums text-primary">{s.n}</span>
              <h3 className="text-h3 font-semibold text-ink">{s.name}</h3>
              <span className="text-caption text-ink">{s.skip ? 'Skipped for now' : `about ${s.minutes} min, ${s.runs} model ${s.runs === 1 ? 'run' : 'runs'}`}</span>
              {s.labels.map((l) => <span key={l} className="rounded-sm border border-line bg-subtle px-1.5 text-caption text-ink">{LABEL[l]}</span>)}
            </div>
            <p className="text-body text-ink"><span className="font-semibold">Why this?</span> {s.why}</p>
            {s.autoAdded && <p className="text-caption text-ink"><span className="font-semibold">Added for you:</span> {s.reason}</p>}
            {s.blockedBy.length > 0 && <p className="text-caption text-ink">Needs {s.blockedBy.join(' and ')}, which you skipped; it will run on what exists.</p>}
            {s.warning && <p role="note" className="rounded-sm border border-park-accent bg-provisional-tint px-2 py-1 text-caption text-ink">{s.warning}</p>}
            {!s.ready && <p role="note" className="rounded-sm border border-park-accent bg-provisional-tint px-2 py-1 text-caption text-ink">Not built yet. It is listed so you can plan; it will not run yet.</p>}
            <DepthChoice name={`depth-${s.key}`} output={s.name} value={s.depth} onChange={(d) => onSet(s.key, { depth: d })} disabled={s.skip} />
            <div className="flex flex-wrap items-center gap-2">
              <Button pzId="path.step.example" size="sm" variant="tertiary" onClick={() => onExample(s.key)} aria-label={`See an example: ${s.name}`}>See an example</Button>
              <Button pzId="path.step.skip" size="sm" variant="tertiary" aria-pressed={s.skip} onClick={() => onSet(s.key, { skip: !s.skip })} aria-label={`${s.skip ? 'Include' : 'Skip for now'}: ${s.name}`}>{s.skip ? 'Include again' : 'Skip for now'}</Button>
              <Button pzId="path.step.up" size="sm" variant="tertiary" icon={ArrowUp} disabled={i === 0} onClick={() => move(s.key, -1)} aria-label={`Move up: ${s.name}`}>Move up</Button>
              <Button pzId="path.step.down" size="sm" variant="tertiary" icon={ArrowDown} disabled={i === path.steps.length - 1} onClick={() => move(s.key, 1)} aria-label={`Move down: ${s.name}`}>Move down</Button>
              <Button pzId="path.step.remove" size="sm" variant="tertiary" onClick={() => onRemove(s.key)} aria-label={`Remove: ${s.name}`}>Remove</Button>
            </div>
            {moveError?.key === s.key && <p role="status" className="text-caption text-ink">{moveError.text}</p>}
          </li>
        ))}
      </ol>
      {path.steps.length > VISIBLE && (
        <Button pzId="path.steps.all" variant="tertiary" onClick={() => setAll((a) => !a)}>
          {all ? `Show the first ${VISIBLE} steps` : `Show all ${path.steps.length} steps`}
        </Button>
      )}
    </div>
  )
}

/** Quick, Standard, Deep: radio cards with a check and a one-line description (UX §5). */
function DepthChoice({ name, output, value, onChange, disabled }) {
  return (
    <div role="radiogroup" aria-label={`Depth: ${output}`} data-pz-id="path.step.depth" className="grid gap-2 sm:grid-cols-3">
      {DEPTHS.map((d) => {
        const on = value === d.key
        return (
          <label key={d.key} className={`flex cursor-pointer items-start gap-2 rounded-sm border px-2.5 py-1.5 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${on ? 'border-2 border-primary bg-primary-tint' : 'border-line bg-page hover:border-primary'} ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}>
            <input type="radio" name={name} value={d.key} checked={on} disabled={disabled} onChange={() => onChange(d.key)} className="sr-only" />
            <span aria-hidden="true" className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border ${on ? 'border-primary bg-primary text-page' : 'border-ink-muted bg-page'}`}>{on && <Check size={12} strokeWidth={2} />}</span>
            <span className="flex flex-col">
              <span className="text-caption font-semibold text-ink">{d.label}{on && <span className="ml-1 text-primary">Selected</span>}</span>
              <span className="text-caption text-ink">{d.text}</span>
            </span>
          </label>
        )
      })}
    </div>
  )
}

function Picker({ path, selection, recommended, onToggle, onApply, onExample }) {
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
        <h3 id="presets-h" className="text-h3 font-semibold text-ink">Start from a preset</h3>
        <p className="text-caption text-ink">A preset replaces your choice; you can change it after, and Undo puts back what you had.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {presets.map((p) => {
            const on = same(selection, p.outputs)
            return (
              <button key={p.key} type="button" data-pz-id="path.preset" aria-pressed={on} onClick={() => onApply([...p.outputs], `Your outputs now match ${p.name}.`)}
                className={`flex items-start gap-3 rounded-md border px-3 py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${on ? 'border-2 border-primary bg-primary-tint' : 'border-line bg-page hover:border-primary'}`}>
                <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border ${on ? 'border-primary bg-primary text-page' : 'border-ink-muted bg-page'}`}>{on && <Check size={14} strokeWidth={2} />}</span>
                <span className="flex flex-col">
                  <span className="text-body font-semibold text-ink">{p.name}{on && <span className="ml-2 text-caption font-semibold text-primary">Selected</span>}</span>
                  <span className="text-caption text-ink">{p.text}</span>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <TextField pzId="path.picker.search" label="Search outputs" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Example: empathy, interview, verdict" hint={q ? `${found.size} of ${CATALOG.length} outputs match.` : undefined} />

      {GROUPS.map((g) => {
        const items = CATALOG.filter((o) => o.group === g.key && found.has(o.key))
        if (!items.length) return null
        return (
          <section key={g.key} aria-labelledby={`grp-${g.key}`} className="flex flex-col gap-2">
            <h3 id={`grp-${g.key}`} className="text-h3 font-semibold text-ink">{g.title}</h3>
            <ul className="grid gap-3 sm:grid-cols-2">
              {items.map((o) => {
                const step = inPath.get(o.key)
                const chosen = selection.includes(o.key)
                const on = !!step
                const state = chosen ? 'Selected' : step ? `In your path: ${step.reason}` : null
                return (
                  <li key={o.key} data-pz-id="path.output" data-output={o.key}
                    className={`flex flex-col gap-2 rounded-md border p-3 ${on ? 'border-2 border-primary bg-primary-tint' : 'border-line bg-page'}`}>
                    <label className="flex cursor-pointer items-start gap-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
                      <input type="checkbox" checked={on} onChange={() => onToggle(o.key)} className="sr-only" />
                      <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border ${on ? 'border-primary bg-primary text-page' : 'border-ink-muted bg-page'}`}>{on && <Check size={14} strokeWidth={2} />}</span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-body font-semibold text-ink">{o.name}</span>
                        {state && <span className="text-caption font-semibold text-primary">{state}</span>}
                        <span className="text-caption text-ink">{o.description}</span>
                      </span>
                    </label>
                    <div aria-hidden="true" className="pointer-events-none max-h-[84px] overflow-hidden rounded-sm border border-line bg-canvas p-2">
                      <SampleView outputKey={o.key} compact />
                    </div>
                    <p className="text-caption text-ink"><span className="font-semibold">Good for:</span> {o.goodFor}</p>
                    <p className="text-caption text-ink">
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

// src/pointzero/views/design-system/demos/UtilityDemos.jsx — live examples for
// the Utility group: the small parts every other component is made of.
// Fake data only.

import { useState } from 'react'
import { Search, Trash2, Sparkles, FileText, Plus, X, Pencil, Info } from 'lucide-react'
import Button from '../../../design/components/Button.jsx'
import { Checkbox, TextField } from '../../../design/components/Field.jsx'
import { Dialog } from '../../../design/components/Dialog.jsx'
import { Stage, Cell } from '../Entry.jsx'

const SOURCES = ['Clinic survey, March', 'Front desk interview', 'Booking export, Q3', 'Insurer guidelines', 'Patient forum thread', 'Competitor price list', 'Owner interview', 'Missed-call log', 'Staff rota', 'Google reviews', 'Physio association report', 'Waiting room count']

export function ScrollbarDemo() {
  return (
    <Stage label="Thin, quiet until you point at it">
      <div className="grid gap-6 md:grid-cols-2">
        <Cell caption="With the class: a thin grey thumb, darker on hover">
          <div role="region" aria-label="Sources, scrolling example" tabIndex={0} data-pz-id="ds.demo" data-pz-entity-id="scroll-thin"
            className="pz-scroll h-48 w-72 overflow-y-auto rounded-md border border-line bg-page focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            <ul className="flex flex-col">{SOURCES.map((s) => <li key={s} className="border-b border-line px-4 py-2 text-body text-ink last:border-b-0">{s}</li>)}</ul>
          </div>
        </Cell>
        <Cell caption="Without it: the browser's own, heavier bar">
          <div role="region" aria-label="Sources, default scrollbar example" tabIndex={0} data-pz-id="ds.demo" data-pz-entity-id="scroll-default"
            className="h-48 w-72 overflow-y-auto rounded-md border border-line bg-page focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            <ul className="flex flex-col">{SOURCES.map((s) => <li key={s} className="border-b border-line px-4 py-2 text-body text-ink last:border-b-0">{s}</li>)}</ul>
          </div>
        </Cell>
      </div>
    </Stage>
  )
}

const ICONS = [['Search', Search], ['Edit', Pencil], ['Add', Plus], ['Delete', Trash2], ['File', FileText], ['Agent .0', Sparkles]]

export function IconDemo() {
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Two sizes, one stroke (1.5)">
        <div className="flex flex-col gap-5">
          <Cell caption="16 px: beside 14 and 16 px text, in buttons and chips">
            <div className="flex flex-wrap gap-5 text-ink">{ICONS.map(([n, I]) => <span key={n} className="inline-flex items-center gap-1.5 text-caption font-normal"><I size={16} strokeWidth={1.5} aria-hidden="true" />{n}</span>)}</div>
          </Cell>
          <Cell caption="20 px: on its own, in messages and lists">
            <div className="flex flex-wrap gap-5 text-ink">{ICONS.map(([n, I]) => <I key={n} size={20} strokeWidth={1.5} aria-hidden="true" />)}</div>
          </Cell>
        </div>
      </Stage>
      <Stage label="Beside text, and on its own">
        <div className="flex flex-wrap items-start gap-x-8 gap-y-5">
          <Cell caption="Beside text: hidden from screen readers"><Button pzId="ds.demo" data-pz-entity-id="icon-text" variant="secondary" size="inner" icon={Plus}>Add a source</Button></Cell>
          <Cell caption="On its own: the button carries the name"><Button pzId="ds.demo" data-pz-entity-id="icon-only" variant="secondary" size="icon" aria-label="Delete source" title="Delete source"><Trash2 size={16} strokeWidth={1.5} aria-hidden="true" /></Button></Cell>
          <Cell caption="Meaning, with words: never the icon alone"><span className="inline-flex items-center gap-1.5 text-body text-ink"><Info size={20} strokeWidth={1.5} aria-hidden="true" className="text-info" />Scores update as you add evidence</span></Cell>
        </div>
      </Stage>
    </div>
  )
}

const CONTROL_CLASSES = [
  ['Hit area', 'min-h-8 (32 px); 40 or 48 px where there is room'],
  ['Focus ring', 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'],
  ['Disabled', 'disabled:cursor-not-allowed disabled:text-ink-muted disabled:border-line'],
  ['Motion', 'transition-colors duration-150 ease-out-soft motion-reduce:transition-none'],
]

export function ControlDemo() {
  return (
    <div className="flex flex-col gap-4">
      <Stage label="What every control shares">
        <div className="flex flex-wrap items-start gap-x-8 gap-y-6">
          <Cell caption="Hit area: 32 px, even for a 16 px icon">
            <span className="relative inline-flex">
              <Button pzId="ds.demo" data-pz-entity-id="control-hit" variant="tertiary" size="icon" aria-label="Edit"><Pencil size={16} strokeWidth={1.5} aria-hidden="true" /></Button>
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 border border-dashed border-agent" />
            </span>
          </Cell>
          <Cell caption="Focus visible: 2 px ring, 2 px away"><Button pzId="ds.demo" data-pz-entity-id="control-focus" variant="secondary" size="inner" className="outline-2 outline-offset-2 outline-focus">Edit path</Button></Cell>
          <Cell caption="Disabled: muted, not clickable, with the reason beside it">
            <span className="flex flex-col gap-1">
              <Button pzId="ds.demo" data-pz-entity-id="control-disabled" variant="secondary" size="inner" disabled>Score ideas</Button>
              <span className="text-caption font-normal text-ink-soft">Add a hypothesis first.</span>
            </span>
          </Cell>
        </div>
      </Stage>
      <Stage label="The classes, for a control the library does not have yet">
        <table className="w-full border-collapse text-left text-caption font-normal text-ink">
          <tbody>
            {CONTROL_CLASSES.map(([k, v]) => (
              <tr key={k} className="border-b border-line last:border-b-0">
                <th scope="row" className="w-36 py-2 pr-4 align-top font-semibold text-heading">{k}</th>
                <td className="py-2"><code>{v}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Stage>
    </div>
  )
}

export function VisuallyHiddenDemo() {
  const [reveal, setReveal] = useState(false)
  const hidden = reveal ? 'border border-dashed border-agent px-1 text-agent' : 'sr-only'
  return (
    <Stage>
      <Checkbox pzId="ds.demo" data-pz-entity-id="sr-reveal" label="Show the text only screen readers hear" checked={reveal} onChange={(e) => setReveal(e.target.checked)} />
      <div className="mt-5 flex flex-wrap items-start gap-x-8 gap-y-5">
        <Cell caption="A count after a search">
          <p className="text-body text-ink">Results for "price" <span className={hidden}>6 results found</span></p>
        </Cell>
        <Cell caption="An outside link">
          <span className="text-body font-semibold text-primary underline underline-offset-4">Physio association report<span className={hidden}> (opens in a new tab)</span></span>
        </Cell>
        <Cell caption="A status word before a message">
          <p className="text-body text-ink"><span className={hidden}>Error: </span>The price is missing</p>
        </Cell>
      </div>
    </Stage>
  )
}

export function FocusTrapDemo() {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('Harbourline Physio')
  const close = () => setOpen(false)
  return (
    <Stage>
      <div className="flex flex-col items-start gap-2">
        <Button pzId="ds.demo" data-pz-entity-id="trap-open" variant="secondary" size="inner" icon={Pencil} onClick={() => setOpen(true)}>Rename the project</Button>
        <p className="max-w-[60ch] text-caption font-normal text-ink-soft">Open it, then press Tab: focus goes round the dialog's controls and never behind it. Escape closes it and focus comes back to this button.</p>
      </div>
      <Dialog
        open={open}
        title="Rename the project"
        description="The new name shows on the project card and in exports."
        onClose={close}
        pzId="ds.demo"
        close={<Button pzId="ds.demo" data-pz-entity-id="trap-close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}
        footer={(
          <>
            <Button pzId="ds.demo" data-pz-entity-id="trap-cancel" variant="secondary" size="inner" onClick={close}>Cancel</Button>
            <Button pzId="ds.demo" data-pz-entity-id="trap-save" variant="primary" size="inner" onClick={close}>Save name</Button>
          </>
        )}
      >
        <TextField pzId="ds.demo" data-pz-entity-id="trap-name" label="Project name" value={name} onChange={(e) => setName(e.target.value)} />
      </Dialog>
    </Stage>
  )
}

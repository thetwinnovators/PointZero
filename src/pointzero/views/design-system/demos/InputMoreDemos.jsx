// src/pointzero/views/design-system/demos/InputMoreDemos.jsx — live examples for the rest of
// the Text input group (phase 5): Textarea, Password, Input stepper, Form field, Combo box,
// Multi-select, Listbox and Tag input. Fake values only; the "key" in the Password example
// is built from obviously fake parts and is never a real one.

import { useState } from 'react'
import { TextField, TextArea, SelectField } from '../../../design/components/Field.jsx'
import { PasswordField } from '../../../design/components/PasswordField.jsx'
import { NumberStepper } from '../../../design/components/NumberStepper.jsx'
import { ComboBox } from '../../../design/components/ComboBox.jsx'
import { MultiSelect } from '../../../design/components/MultiSelect.jsx'
import { Listbox } from '../../../design/components/Listbox.jsx'
import { TagInput } from '../../../design/components/TagInput.jsx'
import { Stage } from '../Entry.jsx'

const FAKE_KEY = 'sk-' + 'demo-' + '0000-' + '0000'
const MAX_NOTE = 280

export function TextareaDemo() {
  const [note, setNote] = useState('Front desk staff spend most mornings moving bookings by phone.')
  const [long, setLong] = useState('')
  const [why, setWhy] = useState('Because')
  const short = why.trim().length < 20
  return (
    <Stage label="States">
      <div className="grid gap-6 pg-md:grid-cols-2">
        <TextArea pzId="ds.demo" data-pz-entity-id="textarea-counter" label="What you heard" rows={3} value={note} onChange={(e) => setNote(e.target.value.slice(0, MAX_NOTE))} maxLength={MAX_NOTE} counter={`${note.length} of ${MAX_NOTE}`} hint="Three rows or more: the Dictate button sits inside the box." />
        <TextArea pzId="ds.demo" data-pz-entity-id="textarea-empty" label="Notes for the team" rows={3} value={long} onChange={(e) => setLong(e.target.value)} placeholder="For example, who to ask next" hint="Empty: white with the usual edge." />
        <TextArea pzId="ds.demo" data-pz-entity-id="textarea-error" label="Why this matters" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} required error={short ? 'Write at least 20 characters, so the reason makes sense on its own.' : null} />
        <TextArea pzId="ds.demo" data-pz-entity-id="textarea-ai" label="Problem statement" rows={2} value="Clinics lose about one booking in ten to no-shows, and staff learn of it too late to refill the slot." onChange={() => {}} aiFilled hint="AI-filled: the pill says to check it." />
        <TextArea pzId="ds.demo" data-pz-entity-id="textarea-focus" label="Focus visible" rows={2} value="The focus ring, shown here without focus." onChange={() => {}} className="outline-2 outline-offset-0 outline-focus" />
        <TextArea pzId="ds.demo" data-pz-entity-id="textarea-disabled" label="Client's summary" rows={2} value="Locked while .0 drafts the proposal." disabled hint="Disabled: you cannot change or select it." />
        <TextArea pzId="ds.demo" data-pz-entity-id="textarea-readonly" label="Interview transcript" rows={2} value="Owner: We fill most gaps by calling the waiting list." readOnly hint="Read only: you can select and copy it." />
      </div>
    </Stage>
  )
}

export function PasswordDemo() {
  const [key, setKey] = useState('')
  const [filled, setFilled] = useState(FAKE_KEY)
  const [bad, setBad] = useState('demo')
  return (
    <Stage label="States">
      <div className="grid gap-6 pg-md:grid-cols-2">
        <PasswordField pzId="ds.demo" data-pz-entity-id="password-empty" label="Image service key" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste your key" hint="Never filled in for you. Stays on this computer." />
        <PasswordField pzId="ds.demo" data-pz-entity-id="password-filled" label="Example key" value={filled} onChange={(e) => setFilled(e.target.value)} hint="A made-up key. Select the eye to show or hide it." />
        <PasswordField pzId="ds.demo" data-pz-entity-id="password-error" label="Access key" value={bad} onChange={(e) => setBad(e.target.value)} required error={bad.length < 12 ? 'This key is too short. Copy the whole key from the service and paste it again.' : null} />
        <PasswordField pzId="ds.demo" data-pz-entity-id="password-disabled" label="Team key" value="" onChange={() => {}} disabled placeholder="Set by your team" hint="Disabled: set by your team." />
      </div>
    </Stage>
  )
}

export function NumberStepperDemo() {
  const [days, setDays] = useState(30)
  const [cap, setCap] = useState(1)
  const [rate, setRate] = useState(0)
  const [empty, setEmpty] = useState('')
  return (
    <Stage label="States">
      <div className="grid gap-6 pg-md:grid-cols-2">
        <NumberStepper pzId="ds.demo" data-pz-entity-id="stepper-default" label="Valid for" unit="days" value={days} onChange={setDays} min={1} max={365} hint="From 1 to 365. Up and Down change it by 1, Page Up and Page Down by 10." />
        <NumberStepper pzId="ds.demo" data-pz-entity-id="stepper-min" label="Images a day, at most" value={cap} onChange={setCap} min={1} max={200} hint="At the lowest it can go: minus is off." />
        <NumberStepper pzId="ds.demo" data-pz-entity-id="stepper-error" label="Day rate" unit="$" value={rate} onChange={setRate} min={0} max={5000} step={50} required error={rate === 0 ? 'Add a day rate above 0, so the proposal can show a price.' : null} />
        <NumberStepper pzId="ds.demo" data-pz-entity-id="stepper-empty" label="Fresh for" unit="months" value={empty} onChange={setEmpty} min={1} max={240} hint="Empty until you type or press plus." />
        <NumberStepper pzId="ds.demo" data-pz-entity-id="stepper-disabled" label="Team size" value={4} onChange={() => {}} disabled hint="Disabled: comes from the client record." />
        <NumberStepper pzId="ds.demo" data-pz-entity-id="stepper-readonly" label="Interviews done" value={6} onChange={() => {}} readOnly hint="Read only: counted by PointZero." />
      </div>
    </Stage>
  )
}

const ANATOMY = [
  'Label above the box, semibold, linked to it. A star marks a required field.',
  'The control: a textbox, textarea, dropdown, password, stepper, combo box or tag input.',
  'A hint below, or an error in its place with an icon and the fix.',
  'A counter at the right, when there is a limit.',
]

export function FormFieldDemo() {
  const [title, setTitle] = useState('Fewer missed bookings')
  const [goal, setGoal] = useState('')
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Parts, top to bottom">
        <ol className="mb-6 flex list-decimal flex-col gap-1.5 pl-5 text-body text-ink">{ANATOMY.map((a) => <li key={a}>{a}</li>)}</ol>
        <div className="max-w-md">
          <TextField pzId="ds.demo" data-pz-entity-id="formfield-anatomy" label="Project title" required value={title} onChange={(e) => setTitle(e.target.value.slice(0, 60))} maxLength={60} hint="Shown on the project card and the proposal." counter={`${title.length} of 60`} />
        </div>
      </Stage>
      <Stage label="States">
        <div className="grid gap-6 pg-md:grid-cols-2">
          <TextField pzId="ds.demo" data-pz-entity-id="formfield-hint" label="Client name" value="" onChange={() => {}} placeholder="For example, Harbour Physio" hint="Hint: what to type, or why it is asked." />
          <SelectField pzId="ds.demo" data-pz-entity-id="formfield-error" label="Goal" value={goal} onChange={(e) => setGoal(e.target.value)} required error={goal ? null : 'Pick a goal, so PointZero knows which questions to ask first.'} options={[{ value: '', label: 'Choose a goal' }, { value: 'fewer', label: 'Fewer missed bookings' }, { value: 'faster', label: 'Faster check-in' }]} />
          <TextField pzId="ds.demo" data-pz-entity-id="formfield-focus" label="Focus visible" value="The focus ring, shown without focus" onChange={() => {}} className="outline-2 outline-offset-0 outline-focus" />
          <TextField pzId="ds.demo" data-pz-entity-id="formfield-ai" label="Main audience" value="Clinic owners" onChange={() => {}} aiFilled hint="AI-filled: check it before you rely on it." />
          <TextField pzId="ds.demo" data-pz-entity-id="formfield-disabled" label="Workspace" value="Demo workspace" disabled hint="Disabled: no edit and no copy." />
          <TextField pzId="ds.demo" data-pz-entity-id="formfield-readonly" label="Last saved" value="9 December 2026, 10:42" readOnly hint="Read only: select and copy." />
        </div>
      </Stage>
    </div>
  )
}

const MODELS = [
  { value: 'local-small', label: 'Local small model', note: 'On this computer' },
  { value: 'local-large', label: 'Local large model', note: 'On this computer, slower' },
  { value: 'local-vision', label: 'Local vision model', note: 'Reads screenshots' },
  { value: 'claude', label: 'Claude', note: 'Online, needs a key' },
]

const SOURCES = [
  { value: 'interview', label: 'Client interview, 2 December' }, { value: 'export', label: 'Booking data export' },
  { value: 'prices', label: 'Competitor price list' }, { value: 'survey', label: 'Staff survey' },
  { value: 'desk', label: 'Front desk notes' }, { value: 'site', label: 'Clinic website' }, { value: 'reviews', label: 'Review site comments' },
]

export function ComboBoxDemo() {
  const [model, setModel] = useState('local-small')
  const [source, setSource] = useState('')
  const [needed, setNeeded] = useState('')
  return (
    <Stage label="Type to narrow, arrow keys to move, Enter to pick">
      <div className="grid gap-6 pg-md:grid-cols-2">
        <ComboBox pzId="ds.demo" data-pz-entity-id="combo-model" label="Model" options={MODELS} value={model} onChange={setModel} hint="Filled: the model selector in Settings." />
        <ComboBox pzId="ds.demo" data-pz-entity-id="combo-source" label="Source" options={SOURCES} value={source} onChange={setSource} placeholder="Type to find a source" hint="Empty. Try typing staff, or a word that matches nothing." />
        <ComboBox pzId="ds.demo" data-pz-entity-id="combo-error" label="Evidence for this claim" options={SOURCES} value={needed} onChange={setNeeded} required placeholder="Type to find a source" error={needed ? null : 'Pick the source this claim comes from, so it can be checked later.'} />
        <ComboBox pzId="ds.demo" data-pz-entity-id="combo-disabled" label="Model for screenshots" options={MODELS} value="local-vision" onChange={() => {}} disabled hint="Disabled until a vision model is installed." />
      </div>
    </Stage>
  )
}

const AUDIENCES = [
  { value: 'owner', label: 'Clinic owner' }, { value: 'desk', label: 'Front desk staff' }, { value: 'physio', label: 'Physiotherapists' },
  { value: 'patients', label: 'Patients' }, { value: 'manager', label: 'Practice manager' }, { value: 'vendor', label: 'Booking system vendor' },
]

export function MultiSelectDemo() {
  const [who, setWho] = useState(['owner', 'desk'])
  const [none, setNone] = useState([])
  return (
    <Stage label="Pick several; each choice becomes a chip">
      <div className="grid gap-6 pg-md:grid-cols-2">
        <MultiSelect pzId="ds.demo" data-pz-entity-id="multi-filled" label="Who to ask" options={AUDIENCES} value={who} onChange={setWho} placeholder="Type to find an audience" hint="Backspace in the empty box removes the last chip." />
        <MultiSelect pzId="ds.demo" data-pz-entity-id="multi-error" label="Audiences for this question" options={AUDIENCES} value={none} onChange={setNone} required placeholder="Type to find an audience" error={none.length ? null : 'Pick at least one audience, so the question lands in a list.'} />
        <MultiSelect pzId="ds.demo" data-pz-entity-id="multi-disabled" label="Audiences in the template" options={AUDIENCES} value={['owner', 'patients']} onChange={() => {}} disabled hint="Disabled: set by the template, chips cannot be removed." />
      </div>
    </Stage>
  )
}

const OUTPUTS = [
  { value: 'summary', label: 'One-page summary' }, { value: 'proposal', label: 'Proposal' },
  { value: 'questions', label: 'Questions to ask' }, { value: 'scorecard', label: 'Pillar scorecard' },
  { value: 'deck', label: 'Slide deck', note: 'Not set up', disabled: true },
]

const ORIGINS = [
  { value: 'interview', label: 'Client interview' }, { value: 'document', label: 'Client document' },
  { value: 'survey', label: 'Survey' }, { value: 'analytics', label: 'Analytics' }, { value: 'desk', label: 'Desk research' },
]

export function ListboxDemo() {
  const [origin, setOrigin] = useState('document')
  const [outs, setOuts] = useState(['summary', 'proposal'])
  return (
    <Stage label="Tab to the list, then use the arrow keys">
      <div className="grid gap-6 pg-md:grid-cols-3">
        <Listbox pzId="ds.demo" data-pz-entity-id="listbox-single" label="Where the answer came from" options={ORIGINS} value={origin} onChange={setOrigin} hint="One choice: it follows the arrow keys." />
        <Listbox pzId="ds.demo" data-pz-entity-id="listbox-multi" label="Outputs to include" options={OUTPUTS} value={outs} onChange={setOuts} multiple hint="Several: Space picks or unpicks. Slide deck is unavailable." />
        <Listbox pzId="ds.demo" data-pz-entity-id="listbox-disabled" label="Phase" options={[{ value: 'define', label: 'Define' }, { value: 'validate', label: 'Validate' }, { value: 'decide', label: 'Decide' }]} value="validate" onChange={() => {}} disabled hint="Disabled: the project is closed." />
      </div>
    </Stage>
  )
}

export function TagInputDemo() {
  const [words, setWords] = useState(['online booking', 'no-shows'])
  const [empty, setEmpty] = useState([])
  return (
    <Stage label="Enter or a comma adds; Backspace removes the last">
      <div className="grid gap-6 pg-md:grid-cols-2">
        <TagInput pzId="ds.demo" data-pz-entity-id="tags-filled" label="Keywords" value={words} onChange={setWords} max={8} placeholder="Type a keyword" hint="Try adding no-shows again, or paste three words with commas." />
        <TagInput pzId="ds.demo" data-pz-entity-id="tags-error" label="Audiences" value={empty} onChange={setEmpty} required placeholder="For example, clinic owners" error={empty.length ? null : 'Add at least one audience, then press Enter.'} />
        <TagInput pzId="ds.demo" data-pz-entity-id="tags-disabled" label="Keywords from the template" value={['waiting list', 'reminders']} onChange={() => {}} disabled hint="Disabled: set by the template." />
        <TagInput pzId="ds.demo" data-pz-entity-id="tags-readonly" label="Keywords on the brief" value={['clinic', 'booking', 'reminders']} onChange={() => {}} readOnly hint="Read only: from the signed brief." />
      </div>
    </Stage>
  )
}

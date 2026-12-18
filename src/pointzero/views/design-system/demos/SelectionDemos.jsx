// src/pointzero/views/design-system/demos/SelectionDemos.jsx — live examples for the Selection group.
// Fake clinic and booking data only. Focus is shown by forcing the ring's
// classes, so every state is visible at once; the real controls behave the
// same way. "Page only" patterns are drawn, not interactive.

import { useRef, useState } from 'react'
import { Upload, SquareTerminal, MousePointer2, Code, Lightbulb, Briefcase, Package, LayoutGrid, Table2, ListChecks, BookOpen, Trash2 } from 'lucide-react'
import Button from '../../../design/components/Button.jsx'
import { Checkbox } from '../../../design/components/Field.jsx'
import { Segmented } from '../../../design/components/Misc.jsx'
import { FieldMessage } from '../../../design/components/Fieldset.jsx'
import { CheckboxGroup } from '../../../design/components/CheckboxGroup.jsx'
import { RadioGroup, RadioCards } from '../../../design/components/RadioGroup.jsx'
import { Slider, RangeSlider } from '../../../design/components/Slider.jsx'
import { DateField, TimeField, DateRangeField } from '../../../design/components/DateField.jsx'
import FileTypeIcon from '../../../design/components/FileTypeIcon.jsx'
import FileDropZone from '../../../ui/FileDropZone.jsx'
import { Stage, Cell } from '../Entry.jsx'

const FORCED_FOCUS = 'outline-2 outline-offset-2 outline-focus'

// ── Checkbox and Checkbox group ─────────────────────────────────────────────

/** A checkbox held in the mixed state, for the states row. Clicking it ticks it; select it again to see mixed. */
function MixedBox() {
  const [on, setOn] = useState(null)   // null: mixed
  return (
    <Checkbox
      pzId="ds.demo"
      data-pz-entity-id="cb-mixed"
      ref={(el) => { if (el) el.indeterminate = on === null }}
      label="Some sections"
      checked={on === true}
      onChange={() => setOn((v) => (v === null ? true : v ? false : null))}
    />
  )
}

const SECTIONS = [
  { value: 'cover', label: 'Cover page', description: 'Always included.', disabled: true },
  { value: 'summary', label: 'Summary' },
  { value: 'evidence', label: 'Evidence' },
  { value: 'pillars', label: 'Pillar scores' },
  { value: 'questions', label: 'Questions to ask' },
]

export function CheckboxDemo() {
  const [a, setA] = useState(false)
  const [b, setB] = useState(true)
  const [f, setF] = useState(true)
  const [sections, setSections] = useState(['cover', 'summary', 'evidence'])
  const [audience, setAudience] = useState([])
  return (
    <div className="flex flex-col gap-4">
      <Stage label="States of one checkbox">
        <div className="flex flex-wrap items-start gap-x-8 gap-y-6">
          <Cell caption="Unchecked"><Checkbox pzId="ds.demo" data-pz-entity-id="cb-off" label="Include sources" checked={a} onChange={(e) => setA(e.target.checked)} /></Cell>
          <Cell caption="Checked"><Checkbox pzId="ds.demo" data-pz-entity-id="cb-on" label="Include sources" checked={b} onChange={(e) => setB(e.target.checked)} /></Cell>
          <Cell caption="Indeterminate (mixed)"><MixedBox /></Cell>
          <Cell caption="Focus visible">
            <label className="flex cursor-pointer items-start gap-2 text-body text-ink">
              <input type="checkbox" data-pz-id="ds.demo" data-pz-entity-id="cb-focus" checked={f} onChange={(e) => setF(e.target.checked)} className={`mt-[3px] h-4 w-4 cursor-pointer accent-primary ${FORCED_FOCUS}`} />
              Include sources
            </label>
          </Cell>
          <Cell caption="Disabled"><Checkbox pzId="ds.demo" data-pz-entity-id="cb-disabled" label="Include sources" checked={false} disabled onChange={() => {}} /></Cell>
          <Cell caption="Disabled, checked"><Checkbox pzId="ds.demo" data-pz-entity-id="cb-disabled-on" label="Include sources" checked disabled onChange={() => {}} /></Cell>
          <Cell caption="With a description"><Checkbox pzId="ds.demo" data-pz-entity-id="cb-desc" label="Anonymize names" description="Client and people names become initials." checked={a} onChange={(e) => setA(e.target.checked)} /></Cell>
        </div>
      </Stage>
      <div className="grid gap-4 pg-md:grid-cols-2">
        <Stage label="Group with select all (mixed until all are ticked)">
          <CheckboxGroup pzId="ds.demo" entityId="cbg-report" legend="Sections in the report" hint="The cover page is always included." selectAll="All sections" options={SECTIONS} value={sections} onChange={setSections} />
        </Stage>
        <Stage label="Error: nothing picked">
          <CheckboxGroup pzId="ds.demo" entityId="cbg-audience" legend="Who the questions are for" required
            error={audience.length ? null : 'Pick at least one audience, so each question has someone to ask.'}
            options={[{ value: 'owner', label: 'Clinic owner' }, { value: 'desk', label: 'Front desk staff' }, { value: 'patients', label: 'Patients' }]}
            value={audience} onChange={setAudience} />
        </Stage>
      </div>
    </div>
  )
}

// ── Radio and Radio group ───────────────────────────────────────────────────

export function RadioDemo() {
  const [age, setAge] = useState('recent')
  const [length, setLength] = useState('medium')
  const [source, setSource] = useState(null)
  const [f, setF] = useState(true)
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 pg-md:grid-cols-2">
        <Stage label="Stacked, with descriptions">
          <RadioGroup pzId="ds.demo" entityId="rg-age" legend="How old is this evidence?" value={age} onChange={setAge} options={[
            { value: 'recent', label: 'This year', description: 'Counts in full.' },
            { value: 'older', label: 'One to three years old', description: 'Counts for less.' },
            { value: 'old', label: 'Older than three years', description: 'Shown, not scored.' },
          ]} />
        </Stage>
        <Stage label="Inline, for two or three short labels">
          <RadioGroup pzId="ds.demo" entityId="rg-length" legend="Answer length" inline value={length} onChange={setLength} options={[
            { value: 'short', label: 'Short' }, { value: 'medium', label: 'Medium' }, { value: 'long', label: 'Long' },
          ]} hint=".0 keeps its drafts to this length." />
        </Stage>
        <Stage label="Error: nothing chosen yet">
          <RadioGroup pzId="ds.demo" entityId="rg-source" legend="Where the answer came from" required value={source} onChange={setSource}
            error={source ? null : 'Choose where the answer came from, so it gets the right weight.'}
            options={[{ value: 'interview', label: 'Client interview' }, { value: 'document', label: 'Client document' }, { value: 'desk', label: 'Desk research' }]} />
        </Stage>
        <Stage label="Disabled option, and a disabled group">
          <div className="flex flex-col gap-6">
            <RadioGroup pzId="ds.demo" entityId="rg-model" legend="Model" value="local" onChange={() => {}} options={[
              { value: 'local', label: 'Local model' },
              { value: 'cloud', label: 'Cloud model', description: 'Add an API key in Settings to use it.', disabled: true },
            ]} />
            <RadioGroup pzId="ds.demo" entityId="rg-locked" legend="Scoring rule" disabled value="standard" onChange={() => {}} hint="Locked once the decision is recorded." options={[
              { value: 'standard', label: 'Standard' }, { value: 'strict', label: 'Strict' },
            ]} />
          </div>
        </Stage>
      </div>
      <Stage label="Focus visible">
        <label className="flex cursor-pointer items-start gap-2 text-body text-ink">
          <input type="radio" name="ds-radio-focus" data-pz-id="ds.demo" data-pz-entity-id="rg-focus" checked={f} onChange={() => setF(true)} className={`mt-[3px] h-4 w-4 cursor-pointer accent-primary ${FORCED_FOCUS}`} />
          This year
        </label>
      </Stage>
    </div>
  )
}

const TOOL_OPTIONS = [
  { value: 'claude-code', label: 'Claude Code', icon: SquareTerminal },
  { value: 'cursor', label: 'Cursor', icon: MousePointer2 },
  { value: 'other', label: 'Another IDE or agent', icon: Code },
]

const START_OPTIONS = [
  { value: 'idea', label: 'A new idea', description: 'Something you want to test before building.', icon: Lightbulb },
  { value: 'client', label: 'A client project', description: 'Discovery for a client you work with.', icon: Briefcase },
  { value: 'product', label: 'An existing product', description: 'A product that is live and needs a next step.', icon: Package },
]

export function RadioCardsDemo() {
  const [tool, setTool] = useState('claude-code')
  const [start, setStart] = useState('client')
  const [pick, setPick] = useState(null)
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Compact, with icons: the coding tool picker">
        <RadioCards pzId="ds.demo" entityId="rc-tool" look="compact" legend="Coding tool" value={tool} onChange={setTool} options={TOOL_OPTIONS} />
      </Stage>
      <Stage label="Cards, with icons and a line each: the start question">
        <RadioCards pzId="ds.demo" entityId="rc-start" legend="What are you starting from?" columns={3} value={start} onChange={setStart} options={START_OPTIONS} />
      </Stage>
      <div className="grid gap-4 pg-md:grid-cols-2">
        <Stage label="Error, and a disabled option">
          <RadioCards pzId="ds.demo" entityId="rc-error" legend="Report format" required value={pick} onChange={setPick}
            error={pick ? null : 'Choose a format, so the report can be built.'}
            options={[
              { value: 'tasks', label: 'Launch tasks', icon: ListChecks },
              { value: 'prd', label: 'Complete PRD', icon: BookOpen, description: 'Needs a score of 60 or more.', disabled: true },
            ]} />
        </Stage>
        <Stage label="Focus visible">
          <label className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-none border border-line-field bg-page px-4 text-body text-ink ${FORCED_FOCUS}`}>
            <input type="radio" name="ds-card-focus" data-pz-id="ds.demo" data-pz-entity-id="rc-focus" checked={false} onChange={() => {}} className="sr-only" />
            <MousePointer2 size={20} strokeWidth={1.5} aria-hidden="true" className="text-ink-soft" />
            Cursor
          </label>
        </Stage>
      </div>
    </div>
  )
}

// ── Page only: Toggle and State switch ─────────────────────────────────────

function SwitchMark({ on }) {
  return (
    <span className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-pill border ${on ? 'border-primary bg-primary' : 'border-ink-muted bg-subtle'}`}>
      <span className={`absolute h-4 w-4 rounded-pill shadow-card ${on ? 'left-6 bg-page' : 'left-1 bg-page'}`} />
    </span>
  )
}

export function TogglePicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="flex flex-wrap gap-x-10 gap-y-4">
        <span className="inline-flex items-center gap-3 text-body text-ink"><SwitchMark on={false} />Show sources <span className="text-caption font-normal text-ink-soft">Off</span></span>
        <span className="inline-flex items-center gap-3 text-body text-ink"><SwitchMark on />Show sources <span className="text-caption font-semibold text-primary">On</span></span>
      </div>
      <p className="mt-4 max-w-[60ch] text-caption font-normal text-ink-soft">A switch takes effect at once, like a light switch. PointZero uses a checkbox instead: its settings save with the form, and a checkbox says the same thing with less to learn.</p>
    </Stage>
  )
}

export function StateSwitchPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="flex flex-wrap gap-x-10 gap-y-4">
        <span className="inline-flex items-center gap-3 text-body"><span className="font-semibold text-heading">Draft</span><SwitchMark on={false} /><span className="text-ink-soft">Final</span></span>
        <span className="inline-flex items-center gap-3 text-body"><span className="text-ink-soft">Draft</span><SwitchMark on /><span className="font-semibold text-heading">Final</span></span>
      </div>
      <p className="mt-4 max-w-[60ch] text-caption font-normal text-ink-soft">A switch with a named state on each side; the current one is bold. PointZero uses a segmented button for two named states, which reads the same way and can grow to three.</p>
    </Stage>
  )
}

// ── Segmented button ────────────────────────────────────────────────────────

export function SegmentedDemo() {
  const [view, setView] = useState('seg-cards')
  const [kind, setKind] = useState('seg-tasks')
  const [tab, setTab] = useState('seg-results')
  return (
    <div className="flex flex-col gap-4">
      <Stage label="32 px, in a toolbar: with icons">
        <Segmented pzId="ds.demo" label="Show ideas as" value={view} onChange={setView} options={[
          { value: 'seg-cards', label: 'Cards', icon: LayoutGrid }, { value: 'seg-table', label: 'Table', icon: Table2 },
        ]} />
      </Stage>
      <Stage label="40 px, beside 40 px buttons">
        <Segmented pzId="ds.demo" size="lg" label="What to hand over" value={kind} onChange={setKind} options={[
          { value: 'seg-tasks', label: 'Launch readiness tasks', icon: ListChecks }, { value: 'seg-prd', label: 'Complete PRD', icon: BookOpen },
        ]} />
      </Stage>
      <Stage label="Dark bar: a project page's sections">
        <Segmented pzId="ds.demo" size="bar" label="Results" value={tab} onChange={setTab} options={[
          { value: 'seg-results', label: 'Results' }, { value: 'seg-evidence', label: 'Evidence' }, { value: 'seg-questions', label: 'Questions' },
        ]} />
      </Stage>
    </div>
  )
}

// ── Slider and Range ────────────────────────────────────────────────────────

const PAIN = { 1: 'not painful', 2: 'a little painful', 3: 'sometimes painful', 4: 'often painful', 5: 'very painful' }
const pain = (v) => `${v}, ${PAIN[v]}`
const pct = (v) => `${v}%`

export function SliderDemo() {
  const [p, setP] = useState(3)
  const [w, setW] = useState(40)
  const [w2, setW2] = useState(70)
  const [w3, setW3] = useState(25)
  return (
    <div className="grid gap-4 pg-md:grid-cols-2">
      <Stage label="Rating, with words at the ends">
        <Slider pzId="ds.demo" data-pz-entity-id="slider-pain" label="How painful is booking today?" min={1} max={5} value={p} onChange={setP} format={pain} hint="Ask the front desk; one rating per person." />
      </Stage>
      <Stage label="Score weight, in steps of 5">
        <Slider pzId="ds.demo" data-pz-entity-id="slider-weight" label="Desirability weight" min={0} max={100} step={5} value={w} onChange={setW} format={pct} />
      </Stage>
      <Stage label="Error">
        <Slider pzId="ds.demo" data-pz-entity-id="slider-error" label="Viability weight" min={0} max={100} step={5} value={w2} onChange={setW2} format={pct}
          error={w2 + 40 > 100 ? `The weights add up to ${w2 + 40}%. Lower this one to 60% or less so they total 100%.` : null} />
      </Stage>
      <Stage label="Focus visible, and disabled">
        <div className="flex flex-col gap-6">
          <Slider pzId="ds.demo" data-pz-entity-id="slider-focus" label="Feasibility weight" min={0} max={100} step={5} value={w3} onChange={setW3} format={pct} className={FORCED_FOCUS} />
          <Slider pzId="ds.demo" data-pz-entity-id="slider-disabled" label="Evidence weight" min={0} max={100} value={20} onChange={() => {}} format={pct} disabled hint="Set by PointZero: the evidence decides it." />
        </div>
      </Stage>
    </div>
  )
}

const staff = (v) => `${v} staff`

export function RangeDemo() {
  const [r, setR] = useState([2, 10])
  return (
    <div className="grid gap-4 pg-md:grid-cols-2">
      <Stage label="Two values on one scale">
        <RangeSlider pzId="ds.demo" entityId="range-staff" legend="Clinic size" min={1} max={50} value={r} onChange={setR} format={staff} hint="The audience for the questions: clinics of this size." />
      </Stage>
      <Stage label="Disabled">
        <RangeSlider pzId="ds.demo" entityId="range-locked" legend="Price band" min={0} max={200} step={10} value={[40, 90]} onChange={() => {}} format={(v) => `${v} per month`} disabled hint="Locked: it comes from the competitor price list." />
      </Stage>
    </div>
  )
}

// ── Page only: Knob, Pickers ────────────────────────────────────────────────

export function KnobPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="flex items-center gap-6">
        <span className="relative inline-flex h-20 w-20 items-center justify-center rounded-pill border-2 border-line-field bg-page shadow-card">
          <span className="absolute left-1/2 top-1/2 h-8 w-0.5 origin-bottom bg-primary" style={{ transform: 'translate(-50%, -100%) rotate(60deg)' }} />
          <span className="h-2 w-2 rounded-pill bg-primary" />
        </span>
        <span className="flex flex-col"><span className="text-body font-semibold text-heading">Volume</span><span className="text-caption font-normal text-ink-soft">60%</span></span>
      </div>
      <p className="mt-4 max-w-[60ch] text-caption font-normal text-ink-soft">A dial turned by dragging in a circle, as on audio equipment. Hard to use with a mouse, a keyboard or a screen reader; PointZero uses a slider.</p>
    </Stage>
  )
}

const WHEEL = [
  ['7', '8', '9', '10', '11'],
  ['October', 'November', 'December', 'January', 'February'],
  ['2024', '2025', '2026', '2027', '2028'],
]

export function PickerPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="relative inline-grid max-w-full grid-cols-[3rem_7rem_4rem] gap-4 overflow-hidden rounded-md border border-line bg-page px-5 py-2">
        <span className="absolute inset-x-2 top-1/2 h-9 -translate-y-1/2 rounded-sm bg-primary-tint" />
        {WHEEL.map((col, c) => (
          <span key={c} className="relative flex flex-col items-center">
            {col.map((v, i) => (
              <span key={v} className={`flex h-9 items-center text-body tabular-nums ${i === 2 ? 'font-semibold text-heading' : i === 1 || i === 3 ? 'text-ink-soft' : 'text-ink-muted'}`}>{v}</span>
            ))}
          </span>
        ))}
      </div>
      <p className="mt-4 max-w-[60ch] text-caption font-normal text-ink-soft">A wheel date picker: day, month and year columns that scroll under a fixed band. A picker or wheel picker is the same with one column of options. Phones draw these for native inputs; PointZero uses the date field and a dropdown list instead.</p>
    </Stage>
  )
}

// ── Date picker, Date range, Time picker ────────────────────────────────────

const TODAY = '2026-12-09'

export function DatePickerDemo() {
  const [empty, setEmpty] = useState('')
  const [filled, setFilled] = useState('2026-12-14')
  const [bad, setBad] = useState('2026-12-02')
  return (
    <Stage label="States (the calendar is the browser's own: select the calendar icon in the field)">
      <div className="grid gap-6 pg-md:grid-cols-2">
        <DateField pzId="ds.demo" data-pz-entity-id="date-empty" label="Interview date" value={empty} onChange={(e) => setEmpty(e.target.value)} hint="Leave empty if it is not booked yet." />
        <DateField pzId="ds.demo" data-pz-entity-id="date-filled" label="Proposal date" value={filled} onChange={(e) => setFilled(e.target.value)} />
        <DateField pzId="ds.demo" data-pz-entity-id="date-error" label="Start date" required min={TODAY} value={bad} onChange={(e) => setBad(e.target.value)}
          error={bad && bad < TODAY ? 'This date has passed. Pick today, 9 December 2026, or later.' : null} />
        <DateField pzId="ds.demo" data-pz-entity-id="date-focus" label="Follow-up date" value="2026-12-21" onChange={() => {}} readOnly className={FORCED_FOCUS} hint="Focus visible." />
        <DateField pzId="ds.demo" data-pz-entity-id="date-disabled" label="Decision date" value="2026-12-18" disabled onChange={() => {}} hint="Disabled: set when the decision is recorded." />
        <DateField pzId="ds.demo" data-pz-entity-id="date-readonly" label="Created" value="2026-12-01" readOnly onChange={() => {}} hint="Read only: you can select and copy it." />
      </div>
    </Stage>
  )
}

export function DateRangeDemo() {
  const [a, setA] = useState({ start: '2026-12-14', end: '2026-12-18' })
  const [b, setB] = useState({ start: '2026-12-18', end: '2026-12-14' })
  return (
    <div className="grid gap-4 pg-md:grid-cols-2">
      <Stage label="Valid: the span is written out">
        <DateRangeField pzId="ds.demo" entityId="dr-ok" legend="Interview window" min={TODAY} start={a.start} end={a.end} onChange={setA} />
      </Stage>
      <Stage label="Error: To is before From">
        <DateRangeField pzId="ds.demo" entityId="dr-bad" legend="Survey open" start={b.start} end={b.end} onChange={setB} />
      </Stage>
    </div>
  )
}

export function TimePickerDemo() {
  const [empty, setEmpty] = useState('')
  const [t, setT] = useState('10:30')
  const [late, setLate] = useState('19:00')
  return (
    <Stage label="States">
      <div className="grid gap-6 pg-md:grid-cols-2">
        <TimeField pzId="ds.demo" data-pz-entity-id="time-empty" label="Call starts" value={empty} onChange={(e) => setEmpty(e.target.value)} step={900} hint="In 15-minute steps." />
        <TimeField pzId="ds.demo" data-pz-entity-id="time-filled" label="Interview starts" value={t} onChange={(e) => setT(e.target.value)} step={900} />
        <TimeField pzId="ds.demo" data-pz-entity-id="time-error" label="Workshop starts" value={late} min="08:00" max="18:00" onChange={(e) => setLate(e.target.value)}
          error={late && (late < '08:00' || late > '18:00') ? 'The clinic is closed then. Pick a time from 08:00 to 18:00.' : null} />
        <TimeField pzId="ds.demo" data-pz-entity-id="time-disabled" label="Reminder" value="09:00" disabled onChange={() => {}} hint="Disabled: reminders are off." />
      </div>
    </Stage>
  )
}

// ── File upload ─────────────────────────────────────────────────────────────

const LIMIT = 20 * 1024 * 1024
const READABLE = /\.(pdf|docx|pptx|txt|md|csv)$/i
const size = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

function DropPicture({ over = false, disabled = false }) {
  return (
    <div aria-hidden="true" className={`flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed px-6 py-8 text-center ${over ? 'border-primary bg-primary-soft/60' : 'border-primary-soft bg-primary-tint'} ${disabled ? 'opacity-60' : ''}`}>
      <Upload size={24} strokeWidth={1.5} className="text-primary" />
      <p className="text-body font-semibold text-heading">{over ? 'Drop to add' : 'Drag files here'}</p>
      <span className="mt-1 inline-flex h-8 items-center border border-line-field bg-page px-3 text-caption font-semibold text-ink">Browse files</span>
    </div>
  )
}

export function FileUploadDemo() {
  const input = useRef(null)
  const [files, setFiles] = useState([{ name: 'Front desk notes.docx', size: 48 * 1024 }])
  const [problem, setProblem] = useState(null)
  const take = (list) => {
    const all = Array.from(list ?? [])
    const good = all.filter((f) => f.size <= LIMIT && READABLE.test(f.name))
    const bad = all.find((f) => !good.includes(f))
    if (good.length) setFiles((cur) => [...cur, ...good.map((f) => ({ name: f.name, size: f.size }))])
    setProblem(!bad ? null : bad.size > LIMIT
      ? `${bad.name} is ${size(bad.size)}. Files up to 20 MB can be added: split it, or save it as CSV.`
      : `${bad.name} can't be read. Add a PDF, DOCX, PPTX, TXT, Markdown or CSV file.`)
  }
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live: drop files or browse (nothing leaves this page)">
        <div className="flex max-w-xl flex-col gap-3">
          <input ref={input} type="file" multiple className="sr-only" tabIndex={-1} aria-hidden="true" data-pz-id="ds.demo" data-pz-entity-id="upload-input"
            onChange={(e) => { take(e.target.files); e.target.value = '' }} />
          <FileDropZone pzId="ds.demo" onFiles={take} onBrowse={() => input.current?.click()} hint="PDF, DOCX, PPTX, TXT, Markdown and CSV, up to 20 MB each." />
          <FieldMessage id="ds-upload-msg" error={problem} />
          {files.length > 0 && (
            <ul aria-label="Added files" className="flex flex-col">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center gap-3 border-b border-line py-2 last:border-b-0">
                  <FileTypeIcon name={f.name} size={20} />
                  <span className="min-w-0 flex-1 truncate text-body text-ink">{f.name}</span>
                  <span className="text-caption font-normal tabular-nums text-ink-soft">{size(f.size)}</span>
                  <Button pzId="ds.demo" data-pz-entity-id={`upload-delete-${i}`} variant="tertiary" size="sm" icon={Trash2} aria-label={`Delete ${f.name}`}
                    onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))}>Delete</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Stage>
      <Stage label="Other states (pictures)">
        <div className="grid gap-6 pg-md:grid-cols-3">
          <Cell caption="Files dragged over it"><div className="w-full"><DropPicture over /></div></Cell>
          <Cell caption="Disabled, while files are read"><div className="w-full"><DropPicture disabled /></div></Cell>
          <Cell caption="Error: says what to do">
            <div className="flex w-full flex-col gap-2">
              <DropPicture />
              <FieldMessage id="ds-upload-error-example" error="Booking export.xlsx can't be read. Save it as CSV, then add it again." />
            </div>
          </Cell>
        </div>
      </Stage>
    </div>
  )
}

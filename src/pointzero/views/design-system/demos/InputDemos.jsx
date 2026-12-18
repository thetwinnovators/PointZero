// src/pointzero/views/design-system/demos/InputDemos.jsx — live examples for the Text input group.
// Fake values only.

import { useState } from 'react'
import { TextField, SelectField } from '../../../design/components/Field.jsx'
import { SearchField } from '../../../design/components/SearchField.jsx'
import { Stage } from '../Entry.jsx'

export function TextboxDemo() {
  const [name, setName] = useState('')
  const [city, setCity] = useState('Harbour Town')
  const [email, setEmail] = useState('mat.k@example')
  const bad = email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
  return (
    <Stage label="States">
      <div className="grid gap-6 pg-md:grid-cols-2">
        <TextField pzId="ds.demo" data-pz-entity-id="textbox-empty" label="Project name" hint="Shown on the project card." value={name} onChange={(e) => setName(e.target.value)} placeholder="For example, Clinic booking" />
        <TextField pzId="ds.demo" data-pz-entity-id="textbox-filled" label="Client's city" value={city} onChange={(e) => setCity(e.target.value)} counter={`${city.length} of 60`} maxLength={60} />
        <TextField pzId="ds.demo" data-pz-entity-id="textbox-error" label="Contact email" value={email} onChange={(e) => setEmail(e.target.value)} error={bad ? 'Add the part after the dot, such as .com, so the address can be used.' : null} required />
        <TextField pzId="ds.demo" data-pz-entity-id="textbox-ai" label="Target audience" value="Physiotherapy clinics with 2 to 10 staff" onChange={() => {}} aiFilled />
        <TextField pzId="ds.demo" data-pz-entity-id="textbox-disabled" label="Project ID" value="demo-0042" disabled hint="Disabled: set by PointZero." />
        <TextField pzId="ds.demo" data-pz-entity-id="textbox-readonly" label="Created" value="9 December 2026" readOnly hint="Read only: you can select and copy it." />
      </div>
    </Stage>
  )
}

export function DropdownDemo() {
  const [v, setV] = useState('interview')
  return (
    <Stage label="States">
      <div className="grid gap-6 pg-md:grid-cols-2">
        <SelectField pzId="ds.demo" data-pz-entity-id="dropdown" label="Where the answer came from" value={v} onChange={(e) => setV(e.target.value)} hint="Five options or more; fewer go in a radio group." options={[
          { value: 'interview', label: 'Client interview' }, { value: 'document', label: 'Client document' }, { value: 'survey', label: 'Survey' },
          { value: 'analytics', label: 'Analytics' }, { value: 'desk', label: 'Desk research' },
        ]} />
        <SelectField pzId="ds.demo" data-pz-entity-id="dropdown-error" label="Audience" value="" onChange={() => {}} required error="Pick who this question is for, so it lands in the right list." options={[{ value: '', label: 'Choose an audience' }, { value: 'owner', label: 'Clinic owner' }]} />
        <SelectField pzId="ds.demo" data-pz-entity-id="dropdown-disabled" label="Model" value="local" disabled onChange={() => {}} hint="Disabled until a model is installed." options={[{ value: 'local', label: 'Local model' }]} />
      </div>
    </Stage>
  )
}

const SOURCES = ['Client interview, 2 December', 'Booking data export', 'Competitor price list', 'Staff survey', 'Front desk notes', 'Clinic website', 'Review site comments']

export function SearchBarDemo() {
  const [q, setQ] = useState('')
  const hits = SOURCES.filter((s) => s.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <Stage>
      <div className="flex max-w-md flex-col gap-3">
        <SearchField pzId="ds.demo" data-pz-entity-id="search" label="Search sources" value={q} onChange={setQ} placeholder="Search by name" count={hits.length} countLabel="sources" />
        <ul className="flex flex-col text-body text-ink">
          {hits.map((h) => <li key={h} className="border-b border-line py-2 last:border-b-0">{h}</li>)}
        </ul>
      </div>
    </Stage>
  )
}

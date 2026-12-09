// src/pointzero/views/design-system/demos/ContentDemos.jsx — live examples for Table and 2D matrix.
// Fake data only.

import { useState } from 'react'
import { Pencil, Trash2, Plus } from 'lucide-react'
import Button from '../../../design/components/Button.jsx'
import { Table } from '../../../design/components/Table.jsx'
import { Matrix } from '../../../design/components/Matrix.jsx'
import { Segmented, EmptyState } from '../../../design/components/Misc.jsx'
import { Stage } from '../Entry.jsx'

const HYPOTHESES = [
  { id: 'h1', name: 'Clinics lose bookings after hours', evidence: 4, confidence: 72, status: 'Supported' },
  { id: 'h2', name: 'Patients prefer text reminders', evidence: 2, confidence: 55, status: 'Testing' },
  { id: 'h3', name: 'Owners will pay monthly', evidence: 1, confidence: 30, status: 'Assumed' },
  { id: 'h4', name: 'Front desk does the rebooking', evidence: 3, confidence: 64, status: 'Supported' },
  { id: 'h5', name: 'No-shows cost over 10% of revenue', evidence: 0, confidence: 20, status: 'Assumed' },
  { id: 'h6', name: 'Group classes fill last', evidence: 2, confidence: 48, status: 'Testing' },
  { id: 'h7', name: 'Insurers need the session notes', evidence: 5, confidence: 81, status: 'Supported' },
]

const COLUMNS = [
  { key: 'name', label: 'Hypothesis', sortable: true },
  { key: 'status', label: 'Evidence status', sortable: true },
  { key: 'evidence', label: 'Sources', numeric: true, sortable: true },
  { key: 'confidence', label: 'Confidence', numeric: true, sortable: true, render: (r) => `${r.confidence}%` },
]

export function TableDemo() {
  const [selected, setSelected] = useState(['h2'])
  const [density, setDensity] = useState('comfortable')
  const [state, setState] = useState('data')
  return (
    <div className="flex flex-col gap-4">
      <Stage>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Segmented pzId="ds.demo" label="Table example: state" value={state} onChange={setState} options={[{ value: 'data', label: 'With data' }, { value: 'loading', label: 'Loading' }, { value: 'empty', label: 'Empty' }]} />
          <Segmented pzId="ds.demo" label="Table example: density" value={density} onChange={setDensity} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
          <span className="text-caption font-normal text-ink-soft" aria-live="polite">{selected.length} selected</span>
        </div>
        <Table
          pzId="ds.demo"
          caption="Hypotheses in this example project"
          columns={COLUMNS}
          rows={state === 'empty' ? [] : HYPOTHESES}
          loading={state === 'loading'}
          selectable
          selected={selected}
          onSelectedChange={setSelected}
          stickyHeader
          maxHeight="22rem"
          density={density}
          pageSize={5}
          rowActions={(r) => (
            <>
              <Button pzId="ds.demo" data-pz-entity-id={`edit-${r.id}`} variant="tertiary" size="icon" aria-label={`Edit ${r.name}`} title="Edit"><Pencil size={16} strokeWidth={1.5} aria-hidden="true" /></Button>
              <Button pzId="ds.demo" data-pz-entity-id={`delete-${r.id}`} variant="tertiary" size="icon" aria-label={`Delete ${r.name}`} title="Delete"><Trash2 size={16} strokeWidth={1.5} aria-hidden="true" /></Button>
            </>
          )}
          empty={<EmptyState title="No hypotheses yet" action={<Button pzId="ds.demo" data-pz-entity-id="table-add" variant="secondary" icon={Plus}>Add a hypothesis</Button>}>Add the beliefs this project rests on, so each one can be tested.</EmptyState>}
        />
      </Stage>
    </div>
  )
}

const PAINS = [
  { id: 'p1', label: 'Missed calls after hours', x: 0.78, y: 0.86 },
  { id: 'p2', label: 'Paper intake forms', x: 0.7, y: 0.42 },
  { id: 'p3', label: 'Insurance paperwork', x: 0.22, y: 0.8 },
  { id: 'p4', label: 'Waiting room crowding', x: 0.3, y: 0.25 },
  { id: 'p5', label: 'No-show reminders', x: 0.88, y: 0.64 },
]

export function MatrixDemo() {
  const [picked, setPicked] = useState(null)
  return (
    <Stage>
      <Matrix
        pzId="ds.demo"
        title="Pain points: importance against feasibility"
        x={{ label: 'Feasibility', low: 'Hard', high: 'Easy' }}
        y={{ label: 'Importance', low: 'Minor', high: 'Critical' }}
        quadrants={['Plan for later', 'Do first', 'Leave', 'Quick wins']}
        items={PAINS}
        selectedId={picked?.id}
        onSelect={setPicked}
      />
      <p className="mt-4 text-caption font-normal text-ink-soft" aria-live="polite">{picked ? `Selected: ${picked.label}.` : 'Select an item to pick it.'}</p>
    </Stage>
  )
}

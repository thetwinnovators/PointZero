// src/pointzero/views/client/ScreenInventory.jsx — the screen inventory
// (answer to the update's open question 6, 2026-12-02): one row per UI intent
// with what the screen must let the user do and tell them, the user and
// business intents it serves and the hypotheses that test it. Exported as
// Markdown or CSV, masked when Anonymize is on, with the cover note that it
// holds hypotheses to validate (CD-5).

import { FileDown, LayoutList, Plus } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import { screenInventory, inventoryMarkdown, inventoryCsv, COVER_NOTE } from '../../core/discovery.js'
import { fileName, saveBlob } from '../sprint/downloads.js'
import HypothesisBadge from './HypothesisBadge.jsx'
import { STATUS_ORDER, STATUS } from '../../core/hypotheses.js'

const statusKey = (label) => STATUS_ORDER.find((k) => STATUS[k].label === label) ?? 'assumed'

/** `onOpen(id)` opens a UI intent on the map, to link it or add a check (user, 2026-12-08: no dead ends). */
export default function ScreenInventory({ item, onOpen = null, onAdd = null }) {
  const rows = screenInventory(item)
  // A missing link names what is missing and offers the intent to fix it.
  const missing = (r, text, label) => (
    <p className="flex flex-wrap items-center gap-x-2">
      {text}
      {onOpen && (
        <button type="button" data-pz-id="users.inventory.open" data-pz-entity-id={r.id} onClick={() => onOpen(r.id)}
          aria-label={`${label}: ${r.screen}`} className="font-semibold text-primary underline-offset-2 hover:underline">{label}</button>
      )}
    </p>
  )
  const base = `${fileName(item)}-screen-inventory`
  if (!rows.length) {
    return <EmptyState icon={LayoutList} title="No screens yet"
      action={onAdd && <Button pzId="users.inventory.add" variant="secondary" size="sm" icon={Plus} onClick={onAdd}>Add a UI intent</Button>}>Add UI intents (what a screen or step must let the user do), or draft intents from Define. Each becomes a row here.</EmptyState>
  }
  return (
    <section aria-labelledby="inv-h" data-pz-id="users.inventory" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 id="inv-h" className="text-h3 text-heading">Screen inventory ({rows.length})</h3>
          <p className="text-caption font-normal text-ink-soft">{COVER_NOTE} One row per UI intent: the job of each screen, not its look.</p>
        </div>
        <Button pzId="users.inventory.md" variant="secondary" size="sm" icon={FileDown} onClick={() => saveBlob(new Blob([inventoryMarkdown(item)], { type: 'text/markdown' }), `${base}.md`)}>Markdown</Button>
        <Button pzId="users.inventory.csv" variant="secondary" size="sm" icon={FileDown} onClick={() => saveBlob(new Blob([inventoryCsv(item)], { type: 'text/csv' }), `${base}.csv`)}>CSV</Button>
      </div>
      <div className="overflow-x-auto rounded-md bg-page shadow-card">
        <table className="w-full min-w-[760px] border-collapse text-left text-body text-ink">
          <thead className="bg-subtle text-caption">
            <tr>{['Screen or step', 'Must let the user', 'Must tell them', 'Serves', 'Tested by', 'Label'].map((h) => <th key={h} scope="col" className="border-b border-line px-3 py-2 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="align-top [&>td]:border-b [&>td]:border-line [&>td]:px-3 [&>td]:py-2">
                <th scope="row" className="border-b border-line px-3 py-2 font-medium">{r.screen}</th>
                <td>{r.mustLet}</td>
                <td>{r.communicate || '–'}</td>
                <td className="text-caption font-normal">
                  {r.userIntents.length ? <p>Users: {r.userIntents.join('; ')}</p> : missing(r, 'No user intent', 'Open to link it')}
                  {r.businessIntents.length ? <p>Business: {r.businessIntents.join('; ')}</p> : r.userIntents.length ? missing(r, 'No business intent', 'Open to link it') : <p>No business intent</p>}
                </td>
                <td className="text-caption font-normal">{r.hypotheses.length ? r.hypotheses.map((h) => `${h.statement} (${h.label})`).join('; ') : missing(r, 'Nothing yet', 'Open to add a check')}</td>
                <td><HypothesisBadge status={statusKey(r.label)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

// src/pointzero/design/components/Matrix.jsx — the 2D matrix (component library, 2026-12-09).
//
// Items placed by two scores from 0 to 1, such as importance against
// feasibility. Each axis is named with its low and high ends, each quadrant has
// a name, and every item is a labelled button, so nothing depends on position
// or colour alone. "Show as table" gives the same items as a sortable table:
// the accessible view, and the one that prints well.

import { useState } from 'react'
import { Segmented } from './Misc.jsx'
import { Table } from './Table.jsx'

const pct = (v) => `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`

/**
 * @param {object} p
 * @param {string} p.title
 * @param {{ label: string, low: string, high: string }} p.x
 * @param {{ label: string, low: string, high: string }} p.y
 * @param {[string, string, string, string]} p.quadrants  top left, top right, bottom left, bottom right
 * @param {{ id: string, label: string, x: number, y: number }[]} p.items
 */
export function Matrix({ pzId, title, x, y, quadrants, items, onSelect = null, selectedId = null }) {
  const [view, setView] = useState('matrix')
  const quad = (it) => quadrants[(it.y >= 0.5 ? 0 : 2) + (it.x >= 0.5 ? 1 : 0)]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-label text-heading">{title}</p>
        <Segmented pzId={pzId} label={`${title}: view`} value={view} onChange={setView} options={[{ value: 'matrix', label: 'Matrix' }, { value: 'table', label: 'Show as table' }]} />
      </div>
      {view === 'table' ? (
        <Table
          pzId={pzId}
          caption={title}
          hideCaption
          initialSort={{ key: 'y', dir: 'desc' }}
          columns={[
            { key: 'label', label: 'Item', sortable: true },
            { key: 'y', label: y.label, numeric: true, sortable: true, render: (r) => pct(r.y) },
            { key: 'x', label: x.label, numeric: true, sortable: true, render: (r) => pct(r.x) },
            { key: 'q', label: 'Quadrant', sortValue: quad, render: quad, sortable: true },
          ]}
          rows={items}
        />
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
          <div className="flex flex-col items-center justify-between py-1 text-caption font-normal text-ink-soft [writing-mode:vertical-rl] rotate-180">
            <span>{y.low}</span><span className="font-semibold text-ink">{y.label}</span><span>{y.high}</span>
          </div>
          <div>
            <div role="group" aria-label={`${title}. ${y.label} up, ${x.label} across.`} className="relative grid h-72 grid-cols-2 sm:h-auto sm:aspect-[16/10] sm:min-h-64 grid-rows-2 gap-0.5 overflow-hidden rounded-md bg-line">
              {quadrants.map((q, i) => (
                <div key={q} className={`flex p-3 ${i === 1 ? 'bg-primary-tint' : 'bg-tray'} ${i < 2 ? 'items-start' : 'items-end'} ${i % 2 ? 'justify-end' : 'justify-start'}`}>
                  <span className="text-caption font-semibold text-ink-soft">{q}</span>
                </div>
              ))}
              {items.map((it) => {
                const on = it.id === selectedId
                return (
                  <button
                    key={it.id}
                    type="button"
                    data-pz-id={pzId}
                    data-pz-entity-id={it.id}
                    onClick={onSelect ? () => onSelect(it) : undefined}
                    aria-pressed={onSelect ? on : undefined}
                    aria-label={`${it.label}: ${y.label} ${pct(it.y)}, ${x.label} ${pct(it.x)}, ${quad(it)}`}
                    style={{ left: pct(it.x), bottom: pct(it.y) }}
                    className={`absolute inline-flex max-w-[11rem] -translate-x-1/2 translate-y-1/2 items-center gap-1.5 truncate border px-2 py-1 text-caption shadow-card transition-[box-shadow,border-color] duration-150 hover:shadow-raised focus-visible:outline-2 focus-visible:outline-focus ${on ? 'border-primary bg-primary text-page' : 'border-line-field bg-page text-heading hover:border-primary'}`}
                  >
                    <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-pill ${on ? 'bg-page' : 'bg-primary'}`} />
                    <span className="truncate">{it.label}</span>
                  </button>
                )
              })}
            </div>
            <div className="mt-1 flex justify-between text-caption font-normal text-ink-soft">
              <span>{x.low}</span><span className="font-semibold text-ink">{x.label}</span><span>{x.high}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

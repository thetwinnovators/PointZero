// src/pointzero/design/components/Table.jsx — the one data table (component library, 2026-12-09).
//
// A real <table> with a caption, so screen readers announce rows and columns.
// Options, each off by default:
//   sortable columns   a button in the header; aria-sort on the <th>
//   selectable rows    a checkbox per row and a select-all with the mixed state
//   stickyHeader       the header stays while the body scrolls (maxHeight)
//   rowActions         a last column of small buttons for each row
//   pageSize           Previous and Next under the table, with "1–10 of 42"
//   density            'comfortable' (48 px rows, the default) or 'compact' (36 px)
//   loading / empty    skeleton rows, or an empty state that offers the action
// Numbers line up: numeric columns are right-aligned with tabular figures.

import { useMemo, useState, useRef, useEffect } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react'
import Button from './Button.jsx'
import { Skeleton } from './Misc.jsx'

function SelectBox({ pzId, entityId, checked, mixed = false, onChange, label }) {
  const ref = useRef(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = mixed }, [mixed])
  return (
    <input
      ref={ref}
      type="checkbox"
      data-pz-id={pzId}
      data-pz-entity-id={entityId}
      checked={checked}
      onChange={onChange}
      aria-label={label}
      className="h-4 w-4 cursor-pointer accent-primary"
    />
  )
}

/**
 * @param {object} p
 * @param {string} p.caption   what the table lists (shown, or `hideCaption` for screen readers only)
 * @param {{ key: string, label: string, numeric?: boolean, sortable?: boolean, render?: (row) => any, width?: string }[]} p.columns
 * @param {object[]} p.rows
 * @param {(row) => string} [p.rowKey]
 */
export function Table({
  pzId, caption, hideCaption = false, columns, rows, rowKey = (r) => r.id,
  selectable = false, selected = [], onSelectedChange,
  stickyHeader = false, maxHeight = null,
  rowActions = null, pageSize = null, density = 'comfortable',
  loading = false, empty = null, initialSort = null,
}) {
  const [sort, setSort] = useState(initialSort) // { key, dir: 'asc' | 'desc' }
  const [page, setPage] = useState(0)

  const sorted = useMemo(() => {
    if (!sort) return rows
    const col = columns.find((c) => c.key === sort.key)
    const val = (r) => (col?.sortValue ? col.sortValue(r) : r[sort.key])
    return [...rows].sort((a, b) => {
      const x = val(a), y = val(b)
      const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''))
      return sort.dir === 'asc' ? cmp : -cmp
    })
  }, [rows, columns, sort])

  const pages = pageSize ? Math.max(1, Math.ceil(sorted.length / pageSize)) : 1
  const at = Math.min(page, pages - 1)
  const shown = pageSize ? sorted.slice(at * pageSize, at * pageSize + pageSize) : sorted

  const keys = shown.map(rowKey)
  const allOn = keys.length > 0 && keys.every((k) => selected.includes(k))
  const someOn = keys.some((k) => selected.includes(k))
  const toggleAll = () => onSelectedChange?.(allOn ? selected.filter((k) => !keys.includes(k)) : [...new Set([...selected, ...keys])])
  const toggle = (k) => onSelectedChange?.(selected.includes(k) ? selected.filter((x) => x !== k) : [...selected, k])

  const cycle = (key) => {
    setPage(0)
    setSort((s) => (s?.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null))
  }

  const rowH = density === 'compact' ? 'h-9' : 'h-12'
  const cellX = density === 'compact' ? 'px-3' : 'px-4'
  const colCount = columns.length + (selectable ? 1 : 0) + (rowActions ? 1 : 0)

  return (
    <div className="flex flex-col gap-3">
      <div className="relative w-full overflow-auto rounded-md border border-line bg-page" style={maxHeight ? { maxHeight } : undefined} tabIndex={maxHeight ? 0 : undefined} role={maxHeight ? 'region' : undefined} aria-label={maxHeight ? caption : undefined}>
        <table className="w-full border-collapse text-left text-caption font-normal text-ink">
          <caption className={hideCaption ? 'sr-only' : 'px-4 pb-2 pt-3 text-left text-label text-heading'}>{caption}</caption>
          <thead className={stickyHeader ? 'sticky top-0 z-[1] bg-tray shadow-[0_1px_0_var(--color-line-field)]' : 'bg-tray'}>
            <tr className="border-b border-line-field">
              {selectable && (
                <th scope="col" className={`${cellX} w-10`}>
                  <SelectBox pzId={pzId} entityId="all" checked={allOn} mixed={someOn && !allOn} onChange={toggleAll} label={`Select all rows on this page`} />
                </th>
              )}
              {columns.map((c) => {
                const dir = sort?.key === c.key ? sort.dir : null
                const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ArrowUpDown
                return (
                  <th key={c.key} scope="col" aria-sort={c.sortable ? (dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none') : undefined} className={`${cellX} h-10 font-semibold text-ink-soft ${c.numeric ? 'text-right' : ''}`} style={c.width ? { width: c.width } : undefined}>
                    {c.sortable ? (
                      <button type="button" data-pz-id={pzId} data-pz-entity-id={`sort-${c.key}`} onClick={() => cycle(c.key)} className={`-mx-1 inline-flex items-center gap-1 px-1 py-1 font-semibold hover:text-heading focus-visible:outline-2 focus-visible:outline-focus ${dir ? 'text-heading' : ''}`}>
                        {c.label}
                        <Icon size={14} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    ) : c.label}
                  </th>
                )
              })}
              {rowActions && <th scope="col" className={`${cellX} text-right font-semibold text-ink-soft`}><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody>
            {loading && [0, 1, 2].map((i) => (
              <tr key={`sk-${i}`} className={`${rowH} border-b border-line`}>
                <td colSpan={colCount} className={cellX}><Skeleton className="h-4 w-full" /></td>
              </tr>
            ))}
            {!loading && shown.length === 0 && (
              <tr><td colSpan={colCount} className="px-4 py-6">{empty}</td></tr>
            )}
            {!loading && shown.map((r) => {
              const k = rowKey(r)
              const on = selected.includes(k)
              return (
                <tr key={k} className={`${rowH} border-b border-line last:border-b-0 transition-colors duration-150 hover:bg-tray ${on ? 'bg-primary-tint hover:bg-primary-tint' : ''}`} aria-selected={selectable ? on : undefined}>
                  {selectable && (
                    <td className={cellX}><SelectBox pzId={pzId} entityId={`row-${k}`} checked={on} onChange={() => toggle(k)} label={`Select ${r[columns[0].key]}`} /></td>
                  )}
                  {columns.map((c, i) => {
                    const v = c.render ? c.render(r) : r[c.key]
                    return i === 0
                      ? <th key={c.key} scope="row" className={`${cellX} font-semibold text-heading`}>{v}</th>
                      : <td key={c.key} className={`${cellX} ${c.numeric ? 'text-right tabular-nums' : ''}`}>{v}</td>
                  })}
                  {rowActions && <td className={`${cellX} text-right`}><div className="inline-flex items-center gap-1">{rowActions(r)}</div></td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {pageSize && sorted.length > pageSize && (
        <nav aria-label={`${caption}, pages`} className="flex items-center justify-between gap-3">
          <p className="text-caption font-normal text-ink-soft tabular-nums">
            {at * pageSize + 1}–{Math.min(sorted.length, at * pageSize + pageSize)} of {sorted.length}
          </p>
          <div className="flex items-center gap-2">
            <Button pzId={pzId} data-pz-entity-id="page-previous" variant="secondary" size="sm" icon={ChevronLeft} disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</Button>
            <Button pzId={pzId} data-pz-entity-id="page-next" variant="secondary" size="sm" iconRight={ChevronRight} disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</Button>
          </div>
        </nav>
      )}
    </div>
  )
}

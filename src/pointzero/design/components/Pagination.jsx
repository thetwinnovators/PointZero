// src/pointzero/design/components/Pagination.jsx — moving through pages of a long list
// (component library, 2026-12-09). For long tables and the Information registry.
//
// Previous and Next are tertiary buttons with their words; the page numbers
// are buttons, the current one marked with aria-current="page" and a dark
// fill (shape and weight, not colour alone). Long runs fold into an ellipsis
// around the current page. Below 640 px the numbers give way to "Page 3 of
// 12". An optional page-size select and a "Showing 21 to 30 of 87" line,
// read out politely when it changes. Table.jsx keeps its own simple
// Previous and Next.

import { ChevronLeft, ChevronRight } from 'lucide-react'
import Button from './Button.jsx'
import { SelectField } from './Field.jsx'

/** The page numbers to show: the ends, and the current page with one either side. */
function pageList(page, count) {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1)
  let start = Math.max(2, page - 1)
  let end = Math.min(count - 1, page + 1)
  if (page <= 3) { start = 2; end = 4 }
  if (page >= count - 2) { start = count - 3; end = count - 1 }
  const out = [1]
  if (start > 2) out.push('gap-start')
  for (let p = start; p <= end; p += 1) out.push(p)
  if (end < count - 1) out.push('gap-end')
  out.push(count)
  return out
}

const NUMBER = 'inline-flex h-8 min-w-8 items-center justify-center px-2 text-caption transition-colors duration-150 ease-out-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'

export function Pagination({ pzId, label = 'Pages', page, pageCount, onPage, total = null, pageSize = null, pageSizes = null, onPageSize, itemLabel = 'items', className = '' }) {
  const count = Math.max(1, pageCount)
  const from = total != null && pageSize ? Math.min(total, (page - 1) * pageSize + 1) : null
  const to = total != null && pageSize ? Math.min(total, page * pageSize) : null
  return (
    <nav aria-label={label} className={`flex flex-wrap items-end justify-between gap-x-6 gap-y-3 ${className}`}>
      <ul className="flex flex-wrap items-center gap-1">
        <li>
          <Button pzId={pzId} data-pz-entity-id="previous" variant="tertiary" size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        </li>
        {pageList(page, count).map((p) => (
          typeof p === 'string'
            ? <li key={p} aria-hidden="true" className="hidden h-8 min-w-8 items-center justify-center text-caption text-ink-soft sm:inline-flex">…</li>
            : (
              <li key={p} className="hidden sm:block">
                <button type="button" data-pz-id={pzId} data-pz-entity-id={`page-${p}`} aria-current={p === page ? 'page' : undefined} aria-label={`Page ${p}`}
                  onClick={() => onPage(p)}
                  className={`${NUMBER} ${p === page ? 'bg-bar font-semibold text-page' : 'font-normal text-ink hover:bg-primary-tint hover:text-heading'}`}>
                  {p}
                </button>
              </li>
            )
        ))}
        <li className="px-2 text-caption font-normal text-ink sm:hidden">Page {page} of {count}</li>
        <li>
          <Button pzId={pzId} data-pz-entity-id="next" variant="tertiary" size="sm" iconRight={ChevronRight} disabled={page >= count} onClick={() => onPage(page + 1)}>Next</Button>
        </li>
      </ul>
      {(from != null || pageSizes) && (
        <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
          {from != null && <p aria-live="polite" className="pb-1.5 text-caption font-normal text-ink-soft">Showing {from} to {to} of {total} {itemLabel}</p>}
          {pageSizes && (
            <SelectField pzId={pzId} data-pz-entity-id="page-size" label="Rows per page" value={String(pageSize)} className="w-24"
              onChange={(e) => onPageSize?.(Number(e.target.value))} options={pageSizes.map((n) => ({ value: String(n), label: String(n) }))} />
          )}
        </div>
      )}
    </nav>
  )
}

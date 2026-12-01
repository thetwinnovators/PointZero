// src/pointzero/ui/usePaged.js
//
// Page a list without letting the page fall off the end of it.
//
// These lists shrink under the user: approving a memory or dismissing a graph
// node removes the row you just acted on. Sit on the last page with one item
// left, approve it, and a naive implementation leaves you on a page that no
// longer exists, staring at an empty panel that looks like a bug. So the page
// is clamped on every render against the current length rather than only when
// the user clicks.

import { useEffect, useMemo, useState } from 'react'

/**
 * @param {Array} items    full list
 * @param {number} pageSize rows per page
 * @returns {{ page:number, setPage:(n:number)=>void, pageCount:number,
 *            slice:Array, total:number, needsPaging:boolean }}
 */
export function usePaged(items, pageSize = 10) {
  const list = Array.isArray(items) ? items : []
  const total = list.length
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const [page, setPage] = useState(1)

  // The list shrank past the current page — step back rather than show nothing.
  useEffect(() => {
    if (page > pageCount) setPage(pageCount)
  }, [page, pageCount])

  const safePage = Math.min(page, pageCount)
  const slice = useMemo(
    () => list.slice((safePage - 1) * pageSize, safePage * pageSize),
    [list, safePage, pageSize],
  )

  return {
    page: safePage,
    setPage: (n) => setPage(Math.min(Math.max(1, n), pageCount)),
    pageCount,
    slice,
    total,
    // One page of results needs no controls; showing "1–4 of 4" with dead
    // arrows is furniture.
    needsPaging: total > pageSize,
  }
}

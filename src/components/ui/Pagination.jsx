// src/components/ui/Pagination.jsx
// Reusable pagination bar — mirrors the Signals page style.
// Props: page (1-based), pageCount, total, pageSize, onChange(newPage)
import { ChevronLeft, ChevronRight } from 'lucide-react'

export default function Pagination({ page, pageCount, total, pageSize, onChange }) {
  const from = (page - 1) * pageSize + 1
  const to   = Math.min(page * pageSize, total)

  function pages() {
    if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i + 1)
    const result = []
    result.push(1)
    if (page > 3) result.push('…')
    for (let i = Math.max(2, page - 1); i <= Math.min(pageCount - 1, page + 1); i++) result.push(i)
    if (page < pageCount - 2) result.push('…')
    result.push(pageCount)
    return result
  }

  return (
    <div className="flex items-center justify-between mt-4 pt-4 border-t border-white/[0.06]">
      <span className="text-[11px] text-white/30">
        {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onChange(page - 1)}
          disabled={page === 1}
          className="flex items-center justify-center w-7 h-7 rounded-lg border border-white/[0.08] bg-white/[0.03] text-white/40 hover:text-white hover:bg-white/[0.08] transition-colors disabled:opacity-25 disabled:pointer-events-none"
          aria-label="Previous page"
        >
          <ChevronLeft size={13} />
        </button>
        {pages().map((p, i) =>
          p === '…' ? (
            <span key={`ellipsis-${i}`} className="w-7 text-center text-[11px] text-white/25">…</span>
          ) : (
            <button
              key={p}
              onClick={() => onChange(p)}
              className={`w-7 h-7 rounded-lg text-[11px] font-medium border transition-colors ${
                p === page
                  ? 'bg-[color:var(--color-topic)]/20 border-[color:var(--color-topic)]/40 text-white'
                  : 'border-white/[0.08] bg-white/[0.03] text-white/45 hover:text-white hover:bg-white/[0.08]'
              }`}
              aria-label={`Page ${p}`}
              aria-current={p === page ? 'page' : undefined}
            >
              {p}
            </button>
          )
        )}
        <button
          onClick={() => onChange(page + 1)}
          disabled={page === pageCount}
          className="flex items-center justify-center w-7 h-7 rounded-lg border border-white/[0.08] bg-white/[0.03] text-white/40 hover:text-white hover:bg-white/[0.08] transition-colors disabled:opacity-25 disabled:pointer-events-none"
          aria-label="Next page"
        >
          <ChevronRight size={13} />
        </button>
      </div>
    </div>
  )
}

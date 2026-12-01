// src/pointzero/ui/Breadcrumb.jsx
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'

/**
 * Breadcrumb navigation trail.
 * items: Array<{ label: string, to?: string, current?: boolean }>
 * - Last item should have current: true (unlinked, dimmer weight)
 * - Middle items use `to` for navigation
 */
export default function Breadcrumb({ items = [] }) {
  if (!items.length) return null

  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1 flex-wrap">
      {items.map((item, i) => {
        const isLast = i === items.length - 1
        return (
          <span key={i} className="flex items-center gap-1 min-w-0">
            {i > 0 && (
              <ChevronRight
                size={12}
                className="flex-shrink-0 text-[color:var(--color-text-quaternary)]"
                aria-hidden="true"
              />
            )}
            {item.current || !item.to ? (
              <span
                className={`text-xs truncate max-w-[160px] ${
                  isLast
                    ? 'text-[color:var(--color-text-secondary)] font-medium'
                    : 'text-[color:var(--color-text-tertiary)]'
                }`}
                aria-current={item.current ? 'page' : undefined}
              >
                {item.label}
              </span>
            ) : (
              <Link
                to={item.to}
                data-pz-id="sprint.breadcrumb.link"
                className="text-xs truncate max-w-[160px] text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)] transition-colors"
              >
                {item.label}
              </Link>
            )}
          </span>
        )
      })}
    </nav>
  )
}

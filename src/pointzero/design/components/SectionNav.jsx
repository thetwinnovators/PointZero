// src/pointzero/design/components/SectionNav.jsx — "On this page": a list of
// a long list's sections that stays put while the list scrolls. A click
// scrolls to the section and moves focus to its heading; the section in view
// is marked with the dark tint the Settings rail uses (not a left rule).
// A section with parts always shows them under it (user, 2026-12-09: "show the
// sub navs as well"); the part in view is marked.
// Library entry: Navigation menu, Sidebar (2026-12-09).

import { useEffect, useState } from 'react'

function scrollerOf(el) {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY
    if (y === 'auto' || y === 'scroll') return p
  }
  return null
}

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus'

/**
 * `items` are `{ id, label, count?, headingId?, children? }`; `id` is the
 * section's element id and `headingId` the heading that takes focus (defaults
 * to `${id}-h`). `children` are the section's parts, in the same shape. `label`
 * names the nav for screen readers; `linkPzId` is each link's anchor, written
 * in full so the manifest check can find it.
 */
export function SectionNav({ pzId, linkPzId, label, items, className = '' }) {
  const [current, setCurrent] = useState(items[0]?.id ?? null)
  // Every section and part, in page order, for working out which is in view.
  const key = items.flatMap((i) => [i, ...(i.children ?? [])]).map((i) => i.id).join('|')

  useEffect(() => {
    const ids = key ? key.split('|') : []
    const box = scrollerOf(document.getElementById(ids[0]))
    if (!box) return undefined
    const mark = () => {
      const top = box.getBoundingClientRect().top + 24
      let on = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= top) on = id
      }
      // At the bottom, the last section is the one you are in.
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) on = ids.at(-1)
      setCurrent(on)
    }
    mark()
    box.addEventListener('scroll', mark, { passive: true })
    return () => box.removeEventListener('scroll', mark)
  }, [key])

  const go = (e, item) => {
    e.preventDefault()
    const el = document.getElementById(item.id)
    if (!el) return
    el.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    const h = document.getElementById(item.headingId ?? `${item.id}-h`)
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }) }
    setCurrent(item.id)
  }

  return (
    <nav aria-label={label} data-pz-id={pzId} className={`flex flex-col ${className}`}>
      <p className="px-3 pb-2 text-caption font-normal text-ink-soft">On this page</p>
      <ul className="flex flex-col gap-1">
        {items.map((item) => {
          const kids = item.children ?? []
          const on = item.id === current || kids.some((k) => k.id === current)
          return (
            <li key={item.id} className="flex flex-col gap-1">
              <a href={`#${item.id}`} data-pz-id={linkPzId} data-pz-entity-id={item.id} aria-current={item.id === current ? 'location' : undefined}
                onClick={(e) => go(e, item)}
                className={`flex items-baseline justify-between gap-2 rounded-sm px-3 py-2 text-body transition-[background-color,color] duration-150 ease-out-soft ${FOCUS} ${on ? 'bg-title font-semibold text-page' : 'text-ink hover:bg-subtle hover:text-heading'}`}>
                <span className="min-w-0">{item.label}</span>
                {item.count != null && <span className={`shrink-0 tabular-nums text-caption ${on ? 'text-page' : 'text-ink-soft'}`}>{item.count}</span>}
              </a>
              {kids.length > 0 && (
                <ul aria-label={`Parts of ${item.label}`} className="flex flex-col gap-0.5 pb-1 pl-3">
                  {kids.map((k) => {
                    const here = k.id === current
                    return (
                      <li key={k.id}>
                        <a href={`#${k.id}`} data-pz-id={linkPzId} data-pz-entity-id={k.id} aria-current={here ? 'location' : undefined}
                          onClick={(e) => go(e, k)}
                          className={`flex items-baseline justify-between gap-2 rounded-sm px-3 py-1.5 text-caption transition-[background-color,color] duration-150 ease-out-soft ${FOCUS} ${here ? 'bg-subtle font-semibold text-heading' : 'font-normal text-ink hover:bg-subtle hover:text-heading'}`}>
                          <span className="min-w-0">{k.label}</span>
                          {k.count != null && <span className="shrink-0 tabular-nums text-ink-soft">{k.count}</span>}
                        </a>
                      </li>
                    )
                  })}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

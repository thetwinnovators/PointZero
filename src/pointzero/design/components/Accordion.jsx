// src/pointzero/design/components/Accordion.jsx — Accordion (component
// library, 2026-12-09), over the native <details> and <summary>.
//
// The browser does the work: the summary is the button, Enter and Space open
// and close it, screen readers say "expanded" or "collapsed", and find in
// page opens a closed section that holds the match. Sections are divided by
// hairlines (open sections with rules, no boxes). `single` lets only one be
// open at a time, through the shared `name` the browser understands.
// The chevron turns; with reduced motion it simply flips.

import { useId } from 'react'
import { ChevronDown } from 'lucide-react'

/**
 * One section. `entityId` tells sections apart for Agent .0 and Help.
 * `meta` is a short note at the end of the summary line, such as a count.
 */
export function AccordionItem({ pzId, entityId, title, meta = null, defaultOpen = false, name, disabled = false, children }) {
  return (
    <details name={name} open={defaultOpen || undefined} className="group border-b border-line">
      <summary
        data-pz-id={pzId}
        data-pz-entity-id={entityId}
        aria-disabled={disabled || undefined}
        onClick={disabled ? (e) => e.preventDefault() : undefined}
        className={`flex min-h-12 cursor-pointer list-none items-center gap-3 py-3 text-body font-semibold text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden ${disabled ? 'cursor-not-allowed text-ink-muted' : 'hover:text-primary'}`}
      >
        <span className="min-w-0 flex-1">{title}</span>
        {meta && <span className="shrink-0 text-caption font-normal text-ink-soft">{meta}</span>}
        <ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" className="shrink-0 transition-transform duration-200 ease-out-soft group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="pb-5 pr-8 text-body text-ink">{children}</div>
    </details>
  )
}

/**
 * @param {object} p
 * @param {{ id: string, title: string, meta?: string, content: any, defaultOpen?: boolean, disabled?: boolean }[]} p.items
 * @param {boolean} [p.single]  only one section open at a time
 * @param {string} [p.label]    names the group for screen readers
 */
export function Accordion({ pzId, items, single = false, label = null, className = '' }) {
  const group = useId()
  return (
    <div role={label ? 'group' : undefined} aria-label={label ?? undefined} className={`border-t border-line ${className}`}>
      {items.map((it) => (
        <AccordionItem key={it.id} pzId={pzId} entityId={it.id} title={it.title} meta={it.meta} defaultOpen={it.defaultOpen} disabled={it.disabled} name={single ? group : undefined}>
          {it.content}
        </AccordionItem>
      ))}
    </div>
  )
}

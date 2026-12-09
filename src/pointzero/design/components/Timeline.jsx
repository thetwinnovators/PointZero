// src/pointzero/design/components/Timeline.jsx — Timeline (component library,
// 2026-12-09): an activity log, newest first or oldest first, as an ordered
// list. Each entry is a time (a real <time> with a machine-readable date),
// an icon in a ring on a hairline that joins the entries, a line of text
// and, if it helps, a badge and a short detail. The icon is decoration: the
// text says what happened, so nothing rests on the icon or its colour.

import { createElement } from 'react'
import { Circle } from 'lucide-react'

const TONE = {
  neutral: 'border-line-field text-ink-soft',
  primary: 'border-primary-soft text-primary',
  agent: 'border-agent-line text-agent',
  success: 'border-line-field text-success',
  error: 'border-line-field text-error-accent',
}

/**
 * @param {object} p
 * @param {string} p.label  names the log for screen readers ("Project activity")
 * @param {{ id: string, at: string, when: string, icon?: import('react').ComponentType,
 *           tone?: keyof TONE, text: any, detail?: any, badge?: any }[]} p.items
 *        `at` is the ISO date and time; `when` is how it reads ("Today, 10:42")
 */
export function Timeline({ label, items, className = '' }) {
  return (
    <ol aria-label={label} className={`flex flex-col ${className}`}>
      {items.map((it, i) => {
        const last = i === items.length - 1
        return (
          <li key={it.id} className="relative flex gap-4 pb-6 last:pb-0">
            {!last && <span aria-hidden="true" className="absolute bottom-0 left-4 top-9 w-px bg-line" />}
            <span aria-hidden="true" className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-pill border bg-page ${TONE[it.tone] ?? TONE.neutral}`}>
              {createElement(it.icon ?? Circle, { size: 16, strokeWidth: 1.5 })}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body text-ink">
                <span>{it.text}</span>
                {it.badge}
              </p>
              {it.detail && <p className="max-w-[70ch] text-caption font-normal text-ink-soft">{it.detail}</p>}
              <time dateTime={it.at} className="text-caption font-normal tabular-nums text-ink-soft">{it.when}</time>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

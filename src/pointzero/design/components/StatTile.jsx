// src/pointzero/design/components/StatTile.jsx — Stat tile (component
// library, 2026-12-09): one number that matters, on a card.
//
// Built from Card (at the 8 px card radius), an overline label in sentence
// case, the value in tabular figures, and an optional change line. The
// change line always says the direction in words, with an arrow icon, and
// names the period ("4 more than last week"); its colour follows whether the
// change is good, so colour is never the only signal. While loading, the
// value is a skeleton; with no value yet it says so and, given an action,
// offers the way to get one.

import { TrendingUp, TrendingDown, Minus } from 'lucide-react'
import { Card, Skeleton } from './Misc.jsx'

const DIRECTION = {
  up: { icon: TrendingUp, word: 'Up' },
  down: { icon: TrendingDown, word: 'Down' },
  flat: { icon: Minus, word: 'No change' },
}

/**
 * @param {object} p
 * @param {string} p.label   sentence case, no colon: "Hypotheses supported"
 * @param {string|number} [p.value]  already formatted ("1,284", "72%")
 * @param {{ direction: 'up'|'down'|'flat', text: string, good?: boolean|null }} [p.change]
 *        `text` names the amount and period; `good` picks the colour (null: neutral)
 * @param {any} [p.note]     one short line under the value
 * @param {any} [p.action]   offered when there is no value yet
 */
export function StatTile({ label, value = null, change = null, note = null, loading = false, action = null, className = '' }) {
  const d = change ? DIRECTION[change.direction] ?? DIRECTION.flat : null
  const tone = !change || change.good == null || change.direction === 'flat' ? 'text-ink-soft' : change.good ? 'text-success' : 'text-error'
  const none = value == null || value === ''
  return (
    <Card className={`rounded-card! flex min-w-44 flex-col gap-1 p-5 ${className}`}>
      <dl className="flex flex-col gap-1">
        <dt className="text-overline text-ink-soft">{label}</dt>
        <dd className="m-0">
          {loading ? <Skeleton className="my-1 h-8 w-24" />
            : none ? <span className="text-body text-ink-soft">No figure yet</span>
              : <span className="text-h2 tabular-nums text-heading">{value}</span>}
        </dd>
        {change && !loading && !none && (
          <dd className={`m-0 flex items-center gap-1.5 text-caption font-semibold ${tone}`}>
            <d.icon size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
            <span><span className="sr-only">{d.word}: </span>{change.text}</span>
          </dd>
        )}
      </dl>
      {note && !loading && <p className="text-caption font-normal text-ink-soft">{note}</p>}
      {none && !loading && action && <div className="mt-2">{action}</div>}
    </Card>
  )
}

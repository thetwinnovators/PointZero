// src/pointzero/design/components/ErrorState.jsx — Error state (component
// library, 2026-12-09): the Empty state for when something failed to load.
//
// Built from Empty state: the same quiet layout and the same .0 pictogram
// (EmptyPictogram), here with the failure's icon in it, a title that says
// what happened, a line that says the fix, a Try again button and, where it
// helps, a link to the place that resolves it. Never a dead end. When it
// replaces content after the person did something (`live`), it announces
// itself as an alert. `headingLevel` fits the title into the page's outline
// (EmptyState's title is always an h2).

import { createElement } from 'react'
import { CloudOff, RotateCcw } from 'lucide-react'
import Button from './Button.jsx'
import { TextLink } from './TextLink.jsx'
import { EmptyPictogram } from './Misc.jsx'

/**
 * @param {object} p
 * @param {string} p.title          what happened, plainly: "Sources did not load"
 * @param {any} p.children          the fix: what to check, or what Try again will do
 * @param {() => void} p.onRetry    Try again
 * @param {boolean} [p.retrying]    shows the button's spinner
 * @param {{ href: string, label: string }} [p.link]  somewhere that resolves it ("Go to Settings")
 * @param {import('react').ComponentType} [p.icon]    the failure's icon (CloudOff by default)
 * @param {2|3|4|5|6} [p.headingLevel]
 */
export function ErrorState({ pzId, entityId = 'error', title, children, onRetry, retrying = false, retryLabel = 'Try again', link = null, icon = CloudOff, live = false, headingLevel = 2 }) {
  const level = Math.min(6, Math.max(2, headingLevel))
  return (
    <div role={live ? 'alert' : undefined} data-pz-state="error" className="flex items-start gap-5 py-2">
      <EmptyPictogram look="elsewhere" icon={icon} />
      <div className="flex min-w-0 flex-col items-start gap-1">
        {createElement(`h${level}`, { className: 'text-h3 text-heading' }, title)}
        {children && <p className="max-w-[70ch] text-body text-ink">{children}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-3">
          <Button pzId={pzId} data-pz-entity-id={`${entityId}-retry`} variant="secondary" size="inner" icon={RotateCcw} loading={retrying} onClick={onRetry}>{retryLabel}</Button>
          {link && <TextLink pzId={pzId} data-pz-entity-id={`${entityId}-link`} href={link.href} look="standalone">{link.label}</TextLink>}
        </div>
      </div>
    </div>
  )
}

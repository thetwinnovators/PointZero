// src/pointzero/design/components/InlineMessage.jsx — Alert / Inline message
// and Banner (component library, 2026-12-09).
//
// One component, four tones: success, warning, error, info (approved). An
// icon, a short title, a line of text that says what to do, and an optional
// action. It sits where the thing it is about is, inside a section or a form.
// Banner is the same message stretched across the top of a page or panel,
// square-edged, with a hairline under it; PracticeBanner is the existing case
// (tone "neutral").
//
// Screen readers: the icon is hidden and the tone is said in words ("Error:")
// before the title. See messageRole() for which messages announce themselves.

import { X } from 'lucide-react'
import { MESSAGE_TONES, messageRole } from './messageTones.js'

function Dismiss({ pzId, entityId, onDismiss, what }) {
  return (
    <button
      type="button"
      data-pz-id={pzId}
      data-pz-entity-id={entityId ? `${entityId}-dismiss` : 'dismiss'}
      onClick={onDismiss}
      aria-label={`Dismiss ${what}`}
      className="-m-1 inline-flex h-8 w-8 shrink-0 items-center justify-center text-ink hover:bg-page/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <X size={16} strokeWidth={1.5} aria-hidden="true" />
    </button>
  )
}

/**
 * @param {object} p
 * @param {'success'|'warning'|'error'|'info'} [p.tone]
 * @param {string} p.title             one short line: what happened
 * @param {any} [p.children]           what to do about it
 * @param {any} [p.action]             a Button or TextLink, placed under the text
 * @param {boolean} [p.live]           it appeared after an action (errors then announce as alerts)
 * @param {() => void} [p.onDismiss]   shows a Dismiss button (needs pzId; entityId tells several apart)
 */
export function InlineMessage({ pzId, entityId = null, tone = 'info', title, children = null, action = null, live = false, onDismiss = null, icon = null, className = '' }) {
  const t = MESSAGE_TONES[tone] ?? MESSAGE_TONES.info
  const Icon = icon ?? t.icon
  return (
    <div role={messageRole(tone, live)} className={`flex items-start gap-3 rounded-md border border-transparent ${t.tint} px-4 py-3 ${className}`}>
      <Icon size={20} strokeWidth={1.5} aria-hidden="true" className={`mt-0.5 shrink-0 ${t.iconTone}`} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <p className="text-label text-heading"><span className="sr-only">{t.word}: </span>{title}</p>
        {children && <p className="max-w-[70ch] text-body text-ink">{children}</p>}
        {action && <div className="mt-1 flex flex-wrap items-center gap-3">{action}</div>}
      </div>
      {onDismiss && <Dismiss pzId={pzId} entityId={entityId} onDismiss={onDismiss} what={title} />}
    </div>
  )
}

/**
 * The page-wide form. `tone` adds "neutral" for a quiet note (the practice
 * project banner). The action sits at the end of the line, and wraps under
 * the text on a narrow screen.
 */
export function Banner({ pzId, entityId = null, tone = 'info', title = null, children, action = null, live = false, onDismiss = null, icon = null, className = '' }) {
  const t = MESSAGE_TONES[tone] ?? MESSAGE_TONES.info
  const Icon = icon ?? t.icon
  return (
    <div role={messageRole(tone, live)} className={`border-b border-line ${t.tint} ${className}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-2.5 md:px-10">
        <p className="flex min-w-0 flex-1 basis-80 items-start gap-2 text-body text-ink">
          <Icon size={16} strokeWidth={1.5} aria-hidden="true" className={`mt-1 shrink-0 ${t.iconTone}`} />
          <span>
            <span className="sr-only">{t.word}: </span>
            {title && <strong className="font-semibold text-heading">{title} </strong>}
            {children}
          </span>
        </p>
        {action && <div className="flex shrink-0 items-center gap-3">{action}</div>}
        {onDismiss && <Dismiss pzId={pzId} entityId={entityId} onDismiss={onDismiss} what={title ?? 'this note'} />}
      </div>
    </div>
  )
}

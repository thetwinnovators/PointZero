// src/pointzero/design/components/Origin.jsx — what the AI wrote, and what
// you wrote (core/provenance.js).
//
// AI content carries a chip ("AI", or "AI, edited by you") with a sparkle
// icon and words, never colour alone, and a slight highlight: a Copilot
// purple rule on the left and a faint tint. Your own writing is left
// unmarked, so the marks stay meaningful. The chip's title says which model
// wrote it and how.

import { Sparkles, HelpCircle } from 'lucide-react'
import { originText, isAI } from '../../core/provenance.js'

const CHIP = 'inline-flex h-6 w-fit items-center gap-1 whitespace-nowrap rounded-pill border border-transparent px-2 text-caption text-ink'

/**
 * The one AI pill (user, 2026-12-03: "use this pill wherever AI has generated
 * the content or made a selection"): a sparkle in Copilot magenta and the word
 * on a light magenta fill. `detail` is read out and shown on hover.
 */
export function AiPill({ label = 'AI', detail = null, className = '', ...rest }) {
  return (
    <span className={`${CHIP} bg-copilot-soft ${className}`} title={detail || undefined} {...rest}>
      <Sparkles size={12} strokeWidth={1.5} className="text-copilot" aria-hidden="true" />
      <span>{label}</span>
      {detail && <span className="sr-only">. {detail}</span>}
    </span>
  )
}

/** The chip, or nothing for your own writing and for empty fields. */
export function OriginChip({ origin, prefix = '' }) {
  const t = originText(origin)
  if (!t || origin.by === 'you') return null
  if (isAI(origin)) return <AiPill label={`${prefix}${t.label}`} detail={t.detail} data-origin={origin.by} />
  return (
    <span className={`${CHIP} bg-subtle`} title={t.detail} data-origin={origin.by}>
      <HelpCircle size={12} strokeWidth={1.5} aria-hidden="true" />
      <span>{prefix}{t.label}</span>
      <span className="sr-only">. {t.detail}</span>
    </span>
  )
}

/** A slight highlight around AI content (a tinted box; dashed when you edited it); plain for yours. Never a coloured left border. */
export function AIContent({ origin, children, className = '' }) {
  const ai = isAI(origin)
  const edited = origin?.by === 'ai-edited'
  return (
    <div className={`${ai ? `rounded-md border p-4 ${edited ? 'border-dashed border-copilot' : 'border-copilot-tint pz-ai-wash'}` : ''} ${className}`} data-origin={origin?.by ?? undefined}>
      {children}
    </div>
  )
}
